import { loadEnv } from './config/env.js';
import { createApp } from './app.js';
import { runAutoPilotCycle } from './services/emailRotation.js';

const env = loadEnv();
const app = createApp({ env });

// Hydrate optional Upstash Redis cloud persistence before accepting traffic (Render Free survival!)
if (app.locals.store?._hasRemoteCloud?.()) {
  app.locals.store.hydrateFromRemote()
    .then((r) => {
      if (r?.hydrated) console.log('[Persistence] Hydrated saved workspace state from Upstash Redis Cloud.');
    })
    .catch(() => {});
}

let autoPilotRunning = false;
const schedulerTimer = setInterval(async () => {
  if (autoPilotRunning) return;
  autoPilotRunning = true;
  try {
    const store = app.locals.store;
    const state = store.getState();
    const res = await runAutoPilotCycle({ state, env });
    if (!res.skipped || res.capsReset || (res.heal?.healedInboxes || 0) > 0 || (res.huntedCount || 0) > 0) {
      store.update(() => {});
      if (res.sentCount > 0 || res.followUpsSent > 0 || res.huntedCount > 0) {
        console.log(`[Auto-Pilot] Hunted ${res.huntedCount || 0}, sent ${res.sentCount || 0} email(s), ${res.followUpsSent || 0} follow-up(s).`);
      }
    }
  } catch (err) {
    console.error('[Auto-Pilot] Tick error:', err?.message || err);
  } finally {
    autoPilotRunning = false;
  }
}, 60 * 1000);
schedulerTimer.unref?.();

const host = '0.0.0.0';
const server = app.listen(env.PORT, host, () => {
  console.log(`Content Studio — Hybrid OS running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled promise rejection:', reason?.message || reason);
});

process.on('SIGTERM', () => {
  clearInterval(schedulerTimer);
  server.close(() => process.exit(0));
});
