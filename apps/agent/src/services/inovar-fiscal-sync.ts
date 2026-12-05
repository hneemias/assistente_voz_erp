import { env } from '../config/env.ts';
import { defaultMockStore } from '../integrations/erp/erp-mock-adapter.ts';
import {
  defaultInovarFiscalHttpClient,
  resolvePublicCallbackUrl,
  type InovarFiscalCallbackPayload,
} from '../integrations/erp/inovar-fiscal-http-client.ts';
import { resolveInovarFiscalApiKey } from '../integrations/erp/inovar-fiscal-mcp-client.ts';
import { logger } from '../utils/logger.ts';
import { queueIdleAnnouncement } from './idle-notifier.ts';
import { formatDateSaoPaulo } from '../utils/timezone.ts';

export interface InovarFiscalJobResponse {
  id: string;
  type: string;
  params: { start?: string; end?: string; numero?: string };
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  result?: unknown;
  error?: string;
  created_at: number;
  updated_at: number;
}

export class InovarFiscalSyncService {
  private baseUrl: string;
  private apiKey: string;
  private isSyncing = false;
  private currentJobId: string | null = null;
  private lastSyncTimestamp: number | null = null;
  private lastSyncCount = 0;
  private lastSyncError: string | null = null;
  private pollIntervalTimer: NodeJS.Timeout | null = null;
  private autoSyncTimer: NodeJS.Timeout | null = null;
  private currentJobContext: { targetNumeroOs?: string; silent: boolean; startTime: number } | null = null;

  constructor(baseUrl?: string, apiKey?: string) {
    this.baseUrl = (baseUrl ?? env.INOVAR_FISCAL_API_URL).replace(/\/+$/, '');
    this.apiKey = resolveInovarFiscalApiKey(apiKey);
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    const token = this.apiKey || resolveInovarFiscalApiKey();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  public getStatus() {
    return {
      isSyncing: this.isSyncing,
      currentJobId: this.currentJobId,
      lastSyncTimestamp: this.lastSyncTimestamp,
      lastSyncCount: this.lastSyncCount,
      lastSyncError: this.lastSyncError,
      cachedOrdersCount: defaultMockStore.getCount(),
      baseUrl: this.baseUrl,
      authenticated: Boolean(this.apiKey || resolveInovarFiscalApiKey()),
    };
  }

  private formatDateBrazilian(date: Date): string {
    return formatDateSaoPaulo(date);
  }

  /**
   * Inicia sincronização automática silenciosa na inicialização e em intervalos regulares (modo live).
   */
  public startAutoSync(): void {
    if (process.env.VITEST !== undefined || env.ERP_MODE !== 'live') {
      return;
    }
    if (!this.apiKey && !resolveInovarFiscalApiKey()) {
      logger.warn('[InovarFiscalSync] Auto-sync não iniciado: INOVAR_FISCAL_API_KEY/ERP_API_TOKEN ausente.');
      return;
    }

    const syncDays = env.INOVAR_FISCAL_SYNC_DAYS || 7;
    const intervalMinutes = env.INOVAR_FISCAL_SYNC_INTERVAL_MINUTES ?? 15;

    const runSilentSync = async () => {
      try {
        const today = new Date();
        const start = new Date(today.getTime() - syncDays * 24 * 60 * 60 * 1000);
        await this.triggerSync({
          startDate: this.formatDateBrazilian(start),
          endDate: this.formatDateBrazilian(today),
          silent: true,
        });
      } catch (err) {
        logger.warn({ err }, '[InovarFiscalSync] Falha na sincronização automática em background');
      }
    };

    // Primeira sincronização logo após subir o servidor
    setTimeout(() => {
      void runSilentSync();
    }, 2000).unref();

    if (intervalMinutes > 0) {
      if (this.autoSyncTimer) {
        clearInterval(this.autoSyncTimer);
      }
      this.autoSyncTimer = setInterval(() => {
        void runSilentSync();
      }, intervalMinutes * 60 * 1000);
      this.autoSyncTimer.unref();
      logger.info(
        { syncDays, intervalMinutes, baseUrl: this.baseUrl },
        '[InovarFiscalSync] Auto-sync periódico ativado para manter o cache local atualizado.',
      );
    }
  }

  public stopAutoSync(): void {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }
  }

  public async triggerSync(options?: {
    startDate?: string;
    endDate?: string;
    numeroOs?: string;
    silent?: boolean;
  }): Promise<{ jobId: string; status: string; message: string }> {
    if (this.isSyncing && this.currentJobId) {
      return {
        jobId: this.currentJobId,
        status: 'PROCESSING',
        message: 'Já existe uma sincronização com o ERP em andamento.',
      };
    }

    const cleanNumero = options?.numeroOs ? String(options.numeroOs).trim().replace(/^#/, '') : undefined;
    let url: string;

    const callbackUrl = resolvePublicCallbackUrl();
    const cbParam = callbackUrl ? `callbackUrl=${encodeURIComponent(callbackUrl)}` : '';

    if (cleanNumero) {
      url = `${this.baseUrl}/api/service-orders/${encodeURIComponent(cleanNumero)}${cbParam ? `?${cbParam}` : ''}`;
      logger.info({ numeroOs: cleanNumero, baseUrl: this.baseUrl, hasCallback: Boolean(callbackUrl) }, '[InovarFiscalSync] Disparando busca pontual da OS no ERP...');
    } else {
      const today = new Date();
      const defaultStart = new Date(today.getTime() - (env.INOVAR_FISCAL_SYNC_DAYS || 7) * 24 * 60 * 60 * 1000);
      const start = options?.startDate ?? this.formatDateBrazilian(defaultStart);
      const end = options?.endDate ?? this.formatDateBrazilian(today);
      url = `${this.baseUrl}/api/service-orders?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${cbParam ? `&${cbParam}` : ''}`;
      logger.info({ start, end, baseUrl: this.baseUrl, hasCallback: Boolean(callbackUrl) }, '[InovarFiscalSync] Disparando extração de OSs por período...');
    }

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.buildHeaders(),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Falha ao enfileirar extração no ERP: HTTP ${res.status}${errBody ? ` - ${errBody.slice(0, 160)}` : ''}`);
      }

      const data = (await res.json()) as { jobId: string; status: string; message?: string };
      this.isSyncing = true;
      this.currentJobId = data.jobId;
      this.lastSyncError = null;
      this.currentJobContext = {
        targetNumeroOs: cleanNumero,
        silent: Boolean(options?.silent),
        startTime: Date.now(),
      };

      logger.info({ jobId: data.jobId, numeroOs: cleanNumero, mode: callbackUrl ? 'callback' : 'polling' }, '[InovarFiscalSync] Job enfileirado com sucesso.');

      if (callbackUrl) {
        defaultInovarFiscalHttpClient.trackJobInBackground({
          jobId: data.jobId,
          label: cleanNumero ? `busca da OS ${cleanNumero}` : 'sincronização com o ERP',
          onCompleted: (result) => {
            this.handleCallback({ jobId: data.jobId, status: 'COMPLETED', result });
          },
          onFailed: (error) => {
            this.handleCallback({ jobId: data.jobId, status: 'FAILED', error });
          },
        });
      } else {
        this.startPolling(data.jobId, cleanNumero, Boolean(options?.silent));
      }

      return {
        jobId: data.jobId,
        status: data.status,
        message: cleanNumero
          ? `Busca da OS ${cleanNumero} iniciada em segundo plano.`
          : 'Sincronização iniciada em segundo plano.',
      };
    } catch (err) {
      this.isSyncing = false;
      this.currentJobId = null;
      this.lastSyncError = err instanceof Error ? err.message : String(err);
      logger.error({ err }, '[InovarFiscalSync] Erro ao disparar sincronização com ERP');
      throw err;
    }
  }

  public handleCallback(payload: InovarFiscalCallbackPayload): boolean {
    if (!this.currentJobId || payload.jobId !== this.currentJobId) {
      return false;
    }
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }

    const ctx = this.currentJobContext ?? { silent: false, startTime: Date.now() };
    this.isSyncing = false;
    this.currentJobId = null;
    this.currentJobContext = null;

    if (payload.status === 'COMPLETED') {
      this.lastSyncTimestamp = Date.now();
      this.lastSyncError = null;
      const orders = this.normalizeJobOrders(payload.result);
      const count = defaultMockStore.ingestRawOrders(orders);
      this.lastSyncCount = count;

      logger.info(
        { jobId: payload.jobId, targetNumeroOs: ctx.targetNumeroOs, totalOrdens: count, durationMs: Date.now() - ctx.startTime },
        '[InovarFiscalSync] Callback recebido: sincronização concluída!',
      );
      if (!ctx.silent) {
        if (ctx.targetNumeroOs) {
          queueIdleAnnouncement(
            count > 0
              ? `Só para te avisar: a busca da OS ${ctx.targetNumeroOs} no Inovar Fiscal foi concluída! Já atualizei os dados dela aqui na bancada.`
              : `Só para te avisar: a busca da OS ${ctx.targetNumeroOs} no Inovar Fiscal foi concluída, mas essa ordem não foi encontrada no sistema.`,
          );
        } else {
          queueIdleAnnouncement(
            `Só para te avisar: a atualização dos dados com o ERP foi concluída com sucesso. Agora temos ${count} ordens sincronizadas.`,
          );
        }
      }
    } else if (payload.status === 'FAILED') {
      this.lastSyncError = payload.error || 'Job falhou no InovarFiscal';
      logger.error({ jobId: payload.jobId, error: payload.error }, '[InovarFiscalSync] Callback recebido: job falhou');
      if (!ctx.silent) {
        queueIdleAnnouncement(
          'Houve uma instabilidade temporária ao sincronizar com o Inovar Fiscal, mas continuamos operando com os dados locais normalmente.',
        );
      }
    }
    return true;
  }

  private normalizeJobOrders(result: unknown): any[] {
    if (!result) return [];
    if (Array.isArray(result)) return result;
    if (typeof result === 'object') {
      const obj = result as Record<string, unknown>;
      if (Array.isArray(obj.result)) return obj.result;
      if (Array.isArray(obj.orders)) return obj.orders;
      if ('numero' in obj) return [obj];
    }
    return [];
  }

  private startPolling(jobId: string, targetNumeroOs?: string, silent = false): void {
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }

    const startTime = Date.now();
    const MAX_WAIT_MS = 120000; // 120 segundos timeout máx de extração

    this.pollIntervalTimer = setInterval(async () => {
      try {
        const jobUrl = `${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}`;
        const res = await fetch(jobUrl, {
          method: 'GET',
          headers: this.buildHeaders(),
        });

        if (!res.ok) {
          logger.warn({ status: res.status, jobId }, '[InovarFiscalSync] Falha temporária ao consultar status do job');
          return;
        }

        const job = (await res.json()) as InovarFiscalJobResponse;

        if (job.status === 'COMPLETED') {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncTimestamp = Date.now();
          this.lastSyncError = null;

          const orders = this.normalizeJobOrders(job.result);
          const count = defaultMockStore.ingestRawOrders(orders);
          this.lastSyncCount = count;

          logger.info(
            { jobId, targetNumeroOs, totalOrdens: count, durationMs: Date.now() - startTime },
            '[InovarFiscalSync] Sincronização concluída com sucesso! Base de dados local atualizada.',
          );

          if (!silent) {
            if (targetNumeroOs) {
              if (count > 0) {
                queueIdleAnnouncement(
                  `Só para te avisar: a busca da OS ${targetNumeroOs} no Inovar Fiscal foi concluída! Já atualizei os dados dela aqui na bancada.`,
                );
              } else {
                queueIdleAnnouncement(
                  `Só para te avisar: a busca da OS ${targetNumeroOs} no Inovar Fiscal foi concluída, mas essa ordem não foi encontrada no sistema.`,
                );
              }
            } else {
              queueIdleAnnouncement(
                `Só para te avisar: a atualização dos dados com o ERP foi concluída com sucesso. Agora temos ${count} ordens sincronizadas.`,
              );
            }
          }
        } else if (job.status === 'FAILED') {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncError = job.error || 'Job falhou no InovarFiscal';

          logger.error({ jobId, error: job.error }, '[InovarFiscalSync] O job de extração no ERP falhou');
          if (!silent) {
            queueIdleAnnouncement(
              'Houve uma instabilidade temporária ao sincronizar com o Inovar Fiscal, mas continuamos operando com os dados locais normalmente.',
            );
          }
        } else if (Date.now() - startTime > MAX_WAIT_MS) {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncError = 'Timeout de polling atingido (120s)';
          logger.warn({ jobId }, '[InovarFiscalSync] Timeout de polling atingido (120s)');
        }
      } catch (pollErr) {
        logger.warn({ pollErr }, '[InovarFiscalSync] Erro no polling de job do ERP');
      }
    }, 2500);
    this.pollIntervalTimer.unref();
  }
}

export const inovarFiscalSyncService = new InovarFiscalSyncService();
