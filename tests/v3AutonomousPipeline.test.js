import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadEnv, resetEnvCache } from '../server/config/env.js';
import { runLiveLeadHunt, parseBusinessContactsFromHtml } from '../server/services/leadHunter.js';
import { dispatchFollowUpEmails } from '../server/services/emailRotation.js';
import { StateStore } from '../server/services/store.js';

function startTestServer(extraEnv = {}, fetchFn) {
  resetEnvCache();
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '0',
    APP_BASE_URL: 'https://contentcraft-content-studio.onrender.com',
    WEBHOOK_SECRET: 'test-v3-wh-secret',
    CASHFREE_SECRET_KEY: 'cfsk_test_v3_secret',
    CASHFREE_ENV: 'SANDBOX',
    CASHFREE_API_VERSION: '2026-01-01',
    META_VERIFY_TOKEN: 'test-v3-meta-verify',
    META_APP_SECRET: 'test-v3-meta-app-secret',
    ...extraEnv
  });
  const app = createApp({ env, inMemory: true, fetchFn });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, app, env, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function reqRaw(baseUrl, reqPath, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML or plain text */ }
  return { status: res.status, text, json, headers: res.headers };
}

test('V3-1: Real Live Business Lead Hunter discovers public websites, extracts contacts (SSRF-guarded), and dual-routes Emails + Manual DM handles with zero duplicates', async () => {
  const htmlFixtures = {
    'https://noorbotanicals.in/': `
      <html><head><title>Noor Botanicals | Ayurvedic Skincare</title>
      <meta name="description" content="Pure cold-pressed saffron and kumkumadi oils handcrafted in Jaipur." /></head>
      <body>
        <footer>
          <a href="mailto:founder@noorbotanicals.in">Contact</a>
          <a href="https://instagram.com/noorbotanicals.in">Instagram</a>
          <a href="https://wa.me/919820011223">WhatsApp</a>
        </footer>
      </body></html>`,
    'https://jaipurloom.in/': `
      <html><head><title>Jaipur Loom Studio</title>
      <meta name="description" content="Handblock cotton sarees and festive kurtis shipped pan-India." /></head>
      <body><p>Write to hello@jaipurloom.in or call <a href="tel:+919829055441">Call</a></p></body></html>`
  };

  const parsed = parseBusinessContactsFromHtml(htmlFixtures['https://noorbotanicals.in/'], 'https://noorbotanicals.in/');
  assert.deepEqual(parsed.emails, ['founder@noorbotanicals.in']);
  assert.equal(parsed.instagram, '@noorbotanicals.in');
  assert.equal(parsed.whatsapp, '+919820011223');

  const mockFetch = async (url) => {
    if (url.includes('google.serper.dev')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          organic: [
            { title: 'Noor Botanicals - Ayurvedic Oils', link: 'https://noorbotanicals.in/', snippet: 'Ayurvedic skincare India' },
            { title: 'Jaipur Loom Studio', link: 'https://jaipurloom.in/', snippet: 'Handblock ethnic wear' },
            { title: 'Amazon Junk', link: 'https://www.amazon.in/skincare', snippet: 'Marketplace should be skipped' }
          ]
        })
      };
    }
    if (htmlFixtures[url]) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/html' },
        text: async () => htmlFixtures[url]
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const mockLookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const env = loadEnv({ NODE_ENV: 'test', SERPER_API_KEY: 'test-serper-key', START_CLEAN: 'true', DEFAULT_APP_MODE: 'live' });
  const store = new StateStore({ env, inMemory: true });
  const state = store.getState();

  const res1 = await runLiveLeadHunt({
    state,
    country: 'IN',
    niche: 'Ayurvedic Skincare & Ethnic Wear',
    maxLeads: 6,
    env,
    fetchFn: mockFetch,
    lookupFn: mockLookup
  });

  assert.equal(res1.ok, true);
  assert.equal(res1.totalDiscovered, 2);
  assert.equal(res1.addedEmailCount, 2);
  assert.equal(res1.addedManualCount, 2);
  assert.equal(state.emailOutboxQueue.length, 2);
  assert.equal(state.leads.length, 2);
  assert.equal(state.leads.every((l) => l.isDemo === false), true);
  assert.ok(state.leads.some((l) => l.handle === '@noorbotanicals.in' && l.channel === 'Instagram Cold DM'));
  assert.ok(state.leads.some((l) => l.handle === '+919829055441' && l.channel === 'Non-Opt-In WhatsApp'));

  // Second run on same businesses MUST NOT duplicate emails or manual DM leads
  const res2 = await runLiveLeadHunt({
    state,
    country: 'IN',
    niche: 'Ayurvedic Skincare & Ethnic Wear',
    maxLeads: 6,
    env,
    fetchFn: mockFetch,
    lookupFn: mockLookup
  });
  assert.equal(res2.addedEmailCount, 0);
  assert.equal(res2.addedManualCount, 0);
  assert.equal(state.emailOutboxQueue.length, 2);
  assert.equal(state.leads.length, 2);
});

test('V3-2: Automated V2.2 +6h / +18h / +30h Value-Add Follow-Up sequence dispatches nudges and strictly stops on replied/opted-out leads', async () => {
  const sentEmails = [];
  const mockFetch = async (url, opts) => {
    if (url.includes('api.brevo.com')) {
      const payload = JSON.parse(opts.body);
      sentEmails.push({ to: payload.to[0].email, subject: payload.subject, text: payload.textContent || '' });
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: `fu-${sentEmails.length}` }) };
    }
    return { ok: false, status: 500, text: async () => 'unexpected' };
  };

  const env = loadEnv({
    NODE_ENV: 'test',
    BREVO_API_KEY: 'test-brevo-fu',
    DEFAULT_SENDER_EMAILS: 'outreach@myagency.in',
    DEFAULT_APP_MODE: 'live',
    START_CLEAN: 'true'
  });
  const store = new StateStore({ env, inMemory: true });
  const state = store.getState();

  const t0 = Date.UTC(2026, 11, 1, 10, 0, 0);
  const HOUR = 3600 * 1000;
  state.emailOutboxQueue.push(
    { id: 'q1', name: 'Noor Silk', email: 'founder@noorsilk.in', niche: 'Sarees', market: 'IN', status: 'Sent', sentAt: new Date(t0).toISOString(), followUpStage: 0, replied: false, optedOut: false, closedWon: false, isDemo: false },
    { id: 'q2', name: 'Already Replied Co', email: 'hi@replied.in', niche: 'Skincare', market: 'IN', status: 'Sent', sentAt: new Date(t0).toISOString(), followUpStage: 0, replied: true, optedOut: false, closedWon: false, isDemo: false }
  );

  // +3h -> nothing due yet
  const h3 = await dispatchFollowUpEmails({ state, env, simulate: false, nowMs: t0 + 3 * HOUR, fetchFn: mockFetch });
  assert.equal(h3.sentCount, 0);

  // +7h -> sends Stage 1 (+6h) DM Price-Objection Script ONLY to q1 (never q2 who already replied!)
  const h7 = await dispatchFollowUpEmails({ state, env, simulate: false, nowMs: t0 + 7 * HOUR, fetchFn: mockFetch });
  assert.equal(h7.sentCount, 1);
  assert.equal(state.emailOutboxQueue[0].followUpStage, 1);
  assert.equal(sentEmails[0].to, 'founder@noorsilk.in');
  assert.ok(!/just checking in|following up|dear sir/i.test(sentEmails[0].text), 'Follow-up 1 must contain zero robotic filler');

  // +19h -> sends Stage 2 (+18h) Competitor Hook Insight
  const h19 = await dispatchFollowUpEmails({ state, env, simulate: false, nowMs: t0 + 19 * HOUR, fetchFn: mockFetch });
  assert.equal(h19.sentCount, 1);
  assert.equal(state.emailOutboxQueue[0].followUpStage, 2);
  assert.ok(!/just checking in|following up|dear sir/i.test(sentEmails[1].text), 'Follow-up 2 must contain zero robotic filler');

  // +32h -> sends Stage 3 (+30h) Polite Urgency Close ("GO")
  const h32 = await dispatchFollowUpEmails({ state, env, simulate: false, nowMs: t0 + 32 * HOUR, fetchFn: mockFetch });
  assert.equal(h32.sentCount, 1);
  assert.equal(state.emailOutboxQueue[0].followUpStage, 3);
  assert.match(sentEmails[2].text, /\bGO\b/);

  // +48h -> sequence finished, zero extra spam!
  const h48 = await dispatchFollowUpEmails({ state, env, simulate: false, nowMs: t0 + 48 * HOUR, fetchFn: mockFetch });
  assert.equal(h48.sentCount, 0);
  assert.equal(sentEmails.length, 3);
});

test('V3-3 & V3-4: FULL AUTONOMOUS DEAL LIFECYCLE (Inbound Reply -> Auto 50% Advance Cashfree Link -> Advance Paid -> Agent #7 Demo Preview Portal -> Final 50% Paid -> 100% Unlocked Handover + Verified 5-Star Review)', async () => {
  const outboundEmails = [];
  const cashfreeCalls = [];

  const mockFetch = async (url, opts) => {
    if (url.includes('sandbox.cashfree.com/pg/links')) {
      const payload = JSON.parse(opts.body);
      cashfreeCalls.push({ url, headers: opts.headers, payload });
      const stage = payload.link_notes?.paymentStage || 'advance';
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cf_link_id: `cflink_${stage}_${cashfreeCalls.length}`,
          link_id: payload.link_id,
          link_url: `https://payments-test.cashfree.com/links/mock_${stage}_${cashfreeCalls.length}`
        })
      };
    }
    if (url.includes('api.brevo.com/v3/smtp/email')) {
      const payload = JSON.parse(opts.body);
      outboundEmails.push(payload);
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: `brevo-life-${outboundEmails.length}` }) };
    }
    return { ok: false, status: 500, text: async () => 'unexpected' };
  };

  const { server, env, baseUrl } = await startTestServer({
    BREVO_API_KEY: 'test-brevo-life',
    CASHFREE_APP_ID: 'TEST_APP_ABC123',
    CASHFREE_SECRET_KEY: 'cfsk_test_secret_xyz',
    CASHFREE_ENV: 'SANDBOX',
    CASHFREE_API_VERSION: '2026-01-01',
    DEFAULT_SENDER_EMAILS: 'agency@contentstudio-live.in',
    DEFAULT_APP_MODE: 'live',
    START_CLEAN: 'true'
  }, mockFetch);

  try {
    // STEP 1: Inbound prospect email reply saying they are ready to pay -> AI Closer auto-creates 50% Advance Cashfree Link & emails it!
    const replyRes = await reqRaw(baseUrl, '/webhook/email-reply', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': env.WEBHOOK_SECRET },
      body: {
        fromEmail: 'founder@zarihouse.in',
        fromName: 'Zari House Jaipur',
        subject: 'Re: Quick copy idea for Zari House',
        body: 'Looks awesome! Done, send payment link / UPI bhejo start karte hain.'
      }
    });
    assert.equal(replyRes.status, 200);
    assert.equal(replyRes.json.ok, true);
    assert.equal(replyRes.json.coach.intent, 'ready_to_close');
    assert.ok(replyRes.json.advanceFlow.paymentLink.shortUrl.includes('payments-test.cashfree.com/links/mock_advance_1'));
    assert.equal(replyRes.json.advanceFlow.paymentLink.mode, 'live_cashfree');
    assert.equal(cashfreeCalls.length, 1);
    assert.equal(cashfreeCalls[0].headers['x-client-id'], 'TEST_APP_ABC123');
    assert.equal(cashfreeCalls[0].headers['x-client-secret'], 'cfsk_test_secret_xyz');
    assert.equal(cashfreeCalls[0].headers['x-api-version'], '2026-01-01');
    assert.equal(cashfreeCalls[0].payload.link_notes.paymentStage, 'advance');
    assert.match(cashfreeCalls[0].payload.link_meta.notify_url, /\/webhook\/cashfree$/);
    assert.equal(outboundEmails.length, 1);
    assert.match(outboundEmails[0].textContent, /mock_advance_1/);
    assert.match(outboundEmails[0].textContent, /\/portal\//);

    // Automated noreply sender MUST be ignored (zero reply loops)
    const autoBounce = await reqRaw(baseUrl, '/webhook/email-reply', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': env.WEBHOOK_SECRET },
      body: { fromEmail: 'noreply@zarihouse.in', body: 'Out of office' }
    });
    assert.equal(autoBounce.status, 200);
    assert.equal(autoBounce.json.ignored, true);
    assert.equal(outboundEmails.length, 1);

    // STEP 2: Cashfree 50% Advance Paid webhook arrives -> AUTOMATICALLY triggers Agent #7 Fulfillment + Final 50% Link + Demo Preview Email!
    const advPayload = JSON.stringify({
      type: 'PAYMENT_LINK_EVENT',
      data: {
        link_id: 'cf_advance_1',
        link_status: 'PAID',
        link_notes: {
          clientName: 'Zari House Jaipur',
          handle: 'founder@zarihouse.in',
          email: 'founder@zarihouse.in',
          paymentStage: 'advance',
          market: 'IN',
          planId: 'in-growth'
        },
        customer_details: {
          customer_name: 'Zari House Jaipur',
          customer_email: 'founder@zarihouse.in'
        }
      }
    });
    const advTs = '1767341111111';
    const advSig = crypto.createHmac('sha256', env.CASHFREE_SECRET_KEY).update(`${advTs}${advPayload}`).digest('base64');
    const advWebhook = await reqRaw(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': advSig, 'x-webhook-timestamp': advTs },
      body: advPayload
    });
    assert.equal(advWebhook.status, 200);
    assert.equal(advWebhook.json.client.advancePaid, true);
    assert.equal(advWebhook.json.client.finalPaid, false);
    assert.equal(advWebhook.json.automationStage, 'demo_sent');
    assert.ok(advWebhook.json.client.deliveryPackage, 'Agent #7 must have auto-generated deliverables on Advance Paid!');
    assert.equal(cashfreeCalls.length, 2, '50% Final Balance Cashfree Payment Link must be auto-created!');
    assert.equal(cashfreeCalls[1].payload.link_notes.paymentStage, 'final');
    assert.equal(outboundEmails.length, 2, 'Demo Preview + Final 50% Link email must be auto-sent!');
    assert.match(outboundEmails[1].subject, /Demo Preview is Ready/i);
    assert.match(outboundEmails[1].textContent, /mock_final_2/);

    const portalToken = advWebhook.json.client.portalToken;
    assert.ok(portalToken && portalToken.length >= 16);

    // STEP 3: Client inspects Demo Preview Portal BEFORE Final Payment -> Pay button opens Cashfree link (never razorpay.io!), download returns 402!
    const demoPortal = await reqRaw(baseUrl, `/portal/${portalToken}`);
    assert.equal(demoPortal.status, 200);
    assert.match(demoPortal.text, /LIVE DEMO PREVIEW/i);
    assert.match(demoPortal.text, /locked until Final 50% payment/i);
    assert.match(demoPortal.text, /https:\/\/payments-test\.cashfree\.com\/links\/mock_final_2/);
    assert.equal(/razorpay\.io|rzp\.io/i.test(demoPortal.text), false, 'Portal Pay button must NEVER reference razorpay.io or rzp.io');

    const blockedDownload = await reqRaw(baseUrl, `/portal/${portalToken}/download`);
    assert.equal(blockedDownload.status, 402);
    assert.equal(blockedDownload.json.code, 'FINAL_PAYMENT_REQUIRED');

    // Client refines their brief directly on portal -> Agent #7 updates tailored deliverables!
    const briefRes = await reqRaw(baseUrl, `/portal/${portalToken}/brief`, {
      method: 'POST',
      body: { clientBrief: 'Pure Katan Silk Banarasi sarees for Indian brides, ₹4,999-₹12,999, express 48h pan-India COD.' }
    });
    assert.equal(briefRes.status, 200);
    assert.equal(briefRes.json.ok, true);
    assert.match(briefRes.json.package.clientBrief, /Banarasi sarees/i);

    // STEP 4: Cashfree 50% Final Balance Paid webhook arrives -> AUTOMATICALLY unlocks 100% Full Handover + emails download & 5-star review link!
    const finalPayload = JSON.stringify({
      type: 'PAYMENT_LINK_EVENT',
      data: {
        link_id: 'cf_final_2',
        link_status: 'PAID',
        link_notes: {
          clientName: 'Zari House Jaipur',
          handle: 'founder@zarihouse.in',
          email: 'founder@zarihouse.in',
          paymentStage: 'final',
          market: 'IN',
          planId: 'in-growth'
        }
      }
    });
    const finalTs = '1767342222222';
    const finalSig = crypto.createHmac('sha256', env.CASHFREE_SECRET_KEY).update(`${finalTs}${finalPayload}`).digest('base64');
    const finalWebhook = await reqRaw(baseUrl, '/webhook/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': finalSig, 'x-webhook-timestamp': finalTs },
      body: finalPayload
    });
    assert.equal(finalWebhook.status, 200);
    assert.equal(finalWebhook.json.client.finalPaid, true);
    assert.equal(finalWebhook.json.client.progress, 100);
    assert.equal(finalWebhook.json.automationStage, 'delivered_full');
    assert.equal(outboundEmails.length, 3, '100% Full Handover email must be auto-sent!');
    assert.match(outboundEmails[2].subject, /100% Unlocked Full Handover/i);

    // STEP 5: Portal is now 100% UNLOCKED & full download returns HTTP 200!
    const unlockedPortal = await reqRaw(baseUrl, `/portal/${portalToken}`);
    assert.equal(unlockedPortal.status, 200);
    assert.match(unlockedPortal.text, /100% FULL HANDOVER UNLOCKED/i);
    assert.equal(/locked until Final 50% payment/i.test(unlockedPortal.text), false);

    const dl = await reqRaw(baseUrl, `/portal/${portalToken}/download`);
    assert.equal(dl.status, 200);
    assert.match(dl.text, /Zari House Jaipur — Content Studio Delivery Package/);
    assert.match(dl.text, /Banarasi sarees/i);

    // STEP 6: Client submits Verified 5-Star Review directly on portal -> saved as genuine isDemo: false!
    const revRes = await reqRaw(baseUrl, `/portal/${portalToken}/review`, {
      method: 'POST',
      body: { rating: 5, quote: 'Demo preview was crisp and final handover arrived immediately after payment!' }
    });
    assert.equal(revRes.status, 201);
    assert.equal(revRes.json.review.isDemo, false);
    assert.equal(revRes.json.review.isSample, false);
  } finally {
    server.close();
  }
});

test('V3-5: Official Meta WhatsApp Cloud API real envelope triggers AI Closer + outbound Graph API reply, and Upstash Redis Cloud persists state across restarts', async () => {
  const waSent = [];
  let redisStored = null;

  const mockFetch = async (url, opts) => {
    if (url.includes('graph.facebook.com/v21.0/99887766/messages')) {
      waSent.push(JSON.parse(opts.body));
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.mock.1' }] }) };
    }
    if (url.includes('mock-upstash.upstash.io/set/')) {
      redisStored = opts.body;
      return { ok: true, status: 200, json: async () => ({ result: 'OK' }) };
    }
    if (url.includes('mock-upstash.upstash.io/get/')) {
      return { ok: true, status: 200, json: async () => ({ result: redisStored }) };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };

  // 1. Test Official Meta WhatsApp Cloud API nested envelope
  const { server, env, baseUrl } = await startTestServer({
    META_WA_ACCESS_TOKEN: 'meta-wa-test-token',
    META_WA_PHONE_NUMBER_ID: '99887766',
    DEFAULT_APP_MODE: 'live'
  }, mockFetch);

  try {
    const waEnvelope = JSON.stringify({
      entry: [{
        changes: [{
          value: {
            contacts: [{ profile: { name: 'Riya Couture' } }],
            messages: [{ from: '919811122334', text: { body: 'Done, UPI bhejo start karte hain' } }]
          }
        }]
      }]
    });
    const sig = 'sha256=' + crypto.createHmac('sha256', env.META_APP_SECRET).update(waEnvelope).digest('hex');
    const res = await reqRaw(baseUrl, '/webhook/meta/whatsapp', {
      method: 'POST',
      headers: { 'X-Hub-Signature-256': sig },
      body: waEnvelope
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.coachIntent, 'ready_to_close');
    assert.ok(res.json.portalUrl.includes('/portal/'));
    assert.equal(waSent.length, 1);
    assert.equal(waSent[0].to, '919811122334');
    assert.match(waSent[0].text.body, /50% Advance Link/i);
  } finally {
    server.close();
  }

  // 2. Test Upstash Redis REST state persistence across container restart
  const upstashEnv = loadEnv({
    NODE_ENV: 'test',
    UPSTASH_REDIS_REST_URL: 'https://mock-upstash.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'upstash-token-123'
  });
  const store1 = new StateStore({ env: upstashEnv, inMemory: true, fetchFn: mockFetch });
  store1.update((s) => { s.settings.upiId = 'sanuj.agency@upi'; });
  const syncRes = await store1.syncToRemoteNow();
  assert.equal(syncRes.ok, true);
  assert.ok(redisStored && redisStored.includes('sanuj.agency@upi'));

  // Fresh container store hydrates saved state cleanly from Upstash!
  const store2 = new StateStore({ env: upstashEnv, inMemory: true, fetchFn: mockFetch });
  assert.notEqual(store2.getState().settings.upiId, 'sanuj.agency@upi');
  const hydRes = await store2.hydrateFromRemote();
  assert.equal(hydRes.ok, true);
  assert.equal(hydRes.hydrated, true);
  assert.equal(store2.getState().settings.upiId, 'sanuj.agency@upi');
});
