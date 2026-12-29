import { loadEnv } from './config/env.js';
import { createApp } from './app.js';

const env = loadEnv();
const app = createApp({ env });

const host = '0.0.0.0';
const server = app.listen(env.PORT, host, () => {
  console.log(`Content Studio — Hybrid OS running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
