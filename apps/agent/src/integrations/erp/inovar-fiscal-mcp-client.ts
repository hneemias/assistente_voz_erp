import { env } from '../../config/env.ts';
import { logger } from '../../utils/logger.ts';
import { ErpError, ErpTimeoutError } from './erp-errors.ts';
import type { ErpOperationName, RawErpServiceOrder } from './erp-types.ts';

export interface InovarFiscalMcpClientOptions {
  mcpUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface EditServiceOrderInput {
  numero: string;
  colaboradorId?: string;
  observacao?: string;
  equipamento?: string;
  modelo?: string;
  marca?: string;
  nSerie?: string;
  acessorios?: string;
  alterarItens?: Array<{
    seq?: string;
    codigo?: string;
    codigoAtual?: string;
    valorUnitarioAtual?: number;
    quantidadeAtual?: number;
    quantidade?: number;
    valorUnitario?: number;
    descontoPercentual?: number;
    infoAdicional?: string;
  }>;
  removerItens?: Array<{
    seq?: string;
    codigo?: string;
    codigoAtual?: string;
    valorUnitarioAtual?: number;
    quantidadeAtual?: number;
  }>;
  adicionarItens?: Array<{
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
  dryRun?: boolean;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: {
    code?: number;
    message?: string;
    data?: unknown;
  };
}

/**
 * Resolve o URL do endpoint MCP a partir da env dedicada ou da base URL da API InovarFiscal.
 */
export function resolveInovarFiscalMcpUrl(customUrl?: string): string {
  const configured = (customUrl ?? env.INOVAR_FISCAL_MCP_URL ?? '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const base = (env.INOVAR_FISCAL_API_URL || 'https://inovarfiscal.hneemias.cloud').trim().replace(/\/+$/, '');
  return base.endsWith('/mcp') ? base : `${base}/mcp`;
}

/**
 * Resolve o token de autenticação Bearer para a API/MCP do InovarFiscal.
 */
export function resolveInovarFiscalApiKey(customKey?: string): string {
  return (customKey ?? env.INOVAR_FISCAL_API_KEY ?? env.ERP_API_TOKEN ?? '').trim();
}

/**
 * Extrai a resposta JSON-RPC tanto de `application/json` quanto de `text/event-stream` (Streamable HTTP).
 */
function parseMcpHttpBody(rawBody: string, contentType: string): JsonRpcResponse {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    throw new Error('Resposta vazia recebida do servidor MCP do InovarFiscal.');
  }

  if (contentType.includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);

    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]!) as JsonRpcResponse;
      } catch {
        // continua tentando linhas anteriores
      }
    }
    throw new Error(`Não foi possível decodificar o payload SSE do MCP: ${trimmed.slice(0, 200)}`);
  }

  return JSON.parse(trimmed) as JsonRpcResponse;
}

/**
 * Extrai o payload JSON retornado por uma chamada `tools/call` do MCP.
 */
function unwrapMcpToolResult<T>(rpc: JsonRpcResponse, toolName: string, operation: ErpOperationName, isMutation: boolean): T {
  if (rpc.error) {
    throw new ErpError({
      message: rpc.error.message || `Erro RPC ao executar '${toolName}' no InovarFiscal MCP.`,
      code: 'ERP_HTTP_ERROR',
      operation,
      httpStatus: 500,
      isMutation,
      details: rpc.error,
    });
  }

  const result = rpc.result;
  if (!result) {
    throw new ErpError({
      message: `Resposta sem 'result' do InovarFiscal MCP para '${toolName}'.`,
      code: 'ERP_INVALID_RESPONSE',
      operation,
      httpStatus: 500,
      isMutation,
    });
  }

  if (result.isError) {
    const textMsg = result.content?.map((c) => c.text).filter(Boolean).join(' ') || `Erro ao executar '${toolName}' no InovarFiscal.`;
    const lower = textMsg.toLowerCase();
    const code =
      lower.includes('não encontrada') || lower.includes('nao encontrada') || lower.includes('not found')
        ? 'ERP_NOT_FOUND'
        : lower.includes('finalizad') || lower.includes('cancelad') || lower.includes('bloque') || lower.includes('inválid') || lower.includes('invalido') || lower.includes('permitido apenas')
          ? 'ERP_VALIDATION_ERROR'
          : 'ERP_HTTP_ERROR';
    throw new ErpError({
      message: textMsg,
      code,
      operation,
      httpStatus: code === 'ERP_NOT_FOUND' ? 404 : code === 'ERP_VALIDATION_ERROR' ? 422 : 500,
      isMutation,
      details: result,
    });
  }

  if (result.structuredContent !== undefined) {
    return result.structuredContent as T;
  }

  const text = result.content?.map((c) => c.text).filter(Boolean).join('\n').trim() ?? '';
  if (!text) {
    return {} as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

export class InovarFiscalMcpClient {
  private readonly mcpUrl: string;
  private readonly apiKey: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private rpcSeq = 1;

  constructor(options?: InovarFiscalMcpClientOptions) {
    this.mcpUrl = resolveInovarFiscalMcpUrl(options?.mcpUrl);
    this.apiKey = resolveInovarFiscalApiKey(options?.apiKey);
    this.defaultTimeoutMs = options?.timeoutMs ?? Math.max(env.ERP_API_TIMEOUT_MS, 45000);
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  }

  public get url(): string {
    return this.mcpUrl;
  }

  public isConfigured(): boolean {
    return Boolean(this.mcpUrl && this.apiKey && this.apiKey !== 'your_erp_bearer_token');
  }

  public async callTool<T>(params: {
    toolName: string;
    args: Record<string, unknown>;
    operation: ErpOperationName;
    isMutation?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<T> {
    const isMutation = Boolean(params.isMutation);
    const timeoutMs = params.timeoutMs ?? (isMutation ? 60000 : this.defaultTimeoutMs);
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error('TIMEOUT'));
    }, timeoutMs);

    const signals: AbortSignal[] = [timeoutController.signal];
    if (params.signal && !isMutation) {
      signals.push(params.signal);
    }
    const combinedSignal =
      typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : timeoutController.signal;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const payload = {
      jsonrpc: '2.0',
      id: this.rpcSeq++,
      method: 'tools/call',
      params: {
        name: params.toolName,
        arguments: params.args,
      },
    };

    logger.debug(
      { toolName: params.toolName, operation: params.operation, mcpUrl: this.mcpUrl },
      '[InovarFiscalMCP] Chamando tool MCP',
    );

    try {
      const response = await this.fetchImpl(this.mcpUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: combinedSignal,
      });

      const contentType = response.headers.get('content-type') || '';
      const rawBody = await response.text();

      if (!response.ok) {
        throw new ErpError({
          message: `Erro HTTP ${response.status} ao chamar '${params.toolName}' no InovarFiscal MCP.`,
          code: response.status === 401 || response.status === 403 ? 'ERP_UNAUTHORIZED' : 'ERP_HTTP_ERROR',
          operation: params.operation,
          httpStatus: response.status,
          isMutation,
          details: rawBody.slice(0, 500),
        });
      }

      const rpc = parseMcpHttpBody(rawBody, contentType);
      return unwrapMcpToolResult<T>(rpc, params.toolName, params.operation, isMutation);
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, isMutation);
      }
      throw new ErpError({
        message: `Falha de comunicação com o InovarFiscal MCP durante '${params.operation}': ${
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

  public async getServiceOrder(
    numero: string,
    options?: { start?: string; end?: string; signal?: AbortSignal; timeoutMs?: number },
  ): Promise<RawErpServiceOrder | null> {
    const clean = String(numero).trim().replace(/^#/, '');
    const args: Record<string, unknown> = { numero: clean };
    if (options?.start) args.start = options.start;
    if (options?.end) args.end = options.end;

    const raw = await this.callTool<unknown>({
      toolName: 'get_service_order',
      args,
      operation: 'consultar_os',
      isMutation: false,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });

    return extractSingleServiceOrder(raw, clean);
  }

  public async listServiceOrders(
    start: string,
    end: string,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<RawErpServiceOrder[]> {
    const raw = await this.callTool<unknown>({
      toolName: 'list_service_orders',
      args: { start, end },
      operation: 'listar_todas_os',
      isMutation: false,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs ?? 90000,
    });

    return extractServiceOrderList(raw);
  }

  public async editServiceOrder(
    input: EditServiceOrderInput,
    operation: ErpOperationName,
    options?: { timeoutMs?: number },
  ): Promise<{ raw: unknown; updatedOrder: RawErpServiceOrder | null }> {
    const raw = await this.callTool<unknown>({
      toolName: 'edit_service_order',
      args: input as unknown as Record<string, unknown>,
      operation,
      isMutation: true,
      timeoutMs: options?.timeoutMs ?? 60000,
    });

    const updatedOrder = extractSingleServiceOrder(raw, input.numero);
    return { raw, updatedOrder };
  }
}

function extractServiceOrderList(payload: unknown): RawErpServiceOrder[] {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    return payload.filter((o): o is RawErpServiceOrder => Boolean(o && typeof o === 'object' && 'numero' in o));
  }
  if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    for (const key of ['result', 'orders', 'data', 'serviceOrders', 'items']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter(
          (o): o is RawErpServiceOrder => Boolean(o && typeof o === 'object' && 'numero' in o),
        );
      }
    }
    if ('numero' in obj) {
      return [obj as unknown as RawErpServiceOrder];
    }
  }
  return [];
}

function extractSingleServiceOrder(payload: unknown, targetNumero?: string): RawErpServiceOrder | null {
  if (!payload) return null;
  if (typeof payload === 'object' && !Array.isArray(payload)) {
    const obj = payload as Record<string, unknown>;
    if ('order' in obj && obj.order && typeof obj.order === 'object' && 'numero' in (obj.order as object)) {
      return obj.order as RawErpServiceOrder;
    }
    if ('ordem' in obj && obj.ordem && typeof obj.ordem === 'object' && 'numero' in (obj.ordem as object)) {
      return obj.ordem as RawErpServiceOrder;
    }
    if ('os' in obj && obj.os && typeof obj.os === 'object' && 'numero' in (obj.os as object)) {
      return obj.os as RawErpServiceOrder;
    }
  }
  const list = extractServiceOrderList(payload);
  if (list.length === 0) return null;
  if (targetNumero) {
    const clean = String(targetNumero).trim().replace(/^#/, '');
    const exact = list.find((o) => String(o.numero).trim() === clean);
    if (exact) return exact;
  }
  return list[0] ?? null;
}

export const defaultInovarFiscalMcpClient = new InovarFiscalMcpClient();
