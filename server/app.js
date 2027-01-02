import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { loadEnv } from './config/env.js';
import { StateStore } from './services/store.js';
import { createApiRouter } from './routes/api.js';
import { createWebhookRouter } from './routes/webhooks.js';
import { createPortalRouter } from './routes/portal.js';
import { createPackPortalRouter } from './routes/packPortal.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');

export function createApp({ env: customEnv = null, store: customStore = null, inMemory = false, fetchFn } = {}) {
  const env = customEnv || loadEnv();
  const store = customStore || new StateStore({ filePath: env.STATE_FILE_PATH, env, inMemory, fetchFn });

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

  // Mount policy-compliant webhooks, client demo/handover portal, 1-click copy pack portal, and REST API
  app.use('/webhook', createWebhookRouter({ store, env, fetchFn }));
  app.use('/portal', createPortalRouter({ store, env, fetchFn }));
  app.use('/pack', createPackPortalRouter({ store, env, fetchFn }));
  app.use('/api', createApiRouter({ store, env, fetchFn }));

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
  return app;
}
