import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { loadEnv } from './config/env.js';
import { StateStore } from './services/store.js';
import { createRedisCache } from './services/redisCache.js';
import { attachAuthRole } from './services/authRbac.js';
import { createApiRouter } from './routes/api.js';
import { createWebhookRouter } from './routes/webhooks.js';
import { createPortalRouter } from './routes/portal.js';
import { createPackPortalRouter } from './routes/packPortal.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');

export function createApp({ env: customEnv = null, store: customStore = null, cache: customCache = null, inMemory = false, fetchFn } = {}) {
  const env = customEnv || loadEnv();
  const store = customStore || new StateStore({ filePath: env.STATE_FILE_PATH, env, inMemory, fetchFn });
  const cache = customCache || createRedisCache({ env, fetchFn });

  // Automatic Redis cache invalidation whenever workspace state is mutated
  store.onWrite(() => {
    cache.invalidatePrefix('cs:cache:').catch(() => {});
  });

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows local standalone PWA manifest & client portal inline styling cleanly
      crossOriginEmbedderPolicy: false
    })
  );
  app.use(cors());

  // Preserve rawBody for exact Cashfree & Meta HMAC webhook signature verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      }
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Attach stateless RBAC role context (`admin` | `operator` | `client_portal`)
  app.use(attachAuthRole(env));

  // Upstash Redis-backed rate limiting (with automatic memory fallback) for /api, /portal, and /api/auth.
  // Explicitly mounted ONLY on /api and /portal so verified /webhook/cashfree and /webhook/meta/* callbacks NEVER hit false 429s!
  const shouldSkipRateLimit = (req) => env.NODE_ENV === 'test' && req.get('x-enforce-rate-limit') !== 'true';

  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    store: cache.createRateLimitStore('auth'),
    message: { ok: false, code: 'RATE_LIMITED', error: 'Too many authentication attempts. Please retry shortly.' }
  });

  const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.RATE_LIMIT_MAX_API || 240,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => shouldSkipRateLimit(req) || req.path === '/health',
    store: cache.createRateLimitStore('api'),
    message: { ok: false, code: 'RATE_LIMITED', error: 'Too many API requests — please slow down and retry shortly.' }
  });

  const portalRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    store: cache.createRateLimitStore('portal'),
    message: 'Too many portal requests — please wait a moment and reload.'
  });

  // Mount policy-compliant webhooks (EXEMPT from API/portal rate limiters so Cashfree & Meta retries never receive 429!)
  app.use('/webhook', createWebhookRouter({ store, env, cache, fetchFn }));
  app.use('/portal', portalRateLimiter, createPortalRouter({ store, env, cache, fetchFn }));
  app.use('/pack', portalRateLimiter, createPackPortalRouter({ store, env, fetchFn }));
  app.use('/api/auth', authRateLimiter);
  app.use('/api', (req, res, next) => {
    if (env.NODE_ENV !== 'test') {
      res.on('finish', () => {
        if (res.statusCode >= 400) {
          console.warn(`[API ${res.statusCode}] ${req.method} ${req.originalUrl}`);
        }
      });
    }
    next();
  }, apiRateLimiter, createApiRouter({ store, env, cache, fetchFn }));

  // Serve static PWA frontend (always revalidate HTML/JS/CSS/SW so Render deploys take effect immediately!)
  app.use(
    express.static(PUBLIC_DIR, {
      extensions: ['html'],
      maxAge: env.NODE_ENV === 'production' ? '1h' : 0,
      setHeaders: (res, filePath) => {
        if (/\.(html|js|css)$/i.test(filePath) || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      }
    })
  );

  // SPA fallback ONLY for non-API/non-webhook/non-portal/non-pack GET routes
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/webhook/') ||
      req.path.startsWith('/portal/') ||
      req.path.startsWith('/pack/')
    ) {
      return res.status(404).json({ ok: false, error: 'Endpoint not found.' });
    }
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  // Centralized error handler (no stack leaks in production)
  app.use((err, req, res, _next) => {
    const status = err?.status || 500;
    console.error(`[API Error] ${req.method} ${req.originalUrl} -> ${status}:`, err?.message || err);
    res.status(status).json({
      ok: false,
      error: env.NODE_ENV === 'production' ? 'Internal server error' : (err?.message || 'Unexpected error')
    });
  });

  app.locals.store = store;
  app.locals.env = env;
  app.locals.cache = cache;
  return app;
}
