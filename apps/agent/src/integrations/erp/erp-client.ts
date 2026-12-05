import { env } from '../../config/env.ts';
import { buildErpAuthHeaders } from './erp-auth.ts';
import { buildEndpointUrl, getEndpointDefinition } from './erp-endpoints.ts';
import {
  ErpContractPendingError,
  ErpError,
  ErpNotFoundError,
  ErpTimeoutError,
  ErpValidationError,
} from './erp-errors.ts';
import {
  defaultInovarFiscalMcpClient,
  InovarFiscalMcpClient,
} from './inovar-fiscal-mcp-client.ts';
import {
  defaultInovarFiscalHttpClient,
  extractOrdersFromJobResult,
  InovarFiscalHttpClient,
  type CreateSalesOrderInput,
  type CreateServiceOrderInput,
  type EditSalesOrderInput,
  type InovarFiscalMetadataResponse,
  type InovarFiscalSearchClientsResponse,
  type InovarFiscalStatusesResponse,
} from './inovar-fiscal-http-client.ts';
import { defaultMockStore, type ErpMockStore } from './erp-mock-adapter.ts';
import type {
  ErpOperationName,
  ErpOperationResult,
  EstatisticasBancada,
  EstoqueProduto,
  FiltroOS,
  FiltroProdutos,
  ItemProdutoOS,
  ItemServicoOS,
  OrdemServicoDetalhada,
  OrdemServicoResumo,
  ProdutoERP,
  ServicoERP,
  StatusOS,
  TotaisOS,
} from './erp-types.ts';

export interface ErpClientOptions {
  mode?: 'mock' | 'live';
  baseUrl?: string;
  timeoutMs?: number;
  mockStore?: ErpMockStore;
  mcpClient?: InovarFiscalMcpClient;
  httpClient?: InovarFiscalHttpClient;
  fetchImpl?: typeof fetch;
  allowUnconfiguredLiveEndpoints?: boolean;
}

export interface RequestExecutionOptions {
  signal?: AbortSignal;
  idempotencyKey?: string;
  timeoutMs?: number;
}

export class ErpClient {
  public readonly mode: 'mock' | 'live';
  public readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  public readonly mockStore: ErpMockStore;
  public readonly mcpClient: InovarFiscalMcpClient;
  public readonly httpClient: InovarFiscalHttpClient;
  private readonly preferSyncMcp: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly allowUnconfiguredLiveEndpoints: boolean;

  constructor(options?: ErpClientOptions) {
    this.mode = options?.mode ?? env.ERP_MODE;
    this.baseUrl = options?.baseUrl ?? env.INOVAR_FISCAL_API_URL ?? env.ERP_API_BASE_URL;
    this.defaultTimeoutMs = options?.timeoutMs ?? env.ERP_API_TIMEOUT_MS;
    this.mockStore = options?.mockStore ?? defaultMockStore;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
    this.allowUnconfiguredLiveEndpoints = options?.allowUnconfiguredLiveEndpoints ?? false;
    this.preferSyncMcp = Boolean(options?.mcpClient && !options?.httpClient);
    this.mcpClient =
      options?.mcpClient ??
      (options?.fetchImpl || options?.timeoutMs
        ? new InovarFiscalMcpClient({
            timeoutMs: this.defaultTimeoutMs,
            fetchImpl: this.fetchImpl,
          })
        : defaultInovarFiscalMcpClient);
    this.httpClient =
      options?.httpClient ??
      (options?.fetchImpl || options?.baseUrl
        ? new InovarFiscalHttpClient({
            baseUrl: this.baseUrl,
            fetchImpl: this.fetchImpl,
          })
        : defaultInovarFiscalHttpClient);
  }

  private get useInovarFiscalLive(): boolean {
    return this.mode === 'live' && !this.allowUnconfiguredLiveEndpoints;
  }

  private get useAsyncHttpLive(): boolean {
    return this.useInovarFiscalLive && !this.preferSyncMcp;
  }

  private mapStatusToInovarSlug(status: StatusOS): string {
    const s = String(status).toLowerCase().trim();
    if (s === 'aberta' || s === 'em_aberto') return 'em_aberto';
    if (s === 'em_andamento' || s === 'em_processo') return 'em_processo';
    if (s === 'em_processo_terceiros' || s === 'em_processo_de_terceiros') return 'em_processo_de_terceiros';
    if (s === 'aguardando_pecas' || s === 'aguardando_peca') return 'aguardando_peca';
    if (s === 'aguardando_aprovacao' || s === 'aguardando_autorizacao') return 'aguardando_autorizacao';
    if (s === 'concluida' || s === 'concluido') return 'concluido';
    return s;
  }

  /**
   * Busca uma OS no cache SQLite local; em modo live, se não existir no cache,
   * dispara busca assíncrona via HTTP API (sem bloquear 14s no MCP) ou usa MCP se injetado em testes.
   */
  private async ensureOrderInCache(
    numeroOs: string,
    options?: RequestExecutionOptions,
  ): Promise<OrdemServicoDetalhada> {
    try {
      return this.mockStore.consultarDetalhesOS(numeroOs);
    } catch (err) {
      if (!(err instanceof ErpNotFoundError) || !this.useInovarFiscalLive) {
        throw err;
      }

      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueGetServiceOrder(numeroOs, {
          signal: options?.signal,
        });
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `busca da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
              return `Só para avisar: carreguei a OS ${numeroOs} do Inovar Fiscal e ela já está disponível aqui na bancada.`;
            }
            return `Concluí a busca no Inovar Fiscal, mas a OS ${numeroOs} não foi encontrada no sistema.`;
          },
        });
        throw new ErpNotFoundError(
          'consultar_os',
          `A OS ${numeroOs} ainda não está no cache local. Já disparei a busca dela no Inovar Fiscal em segundo plano e te aviso assim que carregar.`,
        );
      }

      const rawOrder = await this.mcpClient.getServiceOrder(numeroOs, {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      });
      if (!rawOrder) {
        throw new ErpNotFoundError(
          'consultar_os',
          `Ordem de Serviço ${numeroOs} não encontrada no InovarFiscal ERP.`,
        );
      }
      this.mockStore.ingestRawOrders([rawOrder]);
      return this.mockStore.consultarDetalhesOS(String(rawOrder.numero || numeroOs));
    }
  }

  /**
   * Atualiza o cache local após uma edição no InovarFiscal MCP.
   */
  private async refreshOrderAfterEdit(
    numeroOs: string,
    updatedOrder: Awaited<ReturnType<InovarFiscalMcpClient['getServiceOrder']>>,
  ): Promise<OrdemServicoDetalhada> {
    if (updatedOrder) {
      this.mockStore.ingestRawOrders([updatedOrder]);
      return this.mockStore.consultarDetalhesOS(String(updatedOrder.numero || numeroOs));
    }
    const fetched = await this.mcpClient.getServiceOrder(numeroOs);
    if (fetched) {
      this.mockStore.ingestRawOrders([fetched]);
      return this.mockStore.consultarDetalhesOS(String(fetched.numero || numeroOs));
    }
    return this.mockStore.consultarDetalhesOS(numeroOs);
  }

  private wrapResult<T>(
    operation: ErpOperationName,
    data: T,
    startTime: number,
    httpStatus = 200,
    idempotencyKey?: string,
    extra?: { queued?: boolean; jobId?: string },
  ): ErpOperationResult<T> {
    const def = getEndpointDefinition(operation);
    const durationMs = Math.max(1, Date.now() - startTime);
    return {
      success: true,
      data,
      metadata: {
        operation,
        mode: this.mode,
        contractStatus: def.contractStatus,
        httpStatus,
        durationMs,
        timestamp: new Date().toISOString(),
        idempotencyKey,
        queued: extra?.queued,
        jobId: extra?.jobId,
        warning:
          this.mode === 'mock'
            ? 'ATENÇÃO: Operação executada no ambiente MOCK local. Contratos REST reais do ERP estão pendentes em config/erp-endpoints.ts.'
            : undefined,
      },
    };
  }

  private async executeHttp<T>(params: {
    operation: ErpOperationName;
    pathParams?: Record<string, string | number>;
    queryParams?: Record<string, string | number | boolean | undefined | null>;
    body?: unknown;
    options?: RequestExecutionOptions;
  }): Promise<ErpOperationResult<T>> {
    const startTime = Date.now();
    const def = getEndpointDefinition(params.operation);

    if (def.contractStatus === 'PENDING_CONTRACT' && !this.allowUnconfiguredLiveEndpoints) {
      throw new ErpContractPendingError(params.operation);
    }

    const url = buildEndpointUrl(
      this.baseUrl,
      params.operation,
      params.pathParams,
      params.queryParams,
    );

    const timeoutMs =
      params.options?.timeoutMs ??
      (this.defaultTimeoutMs < def.timeoutMs ? this.defaultTimeoutMs : def.timeoutMs);
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error('TIMEOUT'));
    }, timeoutMs);

    const signals: AbortSignal[] = [timeoutController.signal];
    if (params.options?.signal && !def.isMutation) {
      signals.push(params.options.signal);
    }

    const combinedSignal =
      typeof AbortSignal.any === 'function'
        ? AbortSignal.any(signals)
        : timeoutController.signal;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...buildErpAuthHeaders(),
    };

    if (params.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (def.supportsIdempotencyKey && params.options?.idempotencyKey) {
      headers['Idempotency-Key'] = params.options.idempotencyKey;
    }

    try {
      const response = await this.fetchImpl(url, {
        method: def.method,
        headers,
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: combinedSignal,
      });

      if (!response.ok) {
        let errorPayload: unknown = null;
        try {
          errorPayload = await response.json();
        } catch {
          errorPayload = await response.text().catch(() => null);
        }

        const extractedMessage =
          typeof errorPayload === 'object' &&
          errorPayload !== null &&
          'message' in errorPayload &&
          typeof (errorPayload as { message: unknown }).message === 'string'
            ? (errorPayload as { message: string }).message
            : `Erro HTTP ${response.status} ao executar '${params.operation}' no ERP.`;

        throw new ErpError({
          message: extractedMessage,
          code:
            response.status === 404
              ? 'ERP_NOT_FOUND'
              : response.status === 401 || response.status === 403
                ? 'ERP_UNAUTHORIZED'
                : response.status === 409
                  ? 'ERP_CONFLICT'
                  : response.status === 400 || response.status === 422
                    ? 'ERP_VALIDATION_ERROR'
                    : 'ERP_HTTP_ERROR',
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation,
          isRetryable: !def.isMutation && response.status >= 500,
          details: errorPayload,
        });
      }

      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch (err) {
        throw new ErpError({
          message: `Resposta JSON inválida recebida do ERP na operação '${params.operation}'.`,
          code: 'ERP_INVALID_RESPONSE',
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation,
          details: err instanceof Error ? err.message : String(err),
        });
      }

      if (parsed === null || parsed === undefined || typeof parsed !== 'object') {
        throw new ErpError({
          message: `Formato de resposta inválido do ERP na operação '${params.operation}'.`,
          code: 'ERP_INVALID_RESPONSE',
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation,
        });
      }

      const data = ('data' in parsed ? (parsed as { data: T }).data : (parsed as T));
      return this.wrapResult(
        params.operation,
        data,
        startTime,
        response.status,
        params.options?.idempotencyKey,
      );
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, def.isMutation);
      }
      throw new ErpError({
        message: `Falha de comunicação com o ERP durante '${params.operation}': ${
          error instanceof Error ? error.message : String(error)
        }`,
        code: 'ERP_NETWORK_ERROR',
        operation: params.operation,
        httpStatus: null,
        isMutation: def.isMutation,
        isRetryable: false,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // ==========================================================================
  // 10 OPERAÇÕES DE CONSULTA
  // ==========================================================================

  public async consultarOS(
    numeroOs: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<OrdemServicoResumo>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult('consultar_os', this.mockStore.consultarOS(numeroOs), start);
    }
    if (this.useInovarFiscalLive) {
      await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult('consultar_os', this.mockStore.consultarOS(numeroOs), start);
    }
    return this.executeHttp<OrdemServicoResumo>({
      operation: 'consultar_os',
      pathParams: { numero_os: numeroOs },
      options,
    });
  }

  public async listarOSAbertas(
    filtros?: FiltroOS,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<OrdemServicoResumo[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult('listar_os_abertas', this.mockStore.listarOSAbertas(filtros), start);
    }
    return this.executeHttp<OrdemServicoResumo[]>({
      operation: 'listar_os_abertas',
      queryParams: filtros ? { ...filtros } : undefined,
      options,
    });
  }

  public async listarTodasOS(
    filtros?: FiltroOS,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<OrdemServicoResumo[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult('listar_todas_os', this.mockStore.listarTodasOS(filtros), start);
    }
    return this.executeHttp<OrdemServicoResumo[]>({
      operation: 'listar_todas_os',
      queryParams: filtros ? { ...filtros } : undefined,
      options,
    });
  }

  public async consultarDetalhesOS(
    numeroOs: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<OrdemServicoDetalhada>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'consultar_detalhes_os',
        this.mockStore.consultarDetalhesOS(numeroOs),
        start,
      );
    }
    if (this.useInovarFiscalLive) {
      const detalhes = await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult('consultar_detalhes_os', detalhes, start);
    }
    return this.executeHttp<OrdemServicoDetalhada>({
      operation: 'consultar_detalhes_os',
      pathParams: { numero_os: numeroOs },
      options,
    });
  }

  public async consultarEstatisticasBancada(
    filtros?: FiltroOS & { limite_ranking?: number },
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<EstatisticasBancada>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult(
        'consultar_estatisticas_bancada',
        this.mockStore.obterEstatisticasBancada(filtros),
        start,
      );
    }
    return this.executeHttp<EstatisticasBancada>({
      operation: 'consultar_estatisticas_bancada',
      queryParams: filtros ? { ...filtros } : undefined,
      options,
    });
  }

  public async listarProdutos(
    filtros?: FiltroProdutos,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<ProdutoERP[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult('listar_produtos', this.mockStore.listarProdutos(filtros), start);
    }
    return this.executeHttp<ProdutoERP[]>({
      operation: 'listar_produtos',
      queryParams: filtros ? { ...filtros } : undefined,
      options,
    });
  }

  public async buscarProdutoPorNome(
    nome: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<ProdutoERP[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult(
        'buscar_produto_por_nome',
        this.mockStore.buscarProdutoPorNome(nome),
        start,
      );
    }
    return this.executeHttp<ProdutoERP[]>({
      operation: 'buscar_produto_por_nome',
      queryParams: { q: nome },
      options,
    });
  }

  public async consultarProdutoPorCodigo(
    codigo: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<ProdutoERP>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult(
        'consultar_produto_por_codigo',
        this.mockStore.consultarProdutoPorCodigo(codigo),
        start,
      );
    }
    return this.executeHttp<ProdutoERP>({
      operation: 'consultar_produto_por_codigo',
      pathParams: { codigo },
      options,
    });
  }

  public async consultarEstoque(
    produtoId: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<EstoqueProduto>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult(
        'consultar_estoque',
        this.mockStore.consultarEstoque(produtoId),
        start,
      );
    }
    return this.executeHttp<EstoqueProduto>({
      operation: 'consultar_estoque',
      pathParams: { produto_id: produtoId },
      options,
    });
  }

  public async consultarTotalOS(
    numeroOs: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<TotaisOS>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'consultar_total_os',
        this.mockStore.consultarTotalOS(numeroOs),
        start,
      );
    }
    if (this.useInovarFiscalLive) {
      const detalhes = await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult('consultar_total_os', detalhes.totais, start);
    }
    return this.executeHttp<TotaisOS>({
      operation: 'consultar_total_os',
      pathParams: { numero_os: numeroOs },
      options,
    });
  }

  public async listarItensOS(
    numeroOs: string,
    options?: RequestExecutionOptions,
  ): Promise<
    ErpOperationResult<{
      numero_os: string;
      produtos: ItemProdutoOS[];
      servicos: ItemServicoOS[];
      totais: TotaisOS;
    }>
  > {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult('listar_itens_os', this.mockStore.listarItensOS(numeroOs), start);
    }
    if (this.useInovarFiscalLive) {
      await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult('listar_itens_os', this.mockStore.listarItensOS(numeroOs), start);
    }
    return this.executeHttp({
      operation: 'listar_itens_os',
      pathParams: { numero_os: numeroOs },
      options,
    });
  }

  public async listarServicos(
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<ServicoERP[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult('listar_servicos', this.mockStore.buscarServicos(), start);
    }
    return this.executeHttp<ServicoERP[]>({
      operation: 'listar_servicos',
      options,
    });
  }

  public async buscarServicoPorNome(
    nome: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<ServicoERP[]>> {
    const start = Date.now();
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.wrapResult('buscar_servico_por_nome', this.mockStore.buscarServicos(nome), start);
    }
    return this.executeHttp<ServicoERP[]>({
      operation: 'buscar_servico_por_nome',
      queryParams: { q: nome },
      options,
    });
  }

  public async buscarServicosCatalogo(termo?: string): Promise<ServicoERP[]> {
    if (this.mode === 'mock' || this.useInovarFiscalLive) {
      return this.mockStore.buscarServicos(termo);
    }
    return [];
  }

  // ==========================================================================
  // 5 OPERAÇÕES DE ALTERAÇÃO (ESCRITA)
  // ==========================================================================

  public async alterarStatusOS(
    numeroOs: string,
    status: StatusOS,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<OrdemServicoResumo>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'alterar_status_os',
        this.mockStore.alterarStatusOS(numeroOs, status),
        start,
        200,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      const slug = this.mapStatusToInovarSlug(status);
      if (slug === 'finalizado') {
        throw new ErpValidationError(
          'alterar_status_os',
          'O status Finalizado não pode ser aplicado via API no InovarFiscal. Para finalizar com pagamento, faça diretamente no painel do ERP.',
        );
      }

      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const currentSlug = this.mapStatusToInovarSlug(os.status);
        if (currentSlug === 'finalizado' || currentSlug === 'cancelada') {
          throw new ErpValidationError(
            'alterar_status_os',
            `A OS ${numeroOs} está ${os.status} e não pode ter o status alterado (documento bloqueado).`,
          );
        }

        const job = await this.httpClient.enqueueUpdateServiceOrderStatus(numeroOs, slug);
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `alteração de status da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
            } else {
              try {
                this.mockStore.alterarStatusOS(numeroOs, status);
              } catch {}
            }
            return `Só para avisar: o status da OS ${numeroOs} foi atualizado no Inovar Fiscal com sucesso.`;
          },
        });

        return this.wrapResult(
          'alterar_status_os',
          { ...os, status },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      throw new ErpValidationError(
        'alterar_status_os',
        'A alteração de situação/status da OS requer a API HTTP assíncrona do InovarFiscal.',
      );
    }
    return this.executeHttp<OrdemServicoResumo>({
      operation: 'alterar_status_os',
      pathParams: { numero_os: numeroOs },
      body: { status },
      options,
    });
  }

  public async adicionarProdutoOS(
    numeroOs: string,
    produtoId: string,
    quantidade: number,
    precoUnitarioCustom?: number,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ item_adicionado: ItemProdutoOS; totais: TotaisOS }>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'adicionar_produto_os',
        this.mockStore.adicionarProdutoOS(numeroOs, produtoId, quantidade, precoUnitarioCustom),
        start,
        201,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      let codigo = produtoId.replace(/^PROD-/i, '').trim();
      let prodMeta: ProdutoERP | null = null;
      try {
        prodMeta = this.mockStore.consultarProdutoPorCodigo(produtoId);
        codigo = prodMeta.codigo;
      } catch {
        // usa o próprio código informado
      }

      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            adicionarItens: [{ codigo, quantidade }],
          },
          'adicionar_produto_os',
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `inclusão do produto ${codigo} na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
            }
            return `Só para avisar: a inclusão do produto na OS ${numeroOs} foi concluída no Inovar Fiscal.`;
          },
        });

        const previewItem: ItemProdutoOS = {
          item_id: `ITEM-P-${numeroOs}-${Date.now()}`,
          produto_id: prodMeta?.produto_id ?? `PROD-${codigo}`,
          codigo,
          nome: prodMeta?.nome ?? `Produto ${codigo}`,
          unidade: prodMeta?.unidade ?? 'UN',
          quantidade,
          preco_unitario: prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0,
          subtotal: (prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0) * quantidade,
        };

        return this.wrapResult(
          'adicionar_produto_os',
          { item_adicionado: previewItem, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          adicionarItens: [{ codigo, quantidade }],
        },
        'adicionar_produto_os',
        { timeoutMs: options?.timeoutMs },
      );

      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const matched =
        [...refreshed.produtos].reverse().find((p) => p.codigo === codigo) ?? {
          item_id: `ITEM-P-${numeroOs}-${Date.now()}`,
          produto_id: prodMeta?.produto_id ?? `PROD-${codigo}`,
          codigo,
          nome: prodMeta?.nome ?? `Produto ${codigo}`,
          unidade: prodMeta?.unidade ?? 'UN',
          quantidade,
          preco_unitario: prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0,
          subtotal: (prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0) * quantidade,
        };

      return this.wrapResult(
        'adicionar_produto_os',
        { item_adicionado: matched, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey,
      );
    }
    return this.executeHttp<{ item_adicionado: ItemProdutoOS; totais: TotaisOS }>({
      operation: 'adicionar_produto_os',
      pathParams: { numero_os: numeroOs },
      body: { produto_id: produtoId, quantidade, preco_unitario: precoUnitarioCustom },
      options,
    });
  }

  public async removerProdutoOS(
    numeroOs: string,
    itemId: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ item_removido: ItemProdutoOS; totais: TotaisOS }>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'remover_produto_os',
        this.mockStore.removerProdutoOS(numeroOs, itemId),
        start,
        200,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const itemAlvo = os.produtos.find(
        (p) => p.item_id === itemId || p.produto_id === itemId || p.codigo === itemId,
      );
      if (!itemAlvo) {
        throw new ErpNotFoundError(
          'remover_produto_os',
          `Item de produto '${itemId}' não encontrado na OS ${numeroOs}.`,
        );
      }

      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            removerItens: [
              {
                ...(itemAlvo.seq ? { seq: itemAlvo.seq } : {}),
                codigo: itemAlvo.codigo,
                codigoAtual: itemAlvo.codigo,
                valorUnitarioAtual: itemAlvo.preco_unitario,
                quantidadeAtual: itemAlvo.quantidade,
              },
            ],
          },
          'remover_produto_os',
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `remoção do produto ${itemAlvo.nome} da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `Só para avisar: o produto ${itemAlvo.nome} foi removido da OS ${numeroOs} no Inovar Fiscal.`;
          },
        });
        return this.wrapResult(
          'remover_produto_os',
          { item_removido: itemAlvo, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          removerItens: [
            {
              ...(itemAlvo.seq ? { seq: itemAlvo.seq } : {}),
              codigo: itemAlvo.codigo,
            },
          ],
        },
        'remover_produto_os',
        { timeoutMs: options?.timeoutMs },
      );

      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      return this.wrapResult(
        'remover_produto_os',
        { item_removido: itemAlvo, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey,
      );
    }
    return this.executeHttp<{ item_removido: ItemProdutoOS; totais: TotaisOS }>({
      operation: 'remover_produto_os',
      pathParams: { numero_os: numeroOs, item_id: itemId },
      options,
    });
  }

  public async adicionarServicoOS(
    numeroOs: string,
    servicoId: string,
    quantidade: number,
    valorUnitarioCustom?: number,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ item_adicionado: ItemServicoOS; totais: TotaisOS }>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'adicionar_servico_os',
        this.mockStore.adicionarServicoOS(numeroOs, servicoId, quantidade, valorUnitarioCustom),
        start,
        201,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      const servs = this.mockStore.buscarServicos();
      const servMeta = servs.find((s) => s.servico_id === servicoId || s.codigo === servicoId);
      const codigo = servMeta ? servMeta.codigo : servicoId.replace(/^SRV-/i, '').trim();

      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            adicionarItens: [
              {
                codigo,
                quantidade,
                ...(valorUnitarioCustom !== undefined && valorUnitarioCustom > 0
                  ? { valorUnitario: valorUnitarioCustom }
                  : {}),
              },
            ],
          },
          'adicionar_servico_os',
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `inclusão do serviço ${codigo} na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `Só para avisar: o serviço foi adicionado na OS ${numeroOs} no Inovar Fiscal.`;
          },
        });
        const previewItem: ItemServicoOS = {
          item_id: `ITEM-S-${numeroOs}-${Date.now()}`,
          servico_id: servMeta?.servico_id ?? `SRV-${codigo}`,
          codigo,
          descricao: servMeta?.descricao ?? `Serviço ${codigo}`,
          quantidade,
          valor_unitario: valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0,
          subtotal: (valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0) * quantidade,
        };
        return this.wrapResult(
          'adicionar_servico_os',
          { item_adicionado: previewItem, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          adicionarItens: [
            {
              codigo,
              quantidade,
              ...(valorUnitarioCustom !== undefined && valorUnitarioCustom > 0
                ? { valorUnitario: valorUnitarioCustom }
                : {}),
            },
          ],
        },
        'adicionar_servico_os',
        { timeoutMs: options?.timeoutMs },
      );

      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const matched =
        [...refreshed.servicos].reverse().find((s) => s.codigo === codigo) ?? {
          item_id: `ITEM-S-${numeroOs}-${Date.now()}`,
          servico_id: servMeta?.servico_id ?? `SRV-${codigo}`,
          codigo,
          descricao: servMeta?.descricao ?? `Serviço ${codigo}`,
          quantidade,
          valor_unitario: valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0,
          subtotal: (valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0) * quantidade,
        };

      return this.wrapResult(
        'adicionar_servico_os',
        { item_adicionado: matched, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey,
      );
    }
    return this.executeHttp<{ item_adicionado: ItemServicoOS; totais: TotaisOS }>({
      operation: 'adicionar_servico_os',
      pathParams: { numero_os: numeroOs },
      body: { servico_id: servicoId, quantidade, valor_unitario: valorUnitarioCustom },
      options,
    });
  }

  public async removerServicoOS(
    numeroOs: string,
    itemId: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ item_removido: ItemServicoOS; totais: TotaisOS }>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'remover_servico_os',
        this.mockStore.removerServicoOS(numeroOs, itemId),
        start,
        200,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const itemAlvo = os.servicos.find(
        (s) => s.item_id === itemId || s.servico_id === itemId || s.codigo === itemId,
      );
      if (!itemAlvo) {
        throw new ErpNotFoundError(
          'remover_servico_os',
          `Item de serviço '${itemId}' não encontrado na OS ${numeroOs}.`,
        );
      }

      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            removerItens: [
              {
                ...(itemAlvo.seq ? { seq: itemAlvo.seq } : {}),
                codigo: itemAlvo.codigo,
                codigoAtual: itemAlvo.codigo,
                valorUnitarioAtual: itemAlvo.valor_unitario,
                quantidadeAtual: itemAlvo.quantidade,
              },
            ],
          },
          'remover_servico_os',
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `remoção do serviço ${itemAlvo.descricao} da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `Só para avisar: o serviço ${itemAlvo.descricao} foi removido da OS ${numeroOs} no Inovar Fiscal.`;
          },
        });
        return this.wrapResult(
          'remover_servico_os',
          { item_removido: itemAlvo, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          removerItens: [
            {
              ...(itemAlvo.seq ? { seq: itemAlvo.seq } : {}),
              codigo: itemAlvo.codigo,
            },
          ],
        },
        'remover_servico_os',
        { timeoutMs: options?.timeoutMs },
      );

      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      return this.wrapResult(
        'remover_servico_os',
        { item_removido: itemAlvo, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey,
      );
    }
    return this.executeHttp<{ item_removido: ItemServicoOS; totais: TotaisOS }>({
      operation: 'remover_servico_os',
      pathParams: { numero_os: numeroOs, item_id: itemId },
      options,
    });
  }

  public async editarItemOS(
    numeroOs: string,
    itemIdOuNomeOuCodigo: string,
    params: {
      novaQuantidade?: number;
      novoValorUnitario?: number;
    },
    options?: RequestExecutionOptions,
  ): Promise<
    ErpOperationResult<{
      item_atualizado: ItemProdutoOS | ItemServicoOS;
      tipo: 'produto' | 'servico';
      totais: TotaisOS;
    }>
  > {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'editar_item_os',
        this.mockStore.editarItemOS(numeroOs, itemIdOuNomeOuCodigo, params),
        start,
        200,
        options?.idempotencyKey,
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const termo = itemIdOuNomeOuCodigo.trim().toLowerCase();

      const prod = os.produtos.find(
        (p) =>
          p.item_id.toLowerCase() === termo ||
          p.produto_id.toLowerCase() === termo ||
          p.codigo.toLowerCase() === termo ||
          p.nome.toLowerCase().includes(termo),
      );
      const serv = !prod
        ? os.servicos.find(
            (s) =>
              s.item_id.toLowerCase() === termo ||
              s.servico_id.toLowerCase() === termo ||
              s.codigo.toLowerCase() === termo ||
              s.descricao.toLowerCase().includes(termo),
          )
        : undefined;

      if (!prod && !serv) {
        throw new ErpNotFoundError(
          'editar_item_os',
          `Item '${itemIdOuNomeOuCodigo}' não encontrado na OS ${numeroOs}.`,
        );
      }

      if (prod && params.novoValorUnitario !== undefined && params.novoValorUnitario !== prod.preco_unitario) {
        throw new ErpValidationError(
          'editar_item_os',
          'No InovarFiscal ERP não é permitido alterar o valor unitário de produtos na OS, apenas a quantidade. Para serviços, o valor unitário pode ser editado.',
        );
      }

      const target = prod ?? serv!;
      const tipo: 'produto' | 'servico' = prod ? 'produto' : 'servico';

      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            alterarItens: [
              {
                ...(target.seq ? { seq: target.seq } : {}),
                codigo: target.codigo,
                codigoAtual: target.codigo,
                valorUnitarioAtual: prod ? prod.preco_unitario : serv!.valor_unitario,
                quantidadeAtual: target.quantidade,
                ...(params.novaQuantidade !== undefined ? { quantidade: params.novaQuantidade } : {}),
                ...(tipo === 'servico' && params.novoValorUnitario !== undefined
                  ? { valorUnitario: params.novoValorUnitario }
                  : {}),
              },
            ],
          },
          'editar_item_os',
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `edição de item na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `Só para avisar: a alteração do item na OS ${numeroOs} foi concluída no Inovar Fiscal.`;
          },
        });
        return this.wrapResult(
          'editar_item_os',
          {
            item_atualizado: target,
            tipo,
            totais: os.totais,
          },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId },
        );
      }

      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          alterarItens: [
            {
              ...(target.seq ? { seq: target.seq } : {}),
              codigo: target.codigo,
              ...(params.novaQuantidade !== undefined ? { quantidade: params.novaQuantidade } : {}),
              ...(tipo === 'servico' && params.novoValorUnitario !== undefined
                ? { valorUnitario: params.novoValorUnitario }
                : {}),
            },
          ],
        },
        'editar_item_os',
        { timeoutMs: options?.timeoutMs },
      );

      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const refreshedList = tipo === 'produto' ? refreshed.produtos : refreshed.servicos;
      const updatedItem =
        refreshedList.find(
          (i) => (target.seq && i.seq === target.seq) || i.codigo === target.codigo,
        ) ?? target;

      return this.wrapResult(
        'editar_item_os',
        {
          item_atualizado: updatedItem,
          tipo,
          totais: refreshed.totais,
        },
        start,
        200,
        options?.idempotencyKey,
      );
    }
    return this.executeHttp({
      operation: 'editar_item_os',
      pathParams: { numero_os: numeroOs, item_id: itemIdOuNomeOuCodigo },
      body: params,
      options,
    });
  }

  // ==========================================================================
  // NOVAS OPERAÇÕES INOVAR FISCAL (CLIENTES, METADADOS, CRIAÇÃO OS, PEDIDOS, NF-e)
  // ==========================================================================

  public async buscarCliente(
    params: { q?: string; codigo?: string; limit?: number },
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<InovarFiscalSearchClientsResponse>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'buscar_cliente',
        { total: 0, totalInCache: 0, clients: [] },
        start,
      );
    }
    if (params.codigo) {
      const client = await this.httpClient.getClient(params.codigo, { signal: options?.signal });
      return this.wrapResult(
        'buscar_cliente',
        { total: 1, totalInCache: 1, clients: [client] },
        start,
      );
    }
    const res = await this.httpClient.searchClients(
      { q: params.q, limit: params.limit ?? 8 },
      { signal: options?.signal },
    );
    return this.wrapResult('buscar_cliente', res, start);
  }

  public async consultarMetadadosErp(
    refresh = false,
    options?: RequestExecutionOptions,
  ): Promise<
    ErpOperationResult<{
      metadata: InovarFiscalMetadataResponse;
      statuses: InovarFiscalStatusesResponse;
    }>
  > {
    const start = Date.now();
    if (this.mode === 'mock') {
      return this.wrapResult(
        'consultar_metadados_erp',
        {
          metadata: {
            formasPagamento: [{ id: '19', nome: 'EM ABERTO' }],
            contas: [],
            colaboradores: [],
          },
          statuses: { ordemServico: [], pedidoVenda: [] },
        },
        start,
      );
    }
    const [metadata, statuses] = await Promise.all([
      this.httpClient.getMetadata(refresh, { signal: options?.signal }),
      this.httpClient.getStatuses(refresh, { signal: options?.signal }),
    ]);
    return this.wrapResult('consultar_metadados_erp', { metadata, statuses }, start);
  }

  public async criarOS(
    input: CreateServiceOrderInput,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    if (this.mode === 'mock') {
      throw new ErpValidationError('criar_os', 'Criação de OS disponível apenas no modo live com InovarFiscal.');
    }
    const job = await this.httpClient.enqueueCreateServiceOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: 'abertura de nova OS',
      onCompleted: (result) => {
        const orders = extractOrdersFromJobResult(result);
        if (orders.length > 0) {
          this.mockStore.ingestRawOrders(orders);
          const num = orders[0]?.numero;
          return num
            ? `Só para avisar: a nova OS ${num} foi aberta no Inovar Fiscal com sucesso.`
            : 'Só para avisar: a nova Ordem de Serviço foi aberta no Inovar Fiscal com sucesso.';
        }
        return 'Só para avisar: a nova Ordem de Serviço foi aberta no Inovar Fiscal com sucesso.';
      },
    });
    return this.wrapResult('criar_os', { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async consultarPedidoVenda(
    numero: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueGetSalesOrder(numero, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `consulta do pedido de venda ${numero}`,
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        const pedido = list[0];
        if (!pedido) {
          return `Concluí a busca, mas o pedido de venda ${numero} não foi encontrado no Inovar Fiscal.`;
        }
        return `Só para avisar: encontrei o pedido de venda ${pedido.numero} do cliente ${pedido.cliente || 'não informado'}, situação ${pedido.situacao || 'em aberto'}, total ${(pedido as any).total || (pedido as any).totalOS || 0} reais.`;
      },
    });
    return this.wrapResult('consultar_pedido_venda', { jobId: job.jobId, status: job.status }, start, 202, undefined, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async listarPedidosVenda(
    params: { numero?: string; clienteId?: string | number; start?: string; end?: string },
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueListSalesOrders(params, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: 'listagem de pedidos de venda',
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        return `Só para avisar: a busca de pedidos de venda terminou e encontrou ${list.length} pedidos no período.`;
      },
    });
    return this.wrapResult('listar_pedidos_venda', { jobId: job.jobId, status: job.status }, start, 202, undefined, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async criarPedidoVenda(
    input: CreateSalesOrderInput,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueCreateSalesOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: 'criação de pedido de venda',
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        const num = list[0]?.numero;
        return num
          ? `Só para avisar: o pedido de venda ${num} foi criado no Inovar Fiscal com sucesso.`
          : 'Só para avisar: o novo pedido de venda foi criado no Inovar Fiscal com sucesso.';
      },
    });
    return this.wrapResult('criar_pedido_venda', { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async editarPedidoVenda(
    input: EditSalesOrderInput,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueEditSalesOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `edição do pedido de venda ${input.numero}`,
      onCompleted: () => `Só para avisar: o pedido de venda ${input.numero} foi atualizado no Inovar Fiscal.`,
    });
    return this.wrapResult('editar_pedido_venda', { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async alterarStatusPedidoVenda(
    numero: string,
    statusId: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueUpdateSalesOrderStatus(numero, statusId);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `alteração de status do pedido ${numero}`,
      onCompleted: () => `Só para avisar: o status do pedido de venda ${numero} foi alterado para ${statusId}.`,
    });
    return this.wrapResult('alterar_status_pedido_venda', { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId,
    });
  }

  public async listarNfe(
    startDate: string,
    endDate: string,
    options?: RequestExecutionOptions,
  ): Promise<ErpOperationResult<{ jobId: string; status: string }>> {
    const start = Date.now();
    const job = await this.httpClient.enqueueListNfe(startDate, endDate, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: 'consulta de notas fiscais (NF-e)',
      onCompleted: (result) => {
        const arr = Array.isArray(result) ? result : Array.isArray((result as any)?.result) ? (result as any).result : [];
        return `Só para avisar: a consulta de notas fiscais entre ${startDate} e ${endDate} terminou com ${arr.length} notas encontradas.`;
      },
    });
    return this.wrapResult('listar_nfe', { jobId: job.jobId, status: job.status }, start, 202, undefined, {
      queued: true,
      jobId: job.jobId,
    });
  }
}

export const defaultErpClient = new ErpClient();
