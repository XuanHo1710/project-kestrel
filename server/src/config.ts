import 'dotenv/config';

const int = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && process.env[name] ? value : fallback;
};

/** Every environment variable the server reads, in one place. */
export const config = {
  port: int('PORT', 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://kestrel:kestrel@localhost:5432/kestrel',
  corsOrigin: process.env.CORS_ORIGIN ?? '',
  /** Shared secret the Python job sends to write documents. Uploads are refused while it is empty. */
  ingestApiKey: process.env.INGEST_API_KEY ?? '',
  llm: {
    apiKey: (process.env.ZAI_API_KEY ?? '').trim(),
    baseUrl: (process.env.ZAI_BASE_URL ?? 'https://api.z.ai/api/paas/v4').replace(/\/+$/, ''),
    /** Tried in order: when the first is rate limited or down, the next one answers. */
    models: (process.env.ZAI_MODELS ?? 'glm-4.7-flash,glm-4.5-flash')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
    maxTokens: int('ZAI_MAX_TOKENS', 1200),
    firstTokenTimeoutMs: int('ZAI_FIRST_TOKEN_TIMEOUT_MS', 45_000),
    idleTimeoutMs: int('ZAI_IDLE_TIMEOUT_MS', 30_000),
    retryDelayMs: int('ZAI_RETRY_DELAY_MS', 1_500),
  },
  embedding: {
    enabled: process.env.EMBEDDING_PROVIDER !== 'off',
    model: process.env.EMBEDDING_MODEL ?? 'Xenova/multilingual-e5-small',
    cacheDir: process.env.MODEL_CACHE_DIR ?? './.models',
  },
};
