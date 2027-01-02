import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { loadEnv } from '../server/config/env.js';
import { createLocalSeedState } from '../public/js/clientEngine.js';
import { renderGlobalDetailModalContent } from '../public/js/renderViews.js';
import { sliceDemoItems, resolvePortalStage } from '../server/routes/portal.js';

function startTestServer(extraEnv = {}, fetchFn = undefined) {
  const env = {
    ...loadEnv(),
    NODE_ENV: 'test',
    GEMINI_API_KEY: '',
    CASHFREE_APP_ID: '',
    CASHFREE_SECRET_KEY: '',
    CASHFREE_PAYMENT_LINK_BASE: '',
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: '',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    ADMIN_PASSWORD_HASH: '',
    GAS_EMAIL_RELAY_URL: '',
    GAS_EMAIL_RELAY_SECRET: '',
    BREVO_API_KEY: '',
    RESEND_API_KEY: '',
    SMTP_HOST: '',
    ...extraEnv
  };
  const app = createApp({ env, inMemory: true, fetchFn });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ app, server, baseUrl: `http://127.0.0.1:${addr.port}`, store: app.locals.store });
    });
  });
}

async function reqJson(baseUrl, urlPath, { method = 'GET', body = null, headers = {} } = {}) {
  const opts = { method, headers: { ...(headers || {}) } };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, text, json, headers: res.headers };
}

function buildMultipartBody({ boundary, fields = {}, files = [] }) {
  const chunks = [];
  for (const [name, val] of Object.entries(fields)) {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${val}\r\n`,
      'utf8'
    ));
  }
  for (const f of files) {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${f.fieldName || 'attachments'}"; filename="${f.filename}"\r\nContent-Type: ${f.contentType}\r\n\r\n`,
      'utf8'
    ));
    chunks.push(Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

test('V7-1 (Part 1A): Full personalized email persistence, nowIso fix, and secret-free GET /api/details/:entityType/:id', async () => {
  const sentPayloads = [];
  const mockFetch = async (url, opts) => {
    if (String(url).includes('script.google.com/macros/s/test-relay')) {
      sentPayloads.push(JSON.parse(opts.body));
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, messageId: 'gas-v7-1' }) };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  const { server, baseUrl, store } = await startTestServer({
    GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/test-relay/exec',
    GAS_EMAIL_RELAY_SECRET: 'super_secret_v7_relay_key',
    CASHFREE_SECRET_KEY: 'cfsk_never_expose_v7',
    GEMINI_API_KEY: 'AIza_never_expose_v7'
  }, mockFetch);

  try {
    // 1. Seed a real recipient and dispatch a batch email
    store.update((s) => {
      s.settings.appMode = 'live';
      s.emailOutboxQueue.push({
        id: 'ob-v7-1',
        name: 'Saffron Loom Studio',
        email: 'founder@saffronloom.in',
        niche: 'Banarasi Ethnic Wear',
        market: 'IN',
        status: 'Pending',
        painPointBrief: {
          brand_observation: 'Strong festive Banarasi silk reel shots.',
          revenue_leaks: ['Slow WhatsApp price-objection replies lose prepaid UPI buyers.'],
          tailored_angle: 'Deliver Hinglish Reels hooks + WA closer scripts.'
        },
        addedAt: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
        isDemo: false
      });
    });

    const batchRes = await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 1, liveMode: true, simulate: false }
    });
    assert.equal(batchRes.status, 200);
    assert.equal(batchRes.json.report.sentCount, 1);

    const outboxItem = store.getState().emailOutboxQueue.find((x) => x.id === 'ob-v7-1');
    assert.ok(outboxItem.outreachLogId, 'Outbox item must link outreachLogId');
    assert.ok(outboxItem.emailSubject && outboxItem.emailSubject.length > 5, 'Outbox must store emailSubject');
    assert.ok(outboxItem.emailBody && outboxItem.emailBody.length > 60, 'Outbox must store full emailBody');
    assert.ok(Array.isArray(outboxItem.personalizationNotes) && outboxItem.personalizationNotes.length >= 1);
    assert.ok(outboxItem.attachmentName.endsWith('.pdf'));

    // 2. Verify /api/details/email/:id works for BOTH outreachLogId AND outbox id
    for (const lookupId of [outboxItem.outreachLogId, 'ob-v7-1']) {
      const det = await reqJson(baseUrl, `/api/details/email/${encodeURIComponent(lookupId)}`);
      assert.equal(det.status, 200);
      assert.equal(det.json.ok, true);
      assert.equal(det.json.detail.emailSubject, outboxItem.emailSubject);
      assert.equal(det.json.detail.emailBody, outboxItem.emailBody);
      assert.ok(det.json.detail.attachmentUrl.includes('/sample.pdf'));
      assert.equal(det.text.includes('super_secret_v7_relay_key'), false);
      assert.equal(det.text.includes('cfsk_never_expose_v7'), false);
      assert.equal(det.text.includes('AIza_never_expose_v7'), false);
    }

    // 3. Test non-truncation (> 2,500 chars personalized email body!)
    const longBody = `Personalized Strategy Intro for LongCopy Brand.\n\n${'Custom conversion insight line. '.repeat(120)}END_MARKER_V7`;
    store.update((s) => {
      s.outreachLogs.unshift({
        id: 'out-long-v7',
        sentAt: new Date().toISOString(),
        brandName: 'LongCopy Brand',
        recipientEmail: 'hi@longcopy.com',
        market: 'US',
        sentFromInbox: 'hello@agency.com',
        status: 'SENT',
        followUpStage: 2,
        emailSubject: 'Deep Custom Audit for LongCopy Brand',
        emailBody: longBody,
        personalizationNotes: ['Deep audit line 1'],
        attachmentName: 'longcopy-preview.pdf',
        attachmentUrl: '/api/outreach-inspector/out-long-v7/sample.pdf',
        isDemo: false
      });
    });
    const longDet = await reqJson(baseUrl, '/api/details/email/out-long-v7');
    assert.equal(longDet.status, 200);
    assert.ok(longDet.json.detail.emailBody.includes('END_MARKER_V7'), 'Full personalized email body must NOT truncate');
    assert.equal(longDet.json.detail.followUpStage, 2);

    // 4. Test send-advance (verifies initiateAdvancePayment nowIso ReferenceError fix!)
    const leadRes = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'AdvanceTest Brand', handle: '@advancetest', email: 'owner@advancetest.in', market: 'IN', planId: 'in-growth' }
    });
    assert.equal(leadRes.status, 201);
    const advRes = await reqJson(baseUrl, `/api/leads/${leadRes.json.lead.id}/send-advance`, {
      method: 'POST',
      body: { sendEmail: true }
    });
    assert.equal(advRes.status, 200, 'initiateAdvancePayment must NOT throw ReferenceError: nowIso');
    assert.equal(advRes.json.ok, true);

    // 5. Verify all other entity types return 200 JSON without leaking secrets
    const s = store.getState();
    const checks = [
      ['lead', leadRes.json.lead.id],
      ['client', advRes.json.client.id],
      ['inbox', s.inboxes[0].id],
      ['agent', s.executionAgents[0].id],
      ['hunt', s.parallelHunts[0].id],
      ['plan', s.plans[0].id],
      ['failover', 'failover-0'],
      ['kpi', 'revenue'],
      ['kpi', 'outreach'],
      ['kpi', 'cashfree-webhook'],
      ['kpi', 'sent-total']
    ];
    for (const [eType, eId] of checks) {
      const r = await reqJson(baseUrl, `/api/details/${eType}/${encodeURIComponent(eId)}`);
      assert.equal(r.status, 200, `Expected 200 for /api/details/${eType}/${eId}`);
      assert.equal(r.json.ok, true);
      assert.equal(r.text.includes('super_secret_v7_relay_key'), false);
    }

    const missing = await reqJson(baseUrl, '/api/details/lead/does-not-exist-999');
    assert.equal(missing.status, 404);
  } finally {
    server.close();
  }
});

test('V7-2 (Part 1B): #global-detail-modal markup, zero-dead-click wiring & XSS-safe 3-section email modal renderer', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'public/index.html'), 'utf8');
  const viewsJs = fs.readFileSync(path.join(process.cwd(), 'public/js/renderViews.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(process.cwd(), 'public/js/app.js'), 'utf8');

  assert.match(indexHtml, /id="global-detail-modal"/);
  assert.match(indexHtml, /id="global-detail-body"/);
  assert.match(indexHtml, /data-close-modal="global-detail-modal"/);

  for (const attr of [
    'data-detail-type="kpi"',
    'data-detail-type="email"',
    'data-detail-type="lead"',
    'data-detail-type="client"',
    'data-detail-type="inbox"',
    'data-detail-type="agent"',
    'data-detail-type="hunt"',
    'data-detail-type="failover"',
    'data-detail-type="webhook"',
    'data-detail-type="plan"'
  ]) {
    assert.ok(viewsJs.includes(attr), `Expected ${attr} wiring in renderViews.js`);
  }
  assert.match(appJs, /openGlobalDetailModal/);

  const seed = createLocalSeedState();
  const xssDetail = {
    id: 'out-xss-v7',
    sentAt: new Date().toISOString(),
    brandName: '<script>alert(1)</script> GlowCo',
    recipientEmail: 'hi@glowco.in',
    sentFromInbox: 'sender@contentstudio.in',
    market: 'IN',
    niche: 'Skincare',
    channel: 'Cold Email API',
    status: 'SENT',
    followUpStage: 1,
    emailSubject: '<img src=x onerror=alert(2)> Personalized Subject',
    emailBody: 'Hello GlowCo!\n\nExact personalized body <script>evil()</script> stays intact.',
    personalizationNotes: ['Hook angle <script>x</script>'],
    sampleType: '2-Page Custom Preview PDF',
    attachmentName: 'glowco-2page.pdf',
    attachmentUrl: '/api/outreach-inspector/out-xss-v7/sample.pdf',
    sampleContent: {
      productDescriptions: ['Sample CRO copy'],
      captionsAndHooks: ['Sample Hook'],
      paidAds: ['Sample Ad'],
      whatsappScript: 'Sample WA reply',
      hashtags: '#GlowCo',
      plainText: 'Full sample text'
    }
  };
  const rendered = renderGlobalDetailModalContent('email', xssDetail, seed);
  assert.equal(rendered.html.includes('<script>'), false, 'MUST escape <script> tags');
  assert.equal(rendered.html.includes('<img src=x'), false, 'MUST escape <img> XSS payload');
  assert.match(rendered.html, /1\. Personalized Email Written &amp; Sent/);
  assert.match(rendered.html, /Subject: .*Personalized Subject/);
  assert.match(rendered.html, /Exact personalized body/);
  assert.match(rendered.html, /1-Click Copy Email/);
  assert.match(rendered.html, /Preview Attached PDF/);
  assert.match(rendered.html, /Download Attachment/);
  assert.match(rendered.html, /Personalization &amp; Pain-Point Hooks Used/);
  assert.match(rendered.html, /Follow-Up #1/);
});

test('V7-3 (Part 2): Strict 4-Stage Liquid-Glass Client Portal (Advance Gate -> 25k Brief & Multipart Upload -> 30%/70% Hidden Folders & 402s -> Full Unlock)', async () => {
  const { server, baseUrl, store } = await startTestServer({
    CASHFREE_PAYMENT_LINK_BASE: 'https://payments.cashfree.com/forms/content-studio-test',
    DEFAULT_UPI_ID: 'studio@upi'
  });

  let createdClientId = null;
  try {
    // Test exact 30%/70% math helper: 10 items -> 3 visible, 7 locked!
    const sliced = sliceDemoItems(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10']);
    assert.equal(sliced.visible.length, 3);
    assert.equal(sliced.lockedCount, 7);

    // Create a fresh unpaid CRM client deal
    const leadRes = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'Kala Craft Studio', handle: '@kalacraft.in', email: 'hello@kalacraft.in', market: 'IN', planId: 'in-growth' }
    });
    const wonRes = await reqJson(baseUrl, '/api/crm/deal-won', {
      method: 'POST',
      body: { leadId: leadRes.json.lead.id }
    });
    assert.equal(wonRes.status, 200);
    createdClientId = wonRes.json.client.id;
    const token = wonRes.json.client.portalToken;
    assert.ok(token);

    // --- STAGE 1: AWAITING_ADVANCE ---
    assert.equal(resolvePortalStage(wonRes.json.client), 'AWAITING_ADVANCE');
    const stage1Html = await (await fetch(`${baseUrl}/portal/${token}`)).text();
    assert.match(stage1Html, /Pay 50% Advance/i);
    assert.match(stage1Html, /studio@upi/);
    assert.equal(/razorpay\.io|rzp\.io/i.test(stage1Html), false, 'NEVER include Razorpay links');
    assert.equal(stage1Html.includes(`/portal/${token}/preview.pdf`), false, 'Stage 1 MUST NOT show duplicate sample preview clutter');
    assert.equal(stage1Html.includes(`/portal/${token}/copy-view`), false, 'Stage 1 MUST NOT show copy-view link');
    assert.equal(stage1Html.includes('id="brief-text"'), false, 'Stage 1 MUST NOT unlock brief form before 50% advance');
    assert.match(stage1Html, /Step 2 Locked/i);
    assert.match(stage1Html, /backdrop-filter:\s*blur\(22px\)/i, 'Portal must use matching Liquid-Glass aesthetic');

    // Brief & downloads strictly blocked with HTTP 402 in Stage 1
    const earlyBrief = await reqJson(baseUrl, `/portal/${token}/brief`, {
      method: 'POST',
      body: { clientBrief: 'Trying to skip advance payment' }
    });
    assert.equal(earlyBrief.status, 402);
    assert.equal(earlyBrief.json.code, 'ADVANCE_PAYMENT_REQUIRED');

    for (const lockedRoute of ['download', 'pack.pdf', 'copy-view']) {
      const r = await fetch(`${baseUrl}/portal/${token}/${lockedRoute}`);
      assert.equal(r.status, 402, `Stage 1 /${lockedRoute} must return 402`);
    }

    // --- STAGE 2: ADVANCE_PAID_AWAITING_BRIEF ---
    const advRes = await reqJson(baseUrl, `/api/crm/${createdClientId}`, {
      method: 'PUT',
      body: { advancePaid: true, briefSubmitted: false }
    });
    assert.equal(advRes.status, 200);
    assert.equal(resolvePortalStage(advRes.json.client), 'ADVANCE_PAID_AWAITING_BRIEF');
    const stage2Html = await (await fetch(`${baseUrl}/portal/${token}`)).text();
    assert.match(stage2Html, /maxlength="25000"/);
    assert.match(stage2Html, /enctype="multipart\/form-data"/);
    assert.match(stage2Html, /name="attachments"/);
    assert.match(stage2Html, /name="referenceLinks"/);

    // Reject disallowed file extension (.exe)
    const badBoundary = '----TestBadBoundaryV7';
    const badBody = buildMultipartBody({
      boundary: badBoundary,
      fields: { clientBrief: 'Valid brief text for upload test.' },
      files: [{ filename: 'virus.exe', contentType: 'application/octet-stream', content: Buffer.from('MZbad') }]
    });
    const badUpload = await fetch(`${baseUrl}/portal/${token}/brief`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${badBoundary}`,
        Accept: 'application/json'
      },
      body: badBody
    });
    assert.equal(badUpload.status, 400);
    const badJson = await badUpload.json();
    assert.equal(badJson.code, 'INVALID_FILE_TYPE');

    // Submit 4,500-char detailed brief + valid .png & .pdf attachments via multipart/form-data
    const longBrief = `Kala Craft Studio Heritage Brief: ${'Hand-painted Madhubani kurtis & silk dupattas for festive Indian buyers aged 24-45. '.repeat(52)}BRIEF_END_4500`;
    assert.ok(longBrief.length > 4000);
    const okBoundary = '----TestGoodBoundaryV7';
    const okBody = buildMultipartBody({
      boundary: okBoundary,
      fields: {
        clientBrief: longBrief,
        referenceLinks: 'https://kalacraft.in\nhttps://instagram.com/kalacraft.in'
      },
      files: [
        { filename: 'hero-kurti.png', contentType: 'image/png', content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
        { filename: 'brand-guide.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF-1.4\n%test\n') }
      ]
    });
    const okUpload = await fetch(`${baseUrl}/portal/${token}/brief`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${okBoundary}`,
        Accept: 'application/json'
      },
      body: okBody
    });
    assert.equal(okUpload.status, 200);
    const okJson = await okUpload.json();
    assert.equal(okJson.ok, true);
    assert.equal(okJson.stage, 'DEMO_PREVIEW_READY');
    assert.ok(okJson.client.clientBrief.includes('BRIEF_END_4500'), 'Must NOT truncate brief at 2,000 chars!');
    assert.equal(okJson.attachments.length, 2);

    // Admin attachment download endpoint works safely
    const attId = okJson.attachments[0].id;
    const attDl = await fetch(`${baseUrl}/api/crm/${createdClientId}/attachments/${attId}?download=1`);
    assert.equal(attDl.status, 200);
    assert.match(attDl.headers.get('content-disposition') || '', /attachment;/);

    // --- STAGE 3: DEMO_PREVIEW_READY (Exact 30% Visible / 70% NOT in HTML DOM!) ---
    // Inject a 10-item deterministic folder to verify exact 3-visible / 7-hidden leak-proof security
    const secretMarkers = Array.from({ length: 10 }, (_, i) => `DELIV_SECRET_TOKEN_${String(i + 1).padStart(2, '0')}`);
    store.update((s) => {
      const c = s.crmClients.find((x) => x.id === createdClientId);
      c.deliveryPackage.deliverables.descriptions = secretMarkers;
      c.deliveryPackage.v22 = {
        ...c.deliveryPackage.v22,
        reelsScripts: [],
        captions: [],
        carousels: [],
        paidAds: [],
        dmPlaybook: [],
        flashSaleAndFlows: null
      };
    });

    const stage3Html = await (await fetch(`${baseUrl}/portal/${token}`)).text();
    assert.match(stage3Html, /LIVE DEMO PREVIEW/i);
    assert.match(stage3Html, /Demo: 3 of 10 Shown \(30%\)/);
    assert.match(stage3Html, /Locked Folder: \+7 more ready items/);
    assert.match(stage3Html, /locked until Final 50% payment/i);
    assert.match(stage3Html, /Pay Final 50% Balance/i);
    assert.equal(stage3Html.includes(`/portal/${token}/pack.pdf`), false, 'Stage 3 MUST hide full pack.pdf download');
    assert.equal(stage3Html.includes(`/portal/${token}/download`), false, 'Stage 3 MUST hide full markdown download');
    assert.equal(stage3Html.includes(`/portal/${token}/copy-view`), false, 'Stage 3 MUST hide full copy-view link');

    // STRICT ANTI-LEAK: Items 1-3 MUST appear; items 4-10 MUST NOT appear ANYWHERE in raw HTML!
    for (let i = 0; i < 3; i += 1) {
      assert.ok(stage3Html.includes(secretMarkers[i]), `Visible demo item ${secretMarkers[i]} should appear`);
    }
    for (let i = 3; i < 10; i += 1) {
      assert.equal(stage3Html.includes(secretMarkers[i]), false, `Locked item ${secretMarkers[i]} MUST NEVER appear in HTML source!`);
    }

    // All full download routes remain strictly 402 in Stage 3
    for (const lockedRoute of ['download', 'pack.pdf', 'copy-view']) {
      const r = await fetch(`${baseUrl}/portal/${token}/${lockedRoute}`);
      assert.equal(r.status, 402, `Stage 3 /${lockedRoute} must return 402`);
    }

    // --- STAGE 4: FINAL_PAID_UNLOCKED ---
    await reqJson(baseUrl, `/api/crm/${createdClientId}`, {
      method: 'PUT',
      body: { advancePaid: true, finalPaid: true }
    });
    const stage4Html = await (await fetch(`${baseUrl}/portal/${token}`)).text();
    assert.match(stage4Html, /100% FULL HANDOVER UNLOCKED/i);
    assert.equal(/locked until Final 50% payment/i.test(stage4Html), false);
    for (const marker of secretMarkers) {
      assert.ok(stage4Html.includes(marker), `Unlocked item ${marker} must appear in Stage 4`);
    }
    assert.ok(stage4Html.includes(`/portal/${token}/pack.pdf`));
    assert.ok(stage4Html.includes(`/portal/${token}/copy-view`));
    assert.ok(stage4Html.includes(`/portal/${token}/download`));

    for (const unlockedRoute of ['download', 'pack.pdf', 'copy-view']) {
      const r = await fetch(`${baseUrl}/portal/${token}/${unlockedRoute}`);
      assert.equal(r.status, 200, `Stage 4 /${unlockedRoute} must return 200`);
    }
  } finally {
    server.close();
    // Clean up test upload artifacts cleanly
    if (createdClientId) {
      const testUploadDir = path.resolve(process.cwd(), 'data', 'uploads', createdClientId);
      try { fs.rmSync(testUploadDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
});
