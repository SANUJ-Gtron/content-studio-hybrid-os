import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadEnv, resetEnvCache } from '../server/config/env.js';
import { StateStore } from '../server/services/store.js';
import { CircuitBreaker, fetchWithTimeout } from '../server/lib/circuitBreaker.js';
import { hashPasswordArgon2id, verifyPasswordArgon2id } from '../server/services/authRbac.js';
import { createBackupSnapshot } from '../server/services/supabaseBackup.js';
import {
  createLocalSeedState,
  debounce,
  localClearDemoData,
  saveLocalApiKeys,
  SERVER_ONLY_SECRET_KEYS
} from '../public/js/clientEngine.js';
import {
  renderChannelAndPlanSplitWidget,
  renderRevenueTrendChart,
  renderStackedChannelUsageChart
} from '../public/js/charts.js';
import { renderSkeletonWorkspace } from '../public/js/renderViews.js';

function startHardeningServer(extraEnv = {}, fetchFn) {
  resetEnvCache();
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '0',
    WEBHOOK_SECRET: 'test-wh-secret-v5-private',
    ...extraEnv
  });
  const app = createApp({ env, inMemory: true, fetchFn });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, env });
    });
  });
}

async function reqJson(baseUrl, reqPath, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, headers: res.headers, json, text };
}

test('V5-1 (Points 1 & 20): GET /api/health returns 200 OK with live subsystem checks + Redis Cache HIT/MISS & auto-invalidation', async () => {
  const { server, baseUrl } = await startHardeningServer();
  try {
    const health = await reqJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(typeof health.json.uptimeSeconds, 'number');
    assert.ok(health.json.checks.redis);
    assert.ok(health.json.checks.supabase);
    assert.equal(health.json.checks.stateSchema.ok, true);
    assert.ok(health.json.checks.circuitBreakers);

    // First call -> Cache MISS
    const s1 = await reqJson(baseUrl, '/api/state/summary');
    assert.equal(s1.status, 200);
    assert.equal(s1.headers.get('x-cache'), 'MISS');

    // Second call -> Cache HIT
    const s2 = await reqJson(baseUrl, '/api/state/summary');
    assert.equal(s2.status, 200);
    assert.equal(s2.headers.get('x-cache'), 'HIT');

    // Analytics cache HIT/MISS
    const a1 = await reqJson(baseUrl, '/api/analytics');
    assert.equal(a1.headers.get('x-cache'), 'MISS');
    const a2 = await reqJson(baseUrl, '/api/analytics');
    assert.equal(a2.headers.get('x-cache'), 'HIT');

    // Write mutation auto-invalidates cache prefix -> next summary is MISS with updated count
    const addLead = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'Cache Invalidation Co', handle: '@cacheinv_co', niche: 'Skincare', market: 'IN' }
    });
    assert.equal(addLead.status, 201);

    const s3 = await reqJson(baseUrl, '/api/state/summary');
    assert.equal(s3.headers.get('x-cache'), 'MISS');
    assert.equal(s3.json.counts.leads, s1.json.counts.leads + 1);

    // Verify render.yaml healthCheckPath is set
    const renderYaml = fs.readFileSync(path.join(process.cwd(), 'render.yaml'), 'utf8');
    assert.match(renderYaml, /healthCheckPath:\s*\/api\/health/);
  } finally {
    server.close();
  }
});

test('V5-2 (Point 4): Paginated endpoints (/api/leads, /api/crm, /api/email/outbox, /api/webhooks/logs) honor ?page=&limit=&q=', async () => {
  const { server, baseUrl } = await startHardeningServer();
  try {
    const p1 = await reqJson(baseUrl, '/api/leads?page=1&limit=2');
    assert.equal(p1.status, 200);
    assert.equal(p1.json.ok, true);
    assert.ok(p1.json.items.length <= 2);
    assert.equal(p1.json.pagination.page, 1);
    assert.equal(p1.json.pagination.limit, 2);
    assert.ok(p1.json.pagination.total >= 1);

    const searchRes = await reqJson(baseUrl, '/api/leads?page=1&limit=10&q=aarav');
    assert.equal(searchRes.status, 200);
    assert.ok(Array.isArray(searchRes.json.items));

    const crmP = await reqJson(baseUrl, '/api/crm?page=1&limit=2');
    assert.equal(crmP.status, 200);
    assert.ok(crmP.json.pagination);

    const obP = await reqJson(baseUrl, '/api/email/outbox?page=1&limit=5');
    assert.equal(obP.status, 200);
    assert.ok(obP.json.pagination);

    const whP = await reqJson(baseUrl, '/api/webhooks/logs?page=1&limit=5');
    assert.equal(whP.status, 200);
    assert.ok(whP.json.pagination);
  } finally {
    server.close();
  }
});

test('V5-3 (Points 9 & 11): Argon2id password hashing + stateless login + RBAC role enforcement', async () => {
  const hash = await hashPasswordArgon2id('UltraSafePass#2027');
  assert.ok(hash.startsWith('$argon2id$'), 'Expected strict Argon2id hash prefix');
  assert.equal(await verifyPasswordArgon2id(hash, 'UltraSafePass#2027'), true);
  assert.equal(await verifyPasswordArgon2id(hash, 'WrongPass#2027'), false);

  const { server, baseUrl } = await startHardeningServer({
    ADMIN_USERNAME: 'founder',
    ADMIN_PASSWORD_HASH: hash,
    AUTH_SESSION_SECRET: 'test-session-secret-xyz'
  });

  try {
    // 1. Unauthenticated caller is blocked on admin routes (401)
    const blockedSettings = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: { agencyName: 'Hijacked' }
    });
    assert.equal(blockedSettings.status, 401);
    assert.equal(blockedSettings.json.code, 'AUTH_REQUIRED');

    const blockedClear = await reqJson(baseUrl, '/api/state/clear-demo', { method: 'POST', body: {} });
    assert.equal(blockedClear.status, 401);

    // 2. Wrong password rejected with 401
    const badLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'founder', password: 'WrongPassword' }
    });
    assert.equal(badLogin.status, 401);

    // 3. Valid Argon2id login succeeds & issues stateless Bearer token + HttpOnly cookie
    const goodLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'founder', password: 'UltraSafePass#2027' }
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.json.ok, true);
    assert.equal(goodLogin.json.role, 'admin');
    assert.ok(goodLogin.json.token);
    const setCookie = goodLogin.headers.get('set-cookie') || '';
    assert.match(setCookie, /cs_session=/);
    assert.match(setCookie, /HttpOnly/i);

    // 4. Authenticated admin can update settings
    const okSettings = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${goodLogin.json.token}` },
      body: { agencyName: 'Verified Glass Studio' }
    });
    assert.equal(okSettings.status, 200);
    assert.equal(okSettings.json.state.settings.agencyName, 'Verified Glass Studio');
  } finally {
    server.close();
  }

  // 5. Explicit least-privilege role header (operator) blocked with 403 on admin routes even without password lock
  const srv2 = await startHardeningServer();
  try {
    const forbidden = await reqJson(srv2.baseUrl, '/api/reels/approve', {
      method: 'POST',
      headers: { 'X-User-Role': 'operator' },
      body: { approved: true, monthlyBudgetInr: 7500 }
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json.code, 'FORBIDDEN_ROLE');
  } finally {
    srv2.server.close();
  }
});

test('V5-4 (Point 10): Zero server-side API keys or signing secrets leak in API responses, backups, or localStorage helpers', async () => {
  const sentinelSecrets = {
    GEMINI_API_KEY: 'AIzaSyTestSecretSentinelValue99999',
    CASHFREE_SECRET_KEY: 'cfsk_test_secret_sentinel_88888',
    SUPABASE_SERVICE_ROLE_KEY: 'supa_service_role_sentinel_77777',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_token_sentinel_66666',
    META_APP_SECRET: 'meta_secret_sentinel_55555',
    WEBHOOK_SECRET: 'webhook_secret_sentinel_44444'
  };

  const { server, baseUrl } = await startHardeningServer(sentinelSecrets);
  try {
    const responses = [
      await reqJson(baseUrl, '/api/health'),
      await reqJson(baseUrl, '/api/state'),
      await reqJson(baseUrl, '/api/state/summary'),
      await reqJson(baseUrl, '/api/backups/run', { method: 'POST', body: { label: 'audit' } }),
      await reqJson(baseUrl, '/api/backups')
    ];

    for (const r of responses) {
      for (const [k, secretVal] of Object.entries(sentinelSecrets)) {
        assert.equal(r.text.includes(secretVal), false, `Secret ${k} leaked in response!`);
      }
    }

    // Verify clientEngine saveLocalApiKeys strictly strips ALL SERVER_ONLY_SECRET_KEYS
    const merged = saveLocalApiKeys({
      CASHFREE_APP_ID: 'TEST_PUBLIC_ID',
      ...sentinelSecrets
    });
    assert.equal(merged.CASHFREE_APP_ID, 'TEST_PUBLIC_ID');
    for (const k of SERVER_ONLY_SECRET_KEYS) {
      assert.equal(merged[k], undefined, `saveLocalApiKeys must strip ${k}`);
    }
  } finally {
    server.close();
  }
});

test('V5-5 (Point 13): Express Rate Limiting enforces 429 on bursts while keeping Cashfree webhooks strictly exempt', async () => {
  const { server, baseUrl } = await startHardeningServer({ RATE_LIMIT_MAX_API: '120' });
  try {
    let hit429 = false;
    for (let i = 0; i < 30; i += 1) {
      const r = await reqJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        headers: { 'x-enforce-rate-limit': 'true' },
        body: { username: 'admin', password: 'wrong' }
      });
      if (r.status === 429) {
        hit429 = true;
        assert.equal(r.json.code, 'RATE_LIMITED');
        break;
      }
    }
    assert.equal(hit429, true, 'Expected HTTP 429 RATE_LIMITED after bursting /api/auth/login (>25 req)');

    // Verified Cashfree webhook test pings MUST NEVER be 429'd even under burst!
    for (let i = 0; i < 30; i += 1) {
      const wh = await reqJson(baseUrl, '/webhook/cashfree', {
        method: 'POST',
        headers: { 'x-enforce-rate-limit': 'true' },
        body: { type: 'WEBHOOK_TEST', data: { test_object: true } }
      });
      assert.equal(wh.status, 200, `Webhook should stay exempt from 429 (got ${wh.status})`);
    }
  } finally {
    server.close();
  }
});

test('V5-6 (Points 16 & 19): Circuit Breaker trips OPEN after 5 failures -> HALF_OPEN recovery + strict AbortController timeout', async () => {
  const cb = new CircuitBreaker('test_vendor', { failureThreshold: 5, openDurationMs: 60000 });
  const t0 = Date.now();

  for (let i = 0; i < 4; i += 1) {
    cb.recordFailure('upstream 502', t0 + i * 10);
    assert.equal(cb.state, 'CLOSED');
    assert.equal(cb.canExecute(t0 + i * 10), true);
  }
  // 5th consecutive failure trips OPEN
  cb.recordFailure('upstream 502', t0 + 100);
  assert.equal(cb.state, 'OPEN');
  assert.equal(cb.canExecute(t0 + 10_000), false);

  // Rejects immediately while OPEN
  await assert.rejects(
    () => cb.execute(async () => 'should_not_run'),
    (err) => err.code === 'CIRCUIT_OPEN'
  );

  // After 60s cooldown -> HALF_OPEN probe allowed -> recovers to CLOSED on success
  assert.equal(cb.canExecute(t0 + 61_000), true);
  assert.equal(cb.state, 'HALF_OPEN');
  cb.recordSuccess();
  assert.equal(cb.state, 'CLOSED');
  assert.equal(cb.consecutiveFailures, 0);

  // Strict AbortController timeout aborts hung fetch cleanly
  const hungFetch = (_url, opts) => new Promise((_resolve, reject) => {
    opts.signal.addEventListener('abort', () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      reject(err);
    });
  });

  await assert.rejects(
    () => fetchWithTimeout(hungFetch, 'https://slow.example/api', {}, { timeoutMs: 1000, vendor: 'timeout_probe' }),
    /timed out|aborted/i
  );
});

test('V5-7 (Point 17): 24h+ Idempotency Keys prevent duplicate Cashfree payment link creation and duplicate webhook execution', async () => {
  let cashfreeCalls = 0;
  const cfSecret = 'cfsk_idem_secret_test';
  const mockFetch = async (url) => {
    if (url.includes('cashfree.com/pg/links')) {
      cashfreeCalls += 1;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          link_id: `cf_adv_${cashfreeCalls}`,
          link_url: `https://payments-test.cashfree.com/links/cf_adv_${cashfreeCalls}`
        })
      };
    }
    return { ok: true, status: 200, text: async () => '{}' };
  };

  const { server, baseUrl } = await startHardeningServer({
    DEFAULT_APP_MODE: 'live',
    CASHFREE_APP_ID: 'TEST_IDEM_APP',
    CASHFREE_SECRET_KEY: cfSecret,
    CASHFREE_ENV: 'SANDBOX'
  }, mockFetch);

  try {
    // 1. Get first CRM client
    const st = await reqJson(baseUrl, '/api/state');
    const client = st.json.state.crmClients[0];
    assert.ok(client);

    // 2. Call advance-link twice with the same Idempotency-Key -> Cashfree API called ONCE!
    const idemHeader = { 'Idempotency-Key': 'idem-pay-link-key-001' };
    const r1 = await reqJson(baseUrl, `/api/crm/${client.id}/advance-link`, {
      method: 'POST',
      headers: idemHeader,
      body: { sendEmail: false }
    });
    assert.equal(r1.status, 200);
    assert.equal(cashfreeCalls, 1);

    const r2 = await reqJson(baseUrl, `/api/crm/${client.id}/advance-link`, {
      method: 'POST',
      headers: idemHeader,
      body: { sendEmail: false }
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.idempotentReplay, true);
    assert.equal(cashfreeCalls, 1, 'Cashfree API MUST NOT be called twice for the same Idempotency-Key');

    // 3. Call POST /webhook/cashfree twice with same payment ID -> 2nd is deduplicated!
    const whBodyObj = {
      type: 'PAYMENT_LINK_EVENT',
      data: {
        link_id: 'cf_wh_link_9001',
        link_status: 'PAID',
        link_amount: 499,
        link_notes: { handle: client.handle, clientName: client.name, paymentStage: 'advance' },
        customer_details: { customer_name: client.name, customer_email: 'owner@testbrand.in' }
      }
    };
    const rawBody = JSON.stringify(whBodyObj);
    const ts = String(Date.now());
    const sig = crypto.createHmac('sha256', cfSecret).update(`${ts}${rawBody}`).digest('base64');
    const whHeaders = {
      'Content-Type': 'application/json',
      'x-webhook-timestamp': ts,
      'x-webhook-signature': sig,
      'Idempotency-Key': 'cf-wh-idem-9001'
    };

    const w1Res = await fetch(`${baseUrl}/webhook/cashfree`, { method: 'POST', headers: whHeaders, body: rawBody });
    const w1Json = await w1Res.json();
    assert.equal(w1Res.status, 200);
    assert.equal(w1Json.ok, true);
    assert.notEqual(w1Json.idempotentReplay, true);

    const w2Res = await fetch(`${baseUrl}/webhook/cashfree`, { method: 'POST', headers: whHeaders, body: rawBody });
    const w2Json = await w2Res.json();
    assert.equal(w2Res.status, 200);
    assert.equal(w2Json.ok, true);
    assert.equal(w2Json.idempotentReplay, true);
    assert.equal(w2Json.deduplicated, true);
  } finally {
    server.close();
  }
});

test('V5-8 (Points 12, 15, 18): Async Email Batch Queue (202), Daily Backups + Download, and Parameterized Supabase PostgREST', async () => {
  const supabaseRequests = [];
  const mockFetch = async (url, opts = {}) => {
    if (url.includes('supabase.co/rest/v1/studio_backups')) {
      supabaseRequests.push({ url, method: opts.method || 'GET', body: opts.body });
      return { ok: true, status: 201, text: async () => '[]' };
    }
    return { ok: true, status: 200, text: async () => '{}' };
  };

  const { server, baseUrl } = await startHardeningServer({
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'supa-role-key-private'
  }, mockFetch);

  try {
    // 1. Async Background Email Batch returns HTTP 202 immediately
    const queued = await reqJson(baseUrl, '/api/jobs/email-batch', {
      method: 'POST',
      body: { batchSize: 2, simulate: true }
    });
    assert.equal(queued.status, 202);
    assert.equal(queued.json.ok, true);
    assert.ok(queued.json.jobId);

    // Wait briefly for background job completion
    let completed = false;
    for (let i = 0; i < 10; i += 1) {
      await new Promise((r) => setTimeout(r, 60));
      const status = await reqJson(baseUrl, `/api/jobs/${queued.json.jobId}/status`);
      if (status.json?.job?.status === 'completed') {
        completed = true;
        break;
      }
    }
    assert.equal(completed, true, 'Async email batch job should complete cleanly');

    // 2. Run Snapshot Backup & download it
    const bk = await reqJson(baseUrl, '/api/backups/run', { method: 'POST', body: { label: 'nightly' } });
    assert.equal(bk.status, 200);
    assert.equal(bk.json.ok, true);
    assert.ok(bk.json.backup.id);

    const list = await reqJson(baseUrl, '/api/backups');
    assert.equal(list.status, 200);
    assert.ok(list.json.backups.some((b) => b.id === bk.json.backup.id));

    const dl = await reqJson(baseUrl, `/api/backups/${bk.json.backup.id}/download`);
    assert.equal(dl.status, 200);
    assert.match(dl.headers.get('content-disposition') || '', /attachment; filename="content-studio-backup-/);
    assert.ok(dl.json.settings && Array.isArray(dl.json.plans));

    // Verify parameterized Supabase PostgREST insert + 7-day retention DELETE were executed cleanly
    assert.ok(supabaseRequests.some((r) => r.method === 'POST'), 'Expected Supabase PostgREST backup insert');
    assert.ok(supabaseRequests.some((r) => r.method === 'DELETE' && r.url.includes('created_at=lt.')), 'Expected 7-day retention prune query');

    // Verify direct createBackupSnapshot helper uploads cleanly & enforces 7-day retention
    const direct = await createBackupSnapshot({
      store: new StateStore({ inMemory: true }),
      env: { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret', BACKUP_RETENTION_DAYS: 7 },
      trigger: 'unit_test',
      fetchFn: mockFetch
    });
    assert.equal(direct.ok, true);
    assert.equal(direct.backup.retentionDays, 7);
    assert.equal(direct.backup.storage, 'supabase_and_local');
  } finally {
    server.close();
  }
});

test('V5-9 (PART 1 & Points 2, 3, 5, 7, 8): Frosted-Glass Dashboard V2 UI shell, 4 Accents, Night Mode, Charts, Debounce & Lazy Images', async () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');

  // Verify Two-Panel Floating Glass Shell + 4 Theme Accents + Night Mode Switch + Market Switcher + Revenue Tab + Skeletons
  assert.match(html, /id="glass-backdrop"/);
  assert.match(html, /id="glass-sidebar"/);
  assert.match(html, /id="glass-workspace"/);
  assert.match(html, /data-tab="revenue"/);
  assert.match(html, /data-glass-accent="obsidian"/);
  assert.match(html, /data-glass-accent="graphite"/);
  assert.match(html, /data-glass-accent="amber"/);
  assert.match(html, /data-glass-accent="aurora"/);
  assert.match(html, /id="btn-night-mode-toggle"/);
  assert.match(html, /data-workspace-market="ALL"/);
  assert.match(html, /data-workspace-market="INR"/);
  assert.match(html, /data-workspace-market="USD"/);
  assert.match(html, /loading="lazy"\s+decoding="async"/);
  assert.match(html, /skeleton-shimmer/);

  // Verify exact glass translucency + light-glass high contrast rules exist in styles.css
  assert.match(css, /rgba\(14,\s*19,\s*27,\s*0\.72\)/);
  assert.match(css, /rgba\(248,\s*250,\s*252,\s*0\.80\)/);
  assert.match(css, /font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /body\.theme-obsidian/);
  assert.match(css, /body\.theme-graphite/);
  assert.match(css, /body\.theme-amber/);
  assert.match(css, /body\.theme-aurora/);

  // Verify all new V2 charts + skeleton render cleanly with zero NaN/undefined on BOTH populated & 0-record empty states
  const seed = createLocalSeedState();
  const empty = createLocalSeedState();
  localClearDemoData(empty);

  for (const st of [seed, empty]) {
    const outputs = [
      renderRevenueTrendChart(st, 'INR', 14),
      renderRevenueTrendChart(st, 'USD', 7),
      renderChannelAndPlanSplitWidget(st),
      renderStackedChannelUsageChart(st, 14),
      renderSkeletonWorkspace()
    ];
    for (const out of outputs) {
      assert.ok(typeof out === 'string' && out.length > 80);
      assert.equal(/\bNaN\b/.test(out), false);
      assert.equal(/\bInfinity\b/.test(out), false);
      assert.equal(/\bundefined\b/.test(out), false);
    }
    // Verify smooth cubic-bezier spline command 'C' in Revenue Trend chart
    assert.match(renderRevenueTrendChart(st, 'INR', 14), / C\d/);
  }

  // Verify 300ms debounce helper coalesces rapid calls into 1 invocation
  let calls = 0;
  let lastVal = '';
  const fn = debounce((v) => { calls += 1; lastVal = v; }, 35);
  fn('a');
  fn('ab');
  fn('abc');
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(calls, 1);
  assert.equal(lastVal, 'abc');
});
