import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

// Carrega variáveis de ambiente da raiz do monorepo ou do pacote atual
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  PUBLIC_BASE_URL: z.string().default(''),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),

  // LiveKit
  LIVEKIT_URL: z.string().default('ws://localhost:7880'),
  LIVEKIT_API_KEY: z.string().default('devkey'),
  LIVEKIT_API_SECRET: z.string().default('secret'),
  LIVEKIT_AGENT_NAME: z.string().default('erp-voice-assistant'),

  // ERP Integration (sempre live por padrão; modo mock apenas quando explicitamente solicitado em testes)
  ERP_MODE: z.enum(['mock', 'live']).default('live'),
  ERP_API_BASE_URL: z.string().default('https://inovarfiscal.hneemias.cloud'),
  INOVAR_FISCAL_API_URL: z.string().default('https://inovarfiscal.hneemias.cloud'),
  INOVAR_FISCAL_MCP_URL: z.string().default(''),
  INOVAR_FISCAL_API_KEY: z.string().default(''),
  INOVAR_FISCAL_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
  INOVAR_FISCAL_SYNC_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  ERP_API_TOKEN: z.string().default(''),
  ERP_AUTH_TYPE: z.enum(['bearer', 'api-key', 'basic']).default('bearer'),
  ERP_API_KEY_HEADER: z.string().default('X-API-Key'),
  ERP_API_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),

  // AI Providers
  LLM_PROVIDER: z.enum(['livekit-inference', 'google', 'openai']).default('livekit-inference'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default('gemini-3.5-flash-lite'),

  STT_PROVIDER: z.enum(['livekit-inference', 'deepgram', 'openai']).default('deepgram'),
  STT_API_KEY: z.string().default(''),
  STT_MODEL: z.string().default('nova-3'),
  STT_LANGUAGE: z.string().default('pt-BR'),

  TTS_PROVIDER: z
    .enum(['livekit-inference', 'cartesia', 'elevenlabs', 'google', 'openai'])
    .default('cartesia'),
  TTS_API_KEY: z.string().default(''),
  TTS_MODEL: z.string().default('sonic-3'),
  TTS_VOICE: z.string().default('b0f46533-d4bb-493f-a26f-a99e1f2e86e3'), // Voz Cartesia Heitor (pt-BR)
  TTS_LANGUAGE: z.string().default('pt-BR'),

  // Chaves diretas para provedores e fallbacks
  DEEPGRAM_API_KEY: z.string().default(''),
  GROQ_API_KEY: z.string().default(''),
  CARTESIA_API_KEY: z.string().default(''),
  ELEVEN_API_KEY: z.string().default(''),
  ELEVENLABS_API_KEY: z.string().default(''),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<keyof AppEnv, unknown>>): AppEnv {
  // Normaliza chaves que possam ter sido injetadas como _Value ou _KEY
  const livekitKey =
    process.env.LIVEKIT_API_KEY ||
    (process.env as Record<string, string | undefined>)['LIVEKIT_API_Value'] ||
    '';
  const llmKey =
    process.env.LLM_API_KEY ||
    (process.env as Record<string, string | undefined>)['LLM_API_Value'] ||
    '';
  const sttKey =
    process.env.STT_API_KEY ||
    (process.env as Record<string, string | undefined>)['STT_API_Value'] ||
    '';
  const ttsKey =
    process.env.TTS_API_KEY ||
    (process.env as Record<string, string | undefined>)['TTS_API_Value'] ||
    '';

  const raw = {
    ...process.env,
    ...(livekitKey ? { LIVEKIT_API_KEY: livekitKey } : {}),
    ...(llmKey ? { LLM_API_KEY: llmKey } : {}),
    ...(sttKey ? { STT_API_KEY: sttKey } : {}),
    ...(ttsKey ? { TTS_API_KEY: ttsKey } : {}),
    ...overrides,
  };

  const parsed = envSchema.parse(raw);

  // Garante que process.env.LIVEKIT_API_KEY também seja exposto para o LiveKit Agents SDK
  if (parsed.LIVEKIT_API_KEY && !process.env.LIVEKIT_API_KEY) {
    process.env.LIVEKIT_API_KEY = parsed.LIVEKIT_API_KEY;
  }

  return parsed;
}

export const env: AppEnv = loadEnv();
