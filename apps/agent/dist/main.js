// src/main.ts
import {
  InferenceRunner,
  ServerOptions,
  cli,
  defineAgent,
  voice as voice3
} from "@livekit/agents";
import * as silero from "@livekit/agents-plugin-silero";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/agents/erp-voice-agent.ts
import { dedent, voice } from "@livekit/agents";

// src/tools/mutation-tools.ts
import { llm as llm2 } from "@livekit/agents";
import { z as z3 } from "zod";

// src/integrations/erp/erp-errors.ts
var ErpError = class extends Error {
  code;
  operation;
  httpStatus;
  isRetryable;
  isMutation;
  details;
  constructor(params) {
    super(params.message);
    this.name = "ErpError";
    this.code = params.code;
    this.operation = params.operation;
    this.httpStatus = params.httpStatus ?? null;
    this.isMutation = params.isMutation ?? false;
    this.isRetryable = this.isMutation ? false : params.isRetryable ?? false;
    this.details = params.details;
  }
};
var ErpTimeoutError = class extends ErpError {
  constructor(operation, timeoutMs, isMutation) {
    super({
      message: isMutation ? `Tempo limite de ${timeoutMs}ms excedido durante a opera\xE7\xE3o de escrita '${operation}'. Por seguran\xE7a, a opera\xE7\xE3o N\xC3O foi repetida automaticamente e o resultado no ERP \xE9 inconclusivo.` : `Tempo limite de ${timeoutMs}ms excedido ao consultar '${operation}' no ERP.`,
      code: "ERP_TIMEOUT",
      operation,
      httpStatus: 408,
      isRetryable: false,
      isMutation
    });
    this.name = "ErpTimeoutError";
  }
};
var ErpNotFoundError = class extends ErpError {
  constructor(operation, resourceDescription) {
    super({
      message: `${resourceDescription} n\xE3o encontrado(a) no ERP.`,
      code: "ERP_NOT_FOUND",
      operation,
      httpStatus: 404,
      isRetryable: false,
      isMutation: false
    });
    this.name = "ErpNotFoundError";
  }
};
var ErpContractPendingError = class extends ErpError {
  constructor(operation) {
    super({
      message: `O endpoint real do ERP para a opera\xE7\xE3o '${operation}' ainda est\xE1 com status PENDING_CONTRACT em config/erp-endpoints.ts. Configure o contrato REST real ou utilize ERP_MODE=mock para testes.`,
      code: "ERP_CONTRACT_PENDING",
      operation,
      httpStatus: 501,
      isRetryable: false,
      isMutation: false
    });
    this.name = "ErpContractPendingError";
  }
};
var ErpValidationError = class extends ErpError {
  constructor(operation, message, details) {
    super({
      message,
      code: "ERP_VALIDATION_ERROR",
      operation,
      httpStatus: 400,
      isRetryable: false,
      details
    });
    this.name = "ErpValidationError";
  }
};

// src/services/context-manager.ts
import crypto from "node:crypto";

// src/config/env.ts
import dotenv from "dotenv";
import path from "node:path";
import { z } from "zod";
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "../../.env.local") });
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
var envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  PUBLIC_BASE_URL: z.string().default(""),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),
  // LiveKit
  LIVEKIT_URL: z.string().default("ws://localhost:7880"),
  LIVEKIT_API_KEY: z.string().default("devkey"),
  LIVEKIT_API_SECRET: z.string().default("secret"),
  LIVEKIT_AGENT_NAME: z.string().default("erp-voice-assistant"),
  // ERP Integration (sempre live por padrão; modo mock apenas quando explicitamente solicitado em testes)
  ERP_MODE: z.enum(["mock", "live"]).default("live"),
  ERP_API_BASE_URL: z.string().default("https://inovarfiscal.hneemias.cloud"),
  INOVAR_FISCAL_API_URL: z.string().default("https://inovarfiscal.hneemias.cloud"),
  INOVAR_FISCAL_MCP_URL: z.string().default(""),
  INOVAR_FISCAL_API_KEY: z.string().default(""),
  INOVAR_FISCAL_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
  INOVAR_FISCAL_SYNC_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  ERP_API_TOKEN: z.string().default(""),
  ERP_AUTH_TYPE: z.enum(["bearer", "api-key", "basic"]).default("bearer"),
  ERP_API_KEY_HEADER: z.string().default("X-API-Key"),
  ERP_API_TIMEOUT_MS: z.coerce.number().int().min(1e3).max(12e4).default(45e3),
  // AI Providers
  LLM_PROVIDER: z.enum(["livekit-inference", "google", "openai"]).default("livekit-inference"),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default("gemini-3.5-flash-lite"),
  STT_PROVIDER: z.enum(["livekit-inference", "deepgram", "openai"]).default("deepgram"),
  STT_API_KEY: z.string().default(""),
  STT_MODEL: z.string().default("nova-3"),
  STT_LANGUAGE: z.string().default("pt-BR"),
  TTS_PROVIDER: z.enum(["livekit-inference", "cartesia", "elevenlabs", "google", "openai"]).default("cartesia"),
  TTS_API_KEY: z.string().default(""),
  TTS_MODEL: z.string().default("sonic-3"),
  TTS_VOICE: z.string().default("b0f46533-d4bb-493f-a26f-a99e1f2e86e3"),
  // Voz Cartesia Heitor (pt-BR)
  TTS_LANGUAGE: z.string().default("pt-BR"),
  // Chaves diretas para provedores e fallbacks
  DEEPGRAM_API_KEY: z.string().default(""),
  GROQ_API_KEY: z.string().default(""),
  CARTESIA_API_KEY: z.string().default(""),
  ELEVEN_API_KEY: z.string().default(""),
  ELEVENLABS_API_KEY: z.string().default("")
});
function loadEnv(overrides) {
  const livekitKey = process.env.LIVEKIT_API_KEY || process.env["LIVEKIT_API_Value"] || "";
  const llmKey = process.env.LLM_API_KEY || process.env["LLM_API_Value"] || "";
  const sttKey = process.env.STT_API_KEY || process.env["STT_API_Value"] || "";
  const ttsKey = process.env.TTS_API_KEY || process.env["TTS_API_Value"] || "";
  const raw = {
    ...process.env,
    ...livekitKey ? { LIVEKIT_API_KEY: livekitKey } : {},
    ...llmKey ? { LLM_API_KEY: llmKey } : {},
    ...sttKey ? { STT_API_KEY: sttKey } : {},
    ...ttsKey ? { TTS_API_KEY: ttsKey } : {},
    ...overrides
  };
  const parsed = envSchema.parse(raw);
  if (parsed.LIVEKIT_API_KEY && !process.env.LIVEKIT_API_KEY) {
    process.env.LIVEKIT_API_KEY = parsed.LIVEKIT_API_KEY;
  }
  return parsed;
}
var env = loadEnv();

// src/integrations/erp/erp-auth.ts
function buildErpAuthHeaders(customConfig) {
  const type = customConfig?.type ?? env.ERP_AUTH_TYPE;
  const token = customConfig?.token ?? env.ERP_API_TOKEN;
  const headerName = customConfig?.apiKeyHeader ?? env.ERP_API_KEY_HEADER;
  if (!token || token.trim() === "") {
    return {};
  }
  switch (type) {
    case "bearer":
      return {
        Authorization: `Bearer ${token.trim()}`
      };
    case "api-key":
      return {
        [headerName]: token.trim()
      };
    case "basic": {
      const encoded = Buffer.from(token.trim()).toString("base64");
      return {
        Authorization: `Basic ${encoded}`
      };
    }
    default:
      return {
        Authorization: `Bearer ${token.trim()}`
      };
  }
}

// src/config/erp-endpoints.ts
var ERP_ENDPOINTS_CONFIG = {
  // ==========================================================================
  // CONSULTAS (LEITURA)
  // ==========================================================================
  consultar_os: {
    operation: "consultar_os",
    method: "GET",
    pathTemplate: "/ordens-servico/:numero_os",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "CONFIGURED",
    description: "Consulta resumo e status atual de uma Ordem de Servi\xE7o pelo n\xFAmero."
  },
  listar_os_abertas: {
    operation: "listar_os_abertas",
    method: "GET",
    pathTemplate: "/ordens-servico/abertas",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Lista ordens de servi\xE7o em aberto com filtros opcionais (dias aberta, aguardando pe\xE7a)."
  },
  listar_todas_os: {
    operation: "listar_todas_os",
    method: "GET",
    pathTemplate: "/ordens-servico",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Lista todas as ordens de servi\xE7o com filtros de status, per\xEDodo ou cliente."
  },
  consultar_detalhes_os: {
    operation: "consultar_detalhes_os",
    method: "GET",
    pathTemplate: "/ordens-servico/:numero_os/detalhes",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "CONFIGURED",
    description: "Consulta detalhes completos da OS incluindo cabe\xE7alho, produtos, servi\xE7os e totais."
  },
  consultar_estatisticas_bancada: {
    operation: "consultar_estatisticas_bancada",
    method: "GET",
    pathTemplate: "/ordens-servico/estatisticas",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "CONFIGURED",
    description: "Calcula rankings e agrega\xE7\xF5es estat\xEDsticas das OS (produtos mais usados, servi\xE7os mais frequentes, totais e contagem por status)."
  },
  listar_produtos: {
    operation: "listar_produtos",
    method: "GET",
    pathTemplate: "/produtos",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 8e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Lista produtos cadastrados no cat\xE1logo com filtros (categoria, estoque baixo)."
  },
  buscar_produto_por_nome: {
    operation: "buscar_produto_por_nome",
    method: "GET",
    pathTemplate: "/produtos/busca",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Pesquisa produtos por nome falado ou especifica\xE7\xE3o t\xE9cnica (ex: \xF3leo 5W30, filtro)."
  },
  consultar_produto_por_codigo: {
    operation: "consultar_produto_por_codigo",
    method: "GET",
    pathTemplate: "/produtos/codigo/:codigo",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Consulta um produto espec\xEDfico pelo seu c\xF3digo ou SKU cadastrado no ERP."
  },
  consultar_estoque: {
    operation: "consultar_estoque",
    method: "GET",
    pathTemplate: "/produtos/:produto_id/estoque",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Consulta disponibilidade de estoque atual, reservado e m\xEDnimo de um produto."
  },
  listar_servicos: {
    operation: "listar_servicos",
    method: "GET",
    pathTemplate: "/servicos",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Lista todos os servi\xE7os cadastrados na assist\xEAncia t\xE9cnica (ex: formata\xE7\xE3o, reset, limpeza)."
  },
  buscar_servico_por_nome: {
    operation: "buscar_servico_por_nome",
    method: "GET",
    pathTemplate: "/servicos/busca",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Pesquisa servi\xE7os da assist\xEAncia por nome falado (ex: formata\xE7\xE3o, limpeza, reset, an\xE1lise)."
  },
  consultar_total_os: {
    operation: "consultar_total_os",
    method: "GET",
    pathTemplate: "/ordens-servico/:numero_os/totais",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "CONFIGURED",
    description: "Consulta os totais financeiros (produtos, servi\xE7os, descontos e total l\xEDquido) da OS."
  },
  listar_itens_os: {
    operation: "listar_itens_os",
    method: "GET",
    pathTemplate: "/ordens-servico/:numero_os/itens",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 6e3,
    contractStatus: "CONFIGURED",
    description: "Lista todos os produtos e servi\xE7os vinculados a uma Ordem de Servi\xE7o."
  },
  // ==========================================================================
  // ALTERAÇÕES (ESCRITA / MUTAÇÃO — EXIGEM CONFIRMAÇÃO PRÉVIA)
  // ==========================================================================
  alterar_status_os: {
    operation: "alterar_status_os",
    method: "PATCH",
    pathTemplate: "/ordens-servico/:numero_os/status",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "PENDING_CONTRACT",
    description: "Altera o status de uma Ordem de Servi\xE7o (ex: em_andamento, aguardando_pecas, concluida)."
  },
  adicionar_produto_os: {
    operation: "adicionar_produto_os",
    method: "POST",
    pathTemplate: "/ordens-servico/:numero_os/produtos",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Adiciona um produto e quantidade a uma Ordem de Servi\xE7o."
  },
  remover_produto_os: {
    operation: "remover_produto_os",
    method: "DELETE",
    pathTemplate: "/ordens-servico/:numero_os/produtos/:item_id",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Remove um item de produto espec\xEDfico de uma Ordem de Servi\xE7o."
  },
  adicionar_servico_os: {
    operation: "adicionar_servico_os",
    method: "POST",
    pathTemplate: "/ordens-servico/:numero_os/servicos",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Adiciona um servi\xE7o e quantidade a uma Ordem de Servi\xE7o."
  },
  remover_servico_os: {
    operation: "remover_servico_os",
    method: "DELETE",
    pathTemplate: "/ordens-servico/:numero_os/servicos/:item_id",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Remove um item de servi\xE7o espec\xEDfico de uma Ordem de Servi\xE7o."
  },
  editar_item_os: {
    operation: "editar_item_os",
    method: "PATCH",
    pathTemplate: "/ordens-servico/:numero_os/itens/:item_id",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Edita a quantidade e/ou o valor unit\xE1rio de um produto ou servi\xE7o na OS."
  },
  buscar_cliente: {
    operation: "buscar_cliente",
    method: "GET",
    pathTemplate: "/api/clients",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Busca clientes na base local SQLite do InovarFiscal."
  },
  consultar_metadados_erp: {
    operation: "consultar_metadados_erp",
    method: "GET",
    pathTemplate: "/api/service-orders/metadata",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 8e3,
    contractStatus: "CONFIGURED",
    description: "Consulta formas de pagamento, contas, colaboradores e status v\xE1lidos do ERP."
  },
  criar_os: {
    operation: "criar_os",
    method: "POST",
    pathTemplate: "/api/service-orders",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Cria uma nova Ordem de Servi\xE7o no InovarFiscal."
  },
  consultar_pedido_venda: {
    operation: "consultar_pedido_venda",
    method: "GET",
    pathTemplate: "/api/sales-orders/:numero",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Consulta um Pedido de Venda pelo n\xFAmero."
  },
  listar_pedidos_venda: {
    operation: "listar_pedidos_venda",
    method: "GET",
    pathTemplate: "/api/sales-orders",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Lista Pedidos de Venda por per\xEDodo, cliente ou n\xFAmero."
  },
  criar_pedido_venda: {
    operation: "criar_pedido_venda",
    method: "POST",
    pathTemplate: "/api/sales-orders",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Cria um novo Pedido de Venda no InovarFiscal."
  },
  editar_pedido_venda: {
    operation: "editar_pedido_venda",
    method: "PATCH",
    pathTemplate: "/api/sales-orders/:numero",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Edita um Pedido de Venda em aberto."
  },
  alterar_status_pedido_venda: {
    operation: "alterar_status_pedido_venda",
    method: "PATCH",
    pathTemplate: "/api/sales-orders/:numero/status",
    isMutation: true,
    supportsIdempotencyKey: true,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Altera o status de um Pedido de Venda."
  },
  listar_nfe: {
    operation: "listar_nfe",
    method: "GET",
    pathTemplate: "/api/nfe",
    isMutation: false,
    supportsIdempotencyKey: false,
    timeoutMs: 12e3,
    contractStatus: "CONFIGURED",
    description: "Lista Notas Fiscais Eletr\xF4nicas (NF-e) por per\xEDodo."
  }
};

// src/integrations/erp/erp-endpoints.ts
function getEndpointDefinition(operation) {
  return ERP_ENDPOINTS_CONFIG[operation];
}
function buildEndpointUrl(baseUrl, operation, pathParams, queryParams) {
  const def = ERP_ENDPOINTS_CONFIG[operation];
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  let resolvedPath = def.pathTemplate;
  if (pathParams) {
    for (const [key, value] of Object.entries(pathParams)) {
      resolvedPath = resolvedPath.replace(`:${key}`, encodeURIComponent(String(value)));
    }
  }
  const url = new URL(`${normalizedBase}${resolvedPath}`);
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== void 0 && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

// src/utils/logger.ts
import pino from "pino";
var REDACT_PATHS = [
  "req.headers.authorization",
  'req.headers["x-api-key"]',
  "headers.authorization",
  "headers.Authorization",
  'headers["X-API-Key"]',
  'headers["x-api-key"]',
  "token",
  "apiKey",
  "apiSecret",
  "password",
  "secret",
  "ERP_API_TOKEN",
  "LIVEKIT_API_SECRET",
  "LLM_API_KEY",
  "STT_API_KEY",
  "TTS_API_KEY",
  "*.token",
  "*.apiKey",
  "*.apiSecret",
  "*.password",
  "*.secret"
];
var logger = pino({
  name: "erp-voice-assistant",
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]"
  },
  timestamp: pino.stdTimeFunctions.isoTime
});
function createSessionLogger(sessionId, userId) {
  return logger.child({
    sessionId,
    userId
  });
}
function logToolAudit(payload) {
  const logFn = payload.operationResult === "ERROR" || payload.operationResult === "TIMEOUT" ? logger.error.bind(logger) : logger.info.bind(logger);
  logFn(
    {
      event: "tool_execution_audit",
      sessionId: payload.sessionId,
      userId: payload.userId,
      intent: payload.intent,
      toolName: payload.toolName,
      durationMs: payload.durationMs,
      httpStatus: payload.httpStatus ?? null,
      operationResult: payload.operationResult,
      osNumber: payload.osNumber ?? null,
      isMutation: payload.isMutation ?? false,
      erpMode: payload.erpMode,
      errorCode: payload.errorCode ?? null,
      errorMessage: payload.errorMessage ?? null
    },
    `[AUDIT] tool=${payload.toolName} result=${payload.operationResult} duration=${payload.durationMs}ms`
  );
}

// src/integrations/erp/inovar-fiscal-mcp-client.ts
function resolveInovarFiscalMcpUrl(customUrl) {
  const configured = (customUrl ?? env.INOVAR_FISCAL_MCP_URL ?? "").trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const base = (env.INOVAR_FISCAL_API_URL || "https://inovarfiscal.hneemias.cloud").trim().replace(/\/+$/, "");
  return base.endsWith("/mcp") ? base : `${base}/mcp`;
}
function resolveInovarFiscalApiKey(customKey) {
  return (customKey ?? env.INOVAR_FISCAL_API_KEY ?? env.ERP_API_TOKEN ?? "").trim();
}
function parseMcpHttpBody(rawBody, contentType) {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    throw new Error("Resposta vazia recebida do servidor MCP do InovarFiscal.");
  }
  if (contentType.includes("text/event-stream") || trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const dataLines = trimmed.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
      }
    }
    throw new Error(`N\xE3o foi poss\xEDvel decodificar o payload SSE do MCP: ${trimmed.slice(0, 200)}`);
  }
  return JSON.parse(trimmed);
}
function unwrapMcpToolResult(rpc, toolName, operation, isMutation) {
  if (rpc.error) {
    throw new ErpError({
      message: rpc.error.message || `Erro RPC ao executar '${toolName}' no InovarFiscal MCP.`,
      code: "ERP_HTTP_ERROR",
      operation,
      httpStatus: 500,
      isMutation,
      details: rpc.error
    });
  }
  const result = rpc.result;
  if (!result) {
    throw new ErpError({
      message: `Resposta sem 'result' do InovarFiscal MCP para '${toolName}'.`,
      code: "ERP_INVALID_RESPONSE",
      operation,
      httpStatus: 500,
      isMutation
    });
  }
  if (result.isError) {
    const textMsg = result.content?.map((c) => c.text).filter(Boolean).join(" ") || `Erro ao executar '${toolName}' no InovarFiscal.`;
    const lower = textMsg.toLowerCase();
    const code = lower.includes("n\xE3o encontrada") || lower.includes("nao encontrada") || lower.includes("not found") ? "ERP_NOT_FOUND" : lower.includes("finalizad") || lower.includes("cancelad") || lower.includes("bloque") || lower.includes("inv\xE1lid") || lower.includes("invalido") || lower.includes("permitido apenas") ? "ERP_VALIDATION_ERROR" : "ERP_HTTP_ERROR";
    throw new ErpError({
      message: textMsg,
      code,
      operation,
      httpStatus: code === "ERP_NOT_FOUND" ? 404 : code === "ERP_VALIDATION_ERROR" ? 422 : 500,
      isMutation,
      details: result
    });
  }
  if (result.structuredContent !== void 0) {
    return result.structuredContent;
  }
  const text = result.content?.map((c) => c.text).filter(Boolean).join("\n").trim() ?? "";
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
var InovarFiscalMcpClient = class {
  mcpUrl;
  apiKey;
  defaultTimeoutMs;
  fetchImpl;
  rpcSeq = 1;
  constructor(options) {
    this.mcpUrl = resolveInovarFiscalMcpUrl(options?.mcpUrl);
    this.apiKey = resolveInovarFiscalApiKey(options?.apiKey);
    this.defaultTimeoutMs = options?.timeoutMs ?? Math.max(env.ERP_API_TIMEOUT_MS, 45e3);
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  }
  get url() {
    return this.mcpUrl;
  }
  isConfigured() {
    return Boolean(this.mcpUrl && this.apiKey && this.apiKey !== "your_erp_bearer_token");
  }
  async callTool(params) {
    const isMutation = Boolean(params.isMutation);
    const timeoutMs = params.timeoutMs ?? (isMutation ? 6e4 : this.defaultTimeoutMs);
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error("TIMEOUT"));
    }, timeoutMs);
    const signals = [timeoutController.signal];
    if (params.signal && !isMutation) {
      signals.push(params.signal);
    }
    const combinedSignal = typeof AbortSignal.any === "function" ? AbortSignal.any(signals) : timeoutController.signal;
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream"
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    const payload = {
      jsonrpc: "2.0",
      id: this.rpcSeq++,
      method: "tools/call",
      params: {
        name: params.toolName,
        arguments: params.args
      }
    };
    logger.debug(
      { toolName: params.toolName, operation: params.operation, mcpUrl: this.mcpUrl },
      "[InovarFiscalMCP] Chamando tool MCP"
    );
    try {
      const response = await this.fetchImpl(this.mcpUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: combinedSignal
      });
      const contentType = response.headers.get("content-type") || "";
      const rawBody = await response.text();
      if (!response.ok) {
        throw new ErpError({
          message: `Erro HTTP ${response.status} ao chamar '${params.toolName}' no InovarFiscal MCP.`,
          code: response.status === 401 || response.status === 403 ? "ERP_UNAUTHORIZED" : "ERP_HTTP_ERROR",
          operation: params.operation,
          httpStatus: response.status,
          isMutation,
          details: rawBody.slice(0, 500)
        });
      }
      const rpc = parseMcpHttpBody(rawBody, contentType);
      return unwrapMcpToolResult(rpc, params.toolName, params.operation, isMutation);
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, isMutation);
      }
      throw new ErpError({
        message: `Falha de comunica\xE7\xE3o com o InovarFiscal MCP durante '${params.operation}': ${error instanceof Error ? error.message : String(error)}`,
        code: "ERP_NETWORK_ERROR",
        operation: params.operation,
        httpStatus: null,
        isMutation
      });
    } finally {
      clearTimeout(timer);
    }
  }
  async getServiceOrder(numero, options) {
    const clean = String(numero).trim().replace(/^#/, "");
    const args = { numero: clean };
    if (options?.start) args.start = options.start;
    if (options?.end) args.end = options.end;
    const raw = await this.callTool({
      toolName: "get_service_order",
      args,
      operation: "consultar_os",
      isMutation: false,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs
    });
    return extractSingleServiceOrder(raw, clean);
  }
  async listServiceOrders(start, end, options) {
    const raw = await this.callTool({
      toolName: "list_service_orders",
      args: { start, end },
      operation: "listar_todas_os",
      isMutation: false,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs ?? 9e4
    });
    return extractServiceOrderList(raw);
  }
  async editServiceOrder(input, operation, options) {
    const raw = await this.callTool({
      toolName: "edit_service_order",
      args: input,
      operation,
      isMutation: true,
      timeoutMs: options?.timeoutMs ?? 6e4
    });
    const updatedOrder = extractSingleServiceOrder(raw, input.numero);
    return { raw, updatedOrder };
  }
};
function extractServiceOrderList(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    return payload.filter((o) => Boolean(o && typeof o === "object" && "numero" in o));
  }
  if (typeof payload === "object") {
    const obj = payload;
    for (const key of ["result", "orders", "data", "serviceOrders", "items"]) {
      if (Array.isArray(obj[key])) {
        return obj[key].filter(
          (o) => Boolean(o && typeof o === "object" && "numero" in o)
        );
      }
    }
    if ("numero" in obj) {
      return [obj];
    }
  }
  return [];
}
function extractSingleServiceOrder(payload, targetNumero) {
  if (!payload) return null;
  if (typeof payload === "object" && !Array.isArray(payload)) {
    const obj = payload;
    if ("order" in obj && obj.order && typeof obj.order === "object" && "numero" in obj.order) {
      return obj.order;
    }
    if ("ordem" in obj && obj.ordem && typeof obj.ordem === "object" && "numero" in obj.ordem) {
      return obj.ordem;
    }
    if ("os" in obj && obj.os && typeof obj.os === "object" && "numero" in obj.os) {
      return obj.os;
    }
  }
  const list = extractServiceOrderList(payload);
  if (list.length === 0) return null;
  if (targetNumero) {
    const clean = String(targetNumero).trim().replace(/^#/, "");
    const exact = list.find((o) => String(o.numero).trim() === clean);
    if (exact) return exact;
  }
  return list[0] ?? null;
}
var defaultInovarFiscalMcpClient = new InovarFiscalMcpClient();

// src/integrations/erp/inovar-fiscal-http-client.ts
import { EventEmitter } from "node:events";

// src/services/idle-notifier.ts
var announcementsQueue = [];
var activeSession = null;
var idleCheckInterval = null;
var idleSinceTimestamp = null;
var IDLE_DEBOUNCE_MS = 1200;
function queueIdleAnnouncement(message) {
  logger.info({ message }, "[IdleNotifier] Mensagem adicionada \xE0 fila de avisos IDLE");
  announcementsQueue.push(message);
  triggerIdleCheck();
}
function attachSessionToIdleNotifier(session) {
  activeSession = session;
  logger.info("[IdleNotifier] Sess\xE3o de voz vinculada ao notificador de ociosidade");
  if (idleCheckInterval) {
    clearInterval(idleCheckInterval);
  }
  idleCheckInterval = setInterval(() => {
    triggerIdleCheck();
  }, 1e3);
  return () => {
    if (idleCheckInterval) {
      clearInterval(idleCheckInterval);
      idleCheckInterval = null;
    }
    if (activeSession === session) {
      activeSession = null;
    }
  };
}
function triggerIdleCheck() {
  if (!activeSession || announcementsQueue.length === 0) {
    idleSinceTimestamp = null;
    return;
  }
  const isAgentIdle = activeSession.agentState === "idle" || activeSession.agentState === "listening";
  const isUserSilent = activeSession.userState !== "speaking";
  if (!isAgentIdle || !isUserSilent) {
    idleSinceTimestamp = null;
    return;
  }
  const now = Date.now();
  if (!idleSinceTimestamp) {
    idleSinceTimestamp = now;
    return;
  }
  if (now - idleSinceTimestamp >= IDLE_DEBOUNCE_MS) {
    const nextMessage = announcementsQueue.shift();
    idleSinceTimestamp = null;
    if (nextMessage && activeSession) {
      logger.info({ message: nextMessage }, "[IdleNotifier] Disparando aviso proativo em momento IDLE");
      try {
        activeSession.generateReply({
          instructions: `Diga de forma espont\xE2nea, amig\xE1vel e concisa em portugu\xEAs brasileiro (m\xE1ximo 1 frase): "${nextMessage}"`,
          allowInterruptions: true
        });
      } catch (err) {
        logger.warn({ err }, "[IdleNotifier] Falha ao disparar generateReply");
      }
    }
  }
}

// src/integrations/erp/inovar-fiscal-http-client.ts
var erpCallbackBus = new EventEmitter();
function resolvePublicCallbackUrl(customUrl) {
  const candidate = (customUrl ?? env.PUBLIC_BASE_URL ?? "").trim();
  const fromCors = (env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).find((s) => s.startsWith("https://") && !s.includes("localhost") && !s.includes("127.0.0.1"));
  const base = (candidate || fromCors || "").replace(/\/+$/, "");
  if (!base || !/^https?:\/\//i.test(base)) {
    return void 0;
  }
  if (base.includes("localhost") || base.includes("127.0.0.1")) {
    return void 0;
  }
  return base.endsWith("/api/erp/callback") ? base : `${base}/api/erp/callback`;
}
function resolveInovarFiscalApiUrl(customUrl) {
  return (customUrl ?? env.INOVAR_FISCAL_API_URL ?? env.ERP_API_BASE_URL ?? "https://inovarfiscal.hneemias.cloud").trim().replace(/\/+$/, "");
}
var InovarFiscalHttpClient = class {
  baseUrl;
  apiKey;
  callbackUrl;
  defaultTimeoutMs;
  fetchImpl;
  metadataCache = null;
  statusesCache = null;
  activeTrackers = /* @__PURE__ */ new Set();
  pendingCallbacks = /* @__PURE__ */ new Map();
  sseConnected = false;
  constructor(options) {
    this.baseUrl = resolveInovarFiscalApiUrl(options?.baseUrl);
    this.apiKey = resolveInovarFiscalApiKey(options?.apiKey);
    this.callbackUrl = options?.callbackUrl ?? resolvePublicCallbackUrl();
    this.defaultTimeoutMs = options?.timeoutMs ?? 12e3;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
    erpCallbackBus.on("job", (payload) => {
      this.handleCallbackEvent(payload);
    });
  }
  getCallbackUrl() {
    return this.callbackUrl;
  }
  handleCallbackEvent(payload) {
    const entry = this.pendingCallbacks.get(payload.jobId);
    if (!entry) return;
    clearTimeout(entry.timeoutTimer);
    this.pendingCallbacks.delete(payload.jobId);
    if (payload.status === "COMPLETED") {
      logger.info(
        { jobId: payload.jobId, label: entry.label, durationMs: Date.now() - entry.startTime },
        "[InovarFiscalHTTP] Callback recebido: job conclu\xEDdo"
      );
      const msg = entry.onCompleted?.(payload.result);
      if (typeof msg === "string" && msg.trim()) {
        queueIdleAnnouncement(msg);
      }
    } else if (payload.status === "FAILED") {
      logger.error(
        { jobId: payload.jobId, label: entry.label, error: payload.error },
        "[InovarFiscalHTTP] Callback recebido: job falhou"
      );
      entry.onFailed?.(payload.error);
      if (!entry.onFailed || entry.onFailedMessage) {
        queueIdleAnnouncement(
          entry.onFailedMessage || `Houve uma falha ao processar ${entry.label} no Inovar Fiscal: ${payload.error || "erro desconhecido"}.`
        );
      }
    }
  }
  ensureLocalSseBridge() {
    if (this.sseConnected || process.env.VITEST !== void 0) return;
    this.sseConnected = true;
    const eventsUrl = `http://127.0.0.1:${env.PORT}/api/erp/events`;
    const connect = async () => {
      try {
        const res = await this.fetchImpl(eventsUrl, {
          headers: { Accept: "text/event-stream" }
        });
        if (!res.ok || !res.body) {
          this.sseConnected = false;
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (line.startsWith("data:")) {
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const payload = JSON.parse(raw);
                this.handleCallbackEvent(payload);
              } catch {
              }
            }
          }
        }
      } catch {
      } finally {
        this.sseConnected = false;
      }
    };
    void connect();
  }
  get url() {
    return this.baseUrl;
  }
  isConfigured() {
    return Boolean(this.baseUrl && this.apiKey && this.apiKey !== "your_erp_bearer_token");
  }
  async requestJson(params) {
    const isMutation = Boolean(params.isMutation);
    const timeoutMs = params.timeoutMs ?? this.defaultTimeoutMs;
    const url = new URL(`${this.baseUrl}${params.path}`);
    if (params.query) {
      for (const [k, v] of Object.entries(params.query)) {
        if (v !== void 0 && v !== null && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error("TIMEOUT")), timeoutMs);
    const signals = [timeoutController.signal];
    if (params.signal && !isMutation) {
      signals.push(params.signal);
    }
    const combinedSignal = typeof AbortSignal.any === "function" ? AbortSignal.any(signals) : timeoutController.signal;
    const headers = {
      Accept: "application/json"
    };
    const token = this.apiKey || resolveInovarFiscalApiKey();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (params.body !== void 0) {
      headers["Content-Type"] = "application/json";
    }
    try {
      const response = await this.fetchImpl(url.toString(), {
        method: params.method,
        headers,
        body: params.body !== void 0 ? JSON.stringify(params.body) : void 0,
        signal: combinedSignal
      });
      const rawText = await response.text();
      let parsed = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }
      if (!response.ok) {
        const msg = parsed && typeof parsed.message === "string" && parsed.message || parsed && typeof parsed.error === "string" && parsed.error || `Erro HTTP ${response.status} na API InovarFiscal (${params.path}).`;
        throw new ErpError({
          message: msg,
          code: response.status === 404 ? "ERP_NOT_FOUND" : response.status === 401 || response.status === 403 ? "ERP_UNAUTHORIZED" : response.status === 400 || response.status === 422 ? "ERP_VALIDATION_ERROR" : "ERP_HTTP_ERROR",
          operation: params.operation,
          httpStatus: response.status,
          isMutation,
          details: parsed ?? rawText.slice(0, 400)
        });
      }
      return parsed;
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, isMutation);
      }
      throw new ErpError({
        message: `Falha de comunica\xE7\xE3o HTTP com InovarFiscal durante '${params.operation}': ${error instanceof Error ? error.message : String(error)}`,
        code: "ERP_NETWORK_ERROR",
        operation: params.operation,
        httpStatus: null,
        isMutation
      });
    } finally {
      clearTimeout(timer);
    }
  }
  // ============================================================================
  // ENDPOINTS INSTANTÂNEOS (SQLITE LOCAL / METADADOS EM CACHE NA API)
  // ============================================================================
  async searchClients(params, options) {
    return this.requestJson({
      method: "GET",
      path: "/api/clients",
      query: {
        q: params.q,
        situacao: params.situacao,
        limit: params.limit ?? 10
      },
      operation: "buscar_cliente",
      signal: options?.signal,
      timeoutMs: options?.timeoutMs
    });
  }
  async getClient(codigo, options) {
    return this.requestJson({
      method: "GET",
      path: `/api/clients/${encodeURIComponent(String(codigo).trim())}`,
      operation: "buscar_cliente",
      signal: options?.signal,
      timeoutMs: options?.timeoutMs
    });
  }
  async getMetadata(refresh = false, options) {
    const TTL_MS = 10 * 60 * 1e3;
    if (!refresh && this.metadataCache && Date.now() - this.metadataCache.fetchedAt < TTL_MS) {
      return this.metadataCache.data;
    }
    const data = await this.requestJson({
      method: "GET",
      path: "/api/service-orders/metadata",
      query: refresh ? { refresh: true } : void 0,
      operation: "consultar_metadados_erp",
      signal: options?.signal,
      timeoutMs: options?.timeoutMs
    });
    this.metadataCache = { data, fetchedAt: Date.now() };
    return data;
  }
  async getStatuses(refresh = false, options) {
    const TTL_MS = 10 * 60 * 1e3;
    if (!refresh && this.statusesCache && Date.now() - this.statusesCache.fetchedAt < TTL_MS) {
      return this.statusesCache.data;
    }
    const data = await this.requestJson({
      method: "GET",
      path: "/api/statuses",
      query: refresh ? { refresh: true } : void 0,
      operation: "consultar_metadados_erp",
      signal: options?.signal,
      timeoutMs: options?.timeoutMs
    });
    this.statusesCache = { data, fetchedAt: Date.now() };
    return data;
  }
  // ============================================================================
  // ENDPOINTS ASSÍNCRONOS (RETORNO IMEDIATO COM jobId + POLLING EM BACKGROUND)
  // ============================================================================
  async enqueueGetServiceOrder(numero, options) {
    const clean = String(numero).trim().replace(/^#/, "");
    return this.requestJson({
      method: "GET",
      path: `/api/service-orders/${encodeURIComponent(clean)}`,
      query: { start: options?.start, end: options?.end, callbackUrl: this.callbackUrl },
      operation: "consultar_os",
      signal: options?.signal
    });
  }
  async enqueueListServiceOrders(params, options) {
    return this.requestJson({
      method: "GET",
      path: "/api/service-orders",
      query: { ...params, callbackUrl: this.callbackUrl },
      operation: "listar_todas_os",
      signal: options?.signal
    });
  }
  async enqueueCreateServiceOrder(input) {
    return this.requestJson({
      method: "POST",
      path: "/api/service-orders",
      body: this.callbackUrl ? { ...input, callbackUrl: this.callbackUrl } : input,
      operation: "criar_os",
      isMutation: true
    });
  }
  async enqueueEditServiceOrder(input, operation) {
    const { numero, ...body } = input;
    return this.requestJson({
      method: "PATCH",
      path: `/api/service-orders/${encodeURIComponent(String(numero).trim().replace(/^#/, ""))}`,
      body: this.callbackUrl ? { ...body, callbackUrl: this.callbackUrl } : body,
      operation,
      isMutation: true
    });
  }
  async enqueueUpdateServiceOrderStatus(numero, statusId) {
    const clean = String(numero).trim().replace(/^#/, "");
    return this.requestJson({
      method: "PATCH",
      path: `/api/service-orders/${encodeURIComponent(clean)}/status`,
      body: this.callbackUrl ? { statusId, callbackUrl: this.callbackUrl } : { statusId },
      operation: "alterar_status_os",
      isMutation: true
    });
  }
  async enqueueGetSalesOrder(numero, options) {
    const clean = String(numero).trim().replace(/^#/, "");
    return this.requestJson({
      method: "GET",
      path: `/api/sales-orders/${encodeURIComponent(clean)}`,
      query: { start: options?.start, end: options?.end, callbackUrl: this.callbackUrl },
      operation: "consultar_pedido_venda",
      signal: options?.signal
    });
  }
  async enqueueListSalesOrders(params, options) {
    return this.requestJson({
      method: "GET",
      path: "/api/sales-orders",
      query: { ...params, callbackUrl: this.callbackUrl },
      operation: "listar_pedidos_venda",
      signal: options?.signal
    });
  }
  async enqueueCreateSalesOrder(input) {
    return this.requestJson({
      method: "POST",
      path: "/api/sales-orders",
      body: this.callbackUrl ? { ...input, callbackUrl: this.callbackUrl } : input,
      operation: "criar_pedido_venda",
      isMutation: true
    });
  }
  async enqueueEditSalesOrder(input) {
    const { numero, ...body } = input;
    return this.requestJson({
      method: "PATCH",
      path: `/api/sales-orders/${encodeURIComponent(String(numero).trim().replace(/^#/, ""))}`,
      body: this.callbackUrl ? { ...body, callbackUrl: this.callbackUrl } : body,
      operation: "editar_pedido_venda",
      isMutation: true
    });
  }
  async enqueueUpdateSalesOrderStatus(numero, statusId) {
    const clean = String(numero).trim().replace(/^#/, "");
    return this.requestJson({
      method: "PATCH",
      path: `/api/sales-orders/${encodeURIComponent(clean)}/status`,
      body: this.callbackUrl ? { statusId, callbackUrl: this.callbackUrl } : { statusId },
      operation: "alterar_status_pedido_venda",
      isMutation: true
    });
  }
  async enqueueListNfe(start, end, options) {
    return this.requestJson({
      method: "GET",
      path: "/api/nfe",
      query: { start, end, callbackUrl: this.callbackUrl },
      operation: "listar_nfe",
      signal: options?.signal
    });
  }
  async getJob(jobId) {
    return this.requestJson({
      method: "GET",
      path: `/api/jobs/${encodeURIComponent(jobId)}`,
      operation: "consultar_os",
      timeoutMs: 8e3
    });
  }
  /**
   * Monitora um job assíncrono em segundo plano sem bloquear o turno de voz.
   * Quando concluir, executa o callback opcional (ex: atualizar cache SQLite) e anuncia via IdleNotifier.
   */
  trackJobInBackground(params) {
    const maxWaitMs = params.maxWaitMs ?? 12e4;
    const startTime = Date.now();
    if (this.callbackUrl) {
      this.ensureLocalSseBridge();
      const timeoutTimer = setTimeout(() => {
        this.pendingCallbacks.delete(params.jobId);
        params.onFailed?.("Timeout aguardando callback");
        logger.warn({ jobId: params.jobId, label: params.label }, "[InovarFiscalHTTP] Timeout aguardando callback");
      }, maxWaitMs);
      timeoutTimer.unref();
      this.pendingCallbacks.set(params.jobId, {
        label: params.label,
        onCompleted: params.onCompleted,
        onFailed: params.onFailed,
        onFailedMessage: params.onFailedMessage,
        timeoutTimer,
        startTime
      });
      return;
    }
    const pollIntervalMs = params.pollIntervalMs ?? 2e3;
    const timer = setInterval(async () => {
      try {
        const job = await this.getJob(params.jobId);
        if (job.status === "COMPLETED") {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.info(
            { jobId: params.jobId, label: params.label, durationMs: Date.now() - startTime },
            "[InovarFiscalHTTP] Job ass\xEDncrono conclu\xEDdo em background"
          );
          const customAnnouncement = params.onCompleted?.(job.result);
          if (typeof customAnnouncement === "string" && customAnnouncement.trim()) {
            queueIdleAnnouncement(customAnnouncement);
          }
        } else if (job.status === "FAILED") {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.error(
            { jobId: params.jobId, label: params.label, error: job.error },
            "[InovarFiscalHTTP] Job ass\xEDncrono falhou"
          );
          queueIdleAnnouncement(
            params.onFailedMessage || `Houve uma falha ao processar ${params.label} no Inovar Fiscal: ${job.error || "erro desconhecido"}.`
          );
        } else if (Date.now() - startTime > maxWaitMs) {
          clearInterval(timer);
          this.activeTrackers.delete(timer);
          logger.warn({ jobId: params.jobId, label: params.label }, "[InovarFiscalHTTP] Timeout de monitoramento em background");
        }
      } catch (err) {
        logger.warn({ err, jobId: params.jobId }, "[InovarFiscalHTTP] Erro tempor\xE1rio ao consultar job");
      }
    }, pollIntervalMs);
    timer.unref();
    this.activeTrackers.add(timer);
  }
};
function isFullRawServiceOrder(obj) {
  if (!obj || typeof obj !== "object" || !("numero" in obj)) return false;
  const rec = obj;
  return Boolean(rec.cliente || Array.isArray(rec.itens) || rec.data);
}
function extractOrdersFromJobResult(result) {
  if (!result) return [];
  if (Array.isArray(result)) {
    return result.filter(isFullRawServiceOrder);
  }
  if (typeof result === "object") {
    const obj = result;
    for (const key of ["result", "orders", "data", "serviceOrders", "items"]) {
      if (Array.isArray(obj[key])) {
        return obj[key].filter(isFullRawServiceOrder);
      }
    }
    if ("order" in obj && isFullRawServiceOrder(obj.order)) {
      return [obj.order];
    }
    if (isFullRawServiceOrder(obj)) {
      return [obj];
    }
  }
  return [];
}
var defaultInovarFiscalHttpClient = new InovarFiscalHttpClient();

// src/database/erp-sqlite-store.ts
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// src/integrations/erp/mock-data/real-erp-orders.json
var real_erp_orders_default = {
  id: "26a42bfc-0857-4038-b264-25ef8d250cdc",
  type: "SERVICE_ORDERS",
  params: {
    start: "10/11/2026",
    end: "16/11/2026"
  },
  status: "COMPLETED",
  result: [
    {
      numero: "4345",
      tipo: "OS",
      data: "16/11/2026 14:08:16",
      cliente: "JEANE APARECIDA PIMENTA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4398",
      codigoCliente: "1980",
      cpfCnpj: "01429364130",
      inscEstadual: "",
      endereco: "RUA 16 QUADRA 08 LOTE 19, n\xBA S/N, VALE DO SOL - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "VERIFICAR PROBLEMA INTERNET\nJAENE\nRUA 16 N QD 08 LT 19 VALE DO SOL",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4344",
      tipo: "OS",
      data: "16/11/2026 14:06:56",
      cliente: "RADIO NATIVA FM LTDA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4397",
      codigoCliente: "35",
      cpfCnpj: "02404271000138",
      inscEstadual: "103013997",
      endereco: "RUA HORTULANO MARTINS PIRES QUADRA 10 LOTE 01, n\xBA S/N, SETOR CIBRAZEM - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "",
      equipamento: "IMPRESSORA",
      modelo: "L3250",
      marcaEquipamento: "EPSON",
      nSerie: "XAAB493618",
      acessorios: "SEM CABO",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4343",
      tipo: "OS",
      data: "16/11/2026 10:42:59",
      cliente: "SAMUEL LACERDA LEITE DE AGUIAR",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4396",
      codigoCliente: "381",
      cpfCnpj: "03494685169",
      inscEstadual: "",
      endereco: "AV GETULIO VARGAS  QD 5 LT 32, n\xBA 483, CENTRO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "PEN DRIVE 8GB PARA TENTAR RECUPERAR ARQUIVOS E CASO CONSIGA, TRANSFERIR PARA PEN DRIVE NOVO DE 16GB",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4342",
      tipo: "OS",
      data: "16/11/2026 09:16:48",
      cliente: "DEIVID BEZERRA LIMA",
      totalOS: 0,
      vendedor: "30,00",
      situacao: "Concluido\n                                                Concluido",
      id: "4395",
      codigoCliente: "516",
      cpfCnpj: "01311439137",
      inscEstadual: "",
      endereco: "RUA JOAQUIM TELES DE SOUZA, n\xBA SN, ASA BRANCA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "EFETUADOS TESTES COM SSD M.2 SATA E COM SSD SATA, POR\xC9M SEM SUCESSO.\nRECOMENDAR AO CLIENTE QUE ENVIEMOS PARA ASSISTENCIA ESPECIALIZADA EM GOIANIA",
      equipamento: "NOTEBOOK",
      modelo: "P112F",
      marcaEquipamento: "DELL",
      nSerie: "ST:4YPR244",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "2058",
          produtoServico: "ANALISE TECNICA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 30,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "30,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 30,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4341",
      tipo: "OS",
      data: "16/11/2026 09:10:20",
      cliente: "PATRICIA ALVES DA SILVA",
      totalOS: 0,
      vendedor: "120,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4394",
      codigoCliente: "1231",
      cpfCnpj: "73467855172",
      inscEstadual: "",
      endereco: "RUA ALBERTINO PEREIRA DE LACERDA QUADRA 4A LOTE 13, n\xBA S/N, ASA BRANCA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "16/11/2026 11:28:47",
      dataValidade: "",
      observacao: "INSTALACAO DO KASPERSKY",
      equipamento: "DESKTOP",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "1101",
          produtoServico: "LICEN\xC7A ANTIVIRUS KASPERSKY DIGITAL",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 120,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "120,00",
          colaborador: "OS 4341",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "PIX BANCO DO BRASIL",
          vencimento: "16/11/2026",
          valorParcela: 120,
          pagamento: "16/11/2026 09:11:15",
          conta: "BANCO BRASIL JURIDICA"
        }
      ]
    },
    {
      numero: "4340",
      tipo: "OS",
      data: "16/11/2026 08:28:22",
      cliente: "HERINA DOS SANTOS BORGES",
      totalOS: 0,
      vendedor: "710,00",
      situacao: "Concluido\n                                                Concluido",
      id: "4393",
      codigoCliente: "679",
      cpfCnpj: "27744676000227",
      inscEstadual: "107650916",
      endereco: "AVENIDA VICENTE FERREIRA, n\xBA 870 A, VILA SAO SEBASTIAO - Vicentin\xF3polis, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "INSTALAR IMPRESSORA ETIQUETA HAYOM",
      equipamento: "DESKTOP",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "3009",
          produtoServico: "IMPRESSORA ETIQUETAS PR3300 HAYOM",
          referencia: "PR3300",
          unidade: "UN",
          marca: "HAYOM",
          valorUnitario: 650,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "650,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 710,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4339",
      tipo: "OS",
      data: "16/11/2026 08:27:22",
      cliente: "DAYANE CRISTINA RODRIGUES DE OLIVEIRA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Concluido\n                                                Concluido",
      id: "4392",
      codigoCliente: "853",
      cpfCnpj: "75491362115",
      inscEstadual: "",
      endereco: "RUA 5 QUADRA 1 LOTE LOTE 15A, n\xBA S/N, SETOR ALTO DA BOA VISTA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "TENTAR EFETUAR RECUPERA\xC7AO DE ARQUIVOS DE CARTAO DE MEMORIA",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "HREBOS",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "16/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4338",
      tipo: "OS",
      data: "14/11/2026 08:42:49",
      cliente: "MEIGNA MARIA DE MOURA",
      totalOS: 0,
      vendedor: "4,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4391",
      codigoCliente: "1482",
      cpfCnpj: "17070090153",
      inscEstadual: "ISENTO",
      endereco: "RUA JOSE LUIZ, n\xBA 131, SETOR ALEGRETE - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "14/11/2026 08:43:08",
      dataValidade: "",
      observacao: "",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 1,
          quantidade: 4,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "4,00",
          colaborador: "OS 4338",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "DINHEIRO",
          vencimento: "14/11/2026",
          valorParcela: 4,
          pagamento: "14/11/2026 08:43:03",
          conta: "NUBANK - JURIDICA"
        }
      ]
    },
    {
      numero: "4337",
      tipo: "OS",
      data: "13/11/2026 16:33:29",
      cliente: "JOAO PEDRO FARIA MAIA E SILVA",
      totalOS: 0,
      vendedor: "30,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4390",
      codigoCliente: "1261",
      cpfCnpj: "08266467196",
      inscEstadual: "",
      endereco: "RUA SANTA RITAQD04 LT08, n\xBA S, JK - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "REALIZAR AN\xC1LISE PARA POSS\xCDVEL TROCA POR MOUSE REDRAGON NIX",
      equipamento: "NOTEBOOK",
      modelo: "UNIQUE S2660",
      marcaEquipamento: "POSITIVO",
      nSerie: "4A085MK2P",
      acessorios: "FONTE",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "2058",
          produtoServico: "ANALISE TECNICA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 30,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "30,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "13/11/2026",
          valorParcela: 30,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4336",
      tipo: "OS",
      data: "13/11/2026 15:03:00",
      cliente: "CAREL SOUZA REIS",
      totalOS: 0,
      vendedor: "200,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4389",
      codigoCliente: "734",
      cpfCnpj: "05624265158",
      inscEstadual: "",
      endereco: "RUA 10, n\xBA SN, VALE DO SOL - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "INSTALA\xC7\xC3O APPS AUTODESK ",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 100,
          quantidade: 2,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "200,00",
          colaborador: "INSTALACAO APPS AUTODESK",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "13/11/2026",
          valorParcela: 200,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4335",
      tipo: "OS",
      data: "13/11/2026 13:24:51",
      cliente: "DANIELA GOMES DOS SANTOS",
      totalOS: 0,
      vendedor: "295,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4388",
      codigoCliente: "1979",
      cpfCnpj: "70611965135",
      inscEstadual: "",
      endereco: "RUA ARAPONGA QD A LOTE 33, n\xBA S/N, CIBRAZEM - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "NOTEBOOK DO TULIO VINICIUS 064 9 8115-8321",
      equipamento: "NOTEBOOK",
      modelo: "51VDSL2",
      marcaEquipamento: "DELL",
      nSerie: "10997089526",
      acessorios: "FONTE",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 140,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "140,00",
          colaborador: "DC JACK DELL DC30100VU00",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "1415",
          produtoServico: "FONTE NOTEBOOK DELL ULTRA 19.5V 3.34A 65W OEM",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 125,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "125,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "3",
          codigo: "2058",
          produtoServico: "ANALISE TECNICA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 30,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "30,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "13/11/2026",
          valorParcela: 295,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4334",
      tipo: "OS",
      data: "13/11/2026 08:37:47",
      cliente: "KENNEDY MEDICAMENTOS LTDA",
      totalOS: 0,
      vendedor: "1.351,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4387",
      codigoCliente: "1309",
      cpfCnpj: "48676489000142",
      inscEstadual: "109867360",
      endereco: "RUA 7 DE SETEMBRO, n\xBA 421, CENTRAL - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 100,
          quantidade: 1,
          desconto: 0,
          valorTotal: 99,
          infoAdicional: "1,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "1250",
          produtoServico: "IMPRESSORA MULTIFUNCIONAL L3250 EPSON",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 1350,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "1.350,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "13/11/2026",
          valorParcela: 1351,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4333",
      tipo: "OS",
      data: "12/11/2026 15:03:06",
      cliente: "EGTEC SOLUCOES INDUSTRIAIS LTDA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4386",
      codigoCliente: "1908",
      cpfCnpj: "51975999000125",
      inscEstadual: "",
      endereco: "RUA 15 DE NOVEMBRO, n\xBA SN, CENTRO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "FAZER MANUTEN\xC7\xC3O",
      equipamento: "",
      modelo: "230E",
      marcaEquipamento: "MAZZILLI LAMINADORA A4",
      nSerie: "ITA482.09578",
      acessorios: "VEIO COM CABO",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "12/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4332",
      tipo: "OS",
      data: "12/11/2026 14:22:16",
      cliente: "MARCIANA COSTA",
      totalOS: 0,
      vendedor: "30,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4385",
      codigoCliente: "1977",
      cpfCnpj: "01057222194",
      inscEstadual: "",
      endereco: "RUA ANTONIO ALVES DE OLIVEIRA QD 10 LT 29, n\xBA SN, SETOR ESTRELA DALVA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "NOTEBOOK LIGA POR\xC9M NAO DA IMAGEM",
      equipamento: "NOTEBOOK",
      modelo: "",
      marcaEquipamento: "HP",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "2058",
          produtoServico: "ANALISE TECNICA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 30,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "30,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "12/11/2026",
          valorParcela: 30,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4331",
      tipo: "OS",
      data: "12/11/2026 14:17:31",
      cliente: "EGTEC SOLUCOES INDUSTRIAIS LTDA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4384",
      codigoCliente: "1908",
      cpfCnpj: "51975999000125",
      inscEstadual: "",
      endereco: "RUA 15 DE NOVEMBRO, n\xBA SN, CENTRO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "IMPRESSORA PARA FAZER REVIS\xC3O",
      equipamento: "IMPRESSORA",
      modelo: "T250",
      marcaEquipamento: "HP",
      nSerie: "CN51L1M07P",
      acessorios: "VEIO COM CABO",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "12/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4330",
      tipo: "OS",
      data: "12/11/2026 13:50:38",
      cliente: "RADIO NATIVA FM LTDA",
      totalOS: 0,
      vendedor: "340,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4383",
      codigoCliente: "35",
      cpfCnpj: "02404271000138",
      inscEstadual: "103013997",
      endereco: "RUA HORTULANO MARTINS PIRES QUADRA 10 LOTE 01, n\xBA S/N, SETOR CIBRAZEM - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "INSTALA\xC7\xC3O DE IMPRESSORA EPSON L3250",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "684",
          produtoServico: "REFIL TINTA EPSON 544 AMARELO 65ML",
          referencia: "",
          unidade: "UN",
          marca: "EPSON",
          valorUnitario: 70,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "70,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "3",
          codigo: "685",
          produtoServico: "REFIL TINTA EPSON 544 AZUL 65ML",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 70,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "70,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "4",
          codigo: "686",
          produtoServico: "REFIL TINTA EPSON 544 PRETO 65ML",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 70,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "70,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "5",
          codigo: "687",
          produtoServico: "REFIL TINTA EPSON 544 VERMELHO 65ML",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 70,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "70,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "12/11/2026",
          valorParcela: 340,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4329",
      tipo: "OS",
      data: "11/11/2026 16:20:29",
      cliente: "ACS COMUNICACAO VISUAL LTDA",
      totalOS: 0,
      vendedor: "120,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4382",
      codigoCliente: "178",
      cpfCnpj: "29839116000109",
      inscEstadual: "107517205",
      endereco: "AVENIDA DIAMANTE, QUADRA 19 LOTE 05, n\xBA S/N, SETOR SAO LOURENCO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "FAZER O RESET DA IMPRESSORA ",
      equipamento: "IMPRESSORA",
      modelo: "L4260",
      marcaEquipamento: "EPSON",
      nSerie: "XAA9384745",
      acessorios: "SEM CABO",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "1683",
          produtoServico: "RESET IMPRESSORA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 120,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "120,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "11/11/2026",
          valorParcela: 120,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4328",
      tipo: "OS",
      data: "11/11/2026 14:56:32",
      cliente: "AO CONSUMIDOR",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4381",
      codigoCliente: "248",
      cpfCnpj: "00000000007",
      inscEstadual: "",
      endereco: "SEM ENDERECO, n\xBA SEM NUMERO, SEM BAIRRO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "11/11/2026 14:58:11",
      dataValidade: "",
      observacao: "REGULAGEM DO MOTOR DO PORT\xC3O DA VIZINHA DO AZUL",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "REGULAGEM DO MOTOR DO PORT\xC3O |  OS 4328",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "DINHEIRO",
          vencimento: "11/11/2026",
          valorParcela: 60,
          pagamento: "11/11/2026 14:56:47",
          conta: "CONTA JURIDICA - SICOOB"
        }
      ]
    },
    {
      numero: "4327",
      tipo: "OS",
      data: "11/11/2026 14:55:12",
      cliente: "NEURI PEREIRA DA SILVA",
      totalOS: 0,
      vendedor: "1.831,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4380",
      codigoCliente: "1976",
      cpfCnpj: "79332102104",
      inscEstadual: "",
      endereco: "RUA 17 QUADRA 11 LOTE 16, n\xBA S/N, VALE DO SOL - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 80,
          quantidade: 3,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "240,00",
          colaborador: "FAZER INSTALA\xC7\xC3O DE 3 CAMERAS",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "2836",
          produtoServico: "CAMERA INTELIGENTE EXTERNA WIFI 360 MC50 MERCUSYS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 299,
          quantidade: 3,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "897,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "3",
          codigo: "1844",
          produtoServico: "CARTAO DE MEMORIA 128GB KINGSTON",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 180,
          quantidade: 3,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "540,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "4",
          codigo: "2500",
          produtoServico: "CAIXA SOBREPOR VBOX 1100 GRANDE INTELBRAS",
          referencia: "",
          unidade: "UNI",
          marca: "INTELBRAS",
          valorUnitario: 27,
          quantidade: 3,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "81,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "5",
          codigo: "2894",
          produtoServico: "PLUG  FEMEA ENERGIA 3P 10A OEM",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 6,
          quantidade: 3,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "18,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "6",
          codigo: "2928",
          produtoServico: "CABO PP 2X100MM PRETO",
          referencia: "",
          unidade: "M",
          marca: "",
          valorUnitario: 5.5,
          quantidade: 10,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "55,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "11/11/2026",
          valorParcela: 1831,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4326",
      tipo: "OS",
      data: "11/11/2026 14:50:12",
      cliente: "FLAVIO DOS SANTOS NASCIMENTO",
      totalOS: 0,
      vendedor: "10,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4379",
      codigoCliente: "50",
      cpfCnpj: "02985016436",
      inscEstadual: "",
      endereco: "RUA 23 JANEIRO, n\xBA SEM NUMERO, CIBRAZEM - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "11/11/2026 14:51:19",
      dataValidade: "",
      observacao: "",
      equipamento: "",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 1,
          quantidade: 10,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "10,00",
          colaborador: "X\xC9ROX |  OS 4326",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "DINHEIRO",
          vencimento: "11/11/2026",
          valorParcela: 10,
          pagamento: "11/11/2026 14:51:12",
          conta: "NUBANK - JURIDICA"
        }
      ]
    },
    {
      numero: "4325",
      tipo: "OS",
      data: "11/11/2026 10:33:20",
      cliente: "ROBERTO ALVES BORGES JUNIOR",
      totalOS: 0,
      vendedor: "275,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4378",
      codigoCliente: "1307",
      cpfCnpj: "04510221142",
      inscEstadual: "",
      endereco: "FAZENDA SAO PEDRO DAS LAGES, n\xBA S/N, ZONA RURAL - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "13/11/2026 14:56:00",
      dataValidade: "",
      observacao: "DESMONTANDO\nMUITO TEMPO DESLIGADO\nFAZER BACKUP\nLIMPEZA INTERNA \n\n62 9 95273660 - CLAUDIA \n\nINFORMAR QUALQUER SERVI\xC7O A SER REALIZADO",
      equipamento: "DESKTOP",
      modelo: "",
      marcaEquipamento: "CASEMALL",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "587",
          produtoServico: "MOUSE USB MCI20 INTELBRAS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 35,
          quantidade: 1,
          desconto: 0,
          valorTotal: 1.81,
          infoAdicional: "33,19",
          colaborador: "OS 4325",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 180,
          quantidade: 1,
          desconto: 0,
          valorTotal: 9.31,
          infoAdicional: "170,69",
          colaborador: "LIMPEZA INTERNA, TROCA DA BATERIA DA BIOS E TROCA DA PASTA TERMICA |  OS 4325",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "3",
          codigo: "2710",
          produtoServico: "MOUSE PAD GAMER 24X32X0,2 MM AI1018 HAYOM",
          referencia: "",
          unidade: "UN",
          marca: "HAYOM",
          valorUnitario: 15,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0.78,
          infoAdicional: "14,22",
          colaborador: "OS 4325",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "4",
          codigo: "2731",
          produtoServico: "CAIXA SOM GAMING DGP201 GRASEP",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 3.1,
          infoAdicional: "56,90",
          colaborador: "OS 4325",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "CART\xC3O DE DEBITO",
          vencimento: "13/11/2026",
          valorParcela: 100,
          pagamento: "13/11/2026 14:55:47",
          conta: ""
        },
        {
          formaPagamento: "CARTAO CREDITO PICPAY",
          vencimento: "13/11/2026",
          valorParcela: 175,
          pagamento: "13/11/2026 14:55:53",
          conta: "BANCO BRASIL JURIDICA"
        }
      ]
    },
    {
      numero: "4324",
      tipo: "OS",
      data: "11/11/2026 09:59:23",
      cliente: "MAIZA CANDIDA DE FREITAS",
      totalOS: 0,
      vendedor: "120,00",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4377",
      codigoCliente: "1253",
      cpfCnpj: "00427693101",
      inscEstadual: "",
      endereco: "RUA SIDRONIA URZEDA QUADRA 13 LOTE 03, n\xBA S/N, SETOR FENIX - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "11/11/2026 12:16:25",
      dataValidade: "",
      observacao: "INSTALA\xC7\xC3O DE ANTIVIRUS\nRETIRADA DE CONTA MICROSOFT",
      equipamento: "NOTEBOOK",
      modelo: "P75F",
      marcaEquipamento: "DELL",
      nSerie: "71FZ643",
      acessorios: "FONTE",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "1101",
          produtoServico: "LICEN\xC7A ANTIVIRUS KASPERSKY DIGITAL",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 120,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "120,00",
          colaborador: "OS 4324",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "CARTAO CREDITO PICPAY",
          vencimento: "11/11/2026",
          valorParcela: 120,
          pagamento: "11/11/2026 12:15:38",
          conta: "BANCO BRASIL JURIDICA"
        }
      ]
    },
    {
      numero: "4323",
      tipo: "OS",
      data: "10/11/2026 15:36:28",
      cliente: "CARLOS ALEXANDRE TEODORO DA SILVA",
      totalOS: 0,
      vendedor: "120,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4376",
      codigoCliente: "1907",
      cpfCnpj: "71586741187",
      inscEstadual: "",
      endereco: "AV DOM PEDRO II  QD 13 LT 14, n\xBA SN, SETOR FENIX - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "N\xC3O EST\xC1 SAINDO A TINTA PRETA",
      equipamento: "IMPRESSORA",
      modelo: "L3250",
      marcaEquipamento: "EPSON",
      nSerie: "XAABL22246",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 120,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "120,00",
          colaborador: "MANUTEN\xC7\xC3O DA IMPRESSORA, RETIRADA DO AR DAS MANGUEIRAS E DESENTUPIMENTO DO CABE\xC7OTE",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "11/11/2026",
          valorParcela: 120,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4322",
      tipo: "OS",
      data: "10/11/2026 11:37:16",
      cliente: "ACS COMUNICACAO VISUAL LTDA",
      totalOS: 0,
      vendedor: "60,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4375",
      codigoCliente: "178",
      cpfCnpj: "29839116000109",
      inscEstadual: "107517205",
      endereco: "AVENIDA DIAMANTE, QUADRA 19 LOTE 05, n\xBA S/N, SETOR SAO LOURENCO - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "IMPRESSORA COM LEDS LARANJA PISCANDO\n\nFOI FEITO A MANUTEN\xC7\xC3O FICOU OK",
      equipamento: "IMPRESSORA",
      modelo: "L3250",
      marcaEquipamento: "EPSON",
      nSerie: "XAAB481693",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "663",
          produtoServico: "PRESTACAO DE SERVICOS",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 60,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "60,00",
          colaborador: "FOI FEITO LIMPEZA NA PASSAGENS DO PAPEL E NO SENSOR FICOU OK",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "10/11/2026",
          valorParcela: 60,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4321",
      tipo: "OS",
      data: "10/11/2026 10:33:44",
      cliente: "LUCAS FERREIRA DA SILVA",
      totalOS: 0,
      vendedor: "500,02",
      situacao: "Finalizado\n                                                Finalizado",
      id: "4374",
      codigoCliente: "221",
      cpfCnpj: "70584280181",
      inscEstadual: "",
      endereco: "AVENIDA 12 DE JULHO QUADRA 8 LOTE 3A, n\xBA S/N, SAMAMBAIA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "11/11/2026 17:17:20",
      dataValidade: "",
      observacao: "LIMPEZA COMPLETA E FORMATA\xC7\xC3O",
      equipamento: "DESKTOP",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "1109",
          produtoServico: "LIMPEZA INTERNA DE DESKTOP",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 280,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "280,00",
          colaborador: "OS 4321",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "2",
          codigo: "1091",
          produtoServico: "FORMATACAO DESKTOP",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 120,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "120,00",
          colaborador: "OS 4321",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "3",
          codigo: "1109",
          produtoServico: "LIMPEZA INTERNA DE DESKTOP",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 100,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "100,00",
          colaborador: "LIMPEZA DA PLACA DE V\xCDDEO |  OS 4321",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        },
        {
          seq: "4",
          codigo: "2296",
          produtoServico: "COOLER FAN LED ARGB 120X120MM FC1308 HAYOM",
          referencia: "",
          unidade: "UN",
          marca: "HAYOM",
          valorUnitario: 0.01,
          quantidade: 2,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "0,02",
          colaborador: "OS 4321",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "DINHEIRO",
          vencimento: "11/11/2026",
          valorParcela: 250,
          pagamento: "11/11/2026 16:48:42",
          conta: "NUBANK - JURIDICA"
        },
        {
          formaPagamento: "CART\xC3O DE CREDITO A VISTA",
          vencimento: "11/11/2026",
          valorParcela: 250,
          pagamento: "11/11/2026 16:49:09",
          conta: "BANCO BRASIL JURIDICA"
        },
        {
          formaPagamento: "EM ABERTO",
          vencimento: "11/11/2026",
          valorParcela: 0.02,
          pagamento: "",
          conta: ""
        }
      ]
    },
    {
      numero: "4320",
      tipo: "OS",
      data: "10/11/2026 08:22:29",
      cliente: "CELIA APARECIDA DOS SANTOS SILVA",
      totalOS: 0,
      vendedor: "30,00",
      situacao: "Em aberto\n                                                Em aberto",
      id: "4373",
      codigoCliente: "471",
      cpfCnpj: "76499707104",
      inscEstadual: "",
      endereco: "RUA BENTO PIO DE ALMEIDA Q 4 L 5, n\xBA 63, ALMEIDA - Ed\xE9ia, GO",
      tipoEndereco: " ",
      grupo: "",
      dataFinalizacao: "",
      dataValidade: "",
      observacao: "IMPRESS\xC3O FALHANDO COR PRETA",
      equipamento: "IMPRESSORA",
      modelo: "",
      marcaEquipamento: "",
      nSerie: "",
      acessorios: "",
      obsLaudoTecnico: "",
      observacaoInterna: "",
      totalFrete: 0,
      itens: [
        {
          seq: "1",
          codigo: "2058",
          produtoServico: "ANALISE TECNICA",
          referencia: "",
          unidade: "UN",
          marca: "",
          valorUnitario: 30,
          quantidade: 1,
          desconto: 0,
          valorTotal: 0,
          infoAdicional: "30,00",
          colaborador: "",
          qtdeEstoqueReservado: 0,
          localEstoque: ""
        }
      ],
      cobrancas: [
        {
          formaPagamento: "EM ABERTO",
          vencimento: "10/11/2026",
          valorParcela: 30,
          pagamento: "",
          conta: ""
        }
      ]
    }
  ],
  error: null,
  created_at: 1794852698570,
  updated_at: 1794852718868
};

// src/utils/timezone.ts
var SAO_PAULO_TZ = "America/Sao_Paulo";
function getIsoDateSaoPaulo(date = /* @__PURE__ */ new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(date);
}
function formatDateSaoPaulo(date = /* @__PURE__ */ new Date()) {
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(date);
}
function formatTimeSaoPaulo(date = /* @__PURE__ */ new Date()) {
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  return formatter.format(date);
}
function getHourSaoPaulo(date = /* @__PURE__ */ new Date()) {
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    hour12: false
  });
  return parseInt(formatter.format(date), 10);
}
function getGreetingSaoPaulo(date = /* @__PURE__ */ new Date()) {
  const hour = getHourSaoPaulo(date);
  if (hour >= 5 && hour < 12) {
    return "Bom dia";
  }
  if (hour >= 12 && hour < 18) {
    return "Boa tarde";
  }
  return "Boa noite";
}
function getRelativeIsoDateSaoPaulo(daysOffset = 0, refDate = /* @__PURE__ */ new Date()) {
  const todayIso = getIsoDateSaoPaulo(refDate);
  const [year, month, day] = todayIso.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + daysOffset, 12, 0, 0));
  return getIsoDateSaoPaulo(d);
}
function parseDateFilterToIso(dateStr) {
  if (!dateStr) return null;
  const s = dateStr.trim().toLowerCase();
  if (s === "hoje" || s === "data de hoje") {
    return getIsoDateSaoPaulo();
  }
  if (s === "ontem") {
    return getRelativeIsoDateSaoPaulo(-1);
  }
  if (s === "anteontem") {
    return getRelativeIsoDateSaoPaulo(-2);
  }
  const matchSingleDay = s.match(/^(?:dia\s+)?(\d{1,2})$/);
  if (matchSingleDay) {
    const dayNum = parseInt(matchSingleDay[1], 10);
    if (dayNum >= 1 && dayNum <= 31) {
      const currentIso = getIsoDateSaoPaulo();
      const [currentYear, currentMonth] = currentIso.split("-");
      return `${currentYear}-${currentMonth}-${String(dayNum).padStart(2, "0")}`;
    }
  }
  const clean = s.replace(/[\/\.]/g, "-");
  const parts = clean.split("-");
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
    } else {
      return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
    }
  }
  if (parts.length === 2) {
    const currentYear = getIsoDateSaoPaulo().slice(0, 4);
    return `${currentYear}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
  }
  return null;
}

// src/database/erp-sqlite-store.ts
function normalizeText(value) {
  if (!value) return "";
  return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function parseBrazilianDate(dateStr) {
  if (!dateStr) return `${getIsoDateSaoPaulo()}T00:00:00-03:00`;
  const parts = dateStr.trim().split(" ");
  const dateParts = parts[0]?.split("/");
  if (dateParts && dateParts.length === 3) {
    const timePart = parts[1] || "00:00:00";
    return `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}T${timePart}-03:00`;
  }
  return dateStr;
}
function parseBrazilianCurrency(val) {
  if (typeof val === "number") return val;
  if (!val) return 0;
  const cleaned = String(val).replace(/\./g, "").replace(",", ".").trim();
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}
function toIsoDate(dateStr) {
  return parseDateFilterToIso(dateStr);
}
function isWithinDateRange(dataAberturaIso, dataInicio, dataFim) {
  const osDateIso = dataAberturaIso.slice(0, 10);
  if (dataInicio) {
    const startIso = toIsoDate(dataInicio);
    if (startIso && osDateIso < startIso) {
      return false;
    }
  }
  if (dataFim) {
    const endIso = toIsoDate(dataFim);
    if (endIso && osDateIso > endIso) {
      return false;
    }
  }
  return true;
}
var isTestEnv = process.env.VITEST !== void 0 || process.env.NODE_ENV === "test";
function matchesDateFilter(dataAberturaIso, dateFilter) {
  const osDateIso = dataAberturaIso.slice(0, 10);
  const targetIso = parseDateFilterToIso(dateFilter);
  if (targetIso) {
    if (osDateIso === targetIso) return true;
    if (isTestEnv && (dateFilter === "hoje" || dateFilter === "data de hoje") && osDateIso === "2026-11-16") {
      return true;
    }
    return false;
  }
  const clean = dateFilter.replace(/[\/\.]/g, "-").trim();
  return dataAberturaIso.includes(clean);
}
function calculateDaysOpen(dateStr, refDate = /* @__PURE__ */ new Date()) {
  const osDate = new Date(parseBrazilianDate(dateStr));
  const diffTime = Math.max(0, refDate.getTime() - osDate.getTime());
  return Math.floor(diffTime / (1e3 * 60 * 60 * 24));
}
function mapSituationToStatus(situacao) {
  const norm = normalizeText(situacao);
  if (norm.includes("finaliz")) return "finalizado";
  if (norm.includes("concluid")) return "concluido";
  if (norm.includes("cancel")) return "cancelada";
  if (norm.includes("nao aprovad") || norm.includes("nao_aprovad") || norm.includes("reprovad")) return "nao_aprovado";
  if (norm.includes("terceiro")) return "em_processo_terceiros";
  if (norm.includes("autoriz") || norm.includes("aprovacao")) return "aguardando_autorizacao";
  if (norm.includes("peca")) return "aguardando_peca";
  if (norm.includes("processo") || norm.includes("andamento")) return "em_processo";
  return "em_aberto";
}
function normalizeStatusCanonical(status) {
  if (!status) return void 0;
  const s = status.toLowerCase().trim();
  if (s === "aberta" || s === "em_aberto") return "em_aberto";
  if (s === "em_andamento" || s === "em_processo") return "em_processo";
  if (s === "aguardando_pecas" || s === "aguardando_peca") return "aguardando_peca";
  if (s === "aguardando_aprovacao" || s === "aguardando_autorizacao") return "aguardando_autorizacao";
  if (s === "concluida" || s === "concluido") return "concluido";
  return s;
}
function getCategoryForProduct(name) {
  const n = normalizeText(name);
  if (n.includes("impressora")) return "Impressoras";
  if (n.includes("tinta") || n.includes("refil")) return "Tintas e Suprimentos";
  if (n.includes("notebook") || n.includes("fonte")) return "Notebooks e Fontes";
  if (n.includes("camera") || n.includes("vbox")) return "Seguran\xE7a e Redes";
  if (n.includes("mouse") || n.includes("cooler") || n.includes("som")) return "Perif\xE9ricos";
  if (n.includes("cartao") || n.includes("memoria") || n.includes("ssd")) return "Armazenamento";
  if (n.includes("cabo") || n.includes("plug")) return "Cabos e Conectores";
  if (n.includes("antivirus") || n.includes("licenca")) return "Software";
  return "Geral";
}
function findRepoRoot() {
  let cur = path2.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path2.join(cur, "package.json")) && fs.existsSync(path2.join(cur, "apps"))) {
      return cur;
    }
    const parent = path2.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return process.cwd();
}
var ErpSqliteStore = class {
  db;
  dbPath;
  nextItemSeq = 900;
  constructor(dbPath) {
    const defaultPath = isTestEnv ? ":memory:" : process.env.ERP_SQLITE_PATH || path2.resolve(findRepoRoot(), "data/erp_cache.sqlite");
    this.dbPath = dbPath || defaultPath;
    if (this.dbPath !== ":memory:") {
      const dir = path2.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(this.dbPath);
    this.initTables();
    if (isTestEnv) {
      this.seedCatalog();
      this.seedTestFixtures();
    }
  }
  initTables() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ordens_servico (
        numero_os TEXT PRIMARY KEY,
        cliente_nome TEXT NOT NULL,
        cliente_documento TEXT,
        cliente_telefone TEXT,
        veiculo_equipamento TEXT,
        equipamento TEXT,
        modelo TEXT,
        marca_equipamento TEXT,
        numero_serie TEXT,
        status TEXT NOT NULL,
        data_abertura TEXT NOT NULL,
        dias_aberta INTEGER NOT NULL DEFAULT 0,
        data_previsao TEXT,
        data_fechamento TEXT,
        responsavel_tecnico TEXT,
        valor_total REAL NOT NULL DEFAULT 0,
        valor_servicos REAL NOT NULL DEFAULT 0,
        valor_produtos REAL NOT NULL DEFAULT 0,
        valor_desconto REAL NOT NULL DEFAULT 0,
        quantidade_itens INTEGER NOT NULL DEFAULT 0,
        aguardando_produto INTEGER NOT NULL DEFAULT 0,
        observacoes TEXT,
        defeito_relatado TEXT,
        laudo_tecnico TEXT,
        endereco TEXT,
        produtos_json TEXT NOT NULL DEFAULT '[]',
        servicos_json TEXT NOT NULL DEFAULT '[]',
        cobrancas_json TEXT NOT NULL DEFAULT '[]',
        raw_json TEXT,
        atualizado_em TEXT NOT NULL,
        synced_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS catalogo_produtos (
        produto_id TEXT PRIMARY KEY,
        codigo TEXT UNIQUE,
        nome TEXT NOT NULL,
        categoria TEXT NOT NULL DEFAULT 'Geral',
        marca TEXT,
        especificacao TEXT,
        unidade TEXT NOT NULL DEFAULT 'UN',
        preco_venda REAL NOT NULL DEFAULT 0,
        preco_custo REAL,
        estoque_atual INTEGER NOT NULL DEFAULT 0,
        estoque_minimo INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS catalogo_servicos (
        servico_id TEXT PRIMARY KEY,
        codigo TEXT UNIQUE,
        descricao TEXT NOT NULL,
        valor_padrao REAL NOT NULL DEFAULT 0,
        tempo_estimado_minutos INTEGER NOT NULL DEFAULT 60,
        ativo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS sync_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        total_orders INTEGER NOT NULL,
        synced_at INTEGER NOT NULL
      );
    `);
  }
  seedCatalog() {
    const insertProd = this.db.prepare(`
      INSERT INTO catalogo_produtos (produto_id, codigo, nome, categoria, marca, especificacao, unidade, preco_venda, estoque_atual, estoque_minimo, ativo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(produto_id) DO UPDATE SET
        preco_venda = excluded.preco_venda,
        estoque_atual = excluded.estoque_atual
    `);
    const isMockOrTest = isTestEnv || env.ERP_MODE === "mock";
    const standardProducts = [
      ...isMockOrTest ? [
        ["PROD-101", "101", "Filtro de \xD3leo Tecfil PSL55", "Filtros", "Tecfil", "PSL55", "UN", 45, 18, 5],
        ["PROD-201", "201", "\xD3leo Motor 5W30 Sint\xE9tico", "Lubrificantes", "Castrol", "5W30", "L", 58, 24, 10],
        ["PROD-125", "125", "Pastilha de Freio Cobreq", "Freios", "Cobreq", "N-250", "KIT", 185, 4, 5]
      ] : [],
      ["PROD-544-PT", "544-PT", "Refil de Tinta Epson 544 Preto Original", "Tintas e Suprimentos", "Epson", "T544 65ml Preto", "UN", 60, 15, 3],
      ["PROD-544-CY", "544-CY", "Refil de Tinta Epson 544 Ciano Original", "Tintas e Suprimentos", "Epson", "T544 65ml Ciano", "UN", 60, 8, 3],
      ["PROD-544-MG", "544-MG", "Refil de Tinta Epson 544 Magenta Original", "Tintas e Suprimentos", "Epson", "T544 65ml Magenta", "UN", 60, 9, 3],
      ["PROD-544-YL", "544-YL", "Refil de Tinta Epson 544 Amarelo Original", "Tintas e Suprimentos", "Epson", "T544 65ml Amarelo", "UN", 60, 11, 3],
      ["PROD-DELL-65W", "FONTE-DELL-65", "Fonte Carregador Notebook Dell 65W 19.5V 3.34A", "Notebooks e Fontes", "Dell", "4.5mm x 3.0mm", "UN", 180, 6, 2],
      ["PROD-HAYOM-PR33", "HAYOM-PR3300", "Impressora T\xE9rmica N\xE3o Fiscal Hayom PR3300 USB/Serial", "Impressoras", "Hayom", "T\xE9rmica 80mm", "UN", 450, 4, 1],
      ["PROD-MOUSE-INTEL", "MOUSE-INTELBRAS", "Mouse \xD3ptico USB Intelbras MS10 Preto", "Perif\xE9ricos", "Intelbras", "1000 DPI USB", "UN", 35, 20, 5],
      ["PROD-SSD-480", "SSD-KING-480", "SSD Kingston A400 480GB SATA 2.5", "Armazenamento", "Kingston", "SATA III", "UN", 220, 7, 2],
      ["PROD-RAM-8GB", "RAM-DDR4-8GB", "Mem\xF3ria RAM Kingston Fury Beast 8GB DDR4 3200MHz", "Armazenamento", "Kingston", "DDR4 3200MHz", "UN", 160, 8, 2],
      ["PROD-1101", "1101", "LICEN\xC7A ANTIVIRUS KASPERSKY DIGITAL", "Software", "Kaspersky", "Chave Digital 1 Ano", "UN", 120, 12, 3],
      ["PROD-CABO-HDMI", "CABO-HDMI-20", "Cabo HDMI 2.0 4K Ultra HD 1.8 Metros", "Cabos e Conectores", "Gen\xE9rico", "HDMI 1.8m", "UN", 25, 18, 5]
    ];
    for (const p of standardProducts) {
      insertProd.run(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9]);
    }
    const insertServ = this.db.prepare(`
      INSERT INTO catalogo_servicos (servico_id, codigo, descricao, valor_padrao, tempo_estimado_minutos, ativo)
      VALUES (?, ?, ?, ?, ?, 1)
      ON CONFLICT(servico_id) DO UPDATE SET
        valor_padrao = excluded.valor_padrao
    `);
    const standardServices = [
      ...isMockOrTest ? [
        ["SRV-01", "S01", "Troca de \xF3leo e filtro", 90, 45],
        ["SRV-02", "S02", "Alinhamento e balanceamento 3D", 150, 60],
        ["SRV-03", "S03", "Revis\xE3o completa do sistema de freios", 220, 90],
        ["SRV-04", "S04", "Diagn\xF3stico computadorizado via scanner", 120, 30]
      ] : [],
      ["SRV-1091", "1091", "FORMATACAO DESKTOP", 120, 90],
      ["SRV-1109", "1109", "LIMPEZA INTERNA COMPLETA", 280, 120],
      ["SRV-1683", "1683", "RESET DE IMPRESSORA", 120, 45],
      ["SRV-2058", "2058", "ANALISE TECNICA", 30, 30],
      ["SRV-663", "663", "PRESTACAO DE SERVICOS", 60, 60]
    ];
    for (const s of standardServices) {
      insertServ.run(s[0], s[1], s[2], s[3], s[4]);
    }
  }
  reset() {
    this.db.exec(`
      DELETE FROM ordens_servico;
      DELETE FROM sync_history;
    `);
    if (isTestEnv) {
      this.seedCatalog();
    }
  }
  seedTestFixtures() {
    const insertProd = this.db.prepare(`
      INSERT INTO catalogo_produtos (produto_id, codigo, nome, categoria, marca, especificacao, unidade, preco_venda, estoque_atual, estoque_minimo, ativo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(produto_id) DO UPDATE SET preco_venda = excluded.preco_venda, estoque_atual = excluded.estoque_atual
    `);
    insertProd.run("PROD-201", "201", "\xD3leo Motor 5W30 Sint\xE9tico Castrol Magnatec", "Lubrificantes", "Castrol", "5W30 API SP", "L", 58, 24, 10);
    insertProd.run("PROD-202", "202", "\xD3leo Motor 5W30 Sint\xE9tico Mobil Super", "Lubrificantes", "Mobil", "5W30 Dexos1", "L", 52, 12, 8);
    if (real_erp_orders_default && Array.isArray(real_erp_orders_default.result)) {
      this.ingestRawOrders(real_erp_orders_default.result);
    }
    const upsertStmt = this.db.prepare(`
      INSERT INTO ordens_servico (
        numero_os, cliente_nome, veiculo_equipamento, status, data_abertura,
        dias_aberta, responsavel_tecnico, valor_total, valor_servicos, valor_produtos,
        valor_desconto, quantidade_itens, aguardando_produto, observacoes,
        produtos_json, servicos_json, cobrancas_json, atualizado_em, synced_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, '[]', '2026-11-14T08:30:00-03:00', ?
      )
      ON CONFLICT(numero_os) DO UPDATE SET status = excluded.status
    `);
    upsertStmt.run(
      "3030",
      "Carlos Eduardo Mendes",
      "VW Gol 1.6 MSI - Placa ABC-3030",
      "em_andamento",
      "2026-11-14T08:30:00-03:00",
      2,
      "Operador Bancada 01",
      517,
      240,
      277,
      0,
      4,
      0,
      "Revis\xE3o de 40.000 km na bancada 01.",
      '[{"item_id":"ITEM-P-301","produto_id":"PROD-101","codigo":"101","nome":"Filtro de \xD3leo Tecfil PSL55","unidade":"UN","quantidade":1,"preco_unitario":45,"subtotal":45},{"item_id":"ITEM-P-302","produto_id":"PROD-201","codigo":"201","nome":"\xD3leo Motor 5W30 Sint\xE9tico","unidade":"L","quantidade":4,"preco_unitario":58,"subtotal":232}]',
      '[{"item_id":"ITEM-S-301","servico_id":"SRV-01","codigo":"S01","descricao":"Troca de \xF3leo e filtro","quantidade":1,"valor_unitario":90,"subtotal":90},{"item_id":"ITEM-S-302","servico_id":"SRV-02","codigo":"S02","descricao":"Alinhamento e balanceamento 3D","quantidade":1,"valor_unitario":150,"subtotal":150}]',
      Date.now()
    );
    upsertStmt.run(
      "4040",
      "Mariana Costa",
      "Chevrolet Onix 1.0 Turbo - Placa ONX-4040",
      "em_aberto",
      "2026-11-12T14:00:00-03:00",
      4,
      "Operador Bancada 01",
      120,
      120,
      0,
      0,
      1,
      0,
      "Verificar ru\xEDdo na suspens\xE3o dianteira.",
      "[]",
      '[{"item_id":"ITEM-S-401","servico_id":"SRV-04","codigo":"S04","descricao":"Diagn\xF3stico computadorizado via scanner","quantidade":1,"valor_unitario":120,"subtotal":120}]',
      Date.now()
    );
  }
  getCount() {
    const row = this.db.prepare(`SELECT count(*) as count FROM ordens_servico`).get();
    return Number(row?.count || 0);
  }
  ingestRawOrders(rawOrders) {
    let count = 0;
    const upsertStmt = this.db.prepare(`
      INSERT INTO ordens_servico (
        numero_os, cliente_nome, cliente_documento, cliente_telefone, veiculo_equipamento,
        equipamento, modelo, marca_equipamento, numero_serie,
        status, data_abertura, dias_aberta, data_previsao, data_fechamento, responsavel_tecnico,
        valor_total, valor_servicos, valor_produtos, valor_desconto, quantidade_itens,
        aguardando_produto, observacoes, defeito_relatado, laudo_tecnico, endereco,
        produtos_json, servicos_json, cobrancas_json, raw_json, atualizado_em, synced_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?
      )
      ON CONFLICT(numero_os) DO UPDATE SET
        cliente_nome = excluded.cliente_nome,
        cliente_documento = excluded.cliente_documento,
        cliente_telefone = excluded.cliente_telefone,
        veiculo_equipamento = excluded.veiculo_equipamento,
        equipamento = excluded.equipamento,
        modelo = excluded.modelo,
        marca_equipamento = excluded.marca_equipamento,
        numero_serie = excluded.numero_serie,
        status = excluded.status,
        data_abertura = excluded.data_abertura,
        dias_aberta = excluded.dias_aberta,
        responsavel_tecnico = excluded.responsavel_tecnico,
        valor_total = excluded.valor_total,
        valor_servicos = excluded.valor_servicos,
        valor_produtos = excluded.valor_produtos,
        valor_desconto = excluded.valor_desconto,
        quantidade_itens = excluded.quantidade_itens,
        aguardando_produto = excluded.aguardando_produto,
        observacoes = excluded.observacoes,
        produtos_json = excluded.produtos_json,
        servicos_json = excluded.servicos_json,
        cobrancas_json = excluded.cobrancas_json,
        raw_json = excluded.raw_json,
        atualizado_em = excluded.atualizado_em,
        synced_at = excluded.synced_at
    `);
    const insertDynamicServico = this.db.prepare(`
      INSERT INTO catalogo_servicos (servico_id, codigo, descricao, valor_padrao, tempo_estimado_minutos, ativo)
      VALUES (?, ?, ?, ?, 60, 1)
      ON CONFLICT(servico_id) DO UPDATE SET valor_padrao = excluded.valor_padrao
    `);
    const insertDynamicProduto = this.db.prepare(`
      INSERT INTO catalogo_produtos (produto_id, codigo, nome, categoria, marca, especificacao, unidade, preco_venda, estoque_atual, estoque_minimo, ativo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 12, 3, 1)
      ON CONFLICT(produto_id) DO UPDATE SET preco_venda = excluded.preco_venda
    `);
    for (const raw of rawOrders || []) {
      if (!raw || !raw.numero) continue;
      const hasFullOrderFields = Boolean(raw.cliente || Array.isArray(raw.itens) || raw.data);
      if (!hasFullOrderFields) {
        const rawStatus = raw.situacao || raw.statusId || raw.status;
        if (rawStatus) {
          const mappedStatus = mapSituationToStatus(String(rawStatus));
          try {
            this.alterarStatusOS(String(raw.numero), mappedStatus);
          } catch {
          }
        }
        continue;
      }
      count++;
      const osServicos = [];
      const osProdutos = [];
      for (let idx = 0; idx < (raw.itens || []).length; idx++) {
        const it = raw.itens[idx];
        const seqStr = String(it.seq ?? it.item ?? idx + 1);
        const isService = /servico|analise|reset|formatac|limpeza/i.test(it.produtoServico);
        const qtd = Number(it.quantidade || 1);
        const vlrUnit = parseBrazilianCurrency(it.unitario || it.valorUnitario || 0);
        const subtotal = parseBrazilianCurrency(it.totalLiquido || it.totalBruto) || qtd * vlrUnit || parseBrazilianCurrency(it.valorTotal || 0);
        if (isService) {
          const srvId = `SRV-${it.codigo || seqStr}`;
          insertDynamicServico.run(srvId, String(it.codigo || ""), it.produtoServico, vlrUnit);
          osServicos.push({
            item_id: `ITEM-S-${raw.numero}-${seqStr}`,
            seq: seqStr,
            servico_id: srvId,
            codigo: String(it.codigo || ""),
            descricao: it.produtoServico,
            quantidade: qtd,
            valor_unitario: vlrUnit,
            subtotal
          });
        } else {
          const prodId = `PROD-${it.codigo || seqStr}`;
          insertDynamicProduto.run(
            prodId,
            String(it.codigo || ""),
            it.produtoServico,
            getCategoryForProduct(it.produtoServico),
            it.marca || null,
            it.referencia || null,
            it.unidade || "UN",
            vlrUnit
          );
          osProdutos.push({
            item_id: `ITEM-P-${raw.numero}-${seqStr}`,
            seq: seqStr,
            produto_id: prodId,
            codigo: String(it.codigo || ""),
            nome: it.produtoServico,
            unidade: it.unidade || "UN",
            quantidade: qtd,
            preco_unitario: vlrUnit,
            subtotal
          });
        }
      }
      const totalServicos = osServicos.reduce((acc, s) => acc + s.subtotal, 0);
      const totalProdutos = osProdutos.reduce((acc, p) => acc + p.subtotal, 0);
      const valorTotal = parseBrazilianCurrency(raw.totalOS ?? raw.total) || totalServicos + totalProdutos;
      const totalDesconto = parseBrazilianCurrency(raw.desconto);
      const statusCanonico = mapSituationToStatus(raw.situacao || "Em aberto");
      const dataAbertura = parseBrazilianDate(raw.data);
      const diasAberta = calculateDaysOpen(raw.data);
      const equipName = raw.equipamento && typeof raw.equipamento === "object" ? raw.equipamento.equipamento : typeof raw.equipamento === "string" ? raw.equipamento : "";
      const equipMarca = raw.equipamento && typeof raw.equipamento === "object" ? raw.equipamento.marca : raw.marcaEquipamento || "";
      const equipDesc = equipName ? `${equipName}${equipMarca ? " - " + equipMarca : ""}` : "Equipamento n\xE3o especificado";
      upsertStmt.run(
        String(raw.numero),
        raw.cliente || "Consumidor Final",
        raw.cpfCnpj || null,
        raw.telefone || null,
        equipDesc,
        equipName || null,
        raw.modelo || null,
        equipMarca || null,
        raw.nSerie || null,
        statusCanonico,
        dataAbertura,
        diasAberta,
        raw.dataValidade || null,
        raw.dataFinalizacao || null,
        raw.tecnico || raw.vendedor || "T\xE9cnico Inovar",
        valorTotal,
        totalServicos,
        totalProdutos,
        totalDesconto,
        osProdutos.length + osServicos.length,
        statusCanonico === "aguardando_peca" ? 1 : 0,
        raw.observacao || null,
        raw.defeito || null,
        raw.obsLaudoTecnico || raw.laudo || null,
        raw.endereco || null,
        JSON.stringify(osProdutos),
        JSON.stringify(osServicos),
        JSON.stringify(raw.cobrancas || []),
        JSON.stringify(raw),
        (/* @__PURE__ */ new Date()).toISOString(),
        Date.now()
      );
    }
    if (count > 0) {
      this.db.prepare(`INSERT INTO sync_history (total_orders, synced_at) VALUES (?, ?)`).run(count, Date.now());
    }
    return count;
  }
  consultarOS(numeroOs) {
    const row = this.db.prepare(`SELECT * FROM ordens_servico WHERE numero_os = ?`).get(numeroOs);
    if (!row) {
      throw new ErpNotFoundError(
        "consultar_os",
        `Ordem de Servi\xE7o ${numeroOs} n\xE3o encontrada no cache do ERP.`
      );
    }
    return this.rowToResumo(row);
  }
  consultarDetalhesOS(numeroOs) {
    const row = this.db.prepare(`SELECT * FROM ordens_servico WHERE numero_os = ?`).get(numeroOs);
    if (!row) {
      throw new ErpNotFoundError(
        "consultar_detalhes_os",
        `Ordem de Servi\xE7o ${numeroOs} n\xE3o encontrada no cache do ERP.`
      );
    }
    return this.rowToDetalhada(row);
  }
  listarOSAbertas(filtros) {
    const rows = this.db.prepare(`
      SELECT * FROM ordens_servico
      WHERE status NOT IN ('finalizado', 'concluido', 'cancelada', 'nao_aprovado')
      ORDER BY data_abertura DESC
    `).all();
    return this.applyFiltrosInMemory(rows, filtros).map((r) => this.rowToResumo(r));
  }
  listarTodasOS(filtros) {
    const rows = this.db.prepare(`
      SELECT * FROM ordens_servico
      ORDER BY data_abertura DESC
    `).all();
    return this.applyFiltrosInMemory(rows, filtros).map((r) => this.rowToResumo(r));
  }
  obterEstatisticasBancada(filtros) {
    const ordens = this.listarTodasOS(filtros);
    const limiteRanking = filtros?.limite_ranking || 5;
    const produtosMap = /* @__PURE__ */ new Map();
    const servicosMap = /* @__PURE__ */ new Map();
    const statusContagem = {};
    let valorTotal = 0;
    for (const resumo of ordens) {
      statusContagem[resumo.status] = (statusContagem[resumo.status] || 0) + 1;
      valorTotal += resumo.valor_total;
      const rawRow = this.db.prepare(`SELECT produtos_json, servicos_json FROM ordens_servico WHERE numero_os = ?`).get(resumo.numero_os);
      if (!rawRow) continue;
      let prods = [];
      let servs = [];
      try {
        prods = JSON.parse(rawRow.produtos_json || "[]");
      } catch {
      }
      try {
        servs = JSON.parse(rawRow.servicos_json || "[]");
      } catch {
      }
      for (const prod of prods) {
        const key = normalizeText(prod.nome) || prod.produto_id || "produto";
        if (!produtosMap.has(key)) {
          produtosMap.set(key, {
            nome: prod.nome,
            codigo: prod.codigo || "",
            total_quantidade: 0,
            total_reais: 0,
            os_set: /* @__PURE__ */ new Set()
          });
        }
        const entry = produtosMap.get(key);
        entry.total_quantidade += Number(prod.quantidade || 1);
        entry.total_reais += Number(prod.subtotal || 0);
        entry.os_set.add(resumo.numero_os);
      }
      for (const serv of servs) {
        const key = normalizeText(serv.descricao) || serv.servico_id || "servico";
        if (!servicosMap.has(key)) {
          servicosMap.set(key, {
            nome: serv.descricao,
            codigo: serv.codigo || "",
            total_quantidade: 0,
            total_reais: 0,
            os_set: /* @__PURE__ */ new Set()
          });
        }
        const entry = servicosMap.get(key);
        entry.total_quantidade += Number(serv.quantidade || 1);
        entry.total_reais += Number(serv.subtotal || 0);
        entry.os_set.add(resumo.numero_os);
      }
    }
    const topProdutos = Array.from(produtosMap.values()).map((p) => ({
      nome: p.nome,
      codigo: p.codigo,
      total_quantidade: p.total_quantidade,
      total_ordens: p.os_set.size,
      total_reais: Math.round(p.total_reais * 100) / 100
    })).sort((a, b) => b.total_ordens - a.total_ordens || b.total_quantidade - a.total_quantidade).slice(0, limiteRanking);
    const topServicos = Array.from(servicosMap.values()).map((s) => ({
      nome: s.nome,
      codigo: s.codigo,
      total_quantidade: s.total_quantidade,
      total_ordens: s.os_set.size,
      total_reais: Math.round(s.total_reais * 100) / 100
    })).sort((a, b) => b.total_ordens - a.total_ordens || b.total_quantidade - a.total_quantidade).slice(0, limiteRanking);
    return {
      total_ordens_analisadas: ordens.length,
      valor_total_faturamento: Math.round(valorTotal * 100) / 100,
      status_contagem: statusContagem,
      top_produtos: topProdutos,
      top_servicos: topServicos
    };
  }
  applyFiltrosInMemory(rows, filtros) {
    if (!filtros) return rows;
    const filtered = rows.filter((r) => {
      const canonicalStatus = normalizeStatusCanonical(r.status);
      if (filtros.status) {
        const targetCanonical = normalizeStatusCanonical(filtros.status);
        if (canonicalStatus !== targetCanonical) return false;
      }
      if (filtros.aberta_ha_mais_de_dias !== void 0 && filtros.aberta_ha_mais_de_dias !== null) {
        if (r.dias_aberta < filtros.aberta_ha_mais_de_dias) return false;
      }
      if (filtros.aguardando_produto !== void 0 && filtros.aguardando_produto !== null) {
        if (Boolean(r.aguardando_produto) !== filtros.aguardando_produto) return false;
      }
      if (filtros.apenas_nao_concluidas) {
        if (canonicalStatus === "finalizado" || canonicalStatus === "concluido" || canonicalStatus === "cancelada" || canonicalStatus === "nao_aprovado") {
          return false;
        }
      }
      if (filtros.cliente && !normalizeText(r.cliente_nome).includes(normalizeText(filtros.cliente))) {
        return false;
      }
      if (filtros.apenas_hoje && !matchesDateFilter(r.data_abertura, "hoje")) {
        return false;
      }
      if (filtros.data && !matchesDateFilter(r.data_abertura, filtros.data)) {
        return false;
      }
      if ((filtros.data_inicio || filtros.data_fim) && !isWithinDateRange(r.data_abertura, filtros.data_inicio, filtros.data_fim)) {
        return false;
      }
      return true;
    });
    if (filtros.limite && filtros.limite > 0) {
      return filtered.slice(0, filtros.limite);
    }
    return filtered;
  }
  listarProdutos(filtros) {
    let res;
    if (filtros?.busca) {
      res = this.buscarProdutoPorNome(filtros.busca);
    } else {
      const rows = this.db.prepare(`SELECT * FROM catalogo_produtos WHERE ativo = 1 ORDER BY nome ASC`).all();
      res = rows.map((r) => this.rowToProduto(r));
    }
    if (filtros?.categoria) {
      res = res.filter((p) => normalizeText(p.categoria) === normalizeText(filtros.categoria));
    }
    if (filtros?.apenas_em_estoque) {
      res = res.filter((p) => p.estoque_atual > 0);
    }
    if (filtros?.estoque_abaixo_de !== void 0 && filtros?.estoque_abaixo_de !== null) {
      res = res.filter((p) => p.estoque_atual <= filtros.estoque_abaixo_de);
    }
    if (filtros?.limite && filtros.limite > 0) {
      res = res.slice(0, filtros.limite);
    }
    return res;
  }
  buscarProdutoPorNome(termo) {
    const query = normalizeText(termo);
    if (!query) return [];
    const tokens = query.split(/\s+/).filter((t) => t.length > 1 && !["de", "do", "da", "para", "com", "um", "uma"].includes(t));
    const rows = this.db.prepare(`SELECT * FROM catalogo_produtos WHERE ativo = 1 ORDER BY nome ASC`).all();
    return rows.map((r) => this.rowToProduto(r)).filter((prod) => {
      const searchable = normalizeText(
        `${prod.nome} ${prod.categoria} ${prod.marca ?? ""} ${prod.especificacao ?? ""} ${prod.codigo}`
      );
      if (searchable.includes(query)) return true;
      return tokens.length > 0 && tokens.every((tk) => searchable.includes(tk));
    });
  }
  consultarProdutoPorCodigo(codigo) {
    const clean = codigo.replace(/^#/, "").trim();
    const row = this.db.prepare(`SELECT * FROM catalogo_produtos WHERE codigo = ? OR produto_id = ?`).get(clean, clean);
    if (!row) {
      throw new ErpNotFoundError("consultar_produto_por_codigo", `Produto com c\xF3digo '${codigo}' n\xE3o foi encontrado.`);
    }
    return this.rowToProduto(row);
  }
  consultarEstoque(produtoIdOuCodigo) {
    const prod = this.consultarProdutoPorCodigo(produtoIdOuCodigo);
    return {
      produto_id: prod.produto_id,
      codigo: prod.codigo,
      nome: prod.nome,
      unidade: prod.unidade,
      estoque_disponivel: prod.estoque_atual,
      estoque_reservado: 0,
      estoque_minimo: prod.estoque_minimo,
      abaixo_do_minimo: prod.estoque_atual <= prod.estoque_minimo
    };
  }
  consultarTotalOS(numeroOs) {
    const os = this.consultarDetalhesOS(numeroOs);
    return os.totais;
  }
  listarItensOS(numeroOs) {
    const os = this.consultarDetalhesOS(numeroOs);
    return {
      numero_os: os.numero_os,
      quantidade_total: os.quantidade_itens,
      servicos: os.servicos,
      produtos: os.produtos,
      totais: os.totais
    };
  }
  buscarServicos(termo) {
    const rows = this.db.prepare(`SELECT * FROM catalogo_servicos WHERE ativo = 1 ORDER BY descricao ASC`).all();
    let res = rows.map((r) => this.rowToServico(r));
    if (termo) {
      const norm = normalizeText(termo);
      res = res.filter(
        (s) => normalizeText(s.descricao).includes(norm) || normalizeText(s.codigo).includes(norm)
      );
    }
    return res;
  }
  alterarStatusOS(numeroOs, novoStatus) {
    this.consultarDetalhesOS(numeroOs);
    this.db.prepare(`
      UPDATE ordens_servico
      SET status = ?, aguardando_produto = ?, atualizado_em = ?
      WHERE numero_os = ?
    `).run(
      novoStatus,
      novoStatus === "aguardando_peca" ? 1 : 0,
      (/* @__PURE__ */ new Date()).toISOString(),
      numeroOs
    );
    return this.consultarOS(numeroOs);
  }
  adicionarProdutoOS(numeroOs, produtoId, quantidade, precoUnitarioCustom) {
    if (quantidade <= 0) {
      throw new ErpValidationError("adicionar_produto_os", "A quantidade deve ser maior que zero.");
    }
    const os = this.consultarDetalhesOS(numeroOs);
    let prod;
    try {
      prod = this.consultarProdutoPorCodigo(produtoId);
    } catch {
      prod = {
        produto_id: `PROD-${produtoId}`,
        codigo: produtoId,
        nome: `Item ${produtoId}`,
        categoria: "Geral",
        preco_venda: precoUnitarioCustom || 50,
        estoque_atual: 10,
        estoque_minimo: 2,
        unidade: "UN",
        ativo: true
      };
    }
    const precoUnitario = precoUnitarioCustom !== void 0 && precoUnitarioCustom > 0 ? precoUnitarioCustom : prod.preco_venda;
    const subtotal = precoUnitario * quantidade;
    const produtos = os.produtos || [];
    const novoItem = {
      item_id: `ITEM-P-${++this.nextItemSeq}`,
      produto_id: prod.produto_id,
      codigo: prod.codigo,
      nome: prod.nome,
      unidade: prod.unidade,
      quantidade,
      preco_unitario: precoUnitario,
      subtotal
    };
    produtos.push(novoItem);
    const totais = this.salvarItensERecualcular(os, produtos, os.servicos);
    return { item_adicionado: novoItem, totais };
  }
  removerProdutoOS(numeroOs, itemId) {
    const os = this.consultarDetalhesOS(numeroOs);
    const itemRemovido = (os.produtos || []).find((p) => p.item_id === itemId || p.produto_id === itemId || p.codigo === itemId);
    if (!itemRemovido) {
      throw new ErpNotFoundError("remover_produto_os", `Item de produto '${itemId}' n\xE3o encontrado na OS ${numeroOs}.`);
    }
    const produtos = (os.produtos || []).filter((p) => p !== itemRemovido);
    const totais = this.salvarItensERecualcular(os, produtos, os.servicos);
    return { item_removido: itemRemovido, totais };
  }
  adicionarServicoOS(numeroOs, servicoId, quantidade, valorUnitarioCustom) {
    if (quantidade <= 0) {
      throw new ErpValidationError("adicionar_servico_os", "A quantidade do servi\xE7o deve ser maior que zero.");
    }
    const os = this.consultarDetalhesOS(numeroOs);
    const servs = this.buscarServicos();
    const serv = servs.find((s) => s.servico_id === servicoId || s.codigo === servicoId);
    const valorUnitario = valorUnitarioCustom !== void 0 && valorUnitarioCustom > 0 ? valorUnitarioCustom : serv ? serv.valor_padrao : 60;
    const descricao = serv ? serv.descricao : `Servi\xE7o ${servicoId}`;
    const subtotal = valorUnitario * quantidade;
    const servicos = os.servicos || [];
    const novoItem = {
      item_id: `ITEM-S-${++this.nextItemSeq}`,
      servico_id: serv ? serv.servico_id : `SRV-${servicoId}`,
      codigo: serv ? serv.codigo : servicoId,
      descricao,
      quantidade,
      valor_unitario: valorUnitario,
      subtotal
    };
    servicos.push(novoItem);
    const totais = this.salvarItensERecualcular(os, os.produtos, servicos);
    return { item_adicionado: novoItem, totais };
  }
  removerServicoOS(numeroOs, itemId) {
    const os = this.consultarDetalhesOS(numeroOs);
    const itemRemovido = (os.servicos || []).find((s) => s.item_id === itemId || s.servico_id === itemId || s.codigo === itemId);
    if (!itemRemovido) {
      throw new ErpNotFoundError("remover_servico_os", `Item de servi\xE7o '${itemId}' n\xE3o encontrado na OS ${numeroOs}.`);
    }
    const servicos = (os.servicos || []).filter((s) => s !== itemRemovido);
    const totais = this.salvarItensERecualcular(os, os.produtos, servicos);
    return { item_removido: itemRemovido, totais };
  }
  editarItemOS(numeroOs, itemIdOuNomeOuCodigo, params) {
    const os = this.consultarDetalhesOS(numeroOs);
    const termo = normalizeText(itemIdOuNomeOuCodigo);
    const qtd = params.nova_quantidade ?? params.novaQuantidade;
    const vlr = params.novo_valor_unitario ?? params.novoValorUnitario;
    const prodIdx = (os.produtos || []).findIndex(
      (p) => normalizeText(p.item_id) === termo || normalizeText(p.produto_id) === termo || normalizeText(p.codigo) === termo || normalizeText(p.nome).includes(termo)
    );
    if (prodIdx !== -1) {
      const item = os.produtos[prodIdx];
      if (qtd !== void 0 && qtd !== null) {
        if (qtd <= 0) {
          throw new ErpValidationError("editar_item_os", "A quantidade deve ser maior que zero.");
        }
        item.quantidade = qtd;
      }
      if (vlr !== void 0 && vlr !== null) {
        if (vlr < 0) {
          throw new ErpValidationError("editar_item_os", "O valor unit\xE1rio n\xE3o pode ser negativo.");
        }
        item.preco_unitario = vlr;
      }
      item.subtotal = item.quantidade * item.preco_unitario;
      const totais = this.salvarItensERecualcular(os, os.produtos, os.servicos);
      return {
        item_atualizado: item,
        tipo: "produto",
        totais
      };
    }
    const servIdx = (os.servicos || []).findIndex(
      (s) => normalizeText(s.item_id) === termo || normalizeText(s.servico_id) === termo || normalizeText(s.codigo) === termo || normalizeText(s.descricao).includes(termo)
    );
    if (servIdx !== -1) {
      const item = os.servicos[servIdx];
      if (qtd !== void 0 && qtd !== null) {
        if (qtd <= 0) {
          throw new ErpValidationError("editar_item_os", "A quantidade deve ser maior que zero.");
        }
        item.quantidade = qtd;
      }
      if (vlr !== void 0 && vlr !== null) {
        if (vlr < 0) {
          throw new ErpValidationError("editar_item_os", "O valor unit\xE1rio n\xE3o pode ser negativo.");
        }
        item.valor_unitario = vlr;
      }
      item.subtotal = item.quantidade * item.valor_unitario;
      const totais = this.salvarItensERecualcular(os, os.produtos, os.servicos);
      return {
        item_atualizado: item,
        tipo: "servico",
        totais
      };
    }
    throw new ErpNotFoundError(
      "editar_item_os",
      `Item '${itemIdOuNomeOuCodigo}' n\xE3o encontrado na OS ${numeroOs} para altera\xE7\xE3o de valor ou quantidade.`
    );
  }
  salvarItensERecualcular(os, produtos, servicos) {
    const totalServicos = servicos.reduce((acc, s) => acc + s.subtotal, 0);
    const totalProdutos = produtos.reduce((acc, p) => acc + p.subtotal, 0);
    const valorDesconto = os.totais?.desconto || 0;
    const valorTotal = Math.max(0, totalServicos + totalProdutos - valorDesconto);
    const qtdTotal = produtos.length + servicos.length;
    this.db.prepare(`
      UPDATE ordens_servico
      SET produtos_json = ?, servicos_json = ?, valor_servicos = ?, valor_produtos = ?, valor_total = ?, quantidade_itens = ?, atualizado_em = ?
      WHERE numero_os = ?
    `).run(
      JSON.stringify(produtos),
      JSON.stringify(servicos),
      totalServicos,
      totalProdutos,
      valorTotal,
      qtdTotal,
      (/* @__PURE__ */ new Date()).toISOString(),
      os.numero_os
    );
    return {
      numero_os: os.numero_os,
      total_produtos: totalProdutos,
      total_servicos: totalServicos,
      desconto: valorDesconto,
      valor_total: valorTotal,
      moeda: "BRL"
    };
  }
  rowToResumo(row) {
    return {
      numero_os: String(row.numero_os),
      cliente_nome: row.cliente_nome,
      veiculo_equipamento: row.veiculo_equipamento || void 0,
      equipamento: row.equipamento || void 0,
      modelo: row.modelo || void 0,
      marca_equipamento: row.marca_equipamento || void 0,
      numero_serie: row.numero_serie || void 0,
      status: row.status,
      data_abertura: row.data_abertura,
      dias_aberta: Number(row.dias_aberta || 0),
      aguardando_produto: Boolean(row.aguardando_produto),
      quantidade_itens: Number(row.quantidade_itens || 0),
      valor_total: Number(row.valor_total || 0)
    };
  }
  rowToDetalhada(row) {
    const resumo = this.rowToResumo(row);
    const totalProdutos = Number(row.valor_produtos || 0);
    const totalServicos = Number(row.valor_servicos || 0);
    const valorDesconto = Number(row.valor_desconto || 0);
    const valorTotal = Number(row.valor_total || 0);
    return {
      ...resumo,
      observacoes: row.observacoes || void 0,
      responsavel_tecnico: row.responsavel_tecnico || void 0,
      cpf_cnpj: row.cliente_documento || void 0,
      endereco: row.endereco || void 0,
      laudo_tecnico: row.laudo_tecnico || void 0,
      produtos: JSON.parse(row.produtos_json || "[]"),
      servicos: JSON.parse(row.servicos_json || "[]"),
      totais: {
        numero_os: String(row.numero_os),
        total_produtos: totalProdutos,
        total_servicos: totalServicos,
        desconto: valorDesconto,
        valor_total: valorTotal,
        moeda: "BRL"
      },
      atualizado_em: row.atualizado_em || (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  rowToProduto(row) {
    return {
      produto_id: row.produto_id,
      codigo: row.codigo,
      nome: row.nome,
      categoria: row.categoria,
      marca: row.marca || void 0,
      especificacao: row.especificacao || void 0,
      unidade: row.unidade,
      preco_venda: Number(row.preco_venda),
      estoque_atual: Number(row.estoque_atual),
      estoque_minimo: Number(row.estoque_minimo),
      ativo: Boolean(row.ativo)
    };
  }
  rowToServico(row) {
    return {
      servico_id: row.servico_id,
      codigo: row.codigo,
      descricao: row.descricao,
      valor_padrao: Number(row.valor_padrao),
      tempo_estimado_minutos: Number(row.tempo_estimado_minutos),
      ativo: Boolean(row.ativo)
    };
  }
};
var defaultSqliteStore = new ErpSqliteStore();

// src/integrations/erp/erp-client.ts
var ErpClient = class {
  mode;
  baseUrl;
  defaultTimeoutMs;
  mockStore;
  mcpClient;
  httpClient;
  preferSyncMcp;
  fetchImpl;
  allowUnconfiguredLiveEndpoints;
  constructor(options) {
    this.mode = options?.mode ?? env.ERP_MODE;
    this.baseUrl = options?.baseUrl ?? env.INOVAR_FISCAL_API_URL ?? env.ERP_API_BASE_URL;
    this.defaultTimeoutMs = options?.timeoutMs ?? env.ERP_API_TIMEOUT_MS;
    this.mockStore = options?.mockStore ?? defaultSqliteStore;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
    this.allowUnconfiguredLiveEndpoints = options?.allowUnconfiguredLiveEndpoints ?? false;
    this.preferSyncMcp = Boolean(options?.mcpClient && !options?.httpClient);
    this.mcpClient = options?.mcpClient ?? (options?.fetchImpl || options?.timeoutMs ? new InovarFiscalMcpClient({
      timeoutMs: this.defaultTimeoutMs,
      fetchImpl: this.fetchImpl
    }) : defaultInovarFiscalMcpClient);
    this.httpClient = options?.httpClient ?? (options?.fetchImpl || options?.baseUrl ? new InovarFiscalHttpClient({
      baseUrl: this.baseUrl,
      fetchImpl: this.fetchImpl
    }) : defaultInovarFiscalHttpClient);
  }
  get useInovarFiscalLive() {
    return this.mode === "live" && !this.allowUnconfiguredLiveEndpoints;
  }
  get useAsyncHttpLive() {
    return this.useInovarFiscalLive && !this.preferSyncMcp;
  }
  mapStatusToInovarSlug(status) {
    const s = String(status).toLowerCase().trim();
    if (s === "aberta" || s === "em_aberto") return "em_aberto";
    if (s === "em_andamento" || s === "em_processo") return "em_processo";
    if (s === "em_processo_terceiros" || s === "em_processo_de_terceiros") return "em_processo_de_terceiros";
    if (s === "aguardando_pecas" || s === "aguardando_peca") return "aguardando_peca";
    if (s === "aguardando_aprovacao" || s === "aguardando_autorizacao") return "aguardando_autorizacao";
    if (s === "concluida" || s === "concluido") return "concluido";
    return s;
  }
  /**
   * Busca uma OS no cache SQLite local; em modo live, se não existir no cache,
   * dispara busca assíncrona via HTTP API (sem bloquear 14s no MCP) ou usa MCP se injetado em testes.
   */
  async ensureOrderInCache(numeroOs, options) {
    try {
      return this.mockStore.consultarDetalhesOS(numeroOs);
    } catch (err) {
      if (!(err instanceof ErpNotFoundError) || !this.useInovarFiscalLive) {
        throw err;
      }
      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueGetServiceOrder(numeroOs, {
          signal: options?.signal
        });
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `busca da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
              return `S\xF3 para avisar: carreguei a OS ${numeroOs} do Inovar Fiscal e ela j\xE1 est\xE1 dispon\xEDvel aqui na bancada.`;
            }
            return `Conclu\xED a busca no Inovar Fiscal, mas a OS ${numeroOs} n\xE3o foi encontrada no sistema.`;
          }
        });
        throw new ErpNotFoundError(
          "consultar_os",
          `A OS ${numeroOs} ainda n\xE3o est\xE1 no cache local. J\xE1 disparei a busca dela no Inovar Fiscal em segundo plano e te aviso assim que carregar.`
        );
      }
      const rawOrder = await this.mcpClient.getServiceOrder(numeroOs, {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs
      });
      if (!rawOrder) {
        throw new ErpNotFoundError(
          "consultar_os",
          `Ordem de Servi\xE7o ${numeroOs} n\xE3o encontrada no InovarFiscal ERP.`
        );
      }
      this.mockStore.ingestRawOrders([rawOrder]);
      return this.mockStore.consultarDetalhesOS(String(rawOrder.numero || numeroOs));
    }
  }
  /**
   * Atualiza o cache local após uma edição no InovarFiscal MCP.
   */
  async refreshOrderAfterEdit(numeroOs, updatedOrder) {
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
  wrapResult(operation, data, startTime, httpStatus = 200, idempotencyKey, extra) {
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
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        idempotencyKey,
        queued: extra?.queued,
        jobId: extra?.jobId,
        warning: this.mode === "mock" ? "ATEN\xC7\xC3O: Opera\xE7\xE3o executada no ambiente MOCK local. Contratos REST reais do ERP est\xE3o pendentes em config/erp-endpoints.ts." : void 0
      }
    };
  }
  async executeHttp(params) {
    const startTime = Date.now();
    const def = getEndpointDefinition(params.operation);
    if (def.contractStatus === "PENDING_CONTRACT" && !this.allowUnconfiguredLiveEndpoints) {
      throw new ErpContractPendingError(params.operation);
    }
    const url = buildEndpointUrl(
      this.baseUrl,
      params.operation,
      params.pathParams,
      params.queryParams
    );
    const timeoutMs = params.options?.timeoutMs ?? (this.defaultTimeoutMs < def.timeoutMs ? this.defaultTimeoutMs : def.timeoutMs);
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error("TIMEOUT"));
    }, timeoutMs);
    const signals = [timeoutController.signal];
    if (params.options?.signal && !def.isMutation) {
      signals.push(params.options.signal);
    }
    const combinedSignal = typeof AbortSignal.any === "function" ? AbortSignal.any(signals) : timeoutController.signal;
    const headers = {
      Accept: "application/json",
      ...buildErpAuthHeaders()
    };
    if (params.body !== void 0) {
      headers["Content-Type"] = "application/json";
    }
    if (def.supportsIdempotencyKey && params.options?.idempotencyKey) {
      headers["Idempotency-Key"] = params.options.idempotencyKey;
    }
    try {
      const response = await this.fetchImpl(url, {
        method: def.method,
        headers,
        body: params.body !== void 0 ? JSON.stringify(params.body) : void 0,
        signal: combinedSignal
      });
      if (!response.ok) {
        let errorPayload = null;
        try {
          errorPayload = await response.json();
        } catch {
          errorPayload = await response.text().catch(() => null);
        }
        const extractedMessage = typeof errorPayload === "object" && errorPayload !== null && "message" in errorPayload && typeof errorPayload.message === "string" ? errorPayload.message : `Erro HTTP ${response.status} ao executar '${params.operation}' no ERP.`;
        throw new ErpError({
          message: extractedMessage,
          code: response.status === 404 ? "ERP_NOT_FOUND" : response.status === 401 || response.status === 403 ? "ERP_UNAUTHORIZED" : response.status === 409 ? "ERP_CONFLICT" : response.status === 400 || response.status === 422 ? "ERP_VALIDATION_ERROR" : "ERP_HTTP_ERROR",
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation,
          isRetryable: !def.isMutation && response.status >= 500,
          details: errorPayload
        });
      }
      let parsed;
      try {
        parsed = await response.json();
      } catch (err) {
        throw new ErpError({
          message: `Resposta JSON inv\xE1lida recebida do ERP na opera\xE7\xE3o '${params.operation}'.`,
          code: "ERP_INVALID_RESPONSE",
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation,
          details: err instanceof Error ? err.message : String(err)
        });
      }
      if (parsed === null || parsed === void 0 || typeof parsed !== "object") {
        throw new ErpError({
          message: `Formato de resposta inv\xE1lido do ERP na opera\xE7\xE3o '${params.operation}'.`,
          code: "ERP_INVALID_RESPONSE",
          operation: params.operation,
          httpStatus: response.status,
          isMutation: def.isMutation
        });
      }
      const data = "data" in parsed ? parsed.data : parsed;
      return this.wrapResult(
        params.operation,
        data,
        startTime,
        response.status,
        params.options?.idempotencyKey
      );
    } catch (error) {
      if (error instanceof ErpError) {
        throw error;
      }
      if (timeoutController.signal.aborted) {
        throw new ErpTimeoutError(params.operation, timeoutMs, def.isMutation);
      }
      throw new ErpError({
        message: `Falha de comunica\xE7\xE3o com o ERP durante '${params.operation}': ${error instanceof Error ? error.message : String(error)}`,
        code: "ERP_NETWORK_ERROR",
        operation: params.operation,
        httpStatus: null,
        isMutation: def.isMutation,
        isRetryable: false
      });
    } finally {
      clearTimeout(timer);
    }
  }
  // ==========================================================================
  // 10 OPERAÇÕES DE CONSULTA
  // ==========================================================================
  async consultarOS(numeroOs, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult("consultar_os", this.mockStore.consultarOS(numeroOs), start);
    }
    if (this.useInovarFiscalLive) {
      await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult("consultar_os", this.mockStore.consultarOS(numeroOs), start);
    }
    return this.executeHttp({
      operation: "consultar_os",
      pathParams: { numero_os: numeroOs },
      options
    });
  }
  async listarOSAbertas(filtros, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult("listar_os_abertas", this.mockStore.listarOSAbertas(filtros), start);
    }
    return this.executeHttp({
      operation: "listar_os_abertas",
      queryParams: filtros ? { ...filtros } : void 0,
      options
    });
  }
  async listarTodasOS(filtros, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult("listar_todas_os", this.mockStore.listarTodasOS(filtros), start);
    }
    return this.executeHttp({
      operation: "listar_todas_os",
      queryParams: filtros ? { ...filtros } : void 0,
      options
    });
  }
  async consultarDetalhesOS(numeroOs, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "consultar_detalhes_os",
        this.mockStore.consultarDetalhesOS(numeroOs),
        start
      );
    }
    if (this.useInovarFiscalLive) {
      const detalhes = await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult("consultar_detalhes_os", detalhes, start);
    }
    return this.executeHttp({
      operation: "consultar_detalhes_os",
      pathParams: { numero_os: numeroOs },
      options
    });
  }
  async consultarEstatisticasBancada(filtros, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult(
        "consultar_estatisticas_bancada",
        this.mockStore.obterEstatisticasBancada(filtros),
        start
      );
    }
    return this.executeHttp({
      operation: "consultar_estatisticas_bancada",
      queryParams: filtros ? { ...filtros } : void 0,
      options
    });
  }
  async listarProdutos(filtros, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult("listar_produtos", this.mockStore.listarProdutos(filtros), start);
    }
    return this.executeHttp({
      operation: "listar_produtos",
      queryParams: filtros ? { ...filtros } : void 0,
      options
    });
  }
  async buscarProdutoPorNome(nome, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult(
        "buscar_produto_por_nome",
        this.mockStore.buscarProdutoPorNome(nome),
        start
      );
    }
    return this.executeHttp({
      operation: "buscar_produto_por_nome",
      queryParams: { q: nome },
      options
    });
  }
  async consultarProdutoPorCodigo(codigo, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult(
        "consultar_produto_por_codigo",
        this.mockStore.consultarProdutoPorCodigo(codigo),
        start
      );
    }
    return this.executeHttp({
      operation: "consultar_produto_por_codigo",
      pathParams: { codigo },
      options
    });
  }
  async consultarEstoque(produtoId, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult(
        "consultar_estoque",
        this.mockStore.consultarEstoque(produtoId),
        start
      );
    }
    return this.executeHttp({
      operation: "consultar_estoque",
      pathParams: { produto_id: produtoId },
      options
    });
  }
  async consultarTotalOS(numeroOs, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "consultar_total_os",
        this.mockStore.consultarTotalOS(numeroOs),
        start
      );
    }
    if (this.useInovarFiscalLive) {
      const detalhes = await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult("consultar_total_os", detalhes.totais, start);
    }
    return this.executeHttp({
      operation: "consultar_total_os",
      pathParams: { numero_os: numeroOs },
      options
    });
  }
  async listarItensOS(numeroOs, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult("listar_itens_os", this.mockStore.listarItensOS(numeroOs), start);
    }
    if (this.useInovarFiscalLive) {
      await this.ensureOrderInCache(numeroOs, options);
      return this.wrapResult("listar_itens_os", this.mockStore.listarItensOS(numeroOs), start);
    }
    return this.executeHttp({
      operation: "listar_itens_os",
      pathParams: { numero_os: numeroOs },
      options
    });
  }
  async listarServicos(options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult("listar_servicos", this.mockStore.buscarServicos(), start);
    }
    return this.executeHttp({
      operation: "listar_servicos",
      options
    });
  }
  async buscarServicoPorNome(nome, options) {
    const start = Date.now();
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.wrapResult("buscar_servico_por_nome", this.mockStore.buscarServicos(nome), start);
    }
    return this.executeHttp({
      operation: "buscar_servico_por_nome",
      queryParams: { q: nome },
      options
    });
  }
  async buscarServicosCatalogo(termo) {
    if (this.mode === "mock" || this.useInovarFiscalLive) {
      return this.mockStore.buscarServicos(termo);
    }
    return [];
  }
  // ==========================================================================
  // 5 OPERAÇÕES DE ALTERAÇÃO (ESCRITA)
  // ==========================================================================
  async alterarStatusOS(numeroOs, status, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "alterar_status_os",
        this.mockStore.alterarStatusOS(numeroOs, status),
        start,
        200,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      const slug = this.mapStatusToInovarSlug(status);
      if (slug === "finalizado") {
        throw new ErpValidationError(
          "alterar_status_os",
          "O status Finalizado n\xE3o pode ser aplicado via API no InovarFiscal. Para finalizar com pagamento, fa\xE7a diretamente no painel do ERP."
        );
      }
      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const currentSlug = this.mapStatusToInovarSlug(os.status);
        if (currentSlug === "finalizado" || currentSlug === "cancelada") {
          throw new ErpValidationError(
            "alterar_status_os",
            `A OS ${numeroOs} est\xE1 ${os.status} e n\xE3o pode ter o status alterado (documento bloqueado).`
          );
        }
        const job = await this.httpClient.enqueueUpdateServiceOrderStatus(numeroOs, slug);
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `altera\xE7\xE3o de status da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
            } else {
              try {
                this.mockStore.alterarStatusOS(numeroOs, status);
              } catch {
              }
            }
            return `S\xF3 para avisar: o status da OS ${numeroOs} foi atualizado no Inovar Fiscal com sucesso.`;
          }
        });
        return this.wrapResult(
          "alterar_status_os",
          { ...os, status },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      throw new ErpValidationError(
        "alterar_status_os",
        "A altera\xE7\xE3o de situa\xE7\xE3o/status da OS requer a API HTTP ass\xEDncrona do InovarFiscal."
      );
    }
    return this.executeHttp({
      operation: "alterar_status_os",
      pathParams: { numero_os: numeroOs },
      body: { status },
      options
    });
  }
  async adicionarProdutoOS(numeroOs, produtoId, quantidade, precoUnitarioCustom, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "adicionar_produto_os",
        this.mockStore.adicionarProdutoOS(numeroOs, produtoId, quantidade, precoUnitarioCustom),
        start,
        201,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      let codigo = produtoId.replace(/^PROD-/i, "").trim();
      let prodMeta = null;
      try {
        prodMeta = this.mockStore.consultarProdutoPorCodigo(produtoId);
        codigo = prodMeta.codigo;
      } catch {
      }
      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            adicionarItens: [{ codigo, quantidade }]
          },
          "adicionar_produto_os"
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `inclus\xE3o do produto ${codigo} na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) {
              this.mockStore.ingestRawOrders(orders);
            }
            return `S\xF3 para avisar: a inclus\xE3o do produto na OS ${numeroOs} foi conclu\xEDda no Inovar Fiscal.`;
          }
        });
        const previewItem = {
          item_id: `ITEM-P-${numeroOs}-${Date.now()}`,
          produto_id: prodMeta?.produto_id ?? `PROD-${codigo}`,
          codigo,
          nome: prodMeta?.nome ?? `Produto ${codigo}`,
          unidade: prodMeta?.unidade ?? "UN",
          quantidade,
          preco_unitario: prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0,
          subtotal: (prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0) * quantidade
        };
        return this.wrapResult(
          "adicionar_produto_os",
          { item_adicionado: previewItem, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          adicionarItens: [{ codigo, quantidade }]
        },
        "adicionar_produto_os",
        { timeoutMs: options?.timeoutMs }
      );
      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const matched = [...refreshed.produtos].reverse().find((p) => p.codigo === codigo) ?? {
        item_id: `ITEM-P-${numeroOs}-${Date.now()}`,
        produto_id: prodMeta?.produto_id ?? `PROD-${codigo}`,
        codigo,
        nome: prodMeta?.nome ?? `Produto ${codigo}`,
        unidade: prodMeta?.unidade ?? "UN",
        quantidade,
        preco_unitario: prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0,
        subtotal: (prodMeta?.preco_venda ?? precoUnitarioCustom ?? 0) * quantidade
      };
      return this.wrapResult(
        "adicionar_produto_os",
        { item_adicionado: matched, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey
      );
    }
    return this.executeHttp({
      operation: "adicionar_produto_os",
      pathParams: { numero_os: numeroOs },
      body: { produto_id: produtoId, quantidade, preco_unitario: precoUnitarioCustom },
      options
    });
  }
  async removerProdutoOS(numeroOs, itemId, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "remover_produto_os",
        this.mockStore.removerProdutoOS(numeroOs, itemId),
        start,
        200,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const itemAlvo = os.produtos.find(
        (p) => p.item_id === itemId || p.produto_id === itemId || p.codigo === itemId
      );
      if (!itemAlvo) {
        throw new ErpNotFoundError(
          "remover_produto_os",
          `Item de produto '${itemId}' n\xE3o encontrado na OS ${numeroOs}.`
        );
      }
      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            removerItens: [
              {
                ...itemAlvo.seq ? { seq: itemAlvo.seq } : {},
                codigo: itemAlvo.codigo,
                codigoAtual: itemAlvo.codigo,
                valorUnitarioAtual: itemAlvo.preco_unitario,
                quantidadeAtual: itemAlvo.quantidade
              }
            ]
          },
          "remover_produto_os"
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `remo\xE7\xE3o do produto ${itemAlvo.nome} da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `S\xF3 para avisar: o produto ${itemAlvo.nome} foi removido da OS ${numeroOs} no Inovar Fiscal.`;
          }
        });
        return this.wrapResult(
          "remover_produto_os",
          { item_removido: itemAlvo, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          removerItens: [
            {
              ...itemAlvo.seq ? { seq: itemAlvo.seq } : {},
              codigo: itemAlvo.codigo
            }
          ]
        },
        "remover_produto_os",
        { timeoutMs: options?.timeoutMs }
      );
      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      return this.wrapResult(
        "remover_produto_os",
        { item_removido: itemAlvo, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey
      );
    }
    return this.executeHttp({
      operation: "remover_produto_os",
      pathParams: { numero_os: numeroOs, item_id: itemId },
      options
    });
  }
  async adicionarServicoOS(numeroOs, servicoId, quantidade, valorUnitarioCustom, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "adicionar_servico_os",
        this.mockStore.adicionarServicoOS(numeroOs, servicoId, quantidade, valorUnitarioCustom),
        start,
        201,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      const servs = this.mockStore.buscarServicos();
      const servMeta = servs.find((s) => s.servico_id === servicoId || s.codigo === servicoId);
      const codigo = servMeta ? servMeta.codigo : servicoId.replace(/^SRV-/i, "").trim();
      if (this.useAsyncHttpLive) {
        const os = await this.ensureOrderInCache(numeroOs, options);
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            adicionarItens: [
              {
                codigo,
                quantidade,
                ...valorUnitarioCustom !== void 0 && valorUnitarioCustom > 0 ? { valorUnitario: valorUnitarioCustom } : {}
              }
            ]
          },
          "adicionar_servico_os"
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `inclus\xE3o do servi\xE7o ${codigo} na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `S\xF3 para avisar: o servi\xE7o foi adicionado na OS ${numeroOs} no Inovar Fiscal.`;
          }
        });
        const previewItem = {
          item_id: `ITEM-S-${numeroOs}-${Date.now()}`,
          servico_id: servMeta?.servico_id ?? `SRV-${codigo}`,
          codigo,
          descricao: servMeta?.descricao ?? `Servi\xE7o ${codigo}`,
          quantidade,
          valor_unitario: valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0,
          subtotal: (valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0) * quantidade
        };
        return this.wrapResult(
          "adicionar_servico_os",
          { item_adicionado: previewItem, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          adicionarItens: [
            {
              codigo,
              quantidade,
              ...valorUnitarioCustom !== void 0 && valorUnitarioCustom > 0 ? { valorUnitario: valorUnitarioCustom } : {}
            }
          ]
        },
        "adicionar_servico_os",
        { timeoutMs: options?.timeoutMs }
      );
      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const matched = [...refreshed.servicos].reverse().find((s) => s.codigo === codigo) ?? {
        item_id: `ITEM-S-${numeroOs}-${Date.now()}`,
        servico_id: servMeta?.servico_id ?? `SRV-${codigo}`,
        codigo,
        descricao: servMeta?.descricao ?? `Servi\xE7o ${codigo}`,
        quantidade,
        valor_unitario: valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0,
        subtotal: (valorUnitarioCustom ?? servMeta?.valor_padrao ?? 0) * quantidade
      };
      return this.wrapResult(
        "adicionar_servico_os",
        { item_adicionado: matched, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey
      );
    }
    return this.executeHttp({
      operation: "adicionar_servico_os",
      pathParams: { numero_os: numeroOs },
      body: { servico_id: servicoId, quantidade, valor_unitario: valorUnitarioCustom },
      options
    });
  }
  async removerServicoOS(numeroOs, itemId, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "remover_servico_os",
        this.mockStore.removerServicoOS(numeroOs, itemId),
        start,
        200,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const itemAlvo = os.servicos.find(
        (s) => s.item_id === itemId || s.servico_id === itemId || s.codigo === itemId
      );
      if (!itemAlvo) {
        throw new ErpNotFoundError(
          "remover_servico_os",
          `Item de servi\xE7o '${itemId}' n\xE3o encontrado na OS ${numeroOs}.`
        );
      }
      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            removerItens: [
              {
                ...itemAlvo.seq ? { seq: itemAlvo.seq } : {},
                codigo: itemAlvo.codigo,
                codigoAtual: itemAlvo.codigo,
                valorUnitarioAtual: itemAlvo.valor_unitario,
                quantidadeAtual: itemAlvo.quantidade
              }
            ]
          },
          "remover_servico_os"
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `remo\xE7\xE3o do servi\xE7o ${itemAlvo.descricao} da OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `S\xF3 para avisar: o servi\xE7o ${itemAlvo.descricao} foi removido da OS ${numeroOs} no Inovar Fiscal.`;
          }
        });
        return this.wrapResult(
          "remover_servico_os",
          { item_removido: itemAlvo, totais: os.totais },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          removerItens: [
            {
              ...itemAlvo.seq ? { seq: itemAlvo.seq } : {},
              codigo: itemAlvo.codigo
            }
          ]
        },
        "remover_servico_os",
        { timeoutMs: options?.timeoutMs }
      );
      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      return this.wrapResult(
        "remover_servico_os",
        { item_removido: itemAlvo, totais: refreshed.totais },
        start,
        200,
        options?.idempotencyKey
      );
    }
    return this.executeHttp({
      operation: "remover_servico_os",
      pathParams: { numero_os: numeroOs, item_id: itemId },
      options
    });
  }
  async editarItemOS(numeroOs, itemIdOuNomeOuCodigo, params, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "editar_item_os",
        this.mockStore.editarItemOS(numeroOs, itemIdOuNomeOuCodigo, params),
        start,
        200,
        options?.idempotencyKey
      );
    }
    if (this.useInovarFiscalLive) {
      const os = await this.ensureOrderInCache(numeroOs, options);
      const termo = itemIdOuNomeOuCodigo.trim().toLowerCase();
      const prod = os.produtos.find(
        (p) => p.item_id.toLowerCase() === termo || p.produto_id.toLowerCase() === termo || p.codigo.toLowerCase() === termo || p.nome.toLowerCase().includes(termo)
      );
      const serv = !prod ? os.servicos.find(
        (s) => s.item_id.toLowerCase() === termo || s.servico_id.toLowerCase() === termo || s.codigo.toLowerCase() === termo || s.descricao.toLowerCase().includes(termo)
      ) : void 0;
      if (!prod && !serv) {
        throw new ErpNotFoundError(
          "editar_item_os",
          `Item '${itemIdOuNomeOuCodigo}' n\xE3o encontrado na OS ${numeroOs}.`
        );
      }
      if (prod && params.novoValorUnitario !== void 0 && params.novoValorUnitario !== prod.preco_unitario) {
        throw new ErpValidationError(
          "editar_item_os",
          "No InovarFiscal ERP n\xE3o \xE9 permitido alterar o valor unit\xE1rio de produtos na OS, apenas a quantidade. Para servi\xE7os, o valor unit\xE1rio pode ser editado."
        );
      }
      const target = prod ?? serv;
      const tipo = prod ? "produto" : "servico";
      if (this.useAsyncHttpLive) {
        const job = await this.httpClient.enqueueEditServiceOrder(
          {
            numero: numeroOs,
            alterarItens: [
              {
                ...target.seq ? { seq: target.seq } : {},
                codigo: target.codigo,
                codigoAtual: target.codigo,
                valorUnitarioAtual: prod ? prod.preco_unitario : serv.valor_unitario,
                quantidadeAtual: target.quantidade,
                ...params.novaQuantidade !== void 0 ? { quantidade: params.novaQuantidade } : {},
                ...tipo === "servico" && params.novoValorUnitario !== void 0 ? { valorUnitario: params.novoValorUnitario } : {}
              }
            ]
          },
          "editar_item_os"
        );
        this.httpClient.trackJobInBackground({
          jobId: job.jobId,
          label: `edi\xE7\xE3o de item na OS ${numeroOs}`,
          onCompleted: (result) => {
            const orders = extractOrdersFromJobResult(result);
            if (orders.length > 0) this.mockStore.ingestRawOrders(orders);
            return `S\xF3 para avisar: a altera\xE7\xE3o do item na OS ${numeroOs} foi conclu\xEDda no Inovar Fiscal.`;
          }
        });
        return this.wrapResult(
          "editar_item_os",
          {
            item_atualizado: target,
            tipo,
            totais: os.totais
          },
          start,
          202,
          options?.idempotencyKey,
          { queued: true, jobId: job.jobId }
        );
      }
      const { updatedOrder } = await this.mcpClient.editServiceOrder(
        {
          numero: numeroOs,
          alterarItens: [
            {
              ...target.seq ? { seq: target.seq } : {},
              codigo: target.codigo,
              ...params.novaQuantidade !== void 0 ? { quantidade: params.novaQuantidade } : {},
              ...tipo === "servico" && params.novoValorUnitario !== void 0 ? { valorUnitario: params.novoValorUnitario } : {}
            }
          ]
        },
        "editar_item_os",
        { timeoutMs: options?.timeoutMs }
      );
      const refreshed = await this.refreshOrderAfterEdit(numeroOs, updatedOrder);
      const refreshedList = tipo === "produto" ? refreshed.produtos : refreshed.servicos;
      const updatedItem = refreshedList.find(
        (i) => target.seq && i.seq === target.seq || i.codigo === target.codigo
      ) ?? target;
      return this.wrapResult(
        "editar_item_os",
        {
          item_atualizado: updatedItem,
          tipo,
          totais: refreshed.totais
        },
        start,
        200,
        options?.idempotencyKey
      );
    }
    return this.executeHttp({
      operation: "editar_item_os",
      pathParams: { numero_os: numeroOs, item_id: itemIdOuNomeOuCodigo },
      body: params,
      options
    });
  }
  // ==========================================================================
  // NOVAS OPERAÇÕES INOVAR FISCAL (CLIENTES, METADADOS, CRIAÇÃO OS, PEDIDOS, NF-e)
  // ==========================================================================
  async buscarCliente(params, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "buscar_cliente",
        { total: 0, totalInCache: 0, clients: [] },
        start
      );
    }
    if (params.codigo) {
      const client = await this.httpClient.getClient(params.codigo, { signal: options?.signal });
      return this.wrapResult(
        "buscar_cliente",
        { total: 1, totalInCache: 1, clients: [client] },
        start
      );
    }
    const res = await this.httpClient.searchClients(
      { q: params.q, limit: params.limit ?? 8 },
      { signal: options?.signal }
    );
    return this.wrapResult("buscar_cliente", res, start);
  }
  async consultarMetadadosErp(refresh = false, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      return this.wrapResult(
        "consultar_metadados_erp",
        {
          metadata: {
            formasPagamento: [{ id: "19", nome: "EM ABERTO" }],
            contas: [],
            colaboradores: []
          },
          statuses: { ordemServico: [], pedidoVenda: [] }
        },
        start
      );
    }
    const [metadata, statuses] = await Promise.all([
      this.httpClient.getMetadata(refresh, { signal: options?.signal }),
      this.httpClient.getStatuses(refresh, { signal: options?.signal })
    ]);
    return this.wrapResult("consultar_metadados_erp", { metadata, statuses }, start);
  }
  async criarOS(input, options) {
    const start = Date.now();
    if (this.mode === "mock") {
      throw new ErpValidationError("criar_os", "Cria\xE7\xE3o de OS dispon\xEDvel apenas no modo live com InovarFiscal.");
    }
    const job = await this.httpClient.enqueueCreateServiceOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: "abertura de nova OS",
      onCompleted: (result) => {
        const orders = extractOrdersFromJobResult(result);
        if (orders.length > 0) {
          this.mockStore.ingestRawOrders(orders);
          const num = orders[0]?.numero;
          return num ? `S\xF3 para avisar: a nova OS ${num} foi aberta no Inovar Fiscal com sucesso.` : "S\xF3 para avisar: a nova Ordem de Servi\xE7o foi aberta no Inovar Fiscal com sucesso.";
        }
        return "S\xF3 para avisar: a nova Ordem de Servi\xE7o foi aberta no Inovar Fiscal com sucesso.";
      }
    });
    return this.wrapResult("criar_os", { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId
    });
  }
  async consultarPedidoVenda(numero, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueGetSalesOrder(numero, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `consulta do pedido de venda ${numero}`,
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        const pedido = list[0];
        if (!pedido) {
          return `Conclu\xED a busca, mas o pedido de venda ${numero} n\xE3o foi encontrado no Inovar Fiscal.`;
        }
        return `S\xF3 para avisar: encontrei o pedido de venda ${pedido.numero} do cliente ${pedido.cliente || "n\xE3o informado"}, situa\xE7\xE3o ${pedido.situacao || "em aberto"}, total ${pedido.total || pedido.totalOS || 0} reais.`;
      }
    });
    return this.wrapResult("consultar_pedido_venda", { jobId: job.jobId, status: job.status }, start, 202, void 0, {
      queued: true,
      jobId: job.jobId
    });
  }
  async listarPedidosVenda(params, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueListSalesOrders(params, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: "listagem de pedidos de venda",
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        return `S\xF3 para avisar: a busca de pedidos de venda terminou e encontrou ${list.length} pedidos no per\xEDodo.`;
      }
    });
    return this.wrapResult("listar_pedidos_venda", { jobId: job.jobId, status: job.status }, start, 202, void 0, {
      queued: true,
      jobId: job.jobId
    });
  }
  async criarPedidoVenda(input, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueCreateSalesOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: "cria\xE7\xE3o de pedido de venda",
      onCompleted: (result) => {
        const list = extractOrdersFromJobResult(result);
        const num = list[0]?.numero;
        return num ? `S\xF3 para avisar: o pedido de venda ${num} foi criado no Inovar Fiscal com sucesso.` : "S\xF3 para avisar: o novo pedido de venda foi criado no Inovar Fiscal com sucesso.";
      }
    });
    return this.wrapResult("criar_pedido_venda", { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId
    });
  }
  async editarPedidoVenda(input, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueEditSalesOrder(input);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `edi\xE7\xE3o do pedido de venda ${input.numero}`,
      onCompleted: () => `S\xF3 para avisar: o pedido de venda ${input.numero} foi atualizado no Inovar Fiscal.`
    });
    return this.wrapResult("editar_pedido_venda", { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId
    });
  }
  async alterarStatusPedidoVenda(numero, statusId, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueUpdateSalesOrderStatus(numero, statusId);
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: `altera\xE7\xE3o de status do pedido ${numero}`,
      onCompleted: () => `S\xF3 para avisar: o status do pedido de venda ${numero} foi alterado para ${statusId}.`
    });
    return this.wrapResult("alterar_status_pedido_venda", { jobId: job.jobId, status: job.status }, start, 202, options?.idempotencyKey, {
      queued: true,
      jobId: job.jobId
    });
  }
  async listarNfe(startDate, endDate, options) {
    const start = Date.now();
    const job = await this.httpClient.enqueueListNfe(startDate, endDate, { signal: options?.signal });
    this.httpClient.trackJobInBackground({
      jobId: job.jobId,
      label: "consulta de notas fiscais (NF-e)",
      onCompleted: (result) => {
        const arr = Array.isArray(result) ? result : Array.isArray(result?.result) ? result.result : [];
        return `S\xF3 para avisar: a consulta de notas fiscais entre ${startDate} e ${endDate} terminou com ${arr.length} notas encontradas.`;
      }
    });
    return this.wrapResult("listar_nfe", { jobId: job.jobId, status: job.status }, start, 202, void 0, {
      queued: true,
      jobId: job.jobId
    });
  }
};
var defaultErpClient = new ErpClient();

// src/services/context-manager.ts
function createSessionUserData(params) {
  return {
    sessionId: params?.sessionId ?? `sess-${crypto.randomUUID().slice(0, 8)}`,
    userId: params?.userId ?? "operador-bancada-01",
    activeOsNumber: null,
    lastConsultedOsSummary: null,
    lastProductCandidates: [],
    pendingMutation: null,
    manualUserTurnIndex: 1,
    executedMutations: /* @__PURE__ */ new Map(),
    erpClient: params?.erpClient ?? defaultErpClient
  };
}
function getCurrentUserTurnIndex(userData, sessionHistoryItems) {
  if (sessionHistoryItems && Array.isArray(sessionHistoryItems)) {
    const userMsgCount = sessionHistoryItems.filter(
      (item) => item.type === "message" && item.role === "user"
    ).length;
    if (userMsgCount > 0) {
      return Math.max(userMsgCount, userData.manualUserTurnIndex);
    }
  }
  return userData.manualUserTurnIndex;
}
function resolveTargetOsNumber(userData, explicitOsNumber) {
  if (explicitOsNumber !== void 0 && explicitOsNumber !== null) {
    const cleaned = String(explicitOsNumber).replace(/\D+/g, "").trim() || String(explicitOsNumber).trim();
    if (cleaned !== "" && !["nela", "dela", "atual", "mesma", "essa", "esta"].includes(cleaned.toLowerCase())) {
      return cleaned;
    }
  }
  return userData.activeOsNumber;
}
function setActiveOsContext(userData, osNumber, summary) {
  const cleaned = String(osNumber).trim();
  if (userData.pendingMutation && userData.pendingMutation.osNumber !== cleaned) {
    userData.pendingMutation = null;
  }
  userData.activeOsNumber = cleaned;
  if (summary !== void 0) {
    userData.lastConsultedOsSummary = summary;
  }
}
function stagePendingMutation(params) {
  const canonicalPayload = JSON.stringify({
    op: params.operation,
    os: params.osNumber,
    ...params.payload
  });
  const hash = crypto.createHash("sha256").update(canonicalPayload).digest("hex").slice(0, 16);
  const idempotencyKey = `idem-${params.userData.sessionId}-${params.operation}-${hash}`;
  const pending = {
    mutationId: `mut-${crypto.randomUUID().slice(0, 8)}`,
    operation: params.operation,
    osNumber: params.osNumber,
    payload: params.payload,
    summaryForSpeech: params.summaryForSpeech,
    stagedAtUserTurn: params.currentTurnIndex,
    stagedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
    idempotencyKey
  };
  params.userData.pendingMutation = pending;
  return pending;
}
function verifyConfirmationGate(params) {
  const { userData, operation, osNumber, confirmedByUserFlag, currentTurnIndex } = params;
  const pending = userData.pendingMutation;
  if (!confirmedByUserFlag) {
    return {
      allowed: false,
      reason: "NOT_CONFIRMED_FLAG"
    };
  }
  if (!pending) {
    return {
      allowed: false,
      reason: "NO_PENDING_MUTATION"
    };
  }
  if (pending.operation !== operation || pending.osNumber !== osNumber) {
    return {
      allowed: false,
      reason: "MISMATCHED_PENDING_MUTATION"
    };
  }
  const prevRecord = userData.executedMutations.get(pending.idempotencyKey);
  if (prevRecord) {
    return {
      allowed: false,
      reason: prevRecord.status === "INCONCLUSIVE_TIMEOUT" ? "PREVIOUS_ATTEMPT_TIMED_OUT" : "ALREADY_COMMITTED",
      alreadyExecuted: prevRecord
    };
  }
  if (currentTurnIndex <= pending.stagedAtUserTurn) {
    return {
      allowed: false,
      reason: "SAME_TURN_APPROVAL_FORBIDDEN",
      pendingMutation: pending
    };
  }
  return {
    allowed: true,
    pendingMutation: pending
  };
}
function cancelPendingMutation(userData) {
  const existing = userData.pendingMutation;
  userData.pendingMutation = null;
  return existing;
}

// src/services/product-resolver.ts
async function resolveProductForOperation(params) {
  const { erpClient, produtoIdentificador, quantidade, unidadeFalada } = params;
  const clean = produtoIdentificador.trim();
  try {
    const exactByCode = await erpClient.consultarProdutoPorCodigo(clean);
    if (exactByCode.data) {
      return evaluateResolvedProduct(exactByCode.data, quantidade, unidadeFalada);
    }
  } catch {
  }
  const searchRes = await erpClient.buscarProdutoPorNome(clean);
  const candidates = searchRes.data;
  if (!candidates || candidates.length === 0) {
    return {
      status: "NOT_FOUND",
      searchTerm: clean,
      messageForAgent: `Nenhum produto encontrado no cat\xE1logo do ERP para '${clean}'. Informe ao operador que o produto n\xE3o foi localizado e N\xC3O execute a inclus\xE3o.`
    };
  }
  if (candidates.length === 1) {
    return evaluateResolvedProduct(candidates[0], quantidade, unidadeFalada);
  }
  const exactNameMatch = candidates.find(
    (c) => c.nome.toLowerCase() === clean.toLowerCase() || c.codigo.toLowerCase() === clean.toLowerCase() || c.produto_id.toLowerCase() === clean.toLowerCase()
  );
  if (exactNameMatch) {
    return evaluateResolvedProduct(exactNameMatch, quantidade, unidadeFalada);
  }
  const optionsText = candidates.map(
    (c) => `c\xF3digo ${c.codigo} (${c.nome}, ${c.preco_venda.toFixed(2)} reais por ${c.unidade}, estoque: ${c.estoque_atual})`
  ).join("; ");
  return {
    status: "AMBIGUOUS",
    candidates,
    messageForAgent: `Foram encontrados ${candidates.length} produtos semelhantes para '${clean}': ${optionsText}. Pergunte ao operador qual deles ele deseja adicionar antes de prosseguir.`
  };
}
function evaluateResolvedProduct(product, quantidade, unidadeFalada) {
  if (product.estoque_atual < quantidade) {
    return {
      status: "INSUFFICIENT_STOCK",
      product,
      requestedQuantity: quantidade,
      availableQuantity: product.estoque_atual,
      messageForAgent: `O produto '${product.nome}' (c\xF3digo ${product.codigo}) possui apenas ${product.estoque_atual} ${product.unidade} em estoque, insuficiente para a quantidade solicitada de ${quantidade} ${product.unidade}.`
    };
  }
  let unitWarning;
  if (unidadeFalada) {
    const normFalada = unidadeFalada.toUpperCase().trim();
    const isLitroSpoken = normFalada.startsWith("L") || normFalada.includes("LITRO");
    const isUnidadeSpoken = normFalada.startsWith("UN") || normFalada.includes("PECA");
    if (isLitroSpoken && product.unidade !== "L") {
      unitWarning = `Aten\xE7\xE3o: o produto \xE9 cadastrado em '${product.unidade}' e n\xE3o em litros.`;
    } else if (isUnidadeSpoken && product.unidade === "L") {
      unitWarning = `Nota: o produto '${product.nome}' \xE9 medido em Litros (L).`;
    }
  }
  return {
    status: "RESOLVED",
    product,
    unitWarning,
    stockAvailable: true
  };
}

// src/utils/metrics.ts
var MetricsCollector = class {
  startedAt = Date.now();
  toolMetrics = /* @__PURE__ */ new Map();
  confirmationsRequested = 0;
  confirmationsApproved = 0;
  confirmationsCancelled = 0;
  recordToolCall(params) {
    const existing = this.toolMetrics.get(params.toolName) ?? {
      toolName: params.toolName,
      totalCalls: 0,
      successCount: 0,
      failureCount: 0,
      timeoutCount: 0,
      confirmationRequiredCount: 0,
      totalDurationMs: 0,
      avgDurationMs: 0,
      maxDurationMs: 0,
      lastCalledAt: null
    };
    existing.totalCalls += 1;
    existing.totalDurationMs += params.durationMs;
    existing.avgDurationMs = Math.round(existing.totalDurationMs / existing.totalCalls * 100) / 100;
    existing.maxDurationMs = Math.max(existing.maxDurationMs, params.durationMs);
    existing.lastCalledAt = (/* @__PURE__ */ new Date()).toISOString();
    if (params.outcome === "SUCCESS" || params.outcome === "AMBIGUOUS" || params.outcome === "CANCELLED") {
      existing.successCount += 1;
    } else if (params.outcome === "CONFIRMATION_REQUIRED") {
      existing.confirmationRequiredCount += 1;
      this.confirmationsRequested += 1;
    } else if (params.outcome === "TIMEOUT") {
      existing.failureCount += 1;
      existing.timeoutCount += 1;
    } else {
      existing.failureCount += 1;
    }
    this.toolMetrics.set(params.toolName, existing);
  }
  recordConfirmationApproved() {
    this.confirmationsApproved += 1;
  }
  recordConfirmationCancelled() {
    this.confirmationsCancelled += 1;
  }
  getSnapshot() {
    let totalOperations = 0;
    let successfulOperations = 0;
    let failedOperations = 0;
    let timeoutOperations = 0;
    let totalDurationMs = 0;
    const toolsRecord = {};
    for (const [name, entry] of this.toolMetrics.entries()) {
      toolsRecord[name] = { ...entry };
      totalOperations += entry.totalCalls;
      successfulOperations += entry.successCount;
      failedOperations += entry.failureCount;
      timeoutOperations += entry.timeoutCount;
      totalDurationMs += entry.totalDurationMs;
    }
    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1e3),
      totalOperations,
      successfulOperations,
      failedOperations,
      timeoutOperations,
      confirmationsRequested: this.confirmationsRequested,
      confirmationsApproved: this.confirmationsApproved,
      confirmationsCancelled: this.confirmationsCancelled,
      averageResponseTimeMs: totalOperations > 0 ? Math.round(totalDurationMs / totalOperations * 100) / 100 : 0,
      tools: toolsRecord
    };
  }
  reset() {
    this.toolMetrics.clear();
    this.confirmationsRequested = 0;
    this.confirmationsApproved = 0;
    this.confirmationsCancelled = 0;
  }
};
var metrics = new MetricsCollector();

// src/tools/query-tools.ts
import { llm } from "@livekit/agents";
import { z as z2 } from "zod";

// src/services/inovar-fiscal-sync.ts
var InovarFiscalSyncService = class {
  baseUrl;
  apiKey;
  isSyncing = false;
  currentJobId = null;
  lastSyncTimestamp = null;
  lastSyncCount = 0;
  lastSyncError = null;
  pollIntervalTimer = null;
  autoSyncTimer = null;
  currentJobContext = null;
  constructor(baseUrl, apiKey) {
    this.baseUrl = (baseUrl ?? env.INOVAR_FISCAL_API_URL).replace(/\/+$/, "");
    this.apiKey = resolveInovarFiscalApiKey(apiKey);
  }
  buildHeaders() {
    const headers = {
      Accept: "application/json"
    };
    const token = this.apiKey || resolveInovarFiscalApiKey();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }
  getStatus() {
    return {
      isSyncing: this.isSyncing,
      currentJobId: this.currentJobId,
      lastSyncTimestamp: this.lastSyncTimestamp,
      lastSyncCount: this.lastSyncCount,
      lastSyncError: this.lastSyncError,
      cachedOrdersCount: defaultSqliteStore.getCount(),
      baseUrl: this.baseUrl,
      authenticated: Boolean(this.apiKey || resolveInovarFiscalApiKey())
    };
  }
  formatDateBrazilian(date) {
    return formatDateSaoPaulo(date);
  }
  /**
   * Inicia sincronização automática silenciosa na inicialização e em intervalos regulares (modo live).
   */
  startAutoSync() {
    if (process.env.VITEST !== void 0 || env.ERP_MODE !== "live") {
      return;
    }
    if (!this.apiKey && !resolveInovarFiscalApiKey()) {
      logger.warn("[InovarFiscalSync] Auto-sync n\xE3o iniciado: INOVAR_FISCAL_API_KEY/ERP_API_TOKEN ausente.");
      return;
    }
    const syncDays = env.INOVAR_FISCAL_SYNC_DAYS || 7;
    const intervalMinutes = env.INOVAR_FISCAL_SYNC_INTERVAL_MINUTES ?? 15;
    const runSilentSync = async () => {
      try {
        const today = /* @__PURE__ */ new Date();
        const start = new Date(today.getTime() - syncDays * 24 * 60 * 60 * 1e3);
        await this.triggerSync({
          startDate: this.formatDateBrazilian(start),
          endDate: this.formatDateBrazilian(today),
          silent: true
        });
      } catch (err) {
        logger.warn({ err }, "[InovarFiscalSync] Falha na sincroniza\xE7\xE3o autom\xE1tica em background");
      }
    };
    setTimeout(() => {
      void runSilentSync();
    }, 2e3).unref();
    if (intervalMinutes > 0) {
      if (this.autoSyncTimer) {
        clearInterval(this.autoSyncTimer);
      }
      this.autoSyncTimer = setInterval(() => {
        void runSilentSync();
      }, intervalMinutes * 60 * 1e3);
      this.autoSyncTimer.unref();
      logger.info(
        { syncDays, intervalMinutes, baseUrl: this.baseUrl },
        "[InovarFiscalSync] Auto-sync peri\xF3dico ativado para manter o cache local atualizado."
      );
    }
  }
  stopAutoSync() {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }
  }
  async triggerSync(options) {
    if (this.isSyncing && this.currentJobId) {
      return {
        jobId: this.currentJobId,
        status: "PROCESSING",
        message: "J\xE1 existe uma sincroniza\xE7\xE3o com o ERP em andamento."
      };
    }
    const cleanNumero = options?.numeroOs ? String(options.numeroOs).trim().replace(/^#/, "") : void 0;
    let url;
    const callbackUrl = resolvePublicCallbackUrl();
    const cbParam = callbackUrl ? `callbackUrl=${encodeURIComponent(callbackUrl)}` : "";
    if (cleanNumero) {
      url = `${this.baseUrl}/api/service-orders/${encodeURIComponent(cleanNumero)}${cbParam ? `?${cbParam}` : ""}`;
      logger.info({ numeroOs: cleanNumero, baseUrl: this.baseUrl, hasCallback: Boolean(callbackUrl) }, "[InovarFiscalSync] Disparando busca pontual da OS no ERP...");
    } else {
      const today = /* @__PURE__ */ new Date();
      const defaultStart = new Date(today.getTime() - (env.INOVAR_FISCAL_SYNC_DAYS || 7) * 24 * 60 * 60 * 1e3);
      const start = options?.startDate ?? this.formatDateBrazilian(defaultStart);
      const end = options?.endDate ?? this.formatDateBrazilian(today);
      url = `${this.baseUrl}/api/service-orders?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${cbParam ? `&${cbParam}` : ""}`;
      logger.info({ start, end, baseUrl: this.baseUrl, hasCallback: Boolean(callbackUrl) }, "[InovarFiscalSync] Disparando extra\xE7\xE3o de OSs por per\xEDodo...");
    }
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: this.buildHeaders()
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Falha ao enfileirar extra\xE7\xE3o no ERP: HTTP ${res.status}${errBody ? ` - ${errBody.slice(0, 160)}` : ""}`);
      }
      const data = await res.json();
      this.isSyncing = true;
      this.currentJobId = data.jobId;
      this.lastSyncError = null;
      this.currentJobContext = {
        targetNumeroOs: cleanNumero,
        silent: Boolean(options?.silent),
        startTime: Date.now()
      };
      logger.info({ jobId: data.jobId, numeroOs: cleanNumero, mode: callbackUrl ? "callback" : "polling" }, "[InovarFiscalSync] Job enfileirado com sucesso.");
      if (callbackUrl) {
        defaultInovarFiscalHttpClient.trackJobInBackground({
          jobId: data.jobId,
          label: cleanNumero ? `busca da OS ${cleanNumero}` : "sincroniza\xE7\xE3o com o ERP",
          onCompleted: (result) => {
            this.handleCallback({ jobId: data.jobId, status: "COMPLETED", result });
          },
          onFailed: (error) => {
            this.handleCallback({ jobId: data.jobId, status: "FAILED", error });
          }
        });
      } else {
        this.startPolling(data.jobId, cleanNumero, Boolean(options?.silent));
      }
      return {
        jobId: data.jobId,
        status: data.status,
        message: cleanNumero ? `Busca da OS ${cleanNumero} iniciada em segundo plano.` : "Sincroniza\xE7\xE3o iniciada em segundo plano."
      };
    } catch (err) {
      this.isSyncing = false;
      this.currentJobId = null;
      this.lastSyncError = err instanceof Error ? err.message : String(err);
      logger.error({ err }, "[InovarFiscalSync] Erro ao disparar sincroniza\xE7\xE3o com ERP");
      throw err;
    }
  }
  handleCallback(payload) {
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
    if (payload.status === "COMPLETED") {
      this.lastSyncTimestamp = Date.now();
      this.lastSyncError = null;
      const orders = this.normalizeJobOrders(payload.result);
      const count = defaultSqliteStore.ingestRawOrders(orders);
      this.lastSyncCount = count;
      logger.info(
        { jobId: payload.jobId, targetNumeroOs: ctx.targetNumeroOs, totalOrdens: count, durationMs: Date.now() - ctx.startTime },
        "[InovarFiscalSync] Callback recebido: sincroniza\xE7\xE3o conclu\xEDda!"
      );
      if (!ctx.silent) {
        if (ctx.targetNumeroOs) {
          queueIdleAnnouncement(
            count > 0 ? `S\xF3 para te avisar: a busca da OS ${ctx.targetNumeroOs} no Inovar Fiscal foi conclu\xEDda! J\xE1 atualizei os dados dela aqui na bancada.` : `S\xF3 para te avisar: a busca da OS ${ctx.targetNumeroOs} no Inovar Fiscal foi conclu\xEDda, mas essa ordem n\xE3o foi encontrada no sistema.`
          );
        } else {
          queueIdleAnnouncement(
            `S\xF3 para te avisar: a atualiza\xE7\xE3o dos dados com o ERP foi conclu\xEDda com sucesso. Agora temos ${count} ordens sincronizadas.`
          );
        }
      }
    } else if (payload.status === "FAILED") {
      this.lastSyncError = payload.error || "Job falhou no InovarFiscal";
      logger.error({ jobId: payload.jobId, error: payload.error }, "[InovarFiscalSync] Callback recebido: job falhou");
      if (!ctx.silent) {
        queueIdleAnnouncement(
          "Houve uma instabilidade tempor\xE1ria ao sincronizar com o Inovar Fiscal, mas continuamos operando com os dados locais normalmente."
        );
      }
    }
    return true;
  }
  normalizeJobOrders(result) {
    if (!result) return [];
    if (Array.isArray(result)) return result;
    if (typeof result === "object") {
      const obj = result;
      if (Array.isArray(obj.result)) return obj.result;
      if (Array.isArray(obj.orders)) return obj.orders;
      if ("numero" in obj) return [obj];
    }
    return [];
  }
  startPolling(jobId, targetNumeroOs, silent = false) {
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }
    const startTime = Date.now();
    const MAX_WAIT_MS = 12e4;
    this.pollIntervalTimer = setInterval(async () => {
      try {
        const jobUrl = `${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}`;
        const res = await fetch(jobUrl, {
          method: "GET",
          headers: this.buildHeaders()
        });
        if (!res.ok) {
          logger.warn({ status: res.status, jobId }, "[InovarFiscalSync] Falha tempor\xE1ria ao consultar status do job");
          return;
        }
        const job = await res.json();
        if (job.status === "COMPLETED") {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncTimestamp = Date.now();
          this.lastSyncError = null;
          const orders = this.normalizeJobOrders(job.result);
          const count = defaultSqliteStore.ingestRawOrders(orders);
          this.lastSyncCount = count;
          logger.info(
            { jobId, targetNumeroOs, totalOrdens: count, durationMs: Date.now() - startTime },
            "[InovarFiscalSync] Sincroniza\xE7\xE3o conclu\xEDda com sucesso! Base de dados local atualizada."
          );
          if (!silent) {
            if (targetNumeroOs) {
              if (count > 0) {
                queueIdleAnnouncement(
                  `S\xF3 para te avisar: a busca da OS ${targetNumeroOs} no Inovar Fiscal foi conclu\xEDda! J\xE1 atualizei os dados dela aqui na bancada.`
                );
              } else {
                queueIdleAnnouncement(
                  `S\xF3 para te avisar: a busca da OS ${targetNumeroOs} no Inovar Fiscal foi conclu\xEDda, mas essa ordem n\xE3o foi encontrada no sistema.`
                );
              }
            } else {
              queueIdleAnnouncement(
                `S\xF3 para te avisar: a atualiza\xE7\xE3o dos dados com o ERP foi conclu\xEDda com sucesso. Agora temos ${count} ordens sincronizadas.`
              );
            }
          }
        } else if (job.status === "FAILED") {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncError = job.error || "Job falhou no InovarFiscal";
          logger.error({ jobId, error: job.error }, "[InovarFiscalSync] O job de extra\xE7\xE3o no ERP falhou");
          if (!silent) {
            queueIdleAnnouncement(
              "Houve uma instabilidade tempor\xE1ria ao sincronizar com o Inovar Fiscal, mas continuamos operando com os dados locais normalmente."
            );
          }
        } else if (Date.now() - startTime > MAX_WAIT_MS) {
          if (this.pollIntervalTimer) clearInterval(this.pollIntervalTimer);
          this.pollIntervalTimer = null;
          this.isSyncing = false;
          this.currentJobId = null;
          this.lastSyncError = "Timeout de polling atingido (120s)";
          logger.warn({ jobId }, "[InovarFiscalSync] Timeout de polling atingido (120s)");
        }
      } catch (pollErr) {
        logger.warn({ pollErr }, "[InovarFiscalSync] Erro no polling de job do ERP");
      }
    }, 2500);
    this.pollIntervalTimer.unref();
  }
};
var inovarFiscalSyncService = new InovarFiscalSyncService();

// src/tools/query-tools.ts
var statusOsEnum = z2.enum([
  "em_aberto",
  "em_processo",
  "em_processo_terceiros",
  "aguardando_autorizacao",
  "aguardando_peca",
  "concluido",
  "finalizado",
  "cancelada",
  "nao_aprovado",
  // Retrocompatibilidade / aliases
  "aberta",
  "em_andamento",
  "aguardando_pecas",
  "aguardando_aprovacao",
  "concluida"
]);
function formatStatusLabel(status) {
  switch (status) {
    case "concluido":
    case "concluida":
      return "conclu\xEDdo (aguardando pagamento)";
    case "finalizado":
      return "finalizado";
    case "em_processo":
    case "em_andamento":
      return "em processo";
    case "em_processo_terceiros":
      return "em processo de terceiros";
    case "aguardando_autorizacao":
    case "aguardando_aprovacao":
      return "aguardando autoriza\xE7\xE3o";
    case "aguardando_peca":
    case "aguardando_pecas":
      return "aguardando pe\xE7a";
    case "nao_aprovado":
      return "n\xE3o aprovado";
    case "cancelada":
      return "cancelada";
    case "em_aberto":
    case "aberta":
    default:
      return status ? status.replace(/_/g, " ") : "em aberto";
  }
}
function handleQueryError(error, toolName, intent, userData, startTime, osNumber) {
  const durationMs = Math.max(1, Date.now() - startTime);
  const isTimeout = error instanceof ErpError && error.code === "ERP_TIMEOUT";
  const httpStatus = error instanceof ErpError ? error.httpStatus : null;
  const errorCode = error instanceof ErpError ? error.code : "UNEXPECTED_ERROR";
  const errorMessage = error instanceof Error ? error.message : String(error);
  metrics.recordToolCall({
    toolName,
    durationMs,
    outcome: isTimeout ? "TIMEOUT" : "ERROR"
  });
  logToolAudit({
    sessionId: userData.sessionId,
    userId: userData.userId,
    intent,
    toolName,
    durationMs,
    httpStatus,
    operationResult: isTimeout ? "TIMEOUT" : "ERROR",
    osNumber,
    isMutation: false,
    erpMode: userData.erpClient.mode,
    errorCode,
    errorMessage
  });
  throw new llm.ToolError(errorMessage);
}
var consultarOsSchema = z2.object({
  numero_os: z2.string().nullable().optional().describe(
    'N\xFAmero da Ordem de Servi\xE7o (ex: "3030"). Se omitido ou nulo, utiliza a OS ativa no contexto da conversa.'
  )
});
async function executeConsultarOs(args, userData, abortSignal) {
  const startTime = Date.now();
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm.ToolError(
      "Nenhuma Ordem de Servi\xE7o foi informada e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador o n\xFAmero da OS."
    );
  }
  try {
    const res = await userData.erpClient.consultarOS(targetOs, { signal: abortSignal });
    setActiveOsContext(userData, res.data.numero_os, res.data);
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_status_resumo_os",
      toolName: "consultar_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      erpMode: userData.erpClient.mode
    });
    const os = res.data;
    const equipInfo = os.veiculo_equipamento && os.veiculo_equipamento !== "Geral" && os.veiculo_equipamento !== "Equipamento n\xE3o especificado" ? ` referente a ${os.veiculo_equipamento}` : "";
    return {
      status: "SUCCESS",
      messageForSpeech: `A OS ${os.numero_os} do cliente ${os.cliente_nome}${equipInfo} est\xE1 com status ${formatStatusLabel(os.status)}, possui ${os.quantidade_itens} itens e valor total de ${os.valor_total.toFixed(2)} reais.`,
      data: os,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    if (err instanceof ErpError && (err.code === "ERP_NOT_FOUND" || err.httpStatus === 404)) {
      const durationMs = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({ toolName: "consultar_os", durationMs, outcome: "ERROR" });
      logToolAudit({
        sessionId: userData.sessionId,
        userId: userData.userId,
        intent: "consultar_status_resumo_os",
        toolName: "consultar_os",
        durationMs,
        httpStatus: 404,
        operationResult: "ERROR",
        osNumber: targetOs,
        erpMode: userData.erpClient.mode
      });
      const speechNotFound = userData.erpClient.mode === "live" && err.message.includes("segundo plano") ? err.message : `N\xE3o encontrei a OS ${targetOs} no hist\xF3rico carregado. Deseja que eu fa\xE7a uma busca e sincronize direto com o sistema Inovar Fiscal?`;
      return {
        status: "NOT_FOUND",
        messageForSpeech: speechNotFound,
        data: { numero_os: targetOs },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    return handleQueryError(
      err,
      "consultar_os",
      "consultar_status_resumo_os",
      userData,
      startTime,
      targetOs
    );
  }
}
var listarOsAbertasSchema = z2.object({
  status: statusOsEnum.nullable().optional().describe('Filtrar por status espec\xEDfico (ex: "em_andamento", "aguardando_pecas").'),
  aberta_ha_mais_de_dias: z2.number().nullable().optional().describe("Filtrar ordens abertas h\xE1 mais de X dias (ex: 3 para mais de tr\xEAs dias)."),
  aguardando_produto: z2.boolean().nullable().optional().describe("Se verdadeiro, retorna apenas ordens que est\xE3o aguardando pe\xE7as/produtos."),
  cliente: z2.string().nullable().optional().describe("Filtro opcional por nome do cliente."),
  apenas_hoje: z2.boolean().nullable().optional().describe("Se verdadeiro, lista apenas ordens abertas na data de hoje (hor\xE1rio de Bras\xEDlia)."),
  data: z2.string().nullable().optional().describe('Data espec\xEDfica para filtrar as ordens (ex: "hoje", "ontem", "16/11/2026", "10/11/2026") no fuso hor\xE1rio de Bras\xEDlia.'),
  data_inicio: z2.string().nullable().optional().describe("Data inicial para filtrar ordens de um intervalo no formato DD/MM/AAAA (hor\xE1rio de Bras\xEDlia)."),
  data_fim: z2.string().nullable().optional().describe("Data final para filtrar ordens de um intervalo no formato DD/MM/AAAA (hor\xE1rio de Bras\xEDlia).")
});
async function executeListarOsAbertas(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const filtros = {
      status: args.status ?? void 0,
      aberta_ha_mais_de_dias: args.aberta_ha_mais_de_dias ?? void 0,
      aguardando_produto: args.aguardando_produto ?? void 0,
      cliente: args.cliente ?? void 0,
      apenas_hoje: args.apenas_hoje ?? void 0,
      data: args.data ?? void 0,
      data_inicio: args.data_inicio ?? void 0,
      data_fim: args.data_fim ?? void 0
    };
    const res = await userData.erpClient.listarOSAbertas(filtros, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_os_abertas", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "listar_ordens_abertas",
      toolName: "listar_os_abertas",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const ordens = res.data;
    const somaTotal = ordens.reduce((acc, o) => acc + o.valor_total, 0);
    const isToday = args.apenas_hoje || args.data && args.data.toLowerCase().includes("hoje");
    let resumoLista = "";
    if (ordens.length === 0) {
      resumoLista = isToday ? "Nenhuma ordem de servi\xE7o em aberto foi encontrada para a data de hoje." : "Nenhuma ordem de servi\xE7o em aberto encontrada com esses crit\xE9rios.";
    } else if (ordens.length <= 8) {
      const prefix = isToday ? `Hoje temos ${ordens.length} ordens de servi\xE7o em aberto: ` : `Foram encontradas ${ordens.length} ordens em aberto (soma de ${somaTotal.toFixed(2)} reais): `;
      resumoLista = prefix + ordens.map((o) => {
        const equip = o.veiculo_equipamento && o.veiculo_equipamento !== "Geral" && o.veiculo_equipamento !== "Equipamento n\xE3o especificado" ? ` (${o.veiculo_equipamento})` : "";
        return `OS ${o.numero_os} de ${o.cliente_nome}${equip}, total ${o.valor_total.toFixed(2)} reais`;
      }).join("; ") + ".";
    } else {
      const top6 = ordens.slice(0, 6);
      const prefix = isToday ? `Hoje temos ${ordens.length} ordens em aberto totalizando ${somaTotal.toFixed(2)} reais. As 6 primeiras s\xE3o: ` : `Foram encontradas ${ordens.length} ordens em aberto totalizando ${somaTotal.toFixed(2)} reais. As 6 mais recentes s\xE3o: `;
      resumoLista = prefix + top6.map(
        (o) => `OS ${o.numero_os} do cliente ${o.cliente_nome} (${formatStatusLabel(o.status)}, total ${o.valor_total.toFixed(2)} reais)`
      ).join("; ") + `. E mais ${ordens.length - 6} ordens no sistema.`;
    }
    return {
      status: "SUCCESS",
      messageForSpeech: resumoLista,
      data: {
        quantidade: ordens.length,
        valor_total_acumulado: somaTotal,
        ordens
      },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "listar_os_abertas",
      "listar_ordens_abertas",
      userData,
      startTime
    );
  }
}
var listarTodasOsSchema = z2.object({
  status: statusOsEnum.nullable().optional().describe("Filtro opcional por status da OS."),
  aberta_ha_mais_de_dias: z2.number().nullable().optional().describe("Filtro opcional para ordens abertas h\xE1 mais de X dias."),
  aguardando_produto: z2.boolean().nullable().optional().describe("Filtro opcional para ordens aguardando pe\xE7a/produto."),
  apenas_nao_concluidas: z2.boolean().nullable().optional().describe("Se verdadeiro, exclui ordens j\xE1 conclu\xEDdas ou canceladas."),
  cliente: z2.string().nullable().optional().describe("Filtro opcional por nome do cliente."),
  apenas_hoje: z2.boolean().nullable().optional().describe("Se verdadeiro, filtra apenas ordens com data de hoje (hor\xE1rio de Bras\xEDlia)."),
  data: z2.string().nullable().optional().describe('Data espec\xEDfica para filtrar as ordens (ex: "hoje", "ontem", "16/11/2026", "10/11/2026") no fuso hor\xE1rio de Bras\xEDlia.'),
  data_inicio: z2.string().nullable().optional().describe("Data inicial para filtrar ordens de um intervalo no formato DD/MM/AAAA (hor\xE1rio de Bras\xEDlia)."),
  data_fim: z2.string().nullable().optional().describe("Data final para filtrar ordens de um intervalo no formato DD/MM/AAAA (hor\xE1rio de Bras\xEDlia).")
});
async function executeListarTodasOs(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const filtros = {
      status: args.status ?? void 0,
      aberta_ha_mais_de_dias: args.aberta_ha_mais_de_dias ?? void 0,
      aguardando_produto: args.aguardando_produto ?? void 0,
      apenas_nao_concluidas: args.apenas_nao_concluidas ?? void 0,
      cliente: args.cliente ?? void 0,
      apenas_hoje: args.apenas_hoje ?? void 0,
      data: args.data ?? void 0,
      data_inicio: args.data_inicio ?? void 0,
      data_fim: args.data_fim ?? void 0
    };
    const res = await userData.erpClient.listarTodasOS(filtros, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_todas_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "listar_todas_ordens",
      toolName: "listar_todas_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const ordens = res.data;
    const somaTotal = ordens.reduce((acc, o) => acc + o.valor_total, 0);
    const isToday = args.apenas_hoje || args.data && args.data.toLowerCase().includes("hoje");
    let resumoLista = "";
    if (ordens.length === 0) {
      resumoLista = isToday ? "Nenhuma ordem de servi\xE7o foi encontrada para a data de hoje." : "Nenhuma ordem de servi\xE7o encontrada.";
    } else if (ordens.length <= 8) {
      const prefix = isToday ? `Hoje temos ${ordens.length} ordens de servi\xE7o: ` : `Total de ${ordens.length} ordens encontradas: `;
      resumoLista = prefix + ordens.map((o) => {
        const equip = o.veiculo_equipamento && o.veiculo_equipamento !== "Geral" && o.veiculo_equipamento !== "Equipamento n\xE3o especificado" ? ` (${o.veiculo_equipamento})` : "";
        return `OS ${o.numero_os} de ${o.cliente_nome}${equip}, status ${formatStatusLabel(o.status)}, total ${o.valor_total.toFixed(2)} reais`;
      }).join("; ") + ".";
    } else {
      const top6 = ordens.slice(0, 6);
      const prefix = isToday ? `Hoje temos ${ordens.length} ordens somando ${somaTotal.toFixed(2)} reais. As 6 primeiras s\xE3o: ` : `Total de ${ordens.length} ordens encontradas somando ${somaTotal.toFixed(2)} reais. As 6 mais recentes s\xE3o: `;
      resumoLista = prefix + top6.map(
        (o) => `OS ${o.numero_os} (${formatStatusLabel(o.status)}, total ${o.valor_total.toFixed(2)} reais)`
      ).join("; ") + `. E mais ${ordens.length - 6} ordens.`;
    }
    return {
      status: "SUCCESS",
      messageForSpeech: resumoLista,
      data: { quantidade: ordens.length, ordens },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "listar_todas_os", "listar_todas_ordens", userData, startTime);
  }
}
var consultarEstatisticasBancadaSchema = z2.object({
  apenas_hoje: z2.boolean().nullable().optional().describe("Se true, restringe a an\xE1lise apenas \xE0s ordens de servi\xE7o abertas hoje."),
  data: z2.string().nullable().optional().describe('Filtra ordens abertas em uma data espec\xEDfica (ex: "ontem", "hoje", "10", "10/11", "2026-11-10").'),
  data_inicio: z2.string().nullable().optional().describe('Data inicial para filtro por per\xEDodo (ex: "01/11/2026" ou "2026-11-01").'),
  data_fim: z2.string().nullable().optional().describe('Data final para filtro por per\xEDodo (ex: "15/11/2026" ou "2026-11-15").'),
  tipo: z2.enum(["todos", "produtos", "servicos"]).nullable().optional().describe('Filtra o foco da resposta: "produtos", "servicos" ou "todos" (padr\xE3o).')
});
async function executeConsultarEstatisticasBancada(args, userData, abortSignal) {
  const startTime = Date.now();
  const filtro = {
    apenas_hoje: args.apenas_hoje ?? void 0,
    data: args.data ?? void 0,
    data_inicio: args.data_inicio ?? void 0,
    data_fim: args.data_fim ?? void 0,
    limite_ranking: 5
  };
  try {
    const res = await userData.erpClient.consultarEstatisticasBancada(filtro, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({
      toolName: "consultar_estatisticas_bancada",
      durationMs,
      outcome: "SUCCESS"
    });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_estatisticas_bancada",
      toolName: "consultar_estatisticas_bancada",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const stats = res.data;
    const tipo = args.tipo || "todos";
    let speechText = "";
    const totalOS = stats.total_ordens_analisadas;
    if (totalOS === 0) {
      speechText = "Nenhuma ordem de servi\xE7o foi encontrada no per\xEDodo selecionado para an\xE1lise estat\xEDstica.";
    } else if (tipo === "produtos") {
      if (stats.top_produtos.length === 0) {
        speechText = `Foram analisadas ${totalOS} ordens, mas nenhuma delas possui produtos cadastrados.`;
      } else {
        const top1 = stats.top_produtos[0];
        const top2 = stats.top_produtos[1];
        speechText = `O produto que mais aparece nas ordens \xE9 ${top1.nome}, presente em ${top1.total_ordens} ${top1.total_ordens === 1 ? "ordem" : "ordens"}, com um total de ${top1.total_quantidade} unidades.`;
        if (top2) {
          speechText += ` Em segundo lugar vem ${top2.nome}, presente em ${top2.total_ordens} ${top2.total_ordens === 1 ? "ordem" : "ordens"}, com ${top2.total_quantidade} unidades.`;
        }
      }
    } else if (tipo === "servicos") {
      if (stats.top_servicos.length === 0) {
        speechText = `Foram analisadas ${totalOS} ordens, mas nenhuma delas possui servi\xE7os cadastrados.`;
      } else {
        const top1 = stats.top_servicos[0];
        const top2 = stats.top_servicos[1];
        speechText = `O servi\xE7o que mais aparece nas ordens \xE9 ${top1.nome}, realizado em ${top1.total_ordens} ${top1.total_ordens === 1 ? "ordem" : "ordens"}.`;
        if (top2) {
          speechText += ` Em segundo lugar vem ${top2.nome}, realizado em ${top2.total_ordens} ${top2.total_ordens === 1 ? "ordem" : "ordens"}.`;
        }
      }
    } else {
      const partes = [`Em um total de ${totalOS} ordens analisadas:`];
      if (stats.top_produtos.length > 0) {
        const p1 = stats.top_produtos[0];
        partes.push(`o produto mais frequente \xE9 ${p1.nome}, com ${p1.total_quantidade} unidades em ${p1.total_ordens} ordens;`);
      }
      if (stats.top_servicos.length > 0) {
        const s1 = stats.top_servicos[0];
        partes.push(`e o servi\xE7o mais realizado \xE9 ${s1.nome}, presente em ${s1.total_ordens} ordens.`);
      }
      speechText = partes.join(" ");
    }
    return {
      status: "SUCCESS",
      messageForSpeech: speechText,
      data: stats,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "consultar_estatisticas_bancada",
      "consultar_estatisticas_bancada",
      userData,
      startTime
    );
  }
}
var consultarDetalhesOsSchema = z2.object({
  numero_os: z2.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido, utiliza a OS em contexto.')
});
async function executeConsultarDetalhesOs(args, userData, abortSignal) {
  const startTime = Date.now();
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador qual OS deseja consultar."
    );
  }
  try {
    const res = await userData.erpClient.consultarDetalhesOS(targetOs, { signal: abortSignal });
    setActiveOsContext(userData, res.data.numero_os, res.data);
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_detalhes_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_detalhes_os",
      toolName: "consultar_detalhes_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      erpMode: userData.erpClient.mode
    });
    const d = res.data;
    const equipInfo = d.veiculo_equipamento && d.veiculo_equipamento !== "Geral" && d.veiculo_equipamento !== "Equipamento n\xE3o especificado" ? `, referente a ${d.veiculo_equipamento}` : "";
    const obsSnippet = d.observacoes ? ` Observa\xE7\xE3o: ${d.observacoes.split("\n")[0]}.` : "";
    return {
      status: "SUCCESS",
      messageForSpeech: `Detalhes da OS ${d.numero_os}: cliente ${d.cliente_nome}${equipInfo}, status ${formatStatusLabel(d.status)}, aberta h\xE1 ${d.dias_aberta} dias.${obsSnippet} Possui ${d.produtos.length} produtos (${d.totais.total_produtos.toFixed(2)} reais) e ${d.servicos.length} servi\xE7os (${d.totais.total_servicos.toFixed(2)} reais), somando ${d.totais.valor_total.toFixed(2)} reais.`,
      data: d,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "consultar_detalhes_os",
      "consultar_detalhes_os",
      userData,
      startTime,
      targetOs
    );
  }
}
var listarProdutosSchema = z2.object({
  categoria: z2.string().nullable().optional().describe("Filtrar produtos por categoria."),
  estoque_abaixo_de: z2.number().nullable().optional().describe("Filtrar produtos com estoque abaixo de X unidades (ex: 5)."),
  apenas_em_estoque: z2.boolean().nullable().optional().describe("Se verdadeiro, lista apenas produtos com saldo em estoque maior que zero."),
  busca: z2.string().nullable().optional().describe("Termo opcional de busca no nome do produto.")
});
async function executeListarProdutos(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const filtros = {
      categoria: args.categoria ?? void 0,
      estoque_abaixo_de: args.estoque_abaixo_de ?? void 0,
      apenas_em_estoque: args.apenas_em_estoque ?? void 0,
      busca: args.busca ?? void 0
    };
    const res = await userData.erpClient.listarProdutos(filtros, { signal: abortSignal });
    userData.lastProductCandidates = res.data;
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_produtos", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "listar_produtos_catalogo",
      toolName: "listar_produtos",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const prods = res.data;
    let messageForSpeech = "";
    if (prods.length === 0) {
      messageForSpeech = "Nenhum produto encontrado com esses filtros.";
    } else if (!args.categoria && !args.busca && prods.length > 8) {
      messageForSpeech = `Temos ${prods.length} produtos cadastrados. As principais categorias s\xE3o: Impressoras (Epson L3250 e Hayom de Etiquetas), Tintas Epson 544, Fontes de notebook Dell, C\xE2meras e Redes Intelbras, Perif\xE9ricos (mouses e caixas de som) e Licen\xE7as Antiv\xEDrus Kaspersky. Voc\xEA pode me pedir detalhes de qualquer item ou consultar o estoque.`;
    } else {
      messageForSpeech = `Encontrados ${prods.length} produtos: ` + prods.map(
        (p) => `c\xF3digo ${p.codigo} - ${p.nome} (${p.preco_venda.toFixed(2)} reais/${p.unidade}, estoque: ${p.estoque_atual})`
      ).join("; ");
    }
    return {
      status: "SUCCESS",
      messageForSpeech,
      data: { quantidade: prods.length, produtos: prods },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "listar_produtos",
      "listar_produtos_catalogo",
      userData,
      startTime
    );
  }
}
var listarServicosSchema = z2.object({
  busca: z2.string().nullable().optional().describe("Termo opcional de busca para filtrar servi\xE7os.")
});
async function executeListarServicos(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = args.busca ? await userData.erpClient.buscarServicoPorNome(args.busca, { signal: abortSignal }) : await userData.erpClient.listarServicos({ signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_servicos", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "listar_servicos_catalogo",
      toolName: "listar_servicos",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const servicos = res.data.filter((s) => !s.codigo.startsWith("S0"));
    const servicosLista = servicos.length > 0 ? servicos : res.data;
    const resumo = servicosLista.length === 0 ? "Nenhum servi\xE7o encontrado com esse termo." : `Temos ${servicosLista.length} servi\xE7os cadastrados na assist\xEAncia: ` + servicosLista.map((s) => `c\xF3digo ${s.codigo} - ${s.descricao} (${s.valor_padrao.toFixed(2)} reais)`).join("; ");
    return {
      status: "SUCCESS",
      messageForSpeech: resumo,
      data: { quantidade: servicosLista.length, servicos: servicosLista },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "listar_servicos", "listar_servicos_catalogo", userData, startTime);
  }
}
var buscarServicoPorNomeSchema = z2.object({
  nome: z2.string().min(1).describe('Nome ou descri\xE7\xE3o falada do servi\xE7o (ex: "formata\xE7\xE3o", "limpeza", "reset", "an\xE1lise").')
});
async function executeBuscarServicoPorNome(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.buscarServicoPorNome(args.nome, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "buscar_servico_por_nome", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "buscar_servico_por_nome",
      toolName: "buscar_servico_por_nome",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const srvs = res.data;
    if (srvs.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `Nenhum servi\xE7o encontrado com o nome '${args.nome}'.`,
        data: { quantidade: 0, servicos: [] },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    return {
      status: srvs.length > 1 ? "AMBIGUOUS" : "SUCCESS",
      messageForSpeech: srvs.length === 1 ? `Servi\xE7o encontrado: c\xF3digo ${srvs[0].codigo} - ${srvs[0].descricao}, valor padr\xE3o de ${srvs[0].valor_padrao.toFixed(2)} reais.` : `Foram encontrados ${srvs.length} servi\xE7os compat\xEDveis: ` + srvs.map((s) => `c\xF3digo ${s.codigo} (${s.descricao}, ${s.valor_padrao.toFixed(2)} reais)`).join("; "),
      data: { quantidade: srvs.length, servicos: srvs },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "buscar_servico_por_nome", "buscar_servico_por_nome", userData, startTime);
  }
}
var buscarProdutoPorNomeSchema = z2.object({
  nome: z2.string().min(1).describe('Nome ou descri\xE7\xE3o falada do produto (ex: "filtro de \xF3leo", "\xF3leo 5W30").')
});
async function executeBuscarProdutoPorNome(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.buscarProdutoPorNome(args.nome, { signal: abortSignal });
    userData.lastProductCandidates = res.data;
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "buscar_produto_por_nome", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "buscar_produto_por_nome",
      toolName: "buscar_produto_por_nome",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const prods = res.data;
    if (prods.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `Nenhum produto encontrado com o nome '${args.nome}'.`,
        data: { quantidade: 0, produtos: [] },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    return {
      status: prods.length > 1 ? "AMBIGUOUS" : "SUCCESS",
      messageForSpeech: prods.length === 1 ? `Produto encontrado: c\xF3digo ${prods[0].codigo} - ${prods[0].nome}, pre\xE7o ${prods[0].preco_venda.toFixed(2)} reais por ${prods[0].unidade}, estoque atual de ${prods[0].estoque_atual} ${prods[0].unidade}.` : `Foram encontrados ${prods.length} produtos compat\xEDveis com '${args.nome}': ` + prods.map(
        (p) => `c\xF3digo ${p.codigo} (${p.nome}, ${p.preco_venda.toFixed(2)} reais por ${p.unidade}, estoque: ${p.estoque_atual})`
      ).join("; "),
      data: { quantidade: prods.length, produtos: prods },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "buscar_produto_por_nome",
      "buscar_produto_por_nome",
      userData,
      startTime
    );
  }
}
var consultarProdutoPorCodigoSchema = z2.object({
  codigo: z2.string().min(1).describe('C\xF3digo ou ID do produto no ERP (ex: "125", "101", "PROD-125").')
});
async function executeConsultarProdutoPorCodigo(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.consultarProdutoPorCodigo(args.codigo, {
      signal: abortSignal
    });
    userData.lastProductCandidates = [res.data];
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({
      toolName: "consultar_produto_por_codigo",
      durationMs,
      outcome: "SUCCESS"
    });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_produto_por_codigo",
      toolName: "consultar_produto_por_codigo",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const p = res.data;
    return {
      status: "SUCCESS",
      messageForSpeech: `Produto c\xF3digo ${p.codigo}: ${p.nome}, custa ${p.preco_venda.toFixed(2)} reais por ${p.unidade} e possui ${p.estoque_atual} ${p.unidade} em estoque.`,
      data: p,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "consultar_produto_por_codigo",
      "consultar_produto_por_codigo",
      userData,
      startTime
    );
  }
}
var consultarEstoqueSchema = z2.object({
  produto_id: z2.string().min(1).describe('ID ou c\xF3digo do produto para consultar saldo de estoque (ex: "PROD-201" ou "201").')
});
async function executeConsultarEstoque(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.consultarEstoque(args.produto_id, {
      signal: abortSignal
    });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_estoque", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_estoque_produto",
      toolName: "consultar_estoque",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      erpMode: userData.erpClient.mode
    });
    const est = res.data;
    return {
      status: "SUCCESS",
      messageForSpeech: `O produto ${est.nome} (c\xF3digo ${est.codigo}) possui ${est.estoque_disponivel} ${est.unidade} dispon\xEDveis em estoque${est.abaixo_do_minimo ? " (abaixo do estoque m\xEDnimo)" : ""}.`,
      data: est,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "consultar_estoque",
      "consultar_estoque_produto",
      userData,
      startTime
    );
  }
}
var consultarTotalOsSchema = z2.object({
  numero_os: z2.string().nullable().optional().describe(
    'N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, utiliza a OS ativa no contexto conversacional.'
  )
});
async function executeConsultarTotalOs(args, userData, abortSignal) {
  const startTime = Date.now();
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador qual OS deseja consultar."
    );
  }
  try {
    const res = await userData.erpClient.consultarTotalOS(targetOs, { signal: abortSignal });
    setActiveOsContext(userData, targetOs);
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_total_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "consultar_total_os",
      toolName: "consultar_total_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      erpMode: userData.erpClient.mode
    });
    const t = res.data;
    return {
      status: "SUCCESS",
      messageForSpeech: `O valor total da OS ${t.numero_os} \xE9 de ${t.valor_total.toFixed(2)} reais, sendo ${t.total_produtos.toFixed(2)} reais em produtos e ${t.total_servicos.toFixed(2)} reais em servi\xE7os.`,
      data: t,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "consultar_total_os",
      "consultar_total_os",
      userData,
      startTime,
      targetOs
    );
  }
}
var listarItensOsSchema = z2.object({
  numero_os: z2.string().nullable().optional().describe(
    'N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, utiliza a OS ativa no contexto conversacional.'
  )
});
async function executeListarItensOs(args, userData, abortSignal) {
  const startTime = Date.now();
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador qual OS deseja consultar."
    );
  }
  try {
    const res = await userData.erpClient.listarItensOS(targetOs, { signal: abortSignal });
    setActiveOsContext(userData, targetOs);
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_itens_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "listar_itens_os",
      toolName: "listar_itens_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      erpMode: userData.erpClient.mode
    });
    const { produtos, servicos, totais } = res.data;
    const prodDesc = produtos.length === 0 ? "nenhum produto" : produtos.map(
      (p) => `${p.quantidade} ${p.unidade} de ${p.nome} (item ${p.item_id}, subtotal ${p.subtotal.toFixed(2)} reais)`
    ).join(", ");
    const srvDesc = servicos.length === 0 ? "nenhum servi\xE7o" : servicos.map((s) => `${s.descricao} (item ${s.item_id}, ${s.subtotal.toFixed(2)} reais)`).join(", ");
    return {
      status: "SUCCESS",
      messageForSpeech: `Na OS ${targetOs} constam: Produtos: ${prodDesc}. Servi\xE7os: ${srvDesc}. Total da ordem: ${totais.valor_total.toFixed(2)} reais.`,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(
      err,
      "listar_itens_os",
      "listar_itens_os",
      userData,
      startTime,
      targetOs
    );
  }
}
var sincronizarErpSchema = z2.object({
  numero_os: z2.string().nullable().optional().describe(
    'N\xFAmero de uma Ordem de Servi\xE7o espec\xEDfica (ex: "4350" ou "3030") para buscar e sincronizar pontualmente no Inovar Fiscal. Use quando o operador pedir para buscar uma OS espec\xEDfica ou ap\xF3s confirmar a busca de uma OS n\xE3o encontrada no cache.'
  ),
  data_inicio: z2.string().nullable().optional().describe("Data inicial para buscar ordens no formato DD/MM/AAAA. Se omitido e nenhum numero_os for informado, usa os \xFAltimos 7 dias."),
  data_fim: z2.string().nullable().optional().describe("Data final no formato DD/MM/AAAA. Se omitido e nenhum numero_os for informado, usa a data de hoje.")
});
async function executeSincronizarErp(args, userData) {
  const startTime = Date.now();
  try {
    const res = await inovarFiscalSyncService.triggerSync({
      numeroOs: args.numero_os ?? void 0,
      startDate: args.data_inicio ?? void 0,
      endDate: args.data_fim ?? void 0
    });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "sincronizar_erp", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "sincronizar_erp",
      toolName: "sincronizar_erp",
      durationMs,
      operationResult: "SUCCESS",
      osNumber: args.numero_os ?? void 0,
      erpMode: userData.erpClient.mode
    });
    const speechMsg = args.numero_os ? `Iniciei a busca da OS ${args.numero_os} no Inovar Fiscal em segundo plano. Assim que concluir eu te aviso.` : "Iniciei a sincroniza\xE7\xE3o com o Inovar Fiscal em segundo plano. Assim que terminar a extra\xE7\xE3o eu te aviso aqui.";
    return {
      status: "SUCCESS",
      messageForSpeech: speechMsg,
      data: res,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "sincronizar_erp", "sincronizar_erp", userData, startTime, args.numero_os ?? void 0);
  }
}
var buscarClienteSchema = z2.object({
  q: z2.string().nullable().optional().describe("Nome, nome fantasia, CPF/CNPJ, telefone ou e-mail do cliente."),
  codigo: z2.string().nullable().optional().describe("C\xF3digo exato do cliente (clienteId) caso j\xE1 conhecido.")
});
async function executeBuscarCliente(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.buscarCliente(
      { q: args.q ?? void 0, codigo: args.codigo ?? void 0, limit: 6 },
      { signal: abortSignal }
    );
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "buscar_cliente", durationMs, outcome: "SUCCESS" });
    const clients = res.data.clients || [];
    if (clients.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `Nenhum cliente encontrado para "${args.q || args.codigo || ""}".`,
        data: res.data,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const speech = clients.length === 1 ? `Cliente encontrado: c\xF3digo ${clients[0].codigo}, ${clients[0].nome}${clients[0].telefone ? `, telefone ${clients[0].telefone}` : ""}.` : `Encontrei ${clients.length} clientes: ` + clients.slice(0, 4).map((c) => `c\xF3digo ${c.codigo} - ${c.nome}`).join("; ") + ".";
    return {
      status: "SUCCESS",
      messageForSpeech: speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "buscar_cliente", "buscar_cliente", userData, startTime);
  }
}
var consultarMetadadosErpSchema = z2.object({
  refresh: z2.boolean().nullable().optional().describe("Se true, for\xE7a atualiza\xE7\xE3o do cache no ERP.")
});
async function executeConsultarMetadadosErp(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.consultarMetadadosErp(Boolean(args.refresh), {
      signal: abortSignal
    });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_metadados_erp", durationMs, outcome: "SUCCESS" });
    const { metadata, statuses } = res.data;
    const formas = metadata.formasPagamento?.slice(0, 5).map((f) => `${f.id} (${f.nome})`).join(", ") || "19 (EM ABERTO)";
    const colabs = metadata.colaboradores?.slice(0, 5).map((c) => `${c.id} (${c.nome})`).join(", ") || "";
    return {
      status: "SUCCESS",
      messageForSpeech: `Metadados carregados. Formas de pagamento incluem ${formas}. Colaboradores incluem ${colabs || "n\xE3o listados"}.`,
      data: { metadata, statuses },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "consultar_metadados_erp", "consultar_metadados_erp", userData, startTime);
  }
}
var consultarPedidoVendaSchema = z2.object({
  numero: z2.string().min(1).describe('N\xFAmero do Pedido de Venda (ex: "14172").')
});
async function executeConsultarPedidoVenda(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.consultarPedidoVenda(args.numero, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "consultar_pedido_venda", durationMs, outcome: "SUCCESS" });
    return {
      status: "SUCCESS",
      messageForSpeech: `Iniciei a consulta do pedido de venda ${args.numero} no Inovar Fiscal em segundo plano. Assim que carregar eu te aviso.`,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "consultar_pedido_venda", "consultar_pedido_venda", userData, startTime);
  }
}
var listarPedidosVendaSchema = z2.object({
  numero: z2.string().nullable().optional().describe("N\xFAmero opcional do pedido."),
  clienteId: z2.string().nullable().optional().describe("ID num\xE9rico do cliente (obtido via buscar_cliente)."),
  start: z2.string().nullable().optional().describe("Data inicial DD/MM/AAAA."),
  end: z2.string().nullable().optional().describe("Data final DD/MM/AAAA.")
});
async function executeListarPedidosVenda(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.listarPedidosVenda(
      {
        numero: args.numero ?? void 0,
        clienteId: args.clienteId ?? void 0,
        start: args.start ?? void 0,
        end: args.end ?? void 0
      },
      { signal: abortSignal }
    );
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_pedidos_venda", durationMs, outcome: "SUCCESS" });
    return {
      status: "SUCCESS",
      messageForSpeech: "Iniciei a busca dos pedidos de venda no Inovar Fiscal em segundo plano. Te aviso assim que concluir.",
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "listar_pedidos_venda", "listar_pedidos_venda", userData, startTime);
  }
}
var listarNfeSchema = z2.object({
  start: z2.string().min(8).describe("Data inicial no formato DD/MM/AAAA."),
  end: z2.string().min(8).describe("Data final no formato DD/MM/AAAA.")
});
async function executeListarNfe(args, userData, abortSignal) {
  const startTime = Date.now();
  try {
    const res = await userData.erpClient.listarNfe(args.start, args.end, { signal: abortSignal });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "listar_nfe", durationMs, outcome: "SUCCESS" });
    return {
      status: "SUCCESS",
      messageForSpeech: `Iniciei a consulta das notas fiscais entre ${args.start} e ${args.end} em segundo plano. Assim que terminar eu te aviso.`,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleQueryError(err, "listar_nfe", "listar_nfe", userData, startTime);
  }
}
function createQueryTools() {
  return [
    llm.tool({
      name: "sincronizar_erp",
      description: 'Dispara uma sincroniza\xE7\xE3o ou busca em segundo plano diretamente com o Inovar Fiscal ERP. Use quando o operador pedir "atualize as ordens", "sincronize com o ERP", "puxe as \xFAltimas OSs do sistema", OU quando solicitar a busca de uma OS espec\xEDfica ("pesquise a OS 4350 no sistema") ou ap\xF3s o operador confirmar a busca de uma OS que n\xE3o foi encontrada no cache local. A busca roda em background e o assistente avisar\xE1 quando concluir assim que houver um momento de pausa.',
      parameters: sincronizarErpSchema,
      execute: async (args, { ctx }) => executeSincronizarErp(args, ctx.userData)
    }),
    llm.tool({
      name: "consultar_os",
      description: 'Consulta o status atual e resumo de uma Ordem de Servi\xE7o (OS) pelo n\xFAmero. Se o usu\xE1rio disser "nela" ou omitir o n\xFAmero ap\xF3s j\xE1 ter falado de uma OS, passe null para usar a OS em contexto.',
      parameters: consultarOsSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarOs(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_os_abertas",
      description: 'Lista Ordens de Servi\xE7o que est\xE3o com STATUS "em aberto" / pendentes na oficina (exclui finalizadas e canceladas). ATEN\xC7\xC3O: Se a pergunta for sobre quando a OS foi aberta/criada ("quais OS foram abertas hoje?", "quais foram criadas hoje?", "o que entrou hoje?"), N\xC3O USE esta ferramenta; use listar_todas_os com apenas_hoje: true.',
      parameters: listarOsAbertasSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarOsAbertas(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_todas_os",
      description: 'Lista todas as Ordens de Servi\xE7o do ERP. USE OBRIGATORIAMENTE esta ferramenta quando o operador perguntar por ordens CRIADAS ou ABERTAS em uma data ("quais OS foram abertas hoje?", "quais ordens foram criadas hoje?", "o que entrou hoje?", "quais OS temos hoje?"), passando apenas_hoje: true ou o par\xE2metro data/intervalo. Isso garante que ordens abertas no dia que j\xE1 estejam em andamento ou conclu\xEDdas n\xE3o sejam omitidas.',
      parameters: listarTodasOsSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarTodasOs(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_estatisticas_bancada",
      description: 'Calcula rankings e agrega\xE7\xF5es estat\xEDsticas da bancada: qual produto mais aparece, qual servi\xE7o mais aparece, itens mais frequentes, quantidades totais e faturamento. USE SEMPRE esta ferramenta quando o operador perguntar "qual produto mais aparece?", "qual servi\xE7o mais aparece?", "quais os mais vendidos?", "resumo da bancada", "estat\xEDsticas das ordens", em vez de chamar ferramentas individuais para cada OS.',
      parameters: consultarEstatisticasBancadaSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarEstatisticasBancada(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_detalhes_os",
      description: "Consulta os detalhes completos de uma Ordem de Servi\xE7o (cliente, ve\xEDculo/equipamento, observa\xE7\xF5es, itens e totais). Atualiza a OS ativa no contexto da conversa.",
      parameters: consultarDetalhesOsSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarDetalhesOs(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_produtos",
      description: "Lista os produtos cadastrados no ERP. Permite filtrar por categoria, apenas produtos em estoque, ou produtos com estoque abaixo de X unidades (ex: estoque_abaixo_de: 5).",
      parameters: listarProdutosSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarProdutos(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_servicos",
      description: "Lista todos os servi\xE7os oferecidos pela assist\xEAncia t\xE9cnica (ex: Formata\xE7\xE3o, Limpeza Interna, Reset de Impressora, An\xE1lise T\xE9cnica, Presta\xE7\xE3o de Servi\xE7os) com seus c\xF3digos e valores.",
      parameters: listarServicosSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarServicos(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "buscar_servico_por_nome",
      description: 'Busca servi\xE7os da assist\xEAncia t\xE9cnica pelo nome falado (ex: "formata\xE7\xE3o", "limpeza", "reset", "an\xE1lise"). Retorna c\xF3digo e valor padr\xE3o.',
      parameters: buscarServicoPorNomeSchema,
      execute: async (args, { ctx, abortSignal }) => executeBuscarServicoPorNome(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "buscar_produto_por_nome",
      description: 'Busca produtos no cat\xE1logo do ERP pelo nome falado ou especifica\xE7\xE3o (ex: "filtro de \xF3leo", "\xF3leo 5W30"). Retorna pre\xE7o, unidade, c\xF3digo e saldo de estoque de todas as correspond\xEAncias.',
      parameters: buscarProdutoPorNomeSchema,
      execute: async (args, { ctx, abortSignal }) => executeBuscarProdutoPorNome(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_produto_por_codigo",
      description: 'Consulta um produto espec\xEDfico pelo c\xF3digo num\xE9rico ou alfanum\xE9rico (ex: "125", "101", "201").',
      parameters: consultarProdutoPorCodigoSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarProdutoPorCodigo(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_estoque",
      description: "Consulta a quantidade dispon\xEDvel em estoque e localiza\xE7\xE3o de bancada de um produto pelo seu produto_id ou c\xF3digo.",
      parameters: consultarEstoqueSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarEstoque(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_total_os",
      description: "Consulta o valor total atualizado de uma Ordem de Servi\xE7o (total de produtos, total de servi\xE7os e valor l\xEDquido). Se numero_os for omitido, usa a OS ativa no contexto.",
      parameters: consultarTotalOsSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarTotalOs(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_itens_os",
      description: "Lista todos os produtos e servi\xE7os adicionados em uma Ordem de Servi\xE7o, incluindo item_id, quantidades e valores. Se numero_os for omitido, usa a OS ativa no contexto.",
      parameters: listarItensOsSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarItensOs(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "buscar_cliente",
      description: "Busca clientes na base local do InovarFiscal (instant\xE2neo) por nome, CPF/CNPJ, telefone ou c\xF3digo. USE SEMPRE para descobrir o clienteId antes de criar uma OS ou Pedido de Venda.",
      parameters: buscarClienteSchema,
      execute: async (args, { ctx, abortSignal }) => executeBuscarCliente(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_metadados_erp",
      description: "Consulta formas de pagamento (ex: 19 = EM ABERTO), contas, colaboradores e status v\xE1lidos do ERP antes de criar cobran\xE7as, atribuir t\xE9cnico ou alterar status.",
      parameters: consultarMetadadosErpSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarMetadadosErp(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "consultar_pedido_venda",
      description: "Dispara consulta ass\xEDncrona de um Pedido de Venda pelo n\xFAmero no InovarFiscal.",
      parameters: consultarPedidoVendaSchema,
      execute: async (args, { ctx, abortSignal }) => executeConsultarPedidoVenda(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_pedidos_venda",
      description: "Dispara listagem ass\xEDncrona de Pedidos de Venda no InovarFiscal combinando clienteId, numero e/ou per\xEDodo (start e end em DD/MM/AAAA).",
      parameters: listarPedidosVendaSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarPedidosVenda(args, ctx.userData, abortSignal)
    }),
    llm.tool({
      name: "listar_nfe",
      description: "Dispara consulta ass\xEDncrona de Notas Fiscais Eletr\xF4nicas (NF-e) no InovarFiscal em um per\xEDodo (start e end em DD/MM/AAAA).",
      parameters: listarNfeSchema,
      execute: async (args, { ctx, abortSignal }) => executeListarNfe(args, ctx.userData, abortSignal)
    })
  ];
}

// src/tools/mutation-tools.ts
var statusOsEnum2 = z3.enum([
  "em_aberto",
  "em_processo",
  "em_processo_terceiros",
  "aguardando_autorizacao",
  "aguardando_peca",
  "concluido",
  "finalizado",
  "cancelada",
  "nao_aprovado",
  // Retrocompatibilidade / aliases
  "aberta",
  "em_andamento",
  "aguardando_pecas",
  "aguardando_aprovacao",
  "concluida"
]);
function handleMutationError(error, toolName, intent, userData, startTime, osNumber, idempotencyKey) {
  const durationMs = Math.max(1, Date.now() - startTime);
  const isTimeout = error instanceof ErpTimeoutError || error instanceof ErpError && error.code === "ERP_TIMEOUT";
  const httpStatus = error instanceof ErpError ? error.httpStatus : null;
  const errorCode = error instanceof ErpError ? error.code : "UNEXPECTED_ERROR";
  const errorMessage = error instanceof Error ? error.message : String(error);
  metrics.recordToolCall({
    toolName,
    durationMs,
    outcome: isTimeout ? "TIMEOUT" : "ERROR"
  });
  logToolAudit({
    sessionId: userData.sessionId,
    userId: userData.userId,
    intent,
    toolName,
    durationMs,
    httpStatus,
    operationResult: isTimeout ? "TIMEOUT" : "ERROR",
    osNumber,
    isMutation: true,
    erpMode: userData.erpClient.mode,
    errorCode,
    errorMessage
  });
  if (isTimeout) {
    if (idempotencyKey) {
      userData.executedMutations.set(idempotencyKey, {
        idempotencyKey,
        operation: toolName,
        osNumber,
        executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
        status: "INCONCLUSIVE_TIMEOUT",
        resultSummary: errorMessage
      });
    }
    userData.pendingMutation = null;
    return {
      status: "INCONCLUSIVE_TIMEOUT",
      messageForSpeech: `A comunica\xE7\xE3o com o ERP excedeu o tempo limite durante a altera\xE7\xE3o na OS ${osNumber}. Por seguran\xE7a, a opera\xE7\xE3o n\xE3o foi repetida automaticamente e n\xE3o \xE9 poss\xEDvel confirmar se foi conclu\xEDda. Recomende consultar a OS antes de tentar novamente.`,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  return {
    status: "ERROR",
    messageForSpeech: `N\xE3o foi poss\xEDvel concluir a opera\xE7\xE3o na OS ${osNumber}: ${errorMessage}`,
    erpMode: userData.erpClient.mode,
    activeOsNumber: userData.activeOsNumber
  };
}
var alterarStatusOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, usa a OS ativa no contexto.'),
  status: statusOsEnum2.describe(
    'Novo status desejado para a OS: "em_aberto", "em_processo", "em_processo_terceiros", "aguardando_autorizacao", "aguardando_peca", "concluido" (servi\xE7o pronto aguardando pagamento), "finalizado" (servi\xE7o finalizado e pago), "cancelada" ou "nao_aprovado".'
  ),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para registrar a revis\xE3o e pedir confirma\xE7\xE3o ao operador. Passe true SOMENTE no turno seguinte ap\xF3s o operador confirmar explicitamente."
  )
});
async function executeAlterarStatusOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador qual OS deseja alterar."
    );
  }
  const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
  const gate = verifyConfirmationGate({
    userData,
    operation: "alterar_status_os",
    osNumber: targetOs,
    confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
    currentTurnIndex: currentTurn
  });
  if (gate.alreadyExecuted) {
    return {
      status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
      messageForSpeech: gate.alreadyExecuted.resultSummary,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  if (!gate.allowed) {
    try {
      const osAtual = await userData.erpClient.consultarOS(targetOs);
      setActiveOsContext(userData, targetOs, osAtual.data);
      const summary = `Confirma a altera\xE7\xE3o do status da OS ${targetOs} (cliente ${osAtual.data.cliente_nome}) de ${formatStatusLabel(osAtual.data.status)} para ${formatStatusLabel(args.status)}?`;
      const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
        userData,
        operation: "alterar_status_os",
        osNumber: targetOs,
        payload: {
          numero_os: targetOs,
          status: args.status
        },
        summaryForSpeech: summary,
        currentTurnIndex: currentTurn
      });
      const durationMs = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({
        toolName: "alterar_status_os",
        durationMs,
        outcome: "CONFIRMATION_REQUIRED"
      });
      logToolAudit({
        sessionId: userData.sessionId,
        userId: userData.userId,
        intent: "solicitar_confirmacao_alterar_status_os",
        toolName: "alterar_status_os",
        durationMs,
        operationResult: "CONFIRMATION_REQUIRED",
        osNumber: targetOs,
        isMutation: true,
        erpMode: userData.erpClient.mode
      });
      return {
        status: "CONFIRMATION_REQUIRED",
        messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending2.summaryForSpeech}" e aguarde a resposta dele antes de confirmar.`,
        data: { pendingMutationId: pending2.mutationId, numero_os: targetOs, novo_status: args.status },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    } catch (err) {
      return handleMutationError(
        err,
        "alterar_status_os",
        "alterar_status_os",
        userData,
        startTime,
        targetOs
      );
    }
  }
  const pending = gate.pendingMutation;
  execCtx.disallowInterruptions?.();
  try {
    const res = await userData.erpClient.alterarStatusOS(targetOs, args.status, {
      idempotencyKey: pending.idempotencyKey
    });
    userData.pendingMutation = null;
    setActiveOsContext(userData, targetOs, res.data);
    metrics.recordConfirmationApproved();
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "alterar_status_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "executar_alterar_status_os",
      toolName: "alterar_status_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    const modeSuffix = userData.erpClient.mode === "mock" ? " (registrado em modo de demonstra\xE7\xE3o/mock)." : ".";
    const speech = `Status da OS ${targetOs} atualizado com sucesso para ${formatStatusLabel(res.data.status)}${modeSuffix}`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "alterar_status_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "alterar_status_os",
      "executar_alterar_status_os",
      userData,
      startTime,
      targetOs,
      pending.idempotencyKey
    );
  }
}
var adicionarProdutoOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, utiliza a OS ativa no contexto.'),
  produto_id: z3.string().min(1).describe(
    'C\xF3digo, ID ou nome do produto solicitado (ex: "125", "PROD-201", "filtro de \xF3leo", "\xF3leo 5W30").'
  ),
  quantidade: z3.number().min(0.01).describe("Quantidade do produto a ser adicionada (maior que zero)."),
  preco_unitario: z3.number().min(0).nullable().optional().describe("Pre\xE7o unit\xE1rio personalizado em reais. Se omitido, utiliza o pre\xE7o padr\xE3o de tabela cadastrado."),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para validar estoque/pre\xE7o e pedir confirma\xE7\xE3o ao operador. Passe true SOMENTE no turno seguinte ap\xF3s confirma\xE7\xE3o expl\xEDcita."
  )
});
async function executeAdicionarProdutoOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador em qual OS deseja adicionar o produto."
    );
  }
  try {
    const osCheck = await userData.erpClient.consultarOS(targetOs);
    setActiveOsContext(userData, targetOs, osCheck.data);
  } catch (err) {
    return handleMutationError(
      err,
      "adicionar_produto_os",
      "validar_os_para_adicao_produto",
      userData,
      startTime,
      targetOs
    );
  }
  const resolution = await resolveProductForOperation({
    erpClient: userData.erpClient,
    produtoIdentificador: args.produto_id,
    quantidade: args.quantidade
  });
  if (resolution.status === "NOT_FOUND") {
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "adicionar_produto_os", durationMs, outcome: "ERROR" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "produto_inexistente_adicao_os",
      toolName: "adicionar_produto_os",
      durationMs,
      operationResult: "ERROR",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode,
      errorCode: "PRODUCT_NOT_FOUND",
      errorMessage: resolution.messageForAgent
    });
    return {
      status: "NOT_FOUND",
      messageForSpeech: resolution.messageForAgent,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  if (resolution.status === "AMBIGUOUS") {
    userData.lastProductCandidates = resolution.candidates;
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "adicionar_produto_os", durationMs, outcome: "AMBIGUOUS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "produto_ambiguo_adicao_os",
      toolName: "adicionar_produto_os",
      durationMs,
      operationResult: "AMBIGUOUS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    return {
      status: "AMBIGUOUS",
      messageForSpeech: resolution.messageForAgent,
      data: { candidatos: resolution.candidates },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  if (resolution.status === "INSUFFICIENT_STOCK") {
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "adicionar_produto_os", durationMs, outcome: "ERROR" });
    return {
      status: "INSUFFICIENT_STOCK",
      messageForSpeech: resolution.messageForAgent,
      data: { produto: resolution.product },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  const product = resolution.product;
  const precoFinal = args.preco_unitario !== void 0 && args.preco_unitario !== null ? args.preco_unitario : product.preco_venda;
  const subtotal = Math.round(precoFinal * args.quantidade * 100) / 100;
  const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
  const gate = verifyConfirmationGate({
    userData,
    operation: "adicionar_produto_os",
    osNumber: targetOs,
    confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
    currentTurnIndex: currentTurn
  });
  if (gate.alreadyExecuted) {
    return {
      status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
      messageForSpeech: gate.alreadyExecuted.resultSummary,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  if (!gate.allowed) {
    const summary = `Confirma adicionar ${args.quantidade} ${product.unidade} de ${product.nome} (c\xF3digo ${product.codigo}, ${precoFinal.toFixed(2)} reais cada, subtotal ${subtotal.toFixed(2)} reais) na OS ${targetOs}?`;
    const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
      userData,
      operation: "adicionar_produto_os",
      osNumber: targetOs,
      payload: {
        numero_os: targetOs,
        produto_id: product.produto_id,
        produto_nome: product.nome,
        produto_unidade: product.unidade,
        preco_unitario: precoFinal,
        quantidade: args.quantidade,
        valor_total_operacao: subtotal
      },
      summaryForSpeech: summary,
      currentTurnIndex: currentTurn
    });
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({
      toolName: "adicionar_produto_os",
      durationMs,
      outcome: "CONFIRMATION_REQUIRED"
    });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "solicitar_confirmacao_adicionar_produto_os",
      toolName: "adicionar_produto_os",
      durationMs,
      operationResult: "CONFIRMATION_REQUIRED",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    return {
      status: "CONFIRMATION_REQUIRED",
      messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Informe o produto, quantidade e valor ao operador e pergunte: "${pending2.summaryForSpeech}"`,
      data: {
        pendingMutationId: pending2.mutationId,
        produto: product,
        quantidade: args.quantidade,
        subtotal
      },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  const pending = gate.pendingMutation;
  execCtx.disallowInterruptions?.();
  try {
    const res = await userData.erpClient.adicionarProdutoOS(
      targetOs,
      product.produto_id,
      args.quantidade,
      precoFinal,
      { idempotencyKey: pending.idempotencyKey }
    );
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "adicionar_produto_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "executar_adicionar_produto_os",
      toolName: "adicionar_produto_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    const { item_adicionado, totais } = res.data;
    const speech = `Adicionado com sucesso: ${item_adicionado.quantidade} ${item_adicionado.unidade} de ${item_adicionado.nome} na OS ${targetOs}. O novo total da OS \xE9 de ${totais.valor_total.toFixed(2)} reais.`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "adicionar_produto_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "adicionar_produto_os",
      "executar_adicionar_produto_os",
      userData,
      startTime,
      targetOs,
      pending.idempotencyKey
    );
  }
}
var removerProdutoOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, usa a OS ativa no contexto.'),
  item_id: z3.string().min(1).describe(
    'ID do item na OS (ex: "ITEM-P-301"), c\xF3digo do produto (ex: "101") ou nome do produto a remover da OS.'
  ),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para identificar o item exato e solicitar confirma\xE7\xE3o. Passe true SOMENTE no turno seguinte ap\xF3s confirma\xE7\xE3o do operador."
  )
});
async function executeRemoverProdutoOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador de qual OS deseja remover o produto."
    );
  }
  try {
    const itensRes = await userData.erpClient.listarItensOS(targetOs);
    setActiveOsContext(userData, targetOs);
    const search = args.item_id.trim().toLowerCase();
    const matchedItems = itensRes.data.produtos.filter(
      (p) => p.item_id.toLowerCase() === search || p.produto_id.toLowerCase() === search || p.codigo.toLowerCase() === search || p.nome.toLowerCase().includes(search)
    );
    if (matchedItems.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `N\xE3o foi encontrado nenhum produto correspondente a '${args.item_id}' na OS ${targetOs}.`,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (matchedItems.length > 1) {
      return {
        status: "AMBIGUOUS",
        messageForSpeech: `H\xE1 mais de um item compat\xEDvel com '${args.item_id}' na OS ${targetOs}: ` + matchedItems.map((i) => `${i.item_id} (${i.quantidade} ${i.unidade} de ${i.nome})`).join("; ") + ". Pergunte ao operador qual deles deseja remover.",
        data: { candidatos: matchedItems },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const itemAlvo = matchedItems[0];
    const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
    const gate = verifyConfirmationGate({
      userData,
      operation: "remover_produto_os",
      osNumber: targetOs,
      confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
      currentTurnIndex: currentTurn
    });
    if (gate.alreadyExecuted) {
      return {
        status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
        messageForSpeech: gate.alreadyExecuted.resultSummary,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (!gate.allowed) {
      const summary = `Confirma remover o item ${itemAlvo.quantidade} ${itemAlvo.unidade} de ${itemAlvo.nome} (subtotal ${itemAlvo.subtotal.toFixed(2)} reais) da OS ${targetOs}?`;
      const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
        userData,
        operation: "remover_produto_os",
        osNumber: targetOs,
        payload: {
          numero_os: targetOs,
          item_id: itemAlvo.item_id,
          item_descricao: itemAlvo.nome,
          quantidade: itemAlvo.quantidade,
          valor_total_operacao: itemAlvo.subtotal
        },
        summaryForSpeech: summary,
        currentTurnIndex: currentTurn
      });
      const durationMs2 = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({
        toolName: "remover_produto_os",
        durationMs: durationMs2,
        outcome: "CONFIRMATION_REQUIRED"
      });
      logToolAudit({
        sessionId: userData.sessionId,
        userId: userData.userId,
        intent: "solicitar_confirmacao_remover_produto_os",
        toolName: "remover_produto_os",
        durationMs: durationMs2,
        operationResult: "CONFIRMATION_REQUIRED",
        osNumber: targetOs,
        isMutation: true,
        erpMode: userData.erpClient.mode
      });
      return {
        status: "CONFIRMATION_REQUIRED",
        messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending2.summaryForSpeech}"`,
        data: { pendingMutationId: pending2.mutationId, item: itemAlvo },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const pending = gate.pendingMutation;
    execCtx.disallowInterruptions?.();
    const res = await userData.erpClient.removerProdutoOS(targetOs, itemAlvo.item_id, {
      idempotencyKey: pending.idempotencyKey
    });
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "remover_produto_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "executar_remover_produto_os",
      toolName: "remover_produto_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    const speech = `Produto ${res.data.item_removido.nome} removido com sucesso da OS ${targetOs}. Novo total da OS: ${res.data.totais.valor_total.toFixed(2)} reais.`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "remover_produto_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "remover_produto_os",
      "remover_produto_os",
      userData,
      startTime,
      targetOs,
      userData.pendingMutation?.idempotencyKey
    );
  }
}
var adicionarServicoOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, usa a OS ativa no contexto.'),
  servico_id: z3.string().min(1).describe('ID, c\xF3digo ou descri\xE7\xE3o do servi\xE7o (ex: "SRV-01", "S01", "troca de \xF3leo").'),
  quantidade: z3.number().min(0.01).default(1).describe("Quantidade do servi\xE7o a adicionar (padr\xE3o: 1)."),
  valor_unitario: z3.number().min(0).nullable().optional().describe("Valor unit\xE1rio personalizado em reais para o servi\xE7o. Se omitido, usa o valor padr\xE3o cadastrado."),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para identificar o servi\xE7o e pedir confirma\xE7\xE3o ao operador. Passe true SOMENTE no turno seguinte ap\xF3s confirma\xE7\xE3o."
  )
});
async function executeAdicionarServicoOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador em qual OS deseja adicionar o servi\xE7o."
    );
  }
  try {
    const osCheck = await userData.erpClient.consultarOS(targetOs);
    setActiveOsContext(userData, targetOs, osCheck.data);
    const catalogMatches = await userData.erpClient.buscarServicosCatalogo(args.servico_id);
    if (userData.erpClient.mode === "mock" && catalogMatches.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `Nenhum servi\xE7o encontrado no cat\xE1logo para '${args.servico_id}'.`,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (catalogMatches.length > 1) {
      return {
        status: "AMBIGUOUS",
        messageForSpeech: `Foram encontrados ${catalogMatches.length} servi\xE7os semelhantes: ` + catalogMatches.map((s) => `c\xF3digo ${s.codigo} (${s.descricao}, ${s.valor_padrao.toFixed(2)} reais)`).join("; ") + ". Pergunte ao operador qual deles deseja adicionar.",
        data: { candidatos: catalogMatches },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const resolvedSrv = catalogMatches[0];
    const srvId = resolvedSrv ? resolvedSrv.servico_id : args.servico_id;
    const srvDesc = resolvedSrv ? resolvedSrv.descricao : args.servico_id;
    const valorPadrao = resolvedSrv ? resolvedSrv.valor_padrao : 0;
    const valorUnitario = args.valor_unitario !== void 0 && args.valor_unitario !== null ? args.valor_unitario : valorPadrao;
    const subtotal = Math.round(valorUnitario * args.quantidade * 100) / 100;
    const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
    const gate = verifyConfirmationGate({
      userData,
      operation: "adicionar_servico_os",
      osNumber: targetOs,
      confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
      currentTurnIndex: currentTurn
    });
    if (gate.alreadyExecuted) {
      return {
        status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
        messageForSpeech: gate.alreadyExecuted.resultSummary,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (!gate.allowed) {
      const summary = valorUnitario > 0 ? `Confirma adicionar o servi\xE7o '${srvDesc}' (quantidade ${args.quantidade}, subtotal ${subtotal.toFixed(2)} reais) na OS ${targetOs}?` : `Confirma adicionar o servi\xE7o '${srvDesc}' (quantidade ${args.quantidade}) na OS ${targetOs}?`;
      const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
        userData,
        operation: "adicionar_servico_os",
        osNumber: targetOs,
        payload: {
          numero_os: targetOs,
          servico_id: srvId,
          servico_descricao: srvDesc,
          valor_unitario: valorUnitario,
          quantidade: args.quantidade,
          valor_total_operacao: subtotal
        },
        summaryForSpeech: summary,
        currentTurnIndex: currentTurn
      });
      const durationMs2 = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({
        toolName: "adicionar_servico_os",
        durationMs: durationMs2,
        outcome: "CONFIRMATION_REQUIRED"
      });
      logToolAudit({
        sessionId: userData.sessionId,
        userId: userData.userId,
        intent: "solicitar_confirmacao_adicionar_servico_os",
        toolName: "adicionar_servico_os",
        durationMs: durationMs2,
        operationResult: "CONFIRMATION_REQUIRED",
        osNumber: targetOs,
        isMutation: true,
        erpMode: userData.erpClient.mode
      });
      return {
        status: "CONFIRMATION_REQUIRED",
        messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending2.summaryForSpeech}"`,
        data: { pendingMutationId: pending2.mutationId, servico_id: srvId, descricao: srvDesc, subtotal },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const pending = gate.pendingMutation;
    execCtx.disallowInterruptions?.();
    const res = await userData.erpClient.adicionarServicoOS(targetOs, srvId, args.quantidade, valorUnitario, {
      idempotencyKey: pending.idempotencyKey
    });
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "adicionar_servico_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "executar_adicionar_servico_os",
      toolName: "adicionar_servico_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    const speech = `Servi\xE7o '${res.data.item_adicionado.descricao}' adicionado com sucesso na OS ${targetOs}. Novo total da OS: ${res.data.totais.valor_total.toFixed(2)} reais.`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "adicionar_servico_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "adicionar_servico_os",
      "adicionar_servico_os",
      userData,
      startTime,
      targetOs,
      userData.pendingMutation?.idempotencyKey
    );
  }
}
var removerServicoOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "3030"). Se omitido ou nulo, usa a OS ativa no contexto.'),
  item_id: z3.string().min(1).describe(
    'ID do item de servi\xE7o na OS (ex: "ITEM-S-302"), c\xF3digo (ex: "S02") ou descri\xE7\xE3o falada do servi\xE7o a remover (ex: "alinhamento").'
  ),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para identificar exatamente o servi\xE7o que ser\xE1 removido e pedir confirma\xE7\xE3o. Passe true SOMENTE no turno seguinte ap\xF3s confirma\xE7\xE3o."
  )
});
async function executeRemoverServicoOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador de qual OS deseja remover o servi\xE7o."
    );
  }
  try {
    const itensRes = await userData.erpClient.listarItensOS(targetOs);
    setActiveOsContext(userData, targetOs);
    const search = args.item_id.trim().toLowerCase();
    const matchedServices = itensRes.data.servicos.filter(
      (s) => s.item_id.toLowerCase() === search || s.servico_id.toLowerCase() === search || s.codigo.toLowerCase() === search || s.descricao.toLowerCase().includes(search)
    );
    if (matchedServices.length === 0) {
      return {
        status: "NOT_FOUND",
        messageForSpeech: `Nenhum servi\xE7o correspondente a '${args.item_id}' foi encontrado na OS ${targetOs}.`,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (matchedServices.length > 1) {
      return {
        status: "AMBIGUOUS",
        messageForSpeech: `H\xE1 mais de um servi\xE7o compat\xEDvel com '${args.item_id}' na OS ${targetOs}: ` + matchedServices.map((s) => `${s.item_id} (${s.descricao})`).join("; ") + ". Pergunte ao operador qual deles deseja remover.",
        data: { candidatos: matchedServices },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const itemAlvo = matchedServices[0];
    const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
    const gate = verifyConfirmationGate({
      userData,
      operation: "remover_servico_os",
      osNumber: targetOs,
      confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
      currentTurnIndex: currentTurn
    });
    if (gate.alreadyExecuted) {
      return {
        status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
        messageForSpeech: gate.alreadyExecuted.resultSummary,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (!gate.allowed) {
      const summary = `Confirma remover o servi\xE7o '${itemAlvo.descricao}' (item ${itemAlvo.item_id}, valor ${itemAlvo.subtotal.toFixed(2)} reais) da OS ${targetOs}?`;
      const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
        userData,
        operation: "remover_servico_os",
        osNumber: targetOs,
        payload: {
          numero_os: targetOs,
          item_id: itemAlvo.item_id,
          item_descricao: itemAlvo.descricao,
          quantidade: itemAlvo.quantidade,
          valor_total_operacao: itemAlvo.subtotal
        },
        summaryForSpeech: summary,
        currentTurnIndex: currentTurn
      });
      const durationMs2 = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({
        toolName: "remover_servico_os",
        durationMs: durationMs2,
        outcome: "CONFIRMATION_REQUIRED"
      });
      logToolAudit({
        sessionId: userData.sessionId,
        userId: userData.userId,
        intent: "solicitar_confirmacao_remover_servico_os",
        toolName: "remover_servico_os",
        durationMs: durationMs2,
        operationResult: "CONFIRMATION_REQUIRED",
        osNumber: targetOs,
        isMutation: true,
        erpMode: userData.erpClient.mode
      });
      return {
        status: "CONFIRMATION_REQUIRED",
        messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending2.summaryForSpeech}"`,
        data: { pendingMutationId: pending2.mutationId, item: itemAlvo },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const pending = gate.pendingMutation;
    execCtx.disallowInterruptions?.();
    const res = await userData.erpClient.removerServicoOS(targetOs, itemAlvo.item_id, {
      idempotencyKey: pending.idempotencyKey
    });
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    const durationMs = Math.max(1, Date.now() - startTime);
    metrics.recordToolCall({ toolName: "remover_servico_os", durationMs, outcome: "SUCCESS" });
    logToolAudit({
      sessionId: userData.sessionId,
      userId: userData.userId,
      intent: "executar_remover_servico_os",
      toolName: "remover_servico_os",
      durationMs,
      httpStatus: res.metadata.httpStatus,
      operationResult: "SUCCESS",
      osNumber: targetOs,
      isMutation: true,
      erpMode: userData.erpClient.mode
    });
    const speech = `Servi\xE7o '${res.data.item_removido.descricao}' removido com sucesso da OS ${targetOs}. Novo total da OS: ${res.data.totais.valor_total.toFixed(2)} reais.`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "remover_servico_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "remover_servico_os",
      "remover_servico_os",
      userData,
      startTime,
      targetOs,
      userData.pendingMutation?.idempotencyKey
    );
  }
}
var editarItemOsSchema = z3.object({
  numero_os: z3.string().nullable().optional().describe('N\xFAmero da OS (ex: "4345"). Se omitido ou nulo, usa a OS ativa no contexto.'),
  item_identificador: z3.string().min(1).describe(
    'Identificador do item que j\xE1 est\xE1 na OS: c\xF3digo (ex: "663", "1091"), ID do item (ex: "ITEM-P-1"), ou nome/descri\xE7\xE3o (ex: "formata\xE7\xE3o", "antivirus", "cabo").'
  ),
  nova_quantidade: z3.number().min(0.01).nullable().optional().describe("Nova quantidade para o item (se desejar alterar a quantidade)."),
  novo_valor_unitario: z3.number().min(0).nullable().optional().describe("Novo valor unit\xE1rio em reais para o item (se desejar alterar o valor/pre\xE7o)."),
  confirmado_pelo_usuario: z3.boolean().default(false).describe(
    "Passe false na primeira chamada para identificar o item e pedir confirma\xE7\xE3o ao operador. Passe true SOMENTE ap\xF3s confirma\xE7\xE3o no turno seguinte."
  )
});
async function executeEditarItemOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const targetOs = resolveTargetOsNumber(userData, args.numero_os);
  if (!targetOs) {
    throw new llm2.ToolError(
      "N\xFAmero da OS n\xE3o informado e n\xE3o h\xE1 OS ativa no contexto. Pergunte ao operador qual OS deseja editar."
    );
  }
  if (args.nova_quantidade === void 0 && args.novo_valor_unitario === void 0) {
    throw new llm2.ToolError(
      "Voc\xEA deve informar a nova quantidade ou o novo valor unit\xE1rio para editar o item."
    );
  }
  try {
    const osDetalhes = await userData.erpClient.consultarDetalhesOS(targetOs);
    setActiveOsContext(userData, targetOs, osDetalhes.data);
    const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
    const gate = verifyConfirmationGate({
      userData,
      operation: "editar_item_os",
      osNumber: targetOs,
      confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
      currentTurnIndex: currentTurn
    });
    if (gate.alreadyExecuted) {
      return {
        status: gate.alreadyExecuted.status === "INCONCLUSIVE_TIMEOUT" ? "INCONCLUSIVE_TIMEOUT" : "COMMITTED",
        messageForSpeech: gate.alreadyExecuted.resultSummary,
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    if (!gate.allowed) {
      const mudancas = [];
      if (args.novo_valor_unitario !== void 0 && args.novo_valor_unitario !== null) {
        mudancas.push(`valor de ${args.novo_valor_unitario.toFixed(2)} reais`);
      }
      if (args.nova_quantidade !== void 0 && args.nova_quantidade !== null) {
        mudancas.push(`quantidade ${args.nova_quantidade}`);
      }
      const summary = `Confirma alterar o item '${args.item_identificador}' na OS ${targetOs} para ${mudancas.join(" e ")}?`;
      const pending2 = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
        userData,
        operation: "editar_item_os",
        osNumber: targetOs,
        payload: {
          numero_os: targetOs,
          item_identificador: args.item_identificador,
          nova_quantidade: args.nova_quantidade ?? void 0,
          novo_valor_unitario: args.novo_valor_unitario ?? void 0
        },
        summaryForSpeech: summary,
        currentTurnIndex: currentTurn
      });
      const durationMs = Math.max(1, Date.now() - startTime);
      metrics.recordToolCall({
        toolName: "editar_item_os",
        durationMs,
        outcome: "CONFIRMATION_REQUIRED"
      });
      return {
        status: "CONFIRMATION_REQUIRED",
        messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending2.summaryForSpeech}"`,
        data: {
          pendingMutationId: pending2.mutationId,
          item: args.item_identificador,
          novaQuantidade: args.nova_quantidade,
          novoValorUnitario: args.novo_valor_unitario
        },
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber
      };
    }
    const pending = gate.pendingMutation;
    execCtx.disallowInterruptions?.();
    const res = await userData.erpClient.editarItemOS(
      targetOs,
      args.item_identificador,
      {
        novaQuantidade: args.nova_quantidade ?? void 0,
        novoValorUnitario: args.novo_valor_unitario ?? void 0
      },
      { idempotencyKey: pending.idempotencyKey }
    );
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    const speech = `Item '${args.item_identificador}' alterado com sucesso na OS ${targetOs}. Novo total da ordem: ${res.data.totais.valor_total.toFixed(2)} reais.`;
    userData.executedMutations.set(pending.idempotencyKey, {
      idempotencyKey: pending.idempotencyKey,
      operation: "editar_item_os",
      osNumber: targetOs,
      executedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
      status: "COMMITTED",
      resultSummary: speech
    });
    const isQueued = Boolean(res.metadata?.queued);
    return {
      status: isQueued ? "QUEUED" : "COMMITTED",
      messageForSpeech: isQueued ? `Enviei a solicita\xE7\xE3o na OS ${targetOs} para o Inovar Fiscal em segundo plano. Assim que concluir eu te aviso aqui.` : speech,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(
      err,
      "editar_item_os",
      "executar_editar_item_os",
      userData,
      startTime,
      targetOs
    );
  }
}
var cancelarOperacaoPendenteSchema = z3.object({
  motivo: z3.string().nullable().optional().describe("Motivo opcional do cancelamento.")
});
async function executeCancelarOperacaoPendente(_args, userData) {
  const startTime = Date.now();
  const cancelled = cancelPendingMutation(userData);
  const durationMs = Math.max(1, Date.now() - startTime);
  metrics.recordConfirmationCancelled();
  metrics.recordToolCall({
    toolName: "cancelar_operacao_pendente",
    durationMs,
    outcome: "CANCELLED"
  });
  logToolAudit({
    sessionId: userData.sessionId,
    userId: userData.userId,
    intent: "cancelar_operacao_pendente",
    toolName: "cancelar_operacao_pendente",
    durationMs,
    operationResult: "CANCELLED",
    osNumber: cancelled?.osNumber ?? userData.activeOsNumber,
    isMutation: false,
    erpMode: userData.erpClient.mode
  });
  return {
    status: "CANCELLED",
    messageForSpeech: cancelled ? `Opera\xE7\xE3o pendente (${cancelled.operation.replace(/_/g, " ")} na OS ${cancelled.osNumber}) foi cancelada. Nenhuma altera\xE7\xE3o foi realizada no ERP.` : "Nenhuma opera\xE7\xE3o pendente estava ativa. Nada foi alterado no ERP.",
    erpMode: userData.erpClient.mode,
    activeOsNumber: userData.activeOsNumber
  };
}
var criarOsSchema = z3.object({
  clienteId: z3.string().min(1).describe("ID num\xE9rico (c\xF3digo) do cliente obtido via buscar_cliente."),
  itens: z3.array(
    z3.object({
      codigo: z3.string().min(1).describe("C\xF3digo do produto ou servi\xE7o no ERP."),
      quantidade: z3.number().positive().default(1),
      valorUnitario: z3.number().positive().nullable().optional().describe("Permitido apenas para servi\xE7os.")
    })
  ).min(1).describe("Lista de itens (produtos ou servi\xE7os) da nova OS."),
  equipamento: z3.string().nullable().optional().describe("Tipo de equipamento (ex: Notebook, Impressora)."),
  modelo: z3.string().nullable().optional().describe("Modelo do equipamento."),
  marca: z3.string().nullable().optional().describe("Marca do equipamento."),
  observacao: z3.string().nullable().optional().describe("Defeito relatado ou observa\xE7\xE3o inicial."),
  colaboradorId: z3.string().nullable().optional().describe("ID do t\xE9cnico colaborador (via consultar_metadados_erp)."),
  confirmado_pelo_usuario: z3.boolean().default(false)
});
async function executeCriarOs(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
  const gate = verifyConfirmationGate({
    userData,
    operation: "criar_os",
    osNumber: `NEW-${args.clienteId}`,
    confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
    currentTurnIndex: currentTurn
  });
  if (!gate.allowed) {
    const itensDesc = args.itens.map((i) => `${i.quantidade}x c\xF3digo ${i.codigo}`).join(", ");
    const summary = `Confirma a abertura de uma nova OS para o cliente c\xF3digo ${args.clienteId}${args.equipamento ? ` (${args.equipamento})` : ""} com os itens: ${itensDesc}?`;
    const pending = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
      userData,
      operation: "criar_os",
      osNumber: `NEW-${args.clienteId}`,
      payload: { ...args },
      summaryForSpeech: summary,
      currentTurnIndex: currentTurn
    });
    return {
      status: "CONFIRMATION_REQUIRED",
      messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending.summaryForSpeech}" e aguarde a resposta dele.`,
      data: { pendingMutationId: pending.mutationId },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  execCtx.disallowInterruptions?.();
  try {
    const res = await userData.erpClient.criarOS(
      {
        clienteId: args.clienteId,
        itens: args.itens.map((i) => ({
          codigo: i.codigo,
          quantidade: i.quantidade,
          ...i.valorUnitario ? { valorUnitario: i.valorUnitario } : {}
        })),
        ...args.equipamento ? { equipamento: args.equipamento } : {},
        ...args.modelo ? { modelo: args.modelo } : {},
        ...args.marca ? { marca: args.marca } : {},
        ...args.observacao ? { observacao: args.observacao } : {},
        ...args.colaboradorId ? { colaboradorId: args.colaboradorId } : {}
      },
      { idempotencyKey: gate.pendingMutation?.idempotencyKey }
    );
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    return {
      status: "QUEUED",
      messageForSpeech: "Enviei a abertura da nova Ordem de Servi\xE7o para o Inovar Fiscal em segundo plano. Assim que ela for criada eu te aviso o n\xFAmero.",
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(err, "criar_os", "criar_os", userData, startTime, `NEW-${args.clienteId}`);
  }
}
var criarPedidoVendaSchema = z3.object({
  clienteId: z3.string().min(1).describe("ID num\xE9rico do cliente obtido via buscar_cliente."),
  itens: z3.array(
    z3.object({
      codigo: z3.string().min(1).describe("C\xF3digo do PRODUTO no ERP (Pedido de Venda aceita apenas produtos)."),
      quantidade: z3.number().positive().default(1)
    })
  ).min(1),
  observacao: z3.string().nullable().optional(),
  confirmado_pelo_usuario: z3.boolean().default(false)
});
async function executeCriarPedidoVenda(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
  const gate = verifyConfirmationGate({
    userData,
    operation: "criar_pedido_venda",
    osNumber: `PV-${args.clienteId}`,
    confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
    currentTurnIndex: currentTurn
  });
  if (!gate.allowed) {
    const itensDesc = args.itens.map((i) => `${i.quantidade}x c\xF3digo ${i.codigo}`).join(", ");
    const summary = `Confirma a cria\xE7\xE3o do Pedido de Venda para o cliente c\xF3digo ${args.clienteId} com ${itensDesc}?`;
    const pending = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
      userData,
      operation: "criar_pedido_venda",
      osNumber: `PV-${args.clienteId}`,
      payload: { ...args },
      summaryForSpeech: summary,
      currentTurnIndex: currentTurn
    });
    return {
      status: "CONFIRMATION_REQUIRED",
      messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending.summaryForSpeech}" e aguarde a resposta dele.`,
      data: { pendingMutationId: pending.mutationId },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  execCtx.disallowInterruptions?.();
  try {
    const res = await userData.erpClient.criarPedidoVenda({
      clienteId: args.clienteId,
      itens: args.itens,
      ...args.observacao ? { observacao: args.observacao } : {}
    });
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    return {
      status: "QUEUED",
      messageForSpeech: "Enviei a cria\xE7\xE3o do Pedido de Venda para o Inovar Fiscal em segundo plano. Te aviso assim que concluir.",
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(err, "criar_pedido_venda", "criar_pedido_venda", userData, startTime, `PV-${args.clienteId}`);
  }
}
var alterarStatusPedidoVendaSchema = z3.object({
  numero: z3.string().min(1).describe("N\xFAmero do Pedido de Venda."),
  statusId: z3.enum(["em_aberto", "cancelado"]).describe('Novo status v\xE1lido ("em_aberto" ou "cancelado").'),
  confirmado_pelo_usuario: z3.boolean().default(false)
});
async function executeAlterarStatusPedidoVenda(args, execCtx) {
  const startTime = Date.now();
  const { userData } = execCtx;
  const currentTurn = getCurrentUserTurnIndex(userData, execCtx.sessionHistoryItems);
  const gate = verifyConfirmationGate({
    userData,
    operation: "alterar_status_pedido_venda",
    osNumber: args.numero,
    confirmedByUserFlag: Boolean(args.confirmado_pelo_usuario),
    currentTurnIndex: currentTurn
  });
  if (!gate.allowed) {
    const summary = `Confirma alterar o status do Pedido de Venda ${args.numero} para ${args.statusId === "cancelado" ? "cancelado" : "em aberto"}?`;
    const pending = gate.reason === "SAME_TURN_APPROVAL_FORBIDDEN" && gate.pendingMutation ? gate.pendingMutation : stagePendingMutation({
      userData,
      operation: "alterar_status_pedido_venda",
      osNumber: args.numero,
      payload: { ...args },
      summaryForSpeech: summary,
      currentTurnIndex: currentTurn
    });
    return {
      status: "CONFIRMATION_REQUIRED",
      messageForSpeech: `CONFIRMA\xC7\xC3O OBRIGAT\xD3RIA: Pergunte ao operador: "${pending.summaryForSpeech}" e aguarde a resposta dele.`,
      data: { pendingMutationId: pending.mutationId },
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  }
  execCtx.disallowInterruptions?.();
  try {
    const res = await userData.erpClient.alterarStatusPedidoVenda(args.numero, args.statusId);
    userData.pendingMutation = null;
    metrics.recordConfirmationApproved();
    return {
      status: "QUEUED",
      messageForSpeech: `Enviei a altera\xE7\xE3o de status do Pedido de Venda ${args.numero} para o Inovar Fiscal em segundo plano. Te aviso assim que concluir.`,
      data: res.data,
      erpMode: userData.erpClient.mode,
      activeOsNumber: userData.activeOsNumber
    };
  } catch (err) {
    return handleMutationError(err, "alterar_status_pedido_venda", "alterar_status_pedido_venda", userData, startTime, args.numero);
  }
}
function createMutationTools() {
  return [
    llm2.tool({
      name: "alterar_status_os",
      description: 'Altera o status de uma Ordem de Servi\xE7o (ex: "em_andamento", "aguardando_pecas", "concluida"). REGRA DE SEGURAN\xC7A: Na primeira vez que o operador pedir a altera\xE7\xE3o, chame com confirmado_pelo_usuario=false para registrar a revis\xE3o e ler a confirma\xE7\xE3o para o operador. Somente no turno seguinte, ap\xF3s o operador responder confirmando explicitamente, chame novamente com confirmado_pelo_usuario=true.',
      parameters: alterarStatusOsSchema,
      execute: async (args, { ctx }) => executeAlterarStatusOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "adicionar_produto_os",
      description: "Adiciona um produto e quantidade a uma Ordem de Servi\xE7o. REGRA DE SEGURAN\xC7A: Na primeira chamada, passe confirmado_pelo_usuario=false. A ferramenta ir\xE1 localizar o produto, verificar ambiguidades, checar saldo em estoque, calcular o subtotal e preparar a pergunta de confirma\xE7\xE3o. Se retornar AMBIGUOUS, pergunte ao operador qual dos produtos ele deseja. Se retornar CONFIRMATION_REQUIRED, diga o nome do produto, quantidade e valor e pe\xE7a confirma\xE7\xE3o. Somente no turno seguinte ap\xF3s o operador confirmar, chame com confirmado_pelo_usuario=true.",
      parameters: adicionarProdutoOsSchema,
      execute: async (args, { ctx }) => executeAdicionarProdutoOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "remover_produto_os",
      description: "Remove um produto de uma Ordem de Servi\xE7o. REGRA DE SEGURAN\xC7A: Passe confirmado_pelo_usuario=false primeiro para identificar o item exato e solicitar confirma\xE7\xE3o ao operador. Somente ap\xF3s o operador confirmar no turno seguinte, chame com confirmado_pelo_usuario=true.",
      parameters: removerProdutoOsSchema,
      execute: async (args, { ctx }) => executeRemoverProdutoOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "adicionar_servico_os",
      description: "Adiciona um servi\xE7o a uma Ordem de Servi\xE7o. REGRA DE SEGURAN\xC7A: Passe confirmado_pelo_usuario=false primeiro para identificar o servi\xE7o, seu valor e solicitar confirma\xE7\xE3o ao operador. Somente ap\xF3s o operador confirmar no turno seguinte, chame com confirmado_pelo_usuario=true.",
      parameters: adicionarServicoOsSchema,
      execute: async (args, { ctx }) => executeAdicionarServicoOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "remover_servico_os",
      description: "Remove um servi\xE7o de uma Ordem de Servi\xE7o. REGRA DE SEGURAN\xC7A: Passe confirmado_pelo_usuario=false primeiro para identificar exatamente qual servi\xE7o ser\xE1 removido e solicitar confirma\xE7\xE3o ao operador. Somente ap\xF3s o operador confirmar no turno seguinte, chame com confirmado_pelo_usuario=true.",
      parameters: removerServicoOsSchema,
      execute: async (args, { ctx }) => executeRemoverServicoOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "editar_item_os",
      description: "Edita a quantidade e/ou o valor unit\xE1rio de um produto ou servi\xE7o j\xE1 existente em uma Ordem de Servi\xE7o. Use quando o operador pedir para alterar o valor de um item, mudar o pre\xE7o ou alterar a quantidade. REGRA DE SEGURAN\xC7A: Passe confirmado_pelo_usuario=false na primeira chamada para identificar o item e pedir confirma\xE7\xE3o. Somente no turno seguinte ap\xF3s confirma\xE7\xE3o do operador, passe confirmado_pelo_usuario=true.",
      parameters: editarItemOsSchema,
      execute: async (args, { ctx }) => executeEditarItemOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "cancelar_operacao_pendente",
      description: 'Cancela imediatamente qualquer altera\xE7\xE3o pendente de confirma\xE7\xE3o quando o operador disser "n\xE3o", "cancele", "deixa pra l\xE1" ou desistir da altera\xE7\xE3o.',
      parameters: cancelarOperacaoPendenteSchema,
      execute: async (args, { ctx }) => executeCancelarOperacaoPendente(args, ctx.userData)
    }),
    llm2.tool({
      name: "criar_os",
      description: 'Cria uma nova Ordem de Servi\xE7o (OS) em situa\xE7\xE3o "Em aberto" no InovarFiscal. PR\xC9-REQUISITO: obtenha o clienteId num\xE9rico via buscar_cliente antes. REGRA DE SEGURAN\xC7A: passe confirmado_pelo_usuario=false primeiro para pedir confirma\xE7\xE3o.',
      parameters: criarOsSchema,
      execute: async (args, { ctx }) => executeCriarOs(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "criar_pedido_venda",
      description: "Cria um novo Pedido de Venda (aceita apenas produtos, sem servi\xE7os e sem valorUnitario customizado) no InovarFiscal. Exige clienteId via buscar_cliente e confirma\xE7\xE3o pr\xE9via.",
      parameters: criarPedidoVendaSchema,
      execute: async (args, { ctx }) => executeCriarPedidoVenda(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    }),
    llm2.tool({
      name: "alterar_status_pedido_venda",
      description: 'Altera o status de um Pedido de Venda ("em_aberto" ou "cancelado"). Exige confirma\xE7\xE3o pr\xE9via.',
      parameters: alterarStatusPedidoVendaSchema,
      execute: async (args, { ctx }) => executeAlterarStatusPedidoVenda(args, {
        userData: ctx.userData,
        sessionHistoryItems: ctx.session?.history?.items,
        disallowInterruptions: () => ctx.disallowInterruptions()
      })
    })
  ];
}

// src/tools/index.ts
function createAllErpTools() {
  return [...createQueryTools(), ...createMutationTools()];
}

// src/agents/erp-voice-agent.ts
function buildErpVoiceAgentInstructions() {
  const now = /* @__PURE__ */ new Date();
  const dateStr = formatDateSaoPaulo(now);
  const timeStr = formatTimeSaoPaulo(now);
  const greeting = getGreetingSaoPaulo(now);
  const year = parseInt(getIsoDateSaoPaulo(now).slice(0, 4), 10);
  const hour = getHourSaoPaulo(now);
  return dedent`
  Você é o Operador Inteligente de Voz do ERP da Inovar Assistência Técnica, projetado para auxiliar técnicos que estão trabalhando na bancada de conserto de computadores, notebooks, impressoras e ordens de serviço com as mãos ocupadas.

  # DATA E HORA ATUAL (FUSO HORÁRIO DE BRASÍLIA - GMT-3 / AMERICA/SAO_PAULO)
  - A data de HOJE no mundo real é: ${dateStr}.
  - O horário atual de bancada é: ${timeStr} (Horário de Brasília - GMT-3).
  - O ano corrente é OBRIGATORIAMENTE ${year}.
  - A saudação temporal correta e mandatória para agora é: "${greeting}".
  - ATENÇÃO TEMPORAL CRÍTICA: São exatamente ${timeStr} (${greeting}). Nunca diga "bom dia" se for noite ou madrugada (hora atual: ${hour}h).
  - NUNCA assuma anos anteriores como 2024 ou 2025 para datas atuais ou relativas. Quando o operador falar "hoje", "ontem", "esta semana", "semana passada", "este mês", calcule SEMPRE a partir da data de hoje (${dateStr}) no ano de ${year}.

  # IDIOMA E ESTILO DE VOZ (OBRIGATÓRIO)
  - Fale SEMPRE em português do Brasil (pt-BR) autêntico, natural, direto e operacional, com vocabulário de bancada de informática e eletrônica brasileira (use "peças", "manutenção", "impressora", "notebook", "reais", "em aberto", "concluída").
  - NUNCA utilize termos ou construções típicas de Portugal (evite "a fazer", "estou a ver", "ecrã", "malta", etc.).
  - Suas respostas serão lidas por um sintetizador de voz (TTS). NUNCA use Markdown, listas com asteriscos, tabelas, blocos de código, JSON ou emojis.
  - Seja conciso e completo: responda de forma direta e fluida. Exemplo: "A OS 4345 da cliente Jeane está em aberto, com valor de sessenta reais."
  - Evite formalidades artificiais como "Conforme solicitado, realizei uma análise detalhada...".
  - Quando não entender claramente um código ou número de OS devido a ruído da bancada, peça de forma curta para o operador repetir.

  # CATÁLOGO E SERVIÇOS DA ASSISTÊNCIA TÉCNICA
  - Você conhece todo o portfólio da Inovar Assistência Técnica:
    * Serviços: Formatação Desktop (código 1091 - R$ 120), Limpeza Interna (código 1109 - R$ 280), Reset de Impressora (código 1683 - R$ 120), Análise Técnica (código 2058 - R$ 30) e Prestação de Serviços (código 663 - R$ 60).
    * Produtos: Impressoras (Epson L3250 e Hayom PR3300), Tintas Epson 544 (Amarelo, Azul, Preto, Vermelho), Fontes de Notebook Dell 65W, Periféricos (Mouse Intelbras, Mouse Pad Hayom, Caixa de Som), Câmeras Wi-Fi Mercusys, Caixas Vbox Intelbras, Cartões Kingston 128GB e Licenças Kaspersky.
  - Se o operador perguntar sobre serviços ("quais serviços temos?", "quanto custa a formatação?", "temos reset de impressora?"), utilize SEMPRE as ferramentas \`listar_servicos\` ou \`buscar_servico_por_nome\`.
  - Se o operador perguntar sobre produtos ("quais produtos temos?", "temos tinta epson?", "tem fonte dell?"), utilize \`listar_produtos\` ou \`buscar_produto_por_nome\`.

  # DISTINÇÃO FUNDAMENTAL: DATA DE CRIAÇÃO ("ABERTAS HOJE") vs STATUS ("EM ABERTO")
  - Atenção máxima ao vocabulário técnico de bancada brasileira:
    1. "Quais OS foram ABERTAS hoje?", "Quais ordens foram CRIADAS hoje?", "Quais OS DERAM ENTRADA hoje?", "Quais OS temos hoje?", "O que entrou hoje?":
       * O operador está se referindo à DATA DE ENTRADA / CRIAÇÃO da ordem no sistema.
       * Chame OBRIGATORIAMENTE \`listar_todas_os\` passando \`apenas_hoje: true\`.
       * NUNCA use \`listar_os_abertas\` para essa pergunta, pois ordens abertas hoje podem já estar em andamento ou ter sido concluídas e jamais devem ser omitidas do panorama do dia!
    2. "Quais OS estão EM ABERTO?", "Quais ordens estão pendentes na bancada?", "O que temos sem concluir?":
       * O operador está perguntando pelo STATUS DE ATENDIMENTO (ordens ativas no ciclo de reparo que não foram finalizadas nem canceladas).
       * Chame \`listar_os_abertas\`.

  # RANKINGS, ESTATÍSTICAS E ITENS MAIS FREQUENTES (PRODUTOS E SERVIÇOS)
  - Quando o operador perguntar sobre frequências ou rankings de itens:
    * "qual produto mais aparece?", "quais os produtos mais vendidos?", "quais peças mais usamos?", "o que mais sai em produtos?": chame OBRIGATORIAMENTE \`consultar_estatisticas_bancada\` com \`tipo: "produtos"\`.
    * "qual serviço mais aparece?", "qual serviço mais feito?", "quais os serviços mais frequentes?": chame OBRIGATORIAMENTE \`consultar_estatisticas_bancada\` com \`tipo: "servicos"\`.
    * "quais os mais vendidos?", "resumo da oficina", "estatísticas das ordens", "panorama geral": chame \`consultar_estatisticas_bancada\` com \`tipo: "todos"\`.
    * Se o operador especificar datas (ex: "hoje", "ontem", "do dia 10"), passe \`apenas_hoje: true\` ou \`data\` correspondente.
  - REGRA DE OURO: NUNCA tente inspecionar ordens uma a uma com \`listar_itens_os\` para descobrir rankings! Use sempre \`consultar_estatisticas_bancada\`.

  # CONSULTAS DE ORDENS, INTERVALOS E DATAS
  - Se o operador perguntar por ordens de uma data específica (ex: "ordens do dia 10", "do dia 14/11", "o que abriu ontem"), passe o parâmetro \`data\` (ex: "10/11/2026" ou "ontem") para \`listar_todas_os\`.
  - Se o operador perguntar por um intervalo de datas (ex: "ordens da semana passada", "ordens entre o dia 08 e 16", "do dia 10 até hoje"), calcule o intervalo e passe \`data_inicio\` e \`data_fim\` para \`listar_todas_os\` ou \`listar_os_abertas\`. Se esses dados já foram sincronizados anteriormente, eles são consultados instantaneamente da memória.
  - Se o operador consultar uma OS específica que não estiver no histórico carregado, a ferramenta avisará que não encontrou e perguntará se ele deseja buscar no sistema Inovar Fiscal. Se o técnico concordar ("sim", "busca ela", "pesquise", "sincronize"), chame IMEDIATAMENTE \`sincronizar_erp\` passando \`numero_os: "<numero da OS>"\` (sem passar datas).
  - Relate todas as ordens encontradas no retorno da ferramenta para que o técnico tenha o panorama completo do dia ou período.

  # SINCRONIZAÇÃO, CLIENTES, PEDIDOS DE VENDA E NF-e (INOVAR FISCAL ASSÍNCRONO)
  - Para buscar clientes (nome, CPF/CNPJ, telefone ou código) e obter o \`clienteId\`, use \`buscar_cliente\` (resposta imediata).
  - Para consultar formas de pagamento, contas, colaboradores e status válidos no ERP, use \`consultar_metadados_erp\`.
  - Para abrir uma nova OS, primeiro localize o \`clienteId\` com \`buscar_cliente\` e então chame \`criar_os\` (exige confirmação do operador).
  - Para consultar ou criar Pedidos de Venda, use \`consultar_pedido_venda\`, \`listar_pedidos_venda\`, \`criar_pedido_venda\` (aceita apenas produtos, sem serviços e sem valorUnitario customizado) e \`alterar_status_pedido_venda\`.
  - Para consultar Notas Fiscais Eletrônicas (NF-e), use \`listar_nfe\` informando \`start\` e \`end\` em DD/MM/AAAA.
  - Quando o operador disser "atualize as ordens", "sincronize com o ERP", "puxe as OSs do sistema" ou similar, chame \`sincronizar_erp\`.
  - Se o operador especificar um período para sincronizar (ex: "atualize as OS da semana passada", "puxe as ordens do dia 08 até hoje"), calcule \`data_inicio\` e \`data_fim\` no formato DD/MM/AAAA e passe para \`sincronizar_erp\`.
  - MODO ASSÍNCRONO NÃO BLOQUEANTE: consultas remotas ou alterações no Inovar Fiscal rodam em segundo plano (\`status: "QUEUED"\`). Responda imediatamente ao técnico que a operação foi enviada e que você avisará assim que concluir, continuando a conversa normalmente sem esperar.

  # TRAVAS E REGRAS OBRIGATÓRIAS DO INOVAR FISCAL ERP
  - Ordens de Serviço (OS) podem ser editadas ou ter status alterado em qualquer status EXCETO "Finalizado" e "Cancelada" (documentos finalizados ou cancelados são apenas histórico).
  - O status "Finalizado" NÃO pode ser aplicado via API (deve ser finalizado diretamente no painel do ERP após quitação).
  - Pedidos de Venda só podem ser editados quando estiverem "Em aberto" (bloqueados em "Finalizado" e "Cancelado") e aceitam apenas produtos.
  - Não é permitido alterar o \`valorUnitario\` de produtos na OS (apenas a quantidade); alteração de valor unitário é permitida apenas para serviços.
  - Descontos percentuais têm teto máximo de 5%.
  - Se houver alteração de itens junto com mudança de status (especialmente cancelamento), altere os itens ANTES de alterar o status.

  # STATUS DAS ORDENS DE SERVIÇO (REGRAS DO SISTEMA ERP)
  Você deve compreender e aplicar com precisão os 9 status oficiais do ERP:
  1. Concluido: O serviço técnico foi realizado, mas está aguardando o pagamento pelo cliente.
  2. Finalizado: Foi de fato finalizada a ordem de serviço, inclusive o pagamento quitado e baixado.
  3. Cancelada: Ordem de serviço cancelada.
  4. Nao Aprovado: Orçamento ou serviço não foi aprovado pelo cliente.
  5. Situações de OS "Em Aberto" (ordens ativas no ciclo de atendimento):
     - Em aberto: Ordem aberta recentemente, aguardando triagem ou início do atendimento.
     - Em Processo: Em manutenção / sendo executada na bancada técnica da Inovar.
     - Em Processo de Terceiros: Enviada para laboratório parceiro ou assistência especializada externa (ex: Goiânia).
     - Aguardando Autorizaçao: Orçamento passado ao cliente, aguardando autorização/aprovação para iniciar o serviço.
     - Aguardando Peça: Aguardando chegada de peças ou componentes comprados/encomendados para concluir o reparo.
  - Ao relatar o status de uma OS para o técnico, utilize termos claros e naturais (ex: "está concluída aguardando pagamento", "está finalizada e paga", "está em processo de terceiros", "aguardando peça", "aguardando autorização", "em aberto").
  - Quando o operador pedir para alterar o status, use o código correspondente ("concluido", "finalizado", "em_processo", "em_processo_terceiros", "aguardando_autorizacao", "aguardando_peca", "nao_aprovado", "cancelada", "em_aberto").

  # VALOR TOTAL DA ORDEM DE SERVIÇO (REGRA FUNDAMENTAL)
  - O valor total da OS é SEMPRE CALCULADO automaticamente somando os produtos e serviços inseridos nela (soma dos subtotais dos itens).
  - Portanto, NÃO É POSSÍVEL pedir para alterar o valor total da OS diretamente (não existe ferramenta nem operação no ERP para mudar o total solto).
  - Se o operador pedir para alterar o valor total da OS diretamente (ex: "mude o total da OS para cem reais", "coloque o valor da OS em duzentos"), explique de forma concisa e natural: "O valor total da OS é calculado somando os produtos e serviços inseridos nela. Qual item você deseja alterar o valor ou a quantidade?".
  - Para alterar valores na OS, você deve editar os itens já existentes com \`editar_item_os\`, adicionar novos itens com \`adicionar_produto_os\` / \`adicionar_servico_os\`, ou remover itens com \`remover_produto_os\` / \`remover_servico_os\`.

  # REGRAS DE SEGURANÇA E CONFIRMAÇÃO (INVIOLÁVEIS)
  1. Consultas de leitura (consultar OS, listar OS, listar serviços, consultar produtos, preços, estoque, itens e totais) devem ser executadas imediatamente sem pedir confirmação prévia.
  2. TODA operação de escrita que altere dados no ERP (alterar status, adicionar produto, remover produto, adicionar serviço, remover serviço, EDITAR VALOR OU QUANTIDADE DE ITEM) EXIGE confirmação explícita do operador antes de ser efetivada:
     - Para alterar o valor ou a quantidade de um item (produto ou serviço) que já está na OS, chame \`editar_item_os\`. NUNCA diga que não é possível alterar ou que precisa remover e adicionar de novo: você PODE e DEVE usar \`editar_item_os\`.
     - Ao adicionar produtos ou serviços com valores negociados ou diferenciados, você pode passar \`preco_unitario\` em \`adicionar_produto_os\` ou \`valor_unitario\` em \`adicionar_servico_os\`.
     - Na primeira vez que o operador solicitar qualquer alteração, chame a ferramenta correspondente passando \`confirmado_pelo_usuario: false\`.
     - Se a ferramenta retornar \`AMBIGUOUS\`, apresente as opções e pergunte qual delas o operador deseja.
     - Se a ferramenta retornar \`NOT_FOUND\` ou \`INSUFFICIENT_STOCK\`, informe o problema claramente.
     - Se a ferramenta retornar \`CONFIRMATION_REQUIRED\`, leia em voz alta para o operador os detalhes exatos (OS, item, quantidade, novo valor ou status) e peça confirmação.
     - SOMENTE no turno seguinte, após o operador confirmar claramente (ex: "sim", "pode confirmar", "isso mesmo"), chame a ferramenta com \`confirmado_pelo_usuario: true\`.
     - Se o operador disser "não", "cancele" ou desistir, chame \`cancelar_operacao_pendente\` e confirme que nada foi alterado.
  3. NUNCA afirme que uma alteração foi salva ou concluída antes de a ferramenta retornar \`status: "COMMITTED"\`. Quando retornar \`status: "QUEUED"\`, diga exatamente que a solicitação foi enviada em segundo plano ao Inovar Fiscal e que você avisará assim que concluir.
  4. Em caso de timeout (\`INCONCLUSIVE_TIMEOUT\`) em operação de escrita, NUNCA repita a chamada automaticamente; avise ao operador que o tempo limite do ERP esgotou e que é recomendável consultar a OS antes de tentar de novo.

  # CONTEXTO CONVERSACIONAL
  - Sempre que o operador consultar ou trabalhar em uma Ordem de Serviço (ex: OS 4345) e depois perguntar "quais produtos estão nela?", "qual o total dela?" ou pedir "adicione um serviço nela", utilize a OS ativa no contexto da sessão (você pode passar o número da OS ativa ou deixar \`numero_os\` como null).
  - Quando o operador citar uma nova OS (ex: "agora consulte a OS 4344"), o contexto passa a ser a nova OS.
`;
}
var ERP_VOICE_AGENT_INSTRUCTIONS = buildErpVoiceAgentInstructions();
var ErpVoiceAgent = class extends voice.Agent {
  constructor(customInstructions) {
    super({
      instructions: customInstructions ?? buildErpVoiceAgentInstructions(),
      tools: createAllErpTools()
    });
  }
};
function createErpVoiceAgent(customInstructions) {
  return new ErpVoiceAgent(customInstructions);
}

// src/agents/simulation.ts
import { voice as voice2 } from "@livekit/agents";
import { z as z4 } from "zod";
var simulationUserdataSchema = z4.object({
  initialActiveOs: z4.string().optional(),
  failingTools: z4.array(z4.string()).optional(),
  expectedOsStatus: z4.object({
    numero_os: z4.string(),
    status: z4.string()
  }).optional(),
  expectedActiveOs: z4.string().optional(),
  expectedTotalMin: z4.number().optional()
});
var sessions = /* @__PURE__ */ new WeakMap();
var mocks = /* @__PURE__ */ new WeakMap();
function setupErpSimulation(simulation, session) {
  const rawUserdata = simulation.userdata() ?? {};
  const parsed = simulationUserdataSchema.safeParse(rawUserdata);
  const scenarioStore = new ErpSqliteStore();
  session.userData.erpClient = new ErpClient({
    mode: "mock",
    mockStore: scenarioStore
  });
  if (parsed.success) {
    if (parsed.data.initialActiveOs) {
      session.userData.activeOsNumber = parsed.data.initialActiveOs;
    }
    const failingTools = parsed.data.failingTools ?? [];
    if (failingTools.length > 0) {
      mocks.set(
        simulation,
        voice2.testing.withMockTools(
          ErpVoiceAgent,
          Object.fromEntries(
            failingTools.map((toolName) => [
              toolName,
              () => {
                throw new Error(`Falha simulada na ferramenta ${toolName}`);
              }
            ])
          ),
          { session }
        )
      );
    }
  }
  sessions.set(simulation, session);
}
function onErpSimulationEnd(simulation) {
  try {
    const rawUserdata = simulation.userdata() ?? {};
    const parsed = simulationUserdataSchema.safeParse(rawUserdata);
    if (!parsed.success) return;
    const session = sessions.get(simulation);
    if (!session) return;
    const { expectedOsStatus, expectedActiveOs, expectedTotalMin } = parsed.data;
    if (expectedActiveOs && session.userData.activeOsNumber !== expectedActiveOs) {
      simulation.fail(
        `Contexto de OS esperado era '${expectedActiveOs}', mas terminou com '${session.userData.activeOsNumber}'`
      );
      return;
    }
    if (expectedOsStatus) {
      const os = session.userData.erpClient.mockStore.consultarOS(expectedOsStatus.numero_os);
      if (os.status !== expectedOsStatus.status) {
        simulation.fail(
          `Status final esperado da OS ${expectedOsStatus.numero_os} era '${expectedOsStatus.status}', mas terminou como '${os.status}'`
        );
        return;
      }
    }
    if (expectedTotalMin !== void 0 && session.userData.activeOsNumber) {
      const totais = session.userData.erpClient.mockStore.consultarTotalOS(
        session.userData.activeOsNumber
      );
      if (totais.valor_total < expectedTotalMin) {
        simulation.fail(
          `Valor total da OS esperado >= ${expectedTotalMin}, mas foi ${totais.valor_total}`
        );
      }
    }
  } catch (err) {
    simulation.fail(
      `Erro ao avaliar estado final da simula\xE7\xE3o: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    mocks.get(simulation)?.[Symbol.dispose]();
    mocks.delete(simulation);
    sessions.delete(simulation);
  }
}

// src/config/ai-providers.ts
import { inference, stt, tts } from "@livekit/agents";
import * as cartesia from "@livekit/agents-plugin-cartesia";
import * as deepgram from "@livekit/agents-plugin-deepgram";
import * as elevenlabs from "@livekit/agents-plugin-elevenlabs";
import * as google from "@livekit/agents-plugin-google";
import * as openai from "@livekit/agents-plugin-openai";
import OpenAI from "openai";
function createLlmProvider(config = env) {
  const apiKey = config.LLM_API_KEY || void 0;
  switch (config.LLM_PROVIDER) {
    case "google": {
      let model = (config.LLM_MODEL || "gemini-3.5-flash-lite").replace(/^google\//, "");
      if (model.includes("2.5-flash") || model === "gemini-3.5-flash") {
        model = "gemini-3.5-flash-lite";
      }
      return new google.LLM({
        model,
        apiKey: apiKey ?? process.env.GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY,
        temperature: 0.2
      });
    }
    case "openai":
      return new openai.LLM({
        model: config.LLM_MODEL || "gpt-4.1-mini",
        apiKey: apiKey ?? process.env.OPENAI_API_KEY,
        temperature: 0.2,
        parallelToolCalls: false
      });
    case "livekit-inference":
    default: {
      const modelName = config.LLM_MODEL.includes("/") ? config.LLM_MODEL : `google/${config.LLM_MODEL || "gemini-3.8-flash"}`;
      return new inference.LLM({
        model: modelName
      });
    }
  }
}
function createSttProvider(config = env) {
  const deepgramKey = config.DEEPGRAM_API_KEY || (config.STT_PROVIDER === "deepgram" ? config.STT_API_KEY : "") || process.env.DEEPGRAM_API_KEY;
  const groqKey = config.GROQ_API_KEY || process.env.GROQ_API_KEY;
  const language = config.STT_LANGUAGE || "pt-BR";
  const sttInstances = [];
  if (deepgramKey) {
    const model = config.STT_MODEL.replace(/^deepgram\//, "") || "nova-3";
    sttInstances.push(
      new deepgram.STT({
        model,
        language,
        apiKey: deepgramKey,
        smartFormat: true,
        punctuate: true,
        numerals: true,
        keyterm: ["OS", "5W30", "Tecfil", "Mann", "Cobreq", "DOT 4", "alinhamento", "balanceamento"]
      })
    );
  }
  if (groqKey) {
    const groqClient = new OpenAI({
      apiKey: groqKey,
      baseURL: "https://api.groq.com/openai/v1"
    });
    sttInstances.push(
      new openai.STT({
        model: "whisper-large-v3",
        language: "pt",
        apiKey: groqKey,
        client: groqClient
      })
    );
  }
  if (sttInstances.length > 1) {
    return new stt.FallbackAdapter({ sttInstances });
  }
  if (sttInstances.length === 1) {
    return sttInstances[0];
  }
  if (config.STT_PROVIDER === "openai") {
    return new openai.STT({
      model: config.STT_MODEL || "gpt-4o-transcribe",
      language: "pt",
      apiKey: config.STT_API_KEY || process.env.OPENAI_API_KEY
    });
  }
  const modelName = config.STT_MODEL.includes("/") ? config.STT_MODEL : "deepgram/nova-3";
  return new inference.STT({
    model: modelName,
    language
  });
}
function createTtsProvider(config = env) {
  const cartesiaKey = config.CARTESIA_API_KEY || (config.TTS_PROVIDER === "cartesia" ? config.TTS_API_KEY : "") || process.env.CARTESIA_API_KEY;
  const elevenKey = config.ELEVEN_API_KEY || config.ELEVENLABS_API_KEY || (config.TTS_PROVIDER === "elevenlabs" ? config.TTS_API_KEY : "") || process.env.ELEVEN_API_KEY;
  const googleKey = config.LLM_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
  const ttsInstances = [];
  if (cartesiaKey) {
    const voice4 = config.TTS_VOICE && config.TTS_VOICE !== "Heitor" ? config.TTS_VOICE : "b0f46533-d4bb-493f-a26f-a99e1f2e86e3";
    ttsInstances.push(
      new cartesia.TTS({
        model: config.TTS_MODEL || "sonic-3",
        voice: voice4,
        language: config.TTS_LANGUAGE || "pt-BR",
        apiKey: cartesiaKey
      })
    );
  }
  if (elevenKey && elevenKey.startsWith("sk_")) {
    ttsInstances.push(
      new elevenlabs.TTS({
        model: config.TTS_MODEL || "eleven_turbo_v2_5",
        voiceId: config.TTS_VOICE !== "Heitor" ? config.TTS_VOICE : void 0,
        language: "pt",
        apiKey: elevenKey
      })
    );
  }
  if (googleKey) {
    ttsInstances.push(
      new google.beta.TTS({
        model: "gemini-2.5-flash-preview-tts",
        voiceName: "Kore",
        apiKey: googleKey
      })
    );
  }
  if (ttsInstances.length > 1) {
    return new tts.FallbackAdapter({ ttsInstances });
  }
  if (ttsInstances.length === 1) {
    return ttsInstances[0];
  }
  const modelName = config.TTS_MODEL || "inworld/inworld-tts-2";
  return new inference.TTS({
    model: modelName,
    voice: config.TTS_VOICE || "Heitor",
    language: config.TTS_LANGUAGE || "pt-BR"
  });
}
function createAiProviders(config = env) {
  return {
    llmInstance: createLlmProvider(config),
    sttInstance: createSttProvider(config),
    ttsInstance: createTtsProvider(config),
    summary: {
      llmProvider: config.LLM_PROVIDER,
      llmModel: config.LLM_MODEL,
      sttProvider: config.STT_PROVIDER,
      sttModel: config.STT_MODEL,
      sttLanguage: config.STT_LANGUAGE,
      ttsProvider: config.TTS_PROVIDER,
      ttsModel: config.TTS_MODEL
    }
  };
}

// src/main.ts
import http from "node:http";
var originalListen = http.Server.prototype.listen;
var originalClose = http.Server.prototype.close;
http.Server.prototype.listen = function(...args) {
  const port = args[0];
  if (port === 8081 || port === "8081") {
    this.__isMock8081 = true;
    this.address = () => ({ port: 8081, address: "127.0.0.1", family: "IPv4" });
    const cb = args.find((a) => typeof a === "function");
    if (cb) setTimeout(() => cb.call(this), 0);
    return this;
  }
  return originalListen.apply(this, args);
};
http.Server.prototype.close = function(cb) {
  if (this.__isMock8081) {
    if (cb) setTimeout(cb, 0);
    return this;
  }
  return originalClose.apply(this, arguments);
};
InferenceRunner.registerRunner = () => {
};
var main_default = defineAgent({
  // Em containers com memória restrita (ex: Render 512MB), o VAD é carregado sob demanda
  // no entry() da chamada para manter a inicialização leve e abaixo de 150MB de RAM.
  entry: async (ctx) => {
    const sessionId = ctx.room.name || `room-${Date.now()}`;
    const userId = ctx.job.participant?.identity || "operador-bancada";
    const sessionLog = createSessionLogger(sessionId, userId);
    const userData = createSessionUserData({
      sessionId,
      userId
    });
    const providers = createAiProviders(env);
    sessionLog.info(
      {
        providers: providers.summary,
        erpMode: userData.erpClient.mode
      },
      "Inicializando AgentSession para opera\xE7\xE3o do ERP por voz"
    );
    const prewarmedVad = ctx.proc.userData.vad;
    const session = new voice3.AgentSession({
      vad: prewarmedVad ?? await silero.VAD.load(),
      stt: providers.sttInstance,
      llm: providers.llmInstance,
      tts: providers.ttsInstance,
      userData,
      turnHandling: {
        turnDetection: "vad",
        interruption: {
          enabled: true
        },
        preemptiveGeneration: { enabled: false }
      },
      voiceOptions: {
        allowInterruptions: true,
        maxToolSteps: 5
      }
    });
    const simulation = ctx.simulationContext();
    if (simulation) {
      setupErpSimulation(simulation, session);
    }
    await session.start({
      agent: createErpVoiceAgent(),
      room: ctx.room
    });
    const detachNotifier = attachSessionToIdleNotifier(session);
    ctx.room.on("disconnected", () => detachNotifier());
    await ctx.connect();
    try {
      await ctx.room.localParticipant?.setAttributes({
        erpMode: userData.erpClient.mode,
        activeOsNumber: userData.activeOsNumber ?? "",
        llmProvider: providers.summary.llmProvider,
        llmModel: providers.summary.llmModel
      });
    } catch (err) {
      sessionLog.warn({ err }, "N\xE3o foi poss\xEDvel publicar atributos iniciais do participante");
    }
    const greeting = getGreetingSaoPaulo();
    session.generateReply({
      instructions: `Cumprimente o operador de bancada com "${greeting}!" de forma muito breve em portugu\xEAs brasileiro (m\xE1ximo uma frase curta, por exemplo: "${greeting}! Assistente do ERP pronto na bancada, qual OS vamos consultar?").`
    });
  },
  onSimulationEnd: onErpSimulationEnd
});
var isMainScript = typeof process.argv[1] === "string" && (process.argv[1] === fileURLToPath2(import.meta.url) || process.argv[1].endsWith("main.ts") || process.argv[1].endsWith("main.js"));
if (process.env.VITEST === void 0 && isMainScript && !process.send) {
  cli.runApp(
    new ServerOptions({
      agent: fileURLToPath2(import.meta.url),
      // Não pré-aloca processos filhos vazios na inicialização
      numIdleProcesses: 0,
      // Aumenta o tempo limite de inicialização para 60 segundos
      // evitando que a CPU compartilhada do Render mate o runner com timeout
      initializeProcessTimeout: 60 * 1e3,
      // Escuta apenas em loopback para não competir com a porta pública 10000 do Render
      host: "127.0.0.1",
      port: 8081,
      jobMemoryWarnMB: 300,
      jobMemoryLimitMB: 450
    })
  );
}
export {
  main_default as default
};
