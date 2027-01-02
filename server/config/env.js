import path from 'node:path';

/**
 * Parses an integer env var safely.
 * Empty strings, whitespace, NaN, or non-finite values fall back to defaultValue
 * instead of silently turning into 0 or crashing (regression fix from prior project).
 */
function parsePositiveInt(raw, defaultValue, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === undefined || raw === null) return defaultValue;
  const trimmed = String(raw).trim();
  if (!trimmed) return defaultValue;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return defaultValue;
  return parsed;
}

function parsePositiveFloat(raw, defaultValue, { min = 0.0001, max = 100000 } = {}) {
  if (raw === undefined || raw === null) return defaultValue;
  const trimmed = String(raw).trim();
  if (!trimmed) return defaultValue;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return defaultValue;
  return parsed;
}

function parseNonEmptyString(raw, defaultValue = '') {
  if (raw === undefined || raw === null) return defaultValue;
  const trimmed = String(raw).trim();
  return trimmed.length > 0 ? trimmed : defaultValue;
}

let cachedEnv = null;

export function resetEnvCache() {
  cachedEnv = null;
}

export function loadEnv(source = process.env) {
  if (source === process.env && cachedEnv) return cachedEnv;

  const nodeEnvRaw = parseNonEmptyString(source.NODE_ENV, 'development').toLowerCase();
  const nodeEnv = ['development', 'production', 'test'].includes(nodeEnvRaw)
    ? nodeEnvRaw
    : 'development';

  const port = parsePositiveInt(source.PORT, 3000, { min: 1, max: 65535 });

  const env = {
    NODE_ENV: nodeEnv,
    PORT: port,
    APP_BASE_URL: parseNonEmptyString(source.APP_BASE_URL, `http://localhost:${port}`).replace(/\/+$/, ''),
    AGENCY_NAME: parseNonEmptyString(source.AGENCY_NAME, 'Content Studio'),
    DEFAULT_UPI_ID: parseNonEmptyString(source.DEFAULT_UPI_ID, 'contentstudio@upi'),
    DEFAULT_FX_USD_TO_INR: parsePositiveFloat(source.DEFAULT_FX_USD_TO_INR, 85, { min: 1, max: 500 }),

    GEMINI_API_KEY: parseNonEmptyString(source.GEMINI_API_KEY, ''),
    GEMINI_MODEL: parseNonEmptyString(source.GEMINI_MODEL, 'gemini-2.5-flash'),
    GEMINI_TIMEOUT_MS: parsePositiveInt(source.GEMINI_TIMEOUT_MS, 10000, { min: 1000, max: 60000 }),

    SERPER_API_KEY: parseNonEmptyString(source.SERPER_API_KEY, ''),
    TAVILY_API_KEY: parseNonEmptyString(source.TAVILY_API_KEY, ''),

    UPSTASH_REDIS_REST_URL: parseNonEmptyString(source.UPSTASH_REDIS_REST_URL, '').replace(/\/+$/, ''),
    UPSTASH_REDIS_REST_TOKEN: parseNonEmptyString(source.UPSTASH_REDIS_REST_TOKEN, ''),
    SUPABASE_URL: parseNonEmptyString(source.SUPABASE_URL, '').replace(/\/+$/, ''),
    SUPABASE_SERVICE_ROLE_KEY: parseNonEmptyString(source.SUPABASE_SERVICE_ROLE_KEY, ''),

    GAS_EMAIL_RELAY_URL: parseNonEmptyString(source.GAS_EMAIL_RELAY_URL, ''),
    GAS_EMAIL_RELAY_SECRET: parseNonEmptyString(source.GAS_EMAIL_RELAY_SECRET, ''),
    BREVO_API_KEY: parseNonEmptyString(source.BREVO_API_KEY, ''),
    RESEND_API_KEY: parseNonEmptyString(source.RESEND_API_KEY, ''),

    SMTP_HOST: parseNonEmptyString(source.SMTP_HOST, ''),
    SMTP_PORT: parsePositiveInt(source.SMTP_PORT, 465, { min: 1, max: 65535 }),
    SMTP_USER: parseNonEmptyString(source.SMTP_USER, ''),
    SMTP_PASS: parseNonEmptyString(source.SMTP_PASS, ''),
    SMTP_TIMEOUT_MS: parsePositiveInt(source.SMTP_TIMEOUT_MS, 12000, { min: 1000, max: 60000 }),

    CASHFREE_APP_ID: parseNonEmptyString(source.CASHFREE_APP_ID, ''),
    CASHFREE_SECRET_KEY: parseNonEmptyString(source.CASHFREE_SECRET_KEY, ''),
    CASHFREE_ENV: parseNonEmptyString(source.CASHFREE_ENV, 'SANDBOX').toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX',
    CASHFREE_API_VERSION: parseNonEmptyString(source.CASHFREE_API_VERSION, '2026-01-01'),
    CASHFREE_PAYMENT_LINK_BASE: parseNonEmptyString(source.CASHFREE_PAYMENT_LINK_BASE, ''),

    STRIPE_PAYMENT_LINK_URL: parseNonEmptyString(source.STRIPE_PAYMENT_LINK_URL, ''),
    WISE_PAYMENT_LINK_URL: parseNonEmptyString(source.WISE_PAYMENT_LINK_URL, ''),
    DEFAULT_MARKET_MODE: ['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'].includes(parseNonEmptyString(source.DEFAULT_MARKET_MODE, 'AUTO_TIMEZONE').toUpperCase())
      ? parseNonEmptyString(source.DEFAULT_MARKET_MODE, 'AUTO_TIMEZONE').toUpperCase()
      : 'AUTO_TIMEZONE',

    META_VERIFY_TOKEN: parseNonEmptyString(source.META_VERIFY_TOKEN, ''),
    META_APP_SECRET: parseNonEmptyString(source.META_APP_SECRET, ''),
    META_IG_ACCESS_TOKEN: parseNonEmptyString(source.META_IG_ACCESS_TOKEN, ''),
    META_WA_ACCESS_TOKEN: parseNonEmptyString(source.META_WA_ACCESS_TOKEN, ''),
    META_WA_PHONE_NUMBER_ID: parseNonEmptyString(source.META_WA_PHONE_NUMBER_ID, ''),

    WEBHOOK_SECRET: parseNonEmptyString(source.WEBHOOK_SECRET, ''),
    CRON_SECRET: parseNonEmptyString(source.CRON_SECRET, ''),
    ADMIN_USERNAME: parseNonEmptyString(source.ADMIN_USERNAME, 'admin'),
    ADMIN_PASSWORD_HASH: parseNonEmptyString(source.ADMIN_PASSWORD_HASH, ''),
    AUTH_SESSION_SECRET: parseNonEmptyString(source.AUTH_SESSION_SECRET, ''),
    RATE_LIMIT_MAX_API: parsePositiveInt(source.RATE_LIMIT_MAX_API, 240, { min: 10, max: 10000 }),
    BACKUP_RETENTION_DAYS: parsePositiveInt(source.BACKUP_RETENTION_DAYS, 7, { min: 1, max: 30 }),
    START_CLEAN: parseNonEmptyString(source.START_CLEAN, 'false').toLowerCase() === 'true',
    DEFAULT_APP_MODE: parseNonEmptyString(source.DEFAULT_APP_MODE, 'demo').toLowerCase() === 'live' ? 'live' : 'demo',
    DEFAULT_SENDER_EMAILS: parseNonEmptyString(source.DEFAULT_SENDER_EMAILS, ''),
    AUTOPILOT_ENABLED: parseNonEmptyString(source.AUTOPILOT_ENABLED, 'false').toLowerCase() === 'true',
    AUTOPILOT_AUTO_HUNT: parseNonEmptyString(source.AUTOPILOT_AUTO_HUNT, 'true').toLowerCase() !== 'false',
    AUTOPILOT_AUTO_FOLLOWUP: parseNonEmptyString(source.AUTOPILOT_AUTO_FOLLOWUP, 'true').toLowerCase() !== 'false',
    AUTOPILOT_AUTO_REPLY: parseNonEmptyString(source.AUTOPILOT_AUTO_REPLY, 'true').toLowerCase() !== 'false',
    AUTOPILOT_INTERVAL_MINUTES: parsePositiveInt(source.AUTOPILOT_INTERVAL_MINUTES, 15, { min: 5, max: 180 }),
    AUTOPILOT_BATCH_SIZE: parsePositiveInt(source.AUTOPILOT_BATCH_SIZE, 3, { min: 1, max: 15 }),
    STATE_FILE_PATH: parseNonEmptyString(
      source.STATE_FILE_PATH,
      process.env.VERCEL ? '/tmp/content-studio-state.json' : path.resolve(process.cwd(), 'data/studio-state.json')
    )
  };

  if (source === process.env) cachedEnv = env;
  return env;
}

/**
 * Returns non-secret readiness indicators for UI / health endpoints.
 * Never exposes any actual keys, tokens, or passwords.
 */
export function getIntegrationStatus(env = loadEnv()) {
  const hasUpstash = Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
  const hasSupabase = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  return {
    gemini: {
      configured: Boolean(env.GEMINI_API_KEY),
      model: env.GEMINI_MODEL,
      fallbackReady: true
    },
    leadSearch: {
      serperConfigured: Boolean(env.SERPER_API_KEY),
      tavilyConfigured: Boolean(env.TAVILY_API_KEY),
      freeOpenDirectoryReady: true
    },
    persistence: {
      upstashRedisConfigured: hasUpstash,
      supabaseConfigured: hasSupabase,
      mode: hasUpstash ? 'upstash_redis_cloud' : 'local_json_ephemeral'
    },
    security: {
      argon2PasswordLockEnabled: Boolean(env.ADMIN_PASSWORD_HASH),
      rbacEnabled: true,
      rateLimitMaxPerMin: env.RATE_LIMIT_MAX_API || 240,
      backupRetentionDays: env.BACKUP_RETENTION_DAYS || 7
    },
    emailRelays: {
      gasHttpsRelay: Boolean(env.GAS_EMAIL_RELAY_URL),
      gasSecretSet: Boolean(env.GAS_EMAIL_RELAY_SECRET),
      brevoApi: Boolean(env.BREVO_API_KEY),
      resendApi: Boolean(env.RESEND_API_KEY),
      smtpFallback: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
      smtpPort: env.SMTP_PORT
    },
    cashfree: {
      apiConfigured: Boolean(env.CASHFREE_APP_ID && env.CASHFREE_SECRET_KEY),
      webhookSecured: Boolean(env.CASHFREE_SECRET_KEY),
      environment: env.CASHFREE_ENV,
      apiVersion: env.CASHFREE_API_VERSION,
      fallbackLinkConfigured: Boolean(env.CASHFREE_PAYMENT_LINK_BASE)
    },
    globalPayments: {
      stripeConfigured: Boolean(env.STRIPE_PAYMENT_LINK_URL),
      wiseConfigured: Boolean(env.WISE_PAYMENT_LINK_URL)
    },
    meta: {
      instagramConfigured: Boolean(env.META_IG_ACCESS_TOKEN),
      whatsappConfigured: Boolean(env.META_WA_ACCESS_TOKEN && env.META_WA_PHONE_NUMBER_ID),
      webhookSecured: Boolean(env.META_APP_SECRET && env.META_VERIFY_TOKEN)
    },
    leadWebhook: {
      secretProtected: Boolean(env.WEBHOOK_SECRET)
    },
    cron: {
      secretProtected: Boolean(env.CRON_SECRET)
    },
    startup: {
      defaultAppMode: env.DEFAULT_APP_MODE,
      defaultMarketMode: env.DEFAULT_MARKET_MODE,
      startClean: env.START_CLEAN,
      defaultSenderEmailsSet: Boolean(env.DEFAULT_SENDER_EMAILS),
      autoPilotBootEnabled: env.AUTOPILOT_ENABLED,
      appBaseUrl: env.APP_BASE_URL
    }
  };
}
