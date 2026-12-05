import { EventEmitter } from 'node:events';
import { env } from '../../config/env.ts';
import { queueIdleAnnouncement } from '../../services/idle-notifier.ts';
import { logger } from '../../utils/logger.ts';
import { ErpError, ErpTimeoutError } from './erp-errors.ts';
import { resolveInovarFiscalApiKey, type EditServiceOrderInput } from './inovar-fiscal-mcp-client.ts';
import type { ErpOperationName, RawErpServiceOrder } from './erp-types.ts';

export interface InovarFiscalCallbackPayload {
  jobId: string;
  status: 'COMPLETED' | 'FAILED' | string;
  result?: unknown;
  error?: string;
}

export const erpCallbackBus = new EventEmitter();

export function emitErpCallbackEvent(payload: InovarFiscalCallbackPayload): void {
  erpCallbackBus.emit('job', payload);
}

export function resolvePublicCallbackUrl(customUrl?: string): string | undefined {
  const candidate = (customUrl ?? env.PUBLIC_BASE_URL ?? '').trim();
  const fromCors = (env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .find((s) => s.startsWith('https://') && !s.includes('localhost') && !s.includes('127.0.0.1'));
  const base = (candidate || fromCors || '').replace(/\/+$/, '');
  if (!base || !/^https?:\/\//i.test(base)) {
    return undefined;
  }
  if (base.includes('localhost') || base.includes('127.0.0.1')) {
    return undefined;
  }
  return base.endsWith('/api/erp/callback') ? base : `${base}/api/erp/callback`;
}

export interface InovarFiscalHttpClientOptions {
  baseUrl?: string;
  apiKey?: string;
  callbackUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface AsyncJobEnqueueResponse {
  jobId: string;
  status: string;
  message?: string;
}

export interface InovarFiscalJobStatusResponse {
  id: string;
  type?: string;
  params?: Record<string, unknown>;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  result?: unknown;
  error?: string;
  created_at?: number;
  updated_at?: number;
}

export interface InovarFiscalClientRecord {
  codigo: string;
  nome: string;
  nomeFantasia?: string;
  cpfCnpj?: string;
  telefone?: string;
  email?: string;
  situacao?: string;
  cidade?: string;
  uf?: string;
}

export interface InovarFiscalSearchClientsResponse {
  total: number;
  totalInCache: number;
  lastSyncedAt?: number;
  clients: InovarFiscalClientRecord[];
}

export interface InovarFiscalMetadataResponse {
  formasPagamento: Array<{ id: string; nome: string }>;
  contas: Array<{ id: string; nome: string }>;
  colaboradores: Array<{ id: string; nome: string }>;
  statusOrdemServico?: Array<{ id: string; nome: string; erpValue: string }>;
  statusPedidoVenda?: Array<{ id: string; nome: string; erpValue: string }>;
  updatedAt?: number;
}

export interface InovarFiscalStatusesResponse {
  ordemServico: Array<{ id: string; nome: string; erpValue: string }>;
  pedidoVenda: Array<{ id: string; nome: string; erpValue: string }>;
  updatedAt?: number;
}

export interface CreateServiceOrderInput {
  clienteId: string | number;
  colaboradorId?: string | number;
  observacao?: string;
  equipamento?: string;
  modelo?: string;
  marca?: string;
  nSerie?: string;
  acessorios?: string;
  itens: Array<{
    codigo: string;
    quantidade: number;
    valorUnitario?: number;
    descontoPercentual?: number;
    infoAdicional?: string;
  }>;
  descontoTotal?: {
    tipo: 'PERCENTUAL' | 'VALOR';
    valor: number;
  };
  cobrancas?: Array<{
    formaPagamentoId: string | number;
    numeroParcelas?: number;
    dataVencimento?: string;
    valorParcela?: number;
    contaId?: string | number;
  }>;
}

export interface CreateSalesOrderInput {
  clienteId: string | number;
  colaboradorId?: string | number;
  observacao?: string;
  observacaoInterna?: string;
  prazoEntrega?: string;
  condicoesPagamento?: string;
  dataValidade?: string;
  valorFrete?: number;
  itens: Array<{
    codigo: string;
    quantidade: number;
    descontoPercentual?: number;
    infoAdicional?: string;
  }>;
  descontoTotal?: {
    tipo: 'PERCENTUAL' | 'VALOR';
    valor: number;
  };
  cobrancas?: Array<{
    formaPagamentoId: string | number;
    numeroParcelas?: number;
    dataVencimento?: string;
    valorParcela?: number;
    contaId?: string | number;
  }>;
}

export interface EditSalesOrderInput {
  numero: string;
  colaboradorId?: string | number;
  observacao?: string;
  observacaoInterna?: string;
  prazoEntrega?: string;
  condicoesPagamento?: string;
  dataValidade?: string;
  valorFrete?: number;
  alterarItens?: EditServiceOrderInput['alterarItens'];
  removerItens?: EditServiceOrderInput['removerItens'];
  adicionarItens?: Array<{
    codigo: string;
    quantidade: number;
    descontoPercentual?: number;
    infoAdicional?: string;
  }>;
  descontoTotal?: {
    tipo: 'PERCENTUAL' | 'VALOR';
    valor: number;
  };
  cobrancas?: CreateSalesOrderInput['cobrancas'];
}

export function resolveInovarFiscalApiUrl(customUrl?: string): string {
  return (customUrl ?? env.INOVAR_FISCAL_API_URL ?? env.ERP_API_BASE_URL ?? 'https://inovarfiscal.hneemias.cloud')
    .trim()
    .replace(/\/+$/, '');
}

export class InovarFiscalHttpClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly callbackUrl?: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private metadataCache: { data: InovarFiscalMetadataResponse; fetchedAt: number } | null = null;
  private statusesCache: { data: InovarFiscalStatusesResponse; fetchedAt: number } | null = null;
  private readonly activeTrackers = new Set<NodeJS.Timeout>();
  private readonly pendingCallbacks = new Map<
    string,
    {
      label: string;
      onCompleted?: (result: unknown) => string | void;
      onFailed?: (error?: string) => void;
      onFailedMessage?: string;
      timeoutTimer: NodeJS.Timeout;
      startTime: number;
    }
  >();
  private sseConnected = false;

  constructor(options?: InovarFiscalHttpClientOptions) {
    this.baseUrl = resolveInovarFiscalApiUrl(options?.baseUrl);
    this.apiKey = resolveInovarFiscalApiKey(options?.apiKey);
    this.callbackUrl = options?.callbackUrl ?? resolvePublicCallbackUrl();
    this.defaultTimeoutMs = options?.timeoutMs ?? 12000;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;

    erpCallbackBus.on('job', (payload: InovarFiscalCallbackPayload) => {
      this.handleCallbackEvent(payload);
    });
  }

  public getCallbackUrl(): string | undefined {
    return this.callbackUrl;
  }

  private handleCallbackEvent(payload: InovarFiscalCallbackPayload): void {
    const entry = this.pendingCallbacks.get(payload.jobId);
    if (!entry) return;

    clearTimeout(entry.timeoutTimer);
    this.pendingCallbacks.delete(payload.jobId);

    if (payload.status === 'COMPLETED') {
      logger.info(
        { jobId: payload.jobId, label: entry.label, durationMs: Date.now() - entry.startTime },
        '[InovarFiscalHTTP] Callback recebido: job concluído',
      );
      const msg = entry.onCompleted?.(payload.result);
      if (typeof msg === 'string' && msg.trim()) {
        queueIdleAnnouncement(msg);
      }
    } else if (payload.status === 'FAILED') {
      logger.error(
        { jobId: payload.jobId, label: entry.label, error: payload.error },
        '[InovarFiscalHTTP] Callback recebido: job falhou',
      );
      entry.onFailed?.(payload.error);
      if (!entry.onFailed || entry.onFailedMessage) {
        queueIdleAnnouncement(
          entry.onFailedMessage ||
            `Houve uma falha ao processar ${entry.label} no Inovar Fiscal: ${payload.error || 'erro desconhecido'}.`,
        );
      }
    }
  }

  private ensureLocalSseBridge(): void {
    if (this.sseConnected || process.env.VITEST !== undefined) return;
    this.sseConnected = true;

    const eventsUrl = `http://127.0.0.1:${env.PORT}/api/erp/events`;
    const connect = async () => {
      try {
        const res = await this.fetchImpl(eventsUrl, {
          headers: { Accept: 'text/event-stream' },
        });
        if (!res.ok || !res.body) {
          this.sseConnected = false;
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line.startsWith('data:')) {
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const payload = JSON.parse(raw) as InovarFiscalCallbackPayload;
                this.handleCallbackEvent(payload);
              } catch {}
            }
          }
        }
      } catch {
        // Servidor HTTP local pode estar em outro processo ou reiniciando; cai no fallback de timeout se necessário
      } finally {
        this.sseConnected = false;
      }
    };
    void connect();
  }

  public get url(): string {
    return this.baseUrl;
  }

  public isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey && this.apiKey !== 'your_erp_bearer_token');
  }

  private async requestJson<T>(params: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    query?: Record<string, string | number | boolean | undefined | null>;
    body?: unknown;
    operation: ErpOperationName;
    isMutation?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<T> {
    const isMutation = Boolean(params.isMutation);
    const timeoutMs = params.timeoutMs ?? this.defaultTimeoutMs;
    const url = new URL(`${this.baseUrl}${params.path}`);
    if (params.query) {
      for (const [k, v] of Object.entries(params.query)) {
        if (v !== undefined && v !== null && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('TIMEOUT')), timeoutMs);
    const signals: AbortSignal[] = [timeoutController.signal];
    if (params.signal && !isMutation) {
      signals.push(params.signal);
    }
    const combinedSignal =
      typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : timeoutController.signal;

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    const token = this.apiKey || resolveInovarFiscalApiKey();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (params.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: params.method,
        headers,
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: combinedSignal,
      });

      const rawText = await response.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const msg =
          (parsed && typeof parsed.message === 'string' && parsed.message) ||
          (parsed && typeof parsed.error === 'string' && parsed.error) ||
          `Erro HTTP ${response.status} na API InovarFiscal (${params.path}).`;
        throw new ErpError({
          message: msg,
          code:
            response.status === 404
              ? 'ERP_NOT_FOUND'
              : response.status === 401 || response.status === 403
                ? 'ERP_UNAUTHORIZED'
                : response.status === 400 || response.status === 422
                  ? 'ERP_VALIDATION_ERROR'
                  : 'ERP_HTTP_ERROR',
          operation: params.operation,
          httpStatus: response.status,
          isMutation,
          details: parsed ?? rawText.slice(0, 400),
        });
      }

      return parsed as T;
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, isMutation);
      }
      throw new ErpError({
        message: `Falha de comunicação HTTP com InovarFiscal durante '${params.operation}': ${
          error instanceof Error ? error.message : String(error)
        }`,
        code: 'ERP_NETWORK_ERROR',
        operation: params.operation,
        httpStatus: null,
        isMutation,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // ============================================================================
  // ENDPOINTS INSTANTÂNEOS (SQLITE LOCAL / METADADOS EM CACHE NA API)
  // ============================================================================

  public async searchClients(
    params: { q?: string; situacao?: string; limit?: number },
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<InovarFiscalSearchClientsResponse> {
    return this.requestJson<InovarFiscalSearchClientsResponse>({
      method: 'GET',
      path: '/api/clients',
      query: {
        q: params.q,
        situacao: params.situacao,
        limit: params.limit ?? 10,
      },
      operation: 'buscar_cliente',
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });
  }

  public async getClient(
    codigo: string,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<InovarFiscalClientRecord> {
    return this.requestJson<InovarFiscalClientRecord>({
      method: 'GET',
      path: `/api/clients/${encodeURIComponent(String(codigo).trim())}`,
      operation: 'buscar_cliente',
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });
  }

  public async getMetadata(
    refresh = false,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<InovarFiscalMetadataResponse> {
    const TTL_MS = 10 * 60 * 1000;
    if (!refresh && this.metadataCache && Date.now() - this.metadataCache.fetchedAt < TTL_MS) {
      return this.metadataCache.data;
    }
    const data = await this.requestJson<InovarFiscalMetadataResponse>({
      method: 'GET',
      path: '/api/service-orders/metadata',
      query: refresh ? { refresh: true } : undefined,
      operation: 'consultar_metadados_erp',
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });
    this.metadataCache = { data, fetchedAt: Date.now() };
    return data;
  }

  public async getStatuses(
    refresh = false,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<InovarFiscalStatusesResponse> {
    const TTL_MS = 10 * 60 * 1000;
    if (!refresh && this.statusesCache && Date.now() - this.statusesCache.fetchedAt < TTL_MS) {
      return this.statusesCache.data;
    }
    const data = await this.requestJson<InovarFiscalStatusesResponse>({
      method: 'GET',
      path: '/api/statuses',
      query: refresh ? { refresh: true } : undefined,
      operation: 'consultar_metadados_erp',
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });
    this.statusesCache = { data, fetchedAt: Date.now() };
    return data;
  }

  // ============================================================================
  // ENDPOINTS ASSÍNCRONOS (RETORNO IMEDIATO COM jobId + POLLING EM BACKGROUND)
  // ============================================================================

  public async enqueueGetServiceOrder(
    numero: string,
    options?: { start?: string; end?: string; signal?: AbortSignal },
  ): Promise<AsyncJobEnqueueResponse> {
    const clean = String(numero).trim().replace(/^#/, '');
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'GET',
      path: `/api/service-orders/${encodeURIComponent(clean)}`,
      query: { start: options?.start, end: options?.end, callbackUrl: this.callbackUrl },
      operation: 'consultar_os',
      signal: options?.signal,
    });
  }

  public async enqueueListServiceOrders(
    params: { numero?: string; clienteId?: string | number; start?: string; end?: string },
    options?: { signal?: AbortSignal },
  ): Promise<AsyncJobEnqueueResponse> {
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'GET',
      path: '/api/service-orders',
      query: { ...params, callbackUrl: this.callbackUrl },
      operation: 'listar_todas_os',
      signal: options?.signal,
    });
  }

  public async enqueueCreateServiceOrder(input: CreateServiceOrderInput): Promise<AsyncJobEnqueueResponse> {
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'POST',
      path: '/api/service-orders',
      body: this.callbackUrl ? { ...input, callbackUrl: this.callbackUrl } : input,
      operation: 'criar_os',
      isMutation: true,
    });
  }

  public async enqueueEditServiceOrder(
    input: EditServiceOrderInput,
    operation: ErpOperationName,
  ): Promise<AsyncJobEnqueueResponse> {
    const { numero, ...body } = input;
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'PATCH',
      path: `/api/service-orders/${encodeURIComponent(String(numero).trim().replace(/^#/, ''))}`,
      body: this.callbackUrl ? { ...body, callbackUrl: this.callbackUrl } : body,
      operation,
      isMutation: true,
    });
  }

  public async enqueueUpdateServiceOrderStatus(
    numero: string,
    statusId: string,
  ): Promise<AsyncJobEnqueueResponse> {
    const clean = String(numero).trim().replace(/^#/, '');
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'PATCH',
      path: `/api/service-orders/${encodeURIComponent(clean)}/status`,
      body: this.callbackUrl ? { statusId, callbackUrl: this.callbackUrl } : { statusId },
      operation: 'alterar_status_os',
      isMutation: true,
    });
  }

  public async enqueueGetSalesOrder(
    numero: string,
    options?: { start?: string; end?: string; signal?: AbortSignal },
  ): Promise<AsyncJobEnqueueResponse> {
    const clean = String(numero).trim().replace(/^#/, '');
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'GET',
      path: `/api/sales-orders/${encodeURIComponent(clean)}`,
      query: { start: options?.start, end: options?.end, callbackUrl: this.callbackUrl },
      operation: 'consultar_pedido_venda',
      signal: options?.signal,
    });
  }

  public async enqueueListSalesOrders(
    params: { numero?: string; clienteId?: string | number; start?: string; end?: string },
    options?: { signal?: AbortSignal },
  ): Promise<AsyncJobEnqueueResponse> {
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'GET',
      path: '/api/sales-orders',
      query: { ...params, callbackUrl: this.callbackUrl },
      operation: 'listar_pedidos_venda',
      signal: options?.signal,
    });
  }

  public async enqueueCreateSalesOrder(input: CreateSalesOrderInput): Promise<AsyncJobEnqueueResponse> {
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'POST',
      path: '/api/sales-orders',
      body: this.callbackUrl ? { ...input, callbackUrl: this.callbackUrl } : input,
      operation: 'criar_pedido_venda',
      isMutation: true,
    });
  }

  public async enqueueEditSalesOrder(input: EditSalesOrderInput): Promise<AsyncJobEnqueueResponse> {
    const { numero, ...body } = input;
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'PATCH',
      path: `/api/sales-orders/${encodeURIComponent(String(numero).trim().replace(/^#/, ''))}`,
      body: this.callbackUrl ? { ...body, callbackUrl: this.callbackUrl } : body,
      operation: 'editar_pedido_venda',
      isMutation: true,
    });
  }

  public async enqueueUpdateSalesOrderStatus(
    numero: string,
    statusId: string,
  ): Promise<AsyncJobEnqueueResponse> {
    const clean = String(numero).trim().replace(/^#/, '');
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'PATCH',
      path: `/api/sales-orders/${encodeURIComponent(clean)}/status`,
      body: this.callbackUrl ? { statusId, callbackUrl: this.callbackUrl } : { statusId },
      operation: 'alterar_status_pedido_venda',
      isMutation: true,
    });
  }

  public async enqueueListNfe(
    start: string,
    end: string,
    options?: { signal?: AbortSignal },
  ): Promise<AsyncJobEnqueueResponse> {
    return this.requestJson<AsyncJobEnqueueResponse>({
      method: 'GET',
      path: '/api/nfe',
      query: { start, end, callbackUrl: this.callbackUrl },
      operation: 'listar_nfe',
      signal: options?.signal,
    });
  }

  public async getJob(jobId: string): Promise<InovarFiscalJobStatusResponse> {
    return this.requestJson<InovarFiscalJobStatusResponse>({
      method: 'GET',
      path: `/api/jobs/${encodeURIComponent(jobId)}`,
      operation: 'consultar_os',
      timeoutMs: 8000,
    });
  }

  /**
   * Monitora um job assíncrono em segundo plano sem bloquear o turno de voz.
   * Quando concluir, executa o callback opcional (ex: atualizar cache SQLite) e anuncia via IdleNotifier.
   */
  public trackJobInBackground(params: {
    jobId: string;
    label: string;
    onCompleted?: (result: unknown) => string | void;
    onFailed?: (error?: string) => void;
    onFailedMessage?: string;
    pollIntervalMs?: number;
    maxWaitMs?: number;
  }): void {
    const maxWaitMs = params.maxWaitMs ?? 120000;
    const startTime = Date.now();

    // Quando temos callbackUrl pública configurada, aguardamos o POST de webhook (zero polling!)
    if (this.callbackUrl) {
      this.ensureLocalSseBridge();
      const timeoutTimer = setTimeout(() => {
        this.pendingCallbacks.delete(params.jobId);
        params.onFailed?.('Timeout aguardando callback');
        logger.warn({ jobId: params.jobId, label: params.label }, '[InovarFiscalHTTP] Timeout aguardando callback');
      }, maxWaitMs);
      timeoutTimer.unref();

      this.pendingCallbacks.set(params.jobId, {
        label: params.label,
        onCompleted: params.onCompleted,
        onFailed: params.onFailed,
        onFailedMessage: params.onFailedMessage,
        timeoutTimer,
        startTime,
      });
      return;
    }

    const pollIntervalMs = params.pollIntervalMs ?? 2000;

    const timer = setInterval(async () => {
      try {
        const job = await this.getJob(params.jobId);
        if (job.status === 'COMPLETED') {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.info(
            { jobId: params.jobId, label: params.label, durationMs: Date.now() - startTime },
            '[InovarFiscalHTTP] Job assíncrono concluído em background',
          );
          const customAnnouncement = params.onCompleted?.(job.result);
          if (typeof customAnnouncement === 'string' && customAnnouncement.trim()) {
            queueIdleAnnouncement(customAnnouncement);
          }
        } else if (job.status === 'FAILED') {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.error(
            { jobId: params.jobId, label: params.label, error: job.error },
            '[InovarFiscalHTTP] Job assíncrono falhou',
          );
          queueIdleAnnouncement(
            params.onFailedMessage ||
              `Houve uma falha ao processar ${params.label} no Inovar Fiscal: ${job.error || 'erro desconhecido'}.`,
          );
        } else if (Date.now() - startTime > maxWaitMs) {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.warn({ jobId: params.jobId, label: params.label }, '[InovarFiscalHTTP] Timeout de monitoramento em background');
        }
      } catch (err) {
        logger.warn({ err, jobId: params.jobId }, '[InovarFiscalHTTP] Erro temporário ao consultar job');
      }
    }, pollIntervalMs);

    timer.unref();
    this.activeTrackers.add(timer);
  }
}

function isFullRawServiceOrder(obj: unknown): obj is RawErpServiceOrder {
  if (!obj || typeof obj !== 'object' || !('numero' in obj)) return false;
  const rec = obj as Record<string, unknown>;
  // Um payload completo de OS sempre traz cliente, itens ou data; retornos parciais de PATCH /status só trazem numero/statusId.
  return Boolean(rec.cliente || Array.isArray(rec.itens) || rec.data);
}

export function extractOrdersFromJobResult(result: unknown): RawErpServiceOrder[] {
  if (!result) return [];
  if (Array.isArray(result)) {
    return result.filter(isFullRawServiceOrder);
  }
  if (typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    for (const key of ['result', 'orders', 'data', 'serviceOrders', 'items']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter(isFullRawServiceOrder);
      }
    }
    if ('order' in obj && isFullRawServiceOrder(obj.order)) {
      return [obj.order];
    }
    if (isFullRawServiceOrder(obj)) {
      return [obj];
    }
  }
  return [];
}

export const defaultInovarFiscalHttpClient = new InovarFiscalHttpClient();
