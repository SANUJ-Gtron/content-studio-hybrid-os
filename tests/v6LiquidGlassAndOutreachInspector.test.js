import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

import { createApp } from '../server/app.js';
import { StateStore } from '../server/services/store.js';
import { loadEnv } from '../server/config/env.js';
import { LEGACY_FALLBACK_NOTICE } from '../server/services/outreachInspector.js';
import { createLocalSeedState, localClearDemoData } from '../public/js/clientEngine.js';
import { renderOutreachInspectorTab } from '../public/js/renderViews.js';

async function startInspectorServer(extraEnv = {}, fetchFn = globalThis.fetch) {
  const env = loadEnv({
    NODE_ENV: 'test',
    START_CLEAN: 'false',
    DEFAULT_APP_MODE: 'live',
    GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/test-relay/exec',
    GAS_EMAIL_RELAY_SECRET: 'super_secret_gas_relay_999',
    CASHFREE_SECRET_KEY: 'cfsk_live_never_leak_this_key',
    GEMINI_API_KEY: 'AIza_never_leak_this_gemini_key',
    ...extraEnv
  });
  const store = new StateStore({ inMemory: true, env });
  const app = createApp({ store, env, fetchFn });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}`, store, env };
}

async function reqJson(baseUrl, route, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, json, text, headers: res.headers };
}

test('V6-1 (Part 1): 3D background is strictly interaction-driven with zero autoplay loop & zero external image deps', () => {
  const root = process.cwd();
  const bgJs = fs.readFileSync(path.join(root, 'public/js/liquid3dBackground.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');

  // Strictly NO time-incrementing autoplay loop in liquid3dBackground.js
  assert.equal(/state\.t\s*\+=/.test(bgJs), false, 'Must NOT contain wall-clock time-incrementing autoplay loop');
  assert.match(bgJs, /IDLE_EPSILON\s*=\s*0\.001/);
  assert.match(bgJs, /window\.__liquid3DState/);
  assert.match(bgJs, /addEventListener\('pointermove'/);
  assert.match(bgJs, /addEventListener\('scroll'/);
  assert.match(bgJs, /addEventListener\('wheel'/);
  assert.match(bgJs, /addEventListener\('touchmove'/);
  assert.match(bgJs, /prefers-reduced-motion:\s*reduce/);

  // Strictly NO idle star pulse keyframe or /images/ external URLs
  assert.equal(/duskStarPulse/.test(css), false, 'Must NOT have idle background @keyframes duskStarPulse');
  assert.equal(/\/images\//.test(html), false, 'public/index.html must have zero external /images/ references');
  assert.match(html, /id="dusk-mountain-panorama"/);
  assert.match(html, /id="liquid-3d-canvas"/);
});

test('V6-2 (Part 2): True Liquid-Transparent Glass tokens, Light Glass, specular rims, hover pop-up lift & zero clip', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'public/css/styles.css'), 'utf8');

  assert.match(css, /rgba\(255,\s*255,\s*255,\s*0\.08\)\s*0%,\s*rgba\(15,\s*22,\s*34,\s*0\.28\)\s*100%/);
  assert.match(css, /rgba\(255,\s*255,\s*255,\s*0\.44\)\s*0%,\s*rgba\(255,\s*255,\s*255,\s*0\.20\)\s*100%/);
  assert.match(css, /backdrop-filter:\s*blur\(22px\)\s*saturate\(180%\)/);
  assert.match(css, /translate3d\(0,\s*-6px,\s*0\)\s*scale\(1\.018\)/);
  assert.match(css, /overflow:\s*visible/);
  assert.match(css, /liquidTabEnter\s+180ms/);
});

test('V6-3 (Part 3A/B): Full Outreach Inspector logging, filtering, legacy fallback, reply sync, secret safety & PDF streaming', async () => {
  const mockFetch = async (url) => {
    if (String(url).includes('script.google.com')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, messageId: 'gas-live-8801' })
      };
    }
    return { ok: true, status: 200, text: async () => '{}' };
  };

  const { server, baseUrl, store } = await startInspectorServer({}, mockFetch);

  try {
    // 1. Add a real prospect email + a legacy pre-inspector sent row in emailOutboxQueue
    store.update((s) => {
      s.emailOutboxQueue.push({
        id: 'outbox-live-901',
        name: 'Aurelia Botanicals',
        email: 'founder@aureliabotanicals.com',
        niche: 'Luxury Botanical Skincare',
        market: 'US',
        status: 'Pending',
        painPointBrief: {
          diagnosis: 'High cart drop-off from generic product descriptions.',
          gaps: ['Missing benefit-first hero bullets', 'No PAS retargeting ads'],
          quickWin: 'Add 3-second problem hook Reels + CRO product rewrite.'
        },
        isDemo: false
      });
      s.emailOutboxQueue.push({
        id: 'outbox-legacy-777',
        name: 'Legacy Loom Studio',
        email: 'hello@legacyloom.in',
        niche: 'Handloom Apparel',
        market: 'IN',
        status: 'Sent',
        sentAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        sentFrom: 'outreach1@contentstudio.in',
        transport: 'brevo_api',
        previewPdfAttached: true,
        isDemo: false
      });
    });

    // 2. Dispatch a live email batch via POST /api/email/send-batch
    const sendRes = await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 1, liveMode: true, simulate: false }
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.json.ok, true);
    assert.equal(sendRes.json.report.sentCount, 1);

    // 3. Query GET /api/outreach-inspector?hideDemo=true
    const listRes = await reqJson(baseUrl, '/api/outreach-inspector?hideDemo=true&page=1&limit=20');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.ok, true);
    assert.ok(listRes.json.total >= 2, 'Should contain newly sent record + legacy fallback record');
    assert.ok(listRes.json.summary.totalSent >= 2);
    assert.ok(listRes.json.summary.withSamples >= 2);

    // Confirm ZERO server secrets leak in JSON response
    assert.equal(listRes.text.includes('super_secret_gas_relay_999'), false);
    assert.equal(listRes.text.includes('cfsk_live_never_leak_this_key'), false);
    assert.equal(listRes.text.includes('AIza_never_leak_this_gemini_key'), false);

    // Inspect newly dispatched record
    const liveRec = listRes.json.items.find((r) => r.recipientEmail === 'founder@aureliabotanicals.com');
    assert.ok(liveRec, 'Expected live sent outreach record in inspector');
    assert.equal(liveRec.isDemo, false);
    assert.equal(liveRec.channel, 'Apps Script Relay');
    assert.equal(liveRec.status, 'SENT');
    assert.equal(liveRec.sampleType, '2-Page Custom Preview PDF');
    assert.ok(liveRec.emailSubject.length > 5);
    assert.ok(liveRec.emailBody.length > 40);
    assert.ok(liveRec.sentFromInbox.includes('@'));
    assert.ok(liveRec.painPointBrief?.diagnosis.includes('cart drop-off'));
    assert.ok(liveRec.sampleContent?.plainText.length > 80);
    assert.ok((liveRec.sampleContent?.productDescriptions || []).length >= 1, 'Expected CRO Product Spotlight sample');
    assert.ok((liveRec.sampleContent?.captionsAndHooks || []).length >= 1, 'Expected Viral Reels Script & Hook sample');
    assert.ok((liveRec.sampleContent?.paidAds || []).length >= 1, 'Expected Direct-Response Paid Ad sample');
    assert.ok(String(liveRec.sampleContent?.whatsappScript || '').length > 20, 'Expected WhatsApp / DM closing script');
    assert.ok(String(liveRec.sampleContent?.hashtags || '').includes('#'), 'Expected cleaned niche hashtags');

    // Also verify demo seeded rows hydrate full structured sample copy
    const demoRec = await reqJson(baseUrl, '/api/outreach-inspector/out-demo-101');
    assert.equal(demoRec.status, 200);
    assert.ok((demoRec.json.record?.sampleContent?.captionsAndHooks || []).length >= 1, 'Demo row should include Reels hook/script');
    assert.ok((demoRec.json.record?.sampleContent?.paidAds || []).length >= 1, 'Demo row should include Paid Ad copy');
    assert.ok(String(demoRec.json.record?.sampleContent?.whatsappScript || '').length > 20, 'Demo row should include DM scripts');

    // Inspect legacy backward-compatible fallback record
    const legacyRec = listRes.json.items.find((r) => r.recipientEmail === 'hello@legacyloom.in');
    assert.ok(legacyRec, 'Expected legacy pre-inspector sent row');
    assert.equal(legacyRec.emailBody, LEGACY_FALLBACK_NOTICE);
    assert.equal(legacyRec.legacyMetadataOnly, true);

    // 4. Query single record detail GET /api/outreach-inspector/:id
    const detailRes = await reqJson(baseUrl, `/api/outreach-inspector/${encodeURIComponent(liveRec.id)}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.json.record.id, liveRec.id);

    // 5. Stream exact 2-Page Custom Preview PDF inline + download attachment
    const pdfInline = await fetch(`${baseUrl}/api/outreach-inspector/${encodeURIComponent(liveRec.id)}/sample.pdf`);
    assert.equal(pdfInline.status, 200);
    assert.match(pdfInline.headers.get('content-type') || '', /application\/pdf/);
    assert.match(pdfInline.headers.get('content-disposition') || '', /^inline;/);
    const pdfBuf = Buffer.from(await pdfInline.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    const pdfDl = await fetch(`${baseUrl}/api/outreach-inspector/${encodeURIComponent(liveRec.id)}/sample.pdf?download=1`);
    assert.equal(pdfDl.status, 200);
    assert.match(pdfDl.headers.get('content-disposition') || '', /^attachment;/);

    // 6. Verify market/search/withSample filters work accurately
    const usOnly = await reqJson(baseUrl, '/api/outreach-inspector?hideDemo=true&market=US&withSample=true&search=Aurelia');
    assert.equal(usOnly.status, 200);
    assert.equal(usOnly.json.total, 1);
    assert.equal(usOnly.json.items[0].brandName, 'Aurelia Botanicals');

    // 7. Verify inbound email reply automatically upgrades outreach record to REPLIED
    const replyRes = await reqJson(baseUrl, '/webhook/email-reply', {
      method: 'POST',
      body: {
        fromEmail: 'founder@aureliabotanicals.com',
        subject: 'Re: Sample',
        body: 'Loved the 2-page PDF sample! Please share pricing details.'
      }
    });
    assert.equal(replyRes.status, 200);
    const afterReply = await reqJson(baseUrl, `/api/outreach-inspector/${encodeURIComponent(liveRec.id)}`);
    assert.equal(afterReply.json.record.status, 'REPLIED');
  } finally {
    server.close();
  }
});

test('V6-4 (Part 3C): Sent Emails & Samples nav, XSS-safe rendering & clean empty state', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'public/index.html'), 'utf8');
  assert.match(html, /id="nav-desktop-outreach-inspector"/);
  assert.match(html, /id="nav-mob-outreach-inspector"/);
  assert.match(html, /data-tab="outreach-inspector"/);
  assert.match(html, /Sent Emails &amp; Samples/);

  const seed = createLocalSeedState();
  // Inject XSS test payload to confirm strict HTML escaping
  seed.outreachLogs.unshift({
    id: 'out-xss-1',
    sentAt: new Date().toISOString(),
    brandName: '<script>alert("brand")</script> SafeBrand',
    recipientEmail: 'owner@safebrand.com',
    market: 'US',
    channel: 'Cold Email API',
    sentFromInbox: 'sender@contentstudio.in',
    status: 'SENT',
    emailSubject: '<img src=x onerror=alert(1)> Hello',
    emailBody: 'Body with <script>evil()</script> payload',
    sampleType: '2-Page Custom Preview PDF',
    sampleContent: {
      productDescriptions: ['<b>Bold</b> description'],
      captionsAndHooks: ['Hook <script>x</script>'],
      whatsappScript: 'Reply script',
      hashtags: '#SafeBrand',
      plainText: 'Plain text'
    },
    samplePdfUrl: '/api/outreach-inspector/out-xss-1/sample.pdf',
    isDemo: false
  });

  const populatedHtml = renderOutreachInspectorTab(seed, { inspectorSelectedId: 'out-xss-1' });
  assert.equal(populatedHtml.includes('<script>'), false, 'MUST escape raw <script> tags against XSS');
  assert.equal(populatedHtml.includes('<img src=x'), false, 'MUST escape raw <img> XSS payloads');
  assert.match(populatedHtml, /1-Click Copy Email/);
  assert.match(populatedHtml, /1-Click Copy Sample/);
  assert.match(populatedHtml, /Preview Attached PDF/);
  assert.match(populatedHtml, /Download Sent PDF/);
  assert.equal(/\bNaN\b|\bundefined\b/.test(populatedHtml), false);

  // Verify clean empty state when 0 records exist
  const empty = createLocalSeedState();
  localClearDemoData(empty);
  const emptyHtml = renderOutreachInspectorTab(empty, {});
  assert.match(emptyHtml, /id="inspector-empty-state"/);
  assert.match(emptyHtml, /No sent emails or samples logged yet/);
});
