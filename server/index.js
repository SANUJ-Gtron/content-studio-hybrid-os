import { loadEnv } from './config/env.js';
import { createApp } from './app.js';
import { runAutoPilotCycle } from './services/emailRotation.js';

const env = loadEnv();
const app = createApp({ env });

let autoPilotRunning = false;
const schedulerTimer = setInterval(async () => {
  if (autoPilotRunning) return;
  autoPilotRunning = true;
  try {
    const store = app.locals.store;
    const state = store.getState();
    const res = await runAutoPilotCycle({ state, env });
    if (!res.skipped || res.capsReset || (res.heal?.healedInboxes || 0) > 0) {
      store.update(() => {});
      if (res.sentCount > 0) {
        console.log(`[Auto-Pilot] Dispatched ${res.sentCount} live cold email(s).`);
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

process.on('SIGTERM', () => {
  clearInterval(schedulerTimer);
  server.close(() => process.exit(0));
});
