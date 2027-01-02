import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadEnv, resetEnvCache } from '../server/config/env.js';

function startTestServer(extraEnv = {}, fetchFn) {
  resetEnvCache();
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '0',
    WEBHOOK_SECRET: 'test-wh-secret-999',
    CASHFREE_APP_ID: 'TEST_APP_ID_888',
    CASHFREE_SECRET_KEY: 'cfsk_test_secret_888',
    CASHFREE_ENV: 'SANDBOX',
    CASHFREE_API_VERSION: '2026-01-01',
    META_VERIFY_TOKEN: 'test-meta-verify-777',
    META_APP_SECRET: 'test-meta-app-666',
    CRON_SECRET: 'test-cron-secret-555',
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

async function reqJson(baseUrl, path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* plain text */ }
  return { status: res.status, text, json, headers: res.headers };
}

test('1. Health check, PWA static serving, standalone HTML, zero CASHFREE_SECRET_KEY leak, and strict 404 on unknown /api routes', async () => {
  const { server, baseUrl, env } = await startTestServer();
  try {
    const health = await reqJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.reelsLocked, true);
    assert.equal(health.json.integrations.cashfree.apiConfigured, true);
    assert.equal(health.json.integrations.cashfree.environment, 'SANDBOX');
    assert.equal(health.text.includes(env.CASHFREE_SECRET_KEY), false, 'CASHFREE_SECRET_KEY must NEVER be leaked in /api/health');

    const stateRes = await reqJson(baseUrl, '/api/state');
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.text.includes(env.CASHFREE_SECRET_KEY), false, 'CASHFREE_SECRET_KEY must NEVER be leaked in /api/state');

    const html = await fetch(`${baseUrl}/`);
    assert.equal(html.status, 200);
    const htmlText = await html.text();
    assert.match(htmlText, /Content Studio — Hybrid OS/);
    assert.equal(htmlText.includes(env.CASHFREE_SECRET_KEY), false, 'CASHFREE_SECRET_KEY must NEVER be rendered in frontend HTML');

    const manifest = await reqJson(baseUrl, '/manifest.json');
    assert.equal(manifest.status, 200);
    assert.equal(manifest.json.theme_color, '#0b0d10');

    const standalone = await fetch(`${baseUrl}/content-studio-standalone.html`);
    assert.equal(standalone.status, 200);
    assert.match(await standalone.text(), /Content Studio — Hybrid OS/);

    const missingApi = await reqJson(baseUrl, '/api/does-not-exist');
    assert.equal(missingApi.status, 404);
    assert.equal(missingApi.json.ok, false);
  } finally {
    server.close();
  }
});

test('2. Full Lead -> AI Coach -> Deal Won (Zero Duplicates) -> Agent #7 Fulfillment -> CSV & Separate INR/USD KPIs', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Add lead
    const added = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: {
        name: 'Kesar Loom',
        handle: '@kesarloom.in',
        niche: 'Festive Sarees',
        channel: 'Instagram Cold DM',
        market: 'IN',
        planId: 'in-growth'
      }
    });
    assert.equal(added.status, 201);
    const leadId = added.json.lead.id;

    // Paste reply in AI Coach (no API key -> zero-cost fallback)
    const coach = await reqJson(baseUrl, '/api/ai/coach', {
      method: 'POST',
      body: { leadId, clientReply: 'Done, UPI bhejo!' }
    });
    assert.equal(coach.status, 200);
    assert.equal(coach.json.coach.stage, 5);
    assert.ok(coach.json.coach.wordCount <= 90);

    // Click Deal Won TWICE -> CRM must NOT duplicate handle!
    const won1 = await reqJson(baseUrl, '/api/crm/deal-won', { method: 'POST', body: { leadId } });
    assert.equal(won1.status, 200);
    assert.equal(won1.json.deduplicated, false);
    const crmClientId = won1.json.client.id;

    const won2 = await reqJson(baseUrl, '/api/crm/deal-won', { method: 'POST', body: { leadId } });
    assert.equal(won2.status, 200);
    assert.equal(won2.json.deduplicated, true);

    const matches = won2.json.state.crmClients.filter((c) => c.handle === '@kesarloom.in');
    assert.equal(matches.length, 1, 'Clicking Deal Won twice must NEVER duplicate CRM record');

    // Separate INR & USD KPIs: ₹999 (sample) + ₹999 (Kesar Loom) = ₹1998 INR; $99 USD (never mixed as 2097!)
    assert.equal(won2.json.crmKpis.inr.booked, 1998);
    assert.equal(won2.json.crmKpis.usd.booked, 99);
    assert.equal(won2.json.crmKpis.combinedBookedEstimateInr, 1998 + 99 * 85);

    // Run Dedicated Agent #7 Service Fulfillment on this CRM client
    const fulfill = await reqJson(baseUrl, '/api/agents/fulfill', {
      method: 'POST',
      body: {
        clientId: crmClientId,
        clientBrief: 'Handwoven Kesar silk sarees for Diwali & weddings, COD available across India, ₹3,499-₹8,999.',
        language: 'hinglish'
      }
    });
    assert.equal(fulfill.status, 200);
    assert.equal(fulfill.json.package.counts.descriptions, 5);
    assert.equal(fulfill.json.package.counts.reelsScripts, 15);
    assert.equal(fulfill.json.package.counts.paidAds, 5);
    assert.equal(fulfill.json.package.counts.salesScripts, 10);
    const updatedClient = fulfill.json.state.crmClients.find((c) => c.id === crmClientId);
    assert.ok(updatedClient.progress >= 85);
    assert.ok(updatedClient.deliveryPackage);

    // Download generated client service delivery pack (.md)
    const dl = await fetch(`${baseUrl}/api/crm/${crmClientId}/delivery.txt`);
    assert.equal(dl.status, 200);
    assert.match(await dl.text(), /Kesar Loom — Content Studio Delivery Package/);

    // Export CSV (verifies formula-safe escaping of leading @ in handle)
    const csvRes = await fetch(`${baseUrl}/api/crm/export.csv`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /Client Name,Handle \/ ID/);
    assert.match(csvText, /Kesar Loom,'@kesarloom\.in/);
  } finally {
    server.close();
  }
});

test('3. Dynamic Pricing Manager edits & Focus Plan switch sync immediately to CRM & AI Coach and reject negative prices', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Reject negative/zero price
    const bad = await reqJson(baseUrl, '/api/plans/in-growth', { method: 'PUT', body: { price: -100 } });
    assert.equal(bad.status, 400);

    // Update Growth Pack price to ₹1,199
    const updated = await reqJson(baseUrl, '/api/plans/in-growth', {
      method: 'PUT',
      body: { price: 1199, deliverables: '20 Desc · 16 Hooks · 20 WA Scripts' }
    });
    assert.equal(updated.status, 200);

    // Verify CRM sample client on in-growth synced immediately
    const crmSample = updated.json.state.crmClients.find((c) => c.planId === 'in-growth');
    assert.equal(crmSample.price, 1199);

    // Switch Default Focus Plan (★) to Scale Pack
    const focusRes = await reqJson(baseUrl, '/api/plans/in-scale/focus', { method: 'POST', body: {} });
    assert.equal(focusRes.status, 200);
    assert.equal(focusRes.json.state.plans.find((p) => p.id === 'in-scale').isFocus, true);
    assert.equal(focusRes.json.state.plans.find((p) => p.id === 'in-growth').isFocus, false);

    // Verify AI Coach uses newly updated deliverables/price
    const coach = await reqJson(baseUrl, '/api/ai/coach', {
      method: 'POST',
      body: { lead: { name: 'Glow Co', currency: 'INR', language: 'hinglish', planId: 'in-growth' }, clientReply: 'details please' }
    });
    assert.match(coach.json.coach.reply, /1,199/);
  } finally {
    server.close();
  }
});

test('4. Policy-Compliant Webhooks enforce secrets/HMAC, Cashfree Test ping + Paid sync, 24h Meta windows, Opt-In guard, and CRON_SECRET', async () => {
  const { server, baseUrl, env } = await startTestServer();
  try {
    // 1. Lead capture webhook requires X-Webhook-Secret
    const unauthLead = await reqJson(baseUrl, '/webhook/new-lead', {
      method: 'POST',
      body: { name: 'Form Client', handle: '+91 9900112233' }
    });
    assert.equal(unauthLead.status, 401);

    const authLead = await reqJson(baseUrl, '/webhook/new-lead', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': env.WEBHOOK_SECRET },
      body: { name: 'Form Client', handle: '+91 9900112233', market: 'IN' }
    });
    assert.equal(authLead.status, 200);
    assert.ok(authLead.json.brochureReply.length > 20);

    // 2a. Cashfree Dashboard WEBHOOK_TEST ping returns 200 OK immediately
    const cfTestPing = await reqJson(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      body: JSON.stringify({ type: 'WEBHOOK_TEST', data: { test_object: { test_key: 'test_value' } } })
    });
    assert.equal(cfTestPing.status, 200);
    assert.equal(cfTestPing.json.ok, true);
    assert.equal(cfTestPing.json.testPing, true);

    // 2b. Cashfree HMAC-SHA256 verification rejects bad/missing signature with 401
    const cfAdvBody = JSON.stringify({
      type: 'PAYMENT_LINK_EVENT',
      data: {
        link_id: 'cf_advance_test_001',
        link_status: 'PAID',
        link_notes: { clientName: 'Form Client', handle: '+91 9900112233', paymentStage: 'advance', market: 'IN', planId: 'in-growth' },
        customer_details: { customer_name: 'Form Client', customer_phone: '9900112233' }
      }
    });
    const cfTimestamp = '1767340000123';
    const badCf = await reqJson(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': 'wrong_sig', 'x-webhook-timestamp': cfTimestamp },
      body: cfAdvBody
    });
    assert.equal(badCf.status, 401);

    // 2c. Valid Cashfree HMAC-SHA256 (timestamp + exact rawBody, base64) marks Advance Paid in CRM
    const validCfAdvSig = crypto.createHmac('sha256', env.CASHFREE_SECRET_KEY).update(`${cfTimestamp}${cfAdvBody}`).digest('base64');
    const goodCfAdv = await reqJson(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': validCfAdvSig, 'x-webhook-timestamp': cfTimestamp },
      body: cfAdvBody
    });
    assert.equal(goodCfAdv.status, 200);
    assert.equal(goodCfAdv.json.client.advancePaid, true);

    // 2d. PAYMENT_SUCCESS_WEBHOOK with order_tags marks Final Paid in CRM
    const cfFinalBody = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: {
          order_id: 'cf_order_final_002',
          order_tags: { clientName: 'Form Client', handle: '+91 9900112233', paymentStage: 'final', market: 'IN', planId: 'in-growth' }
        },
        payment: { payment_status: 'SUCCESS' }
      }
    });
    const cfFinalTs = '1767340099999';
    const validCfFinalSig = crypto.createHmac('sha256', env.CASHFREE_SECRET_KEY).update(`${cfFinalTs}${cfFinalBody}`).digest('base64');
    const goodCfFinal = await reqJson(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': validCfFinalSig, 'x-webhook-timestamp': cfFinalTs },
      body: cfFinalBody
    });
    assert.equal(goodCfFinal.status, 200);
    assert.equal(goodCfFinal.json.client.finalPaid, true);

    // 3. Meta IG webhook verification + 24h window enforcement
    const igVerify = await fetch(`${baseUrl}/webhook/meta/instagram?hub.mode=subscribe&hub.verify_token=${env.META_VERIFY_TOKEN}&hub.challenge=CHALLENGE123`);
    assert.equal(igVerify.status, 200);
    assert.equal(await igVerify.text(), 'CHALLENGE123');

    const igExpiredBody = JSON.stringify({ username: '@lateuser', commentText: 'SAMPLE', hoursSinceInteraction: 30 });
    const igExpiredSig = 'sha256=' + crypto.createHmac('sha256', env.META_APP_SECRET).update(igExpiredBody).digest('hex');
    const igExpired = await reqJson(baseUrl, '/webhook/meta/instagram', {
      method: 'POST',
      headers: { 'X-Hub-Signature-256': igExpiredSig },
      body: igExpiredBody
    });
    assert.equal(igExpired.status, 422);
    assert.equal(igExpired.json.code, 'META_24H_WINDOW_EXPIRED');

    // 4. WhatsApp non-opt-in cold send strictly blocked (403)
    const waColdBody = JSON.stringify({ phone: '+91 9811111111', optIn: false, within24hWindow: true });
    const waColdSig = 'sha256=' + crypto.createHmac('sha256', env.META_APP_SECRET).update(waColdBody).digest('hex');
    const waCold = await reqJson(baseUrl, '/webhook/meta/whatsapp', {
      method: 'POST',
      headers: { 'X-Hub-Signature-256': waColdSig },
      body: waColdBody
    });
    assert.equal(waCold.status, 403);
    assert.equal(waCold.json.code, 'NON_OPT_IN_ROUTED_TO_MANUAL');

    // 5. Cron tick requires CRON_SECRET
    const cronUnauth = await reqJson(baseUrl, '/api/cron/tick', { method: 'POST', body: {} });
    assert.equal(cronUnauth.status, 401);

    const cronOk = await reqJson(baseUrl, '/api/cron/tick', {
      method: 'POST',
      headers: { 'X-Cron-Secret': env.CRON_SECRET },
      body: { resetDailyCaps: true }
    });
    assert.equal(cronOk.status, 200);
    assert.equal(cronOk.json.ok, true);
  } finally {
    server.close();
  }
});

test('5. Clear Demo Data wipes all starter samples/counters while preserving settings, plans & real clients, and START_CLEAN boots blank', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Customize settings + add 1 real lead & promote to CRM
    await reqJson(baseUrl, '/api/settings', { method: 'PUT', body: { agencyName: 'My Real Agency', upiId: 'real@upi' } });
    const realLead = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'Real Client Co', handle: '@realclient', market: 'IN', planId: 'in-growth' }
    });
    assert.equal(realLead.status, 201);
    await reqJson(baseUrl, '/api/crm/deal-won', { method: 'POST', body: { leadId: realLead.json.lead.id } });

    // Edit Inbox #1 email to real sender ID
    const inboxEdit = await reqJson(baseUrl, '/api/email/inboxes/inbox-1', {
      method: 'PUT',
      body: { email: 'myreal@agency.in' }
    });
    assert.equal(inboxEdit.status, 200);
    assert.equal(inboxEdit.json.inbox.email, 'myreal@agency.in');

    // Trigger Clear All Demo Data
    const cleared = await reqJson(baseUrl, '/api/state/clear-demo', { method: 'POST', body: {} });
    assert.equal(cleared.status, 200);
    const st = cleared.json.state;

    // Demo leads, [SAMPLE] CRM entries, [SAMPLE] reviews, demo reels & counters are GONE
    assert.equal(st.leads.some((l) => l.isSample), false);
    assert.equal(st.crmClients.some((c) => c.isSample), false);
    assert.equal(st.reviews.some((r) => r.isSample), false);
    assert.equal(st.reelsGrowth.reelsCatalog.length, 0);
    assert.equal(st.reelsGrowth.approved, false);
    assert.equal(st.inboxes[0].sentToday, 0);
    assert.equal(st.executionAgents.every((a) => a.runsToday === 0), true);

    // Real settings, real client, custom inbox email & plans are PRESERVED!
    assert.equal(st.settings.agencyName, 'My Real Agency');
    assert.equal(st.settings.upiId, 'real@upi');
    assert.equal(st.inboxes[0].email, 'myreal@agency.in');
    assert.equal(st.crmClients.length, 1);
    assert.equal(st.crmClients[0].name, 'Real Client Co');
    assert.ok(st.plans.length >= 4);
  } finally {
    server.close();
  }

  // Verify START_CLEAN=true boots completely clean from second 1
  const cleanSrv = await startTestServer({ START_CLEAN: 'true' });
  try {
    const stateRes = await reqJson(cleanSrv.baseUrl, '/api/state');
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.state.leads.length, 0);
    assert.equal(stateRes.json.state.crmClients.length, 0);
    assert.equal(stateRes.json.state.reviews.length, 0);
    assert.equal(stateRes.json.state.reelsGrowth.reelsCatalog.length, 0);
    assert.equal(stateRes.json.state.inboxes[0].sentToday, 0);
  } finally {
    cleanSrv.server.close();
  }
});

test('6. Bulk-replace demo emails with real emails and update runtime API keys without exposing secrets', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Reject invalid email in bulk replace
    const bad = await reqJson(baseUrl, '/api/email/inboxes/replace-all', {
      method: 'POST',
      body: { emailsText: 'not-an-email' }
    });
    assert.equal(bad.status, 400);

    // Replace all 6 demo @contentstudio.in emails with 2 real user emails
    const rep = await reqJson(baseUrl, '/api/email/inboxes/replace-all', {
      method: 'POST',
      body: {
        emailsText: 'sanuj1@gmail.com\nsanuj2@gmail.com',
        provider: 'Brevo API (HTTPS 443)',
        dailyCap: 20
      }
    });
    assert.equal(rep.status, 200);
    assert.equal(rep.json.state.inboxes.length, 2);
    assert.equal(rep.json.state.inboxes[0].email, 'sanuj1@gmail.com');
    assert.equal(rep.json.state.inboxes[0].status, 'SENDING NOW');
    assert.equal(rep.json.state.inboxes[1].email, 'sanuj2@gmail.com');
    assert.equal(rep.json.state.inboxes[1].status, 'STANDBY QUEUE');

    // Update runtime API keys -> readiness flags flip true, but raw secrets NEVER appear in GET /api/state or /api/health
    const rt = await reqJson(baseUrl, '/api/integrations/runtime', {
      method: 'POST',
      body: {
        GEMINI_API_KEY: 'test-secret-gemini-value-999',
        BREVO_API_KEY: 'test-secret-brevo-value-888'
      }
    });
    assert.equal(rt.status, 200);
    assert.equal(rt.json.integrations.gemini.configured, true);
    assert.equal(rt.json.integrations.emailRelays.brevoApi, true);

    const stateCheck = await reqJson(baseUrl, '/api/state');
    assert.ok(!stateCheck.text.includes('test-secret-gemini-value-999'), 'Gemini key must NEVER leak in /api/state');
    assert.ok(!stateCheck.text.includes('test-secret-brevo-value-888'), 'Brevo key must NEVER leak in /api/state');

    const healthCheck = await reqJson(baseUrl, '/api/health');
    assert.ok(!healthCheck.text.includes('test-secret-gemini-value-999'), 'Gemini key must NEVER leak in /api/health');
  } finally {
    server.close();
  }
});

test('7. Portal 50% Pay button NEVER opens merchant.cashfree.com or /webhook/cashfree; /portal/:token/pay mints live Cashfree checkout (with 401 env auto-retry) or shows Instant UPI', async () => {
  // Reject pasting merchant.cashfree.com or /webhook/cashfree into Settings
  const calls = [];
  const mockRetryFetch = async (url) => {
    calls.push(url);
    if (url.includes('api.cashfree.com/pg/links')) {
      return { ok: false, status: 401, text: async () => JSON.stringify({ message: 'authentication Failed' }) };
    }
    if (url.includes('sandbox.cashfree.com/pg/links')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          link_id: 'cf_retry_ok_1',
          link_url: 'https://payments-test.cashfree.com/links/live_checkout_999'
        })
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  const { server, baseUrl } = await startTestServer({
    CASHFREE_APP_ID: 'CF_KEY_NO_PREFIX_123',
    CASHFREE_SECRET_KEY: 'secret_no_prefix_xyz',
    CASHFREE_ENV: 'PRODUCTION',
    CASHFREE_PAYMENT_LINK_BASE: 'https://merchant.cashfree.com/content-studio',
    DEFAULT_APP_MODE: 'live',
    DEFAULT_UPI_ID: '9546058891@slc'
  }, mockRetryFetch);

  try {
    // Settings API must block merchant.cashfree.com & /webhook/cashfree
    const badMerchant = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: { cashfreeLinkBase: 'https://merchant.cashfree.com/content-studio' }
    });
    assert.equal(badMerchant.status, 400);

    const badWebhook = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: { cashfreeLinkBase: 'https://contentcraft-content-studio.onrender.com/webhook/cashfree' }
    });
    assert.equal(badWebhook.status, 400);

    // Create a client deal (no advancePaymentUrl yet, env fallback was poisoned with merchant.cashfree.com)
    const leadRes = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'Fitness Eddy', handle: '@fitnesseddy', market: 'IN', planId: 'in-growth' }
    });
    const wonRes = await reqJson(baseUrl, '/api/crm/deal-won', {
      method: 'POST',
      body: { leadId: leadRes.json.lead.id }
    });
    const token = wonRes.json.client.portalToken;
    assert.ok(token);

    // Portal page must NEVER link to merchant.cashfree.com; it must point Pay button to /portal/:token/pay
    const portalHtml = await (await fetch(`${baseUrl}/portal/${token}`)).text();
    assert.equal(portalHtml.includes('merchant.cashfree.com'), false, 'Portal must NEVER link to merchant.cashfree.com');
    assert.ok(portalHtml.includes(`/portal/${token}/pay`), 'Pay button must route to on-demand /portal/:token/pay');

    // Clicking /portal/:token/pay tries PRODUCTION -> 401 -> auto-retries SANDBOX -> 302 redirects to real Cashfree checkout URL!
    const payRes = await fetch(`${baseUrl}/portal/${token}/pay`, { redirect: 'manual' });
    assert.equal(payRes.status, 302);
    assert.equal(payRes.headers.get('location'), 'https://payments-test.cashfree.com/links/live_checkout_999');
    assert.equal(calls.length, 2, 'Should try primary env then auto-retry alternate env on 401');
  } finally {
    server.close();
  }

  // If BOTH Cashfree hosts return 401, /portal/:token/pay must show Instant UPI Checkout Box instead of merchant.cashfree.com!
  const always401Fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ message: 'authentication Failed' })
  });
  const srv2 = await startTestServer({
    CASHFREE_APP_ID: 'BAD_APP_ID',
    CASHFREE_SECRET_KEY: 'BAD_SECRET',
    CASHFREE_ENV: 'PRODUCTION',
    CASHFREE_PAYMENT_LINK_BASE: 'https://merchant.cashfree.com/content-studio',
    DEFAULT_APP_MODE: 'live',
    DEFAULT_UPI_ID: '9546058891@slc'
  }, always401Fetch);

  try {
    const leadRes = await reqJson(srv2.baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'UPI Fallback Client', handle: '@upiclient', market: 'IN', planId: 'in-growth' }
    });
    const wonRes = await reqJson(srv2.baseUrl, '/api/crm/deal-won', {
      method: 'POST',
      body: { leadId: leadRes.json.lead.id }
    });
    const token = wonRes.json.client.portalToken;

    const payRes = await fetch(`${srv2.baseUrl}/portal/${token}/pay`, { redirect: 'manual' });
    assert.equal(payRes.status, 302);
    const redirectLoc = payRes.headers.get('location') || '';
    assert.match(redirectLoc, new RegExp(`/portal/${token}\\?pay=upi`));
    assert.equal(redirectLoc.includes('merchant.cashfree.com'), false);

    const upiPageHtml = await (await fetch(`${srv2.baseUrl}${redirectLoc}`)).text();
    assert.match(upiPageHtml, /Instant UPI Payment/i);
    assert.match(upiPageHtml, /9546058891@slc/);
    assert.match(upiPageHtml, /upi:\/\/pay\?/);
  } finally {
    srv2.server.close();
  }
});



