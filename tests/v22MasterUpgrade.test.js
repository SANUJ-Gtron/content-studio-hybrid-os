import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server/app.js';
import { loadEnv } from '../server/config/env.js';
import { StateStore } from '../server/services/store.js';
import { createInitialState } from '../server/data/defaults.js';
import {
  buildSmartSearchQueries,
  diagnoseLeadPainPoints,
  parseContactsFromSnippet,
  runLiveLeadHunt
} from '../server/services/leadHunter.js';
import {
  resolveActiveMarketWindow,
  resolvePaymentConfigForMarket
} from '../server/services/marketScheduler.js';
import {
  buildOutreachPitch,
  buildPainPointColdEmail,
  buildValueAddFollowUpEmail,
  detectReplyIntent,
  extractRequestedCustomAddons
} from '../server/services/aiCoach.js';
import { dispatchEmailBatch } from '../server/services/emailRotation.js';
import { runServiceFulfillmentAgent } from '../server/services/fulfillmentAgent.js';
import { generateLuxuryVectorPdfBuffer } from '../server/services/pdfGenerator.js';

async function startTestServer(envOverrides = {}, fetchFn = undefined) {
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '0',
    DEFAULT_APP_MODE: 'demo',
    ...envOverrides
  });
  const store = new StateStore({ env, inMemory: true });
  const app = createApp({ store, env, fetchFn });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, store, env, baseUrl: `http://127.0.0.1:${port}` };
}

async function reqJson(baseUrl, urlPath, { method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text) };
}

function hasPdftotext() {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('V2.2-1: Serper Lead Hunter splits compound niches, follows 301 redirects safely, parses snippets & gives honest diagnostics', async () => {
  // 1. Compound niche MUST NOT be wrapped in literal quotes that return 0 Google hits
  const queries = buildSmartSearchQueries({
    market: 'IN',
    niche: 'D2C Skincare & Ethnic Boutiques'
  });
  assert.ok(queries.length >= 2);
  assert.ok(queries.every((q) => !q.includes('"D2C Skincare & Ethnic Boutiques"')), `Compound niche must not be quoted: ${queries.join(' | ')}`);
  assert.ok(queries.some((q) => /skincare|ethnic/i.test(q)));

  // 2. Snippet contact extraction catches public email + IG handle directly from Serper snippet
  const snip = parseContactsFromSnippet(
    'Shop handmade organic skincare. Email: founder@glowayur.in | Follow @glowayur_india for reels',
    'https://www.instagram.com/glowayur_india/'
  );
  assert.ok(snip.emails.includes('founder@glowayur.in'));
  assert.equal(snip.instagram, '@glowayur_india');

  // 3. Full runLiveLeadHunt with Serper configured: follows 301 redirect + extracts snippet contacts + builds painPointBrief
  const serperQueriesIssued = [];
  const mockFetch = async (url, opts) => {
    if (url.includes('google.serper.dev/search')) {
      const body = JSON.parse(opts.body);
      serperQueriesIssued.push(body.q);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          organic: [
            {
              title: 'Kaveri Heritage Silks — Handwoven Sarees',
              link: 'https://kaverisilks.in',
              snippet: 'Pure Banarasi sarees shipped across India.'
            },
            {
              title: 'GlowAyur Skincare (@glowayur_in)',
              link: 'https://www.instagram.com/glowayur_in/',
              snippet: 'Ayurvedic serums for Indian skin. DM or email hello@glowayur.in'
            }
          ]
        })
      };
    }
    if (url === 'https://kaverisilks.in' || url === 'https://kaverisilks.in/') {
      // Simulate real-world 301 redirect to www! (old redirect:'manual' dropped this!)
      return {
        ok: false,
        status: 301,
        headers: new Headers({ location: 'https://www.kaverisilks.in/' }),
        text: async () => ''
      };
    }
    if (url === 'https://www.kaverisilks.in/' || url === 'https://www.kaverisilks.in/contact') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => '<html><head><meta name="description" content="Handcrafted Banarasi silk sarees and festive wear in Jaipur."></head><body>Contact orders@kaverisilks.in · Follow https://instagram.com/kaverisilks.jaipur</body></html>'
      };
    }
    return { ok: false, status: 404, headers: new Headers(), text: async () => '' };
  };

  const env = loadEnv({
    NODE_ENV: 'test',
    SERPER_API_KEY: 'serper-test-key-123',
    START_CLEAN: 'true'
  });
  const store = new StateStore({ env, inMemory: true });
  const state = store.getState();

  const hunt1 = await runLiveLeadHunt({
    state,
    country: 'IN',
    niche: 'D2C Skincare & Ethnic Boutiques',
    maxLeads: 5,
    env,
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  assert.equal(hunt1.ok, true);
  assert.ok(serperQueriesIssued.length >= 1);
  assert.ok(hunt1.totalDiscovered >= 2, `Expected >=2 discovered leads, got ${hunt1.totalDiscovered}`);
  assert.ok(state.emailOutboxQueue.some((q) => q.email === 'orders@kaverisilks.in'), 'Must follow 301 redirect and extract orders@kaverisilks.in');
  assert.ok(state.emailOutboxQueue.some((q) => q.email === 'hello@glowayur.in'), 'Must extract snippet email hello@glowayur.in');
  assert.ok(state.leads.some((l) => l.handle === '@kaverisilks.jaipur' && l.painPointBrief?.revenue_leaks?.length >= 2), 'Must store painPointBrief on discovered lead');

  // 4. Running same query again (all duplicates) MUST NOT falsely tell user to "Add SERPER_API_KEY"!
  const huntDup = await runLiveLeadHunt({
    state,
    country: 'IN',
    niche: 'D2C Skincare & Ethnic Boutiques',
    maxLeads: 5,
    env,
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  assert.equal(huntDup.totalDiscovered, 0);
  assert.ok(!/Add your free Serper API key/i.test(huntDup.hint), `Must NOT ask to add Serper key when already configured! Got: ${huntDup.hint}`);
  assert.match(huntDup.hint, /already in queue|Serper\/Tavily is LIVE/i);
});

test('V2.2-2: Pain-Point Pitch Audit (Global Cold Email + 2-Page Preview PDF Attachment + India Hinglish DM + 3 Value-Add Follow-Ups)', async () => {
  const state = createInitialState();
  const indiaPlan = state.plans.find((p) => p.id === 'in-growth'); // ₹999 Starter

  const globalLead = {
    id: 'lead-audit-us',
    name: 'Solstice Glow Co',
    niche: 'Clean Skincare',
    market: 'US',
    currency: 'USD',
    language: 'english_us',
    handle: '@solsticeglowco',
    email: 'founder@solsticeglow.com',
    painPointBrief: await diagnoseLeadPainPoints({
      name: 'Solstice Glow Co',
      niche: 'Clean Skincare',
      description: 'Vitamin-C glass-skin serums for US shoppers.',
      market: 'US'
    })
  };

  const indiaLead = {
    id: 'lead-audit-in',
    name: 'Aarvi Jewels Jaipur',
    niche: 'Kundan Jewellery',
    market: 'IN',
    currency: 'INR',
    language: 'hinglish',
    handle: '@aarvijewels.in',
    painPointBrief: await diagnoseLeadPainPoints({
      name: 'Aarvi Jewels Jaipur',
      niche: 'Kundan Jewellery',
      description: 'Handcrafted bridal kundan sets with pan-India COD.',
      market: 'IN'
    })
  };

  const BANNED_RE = /dear sir|dear madam|i hope this email finds you well|we are a (?:leading|digital marketing) agency|just checking in|guaranteed 10x|following up on my previous/i;

  // 1. Global Cold Email ($99 / $999)
  const coldEmail = buildPainPointColdEmail({
    lead: globalLead,
    plans: state.plans,
    settings: state.settings,
    directive: state.strategyDirective
  });
  assert.ok(coldEmail.subject.length > 8 && coldEmail.subject.length < 85);
  assert.ok(!/DEAR|URGENT!!!/i.test(coldEmail.subject));
  assert.ok(coldEmail.wordCount >= 95 && coldEmail.wordCount <= 165, `Cold email should be ~110-160 words, got ${coldEmail.wordCount}`);
  assert.ok(!coldEmail.body.includes('..'), `Cold email must have zero double periods: ${coldEmail.body}`);
  assert.match(coldEmail.body, /Solstice Glow Co/);
  assert.match(coldEmail.body, /\$99/);
  assert.match(coldEmail.body, /2-page Custom Preview PDF/i);
  assert.match(coldEmail.body, /reply YES/i);
  assert.ok(!BANNED_RE.test(coldEmail.body), `Banned robotic phrase found in cold email: ${coldEmail.body}`);

  // 2. India Hinglish DM (<70 words)
  const indiaDm = buildOutreachPitch({
    lead: indiaLead,
    plan: indiaPlan,
    directive: state.strategyDirective
  });
  const dmWords = indiaDm.trim().split(/\s+/).filter(Boolean).length;
  assert.ok(dmWords <= 72, `India DM should stay concise (<70 words), got ${dmWords}: ${indiaDm}`);
  assert.match(indiaDm, /Aarvi Jewels Jaipur/);
  assert.match(indiaDm, /2-page/i);
  assert.ok(!BANNED_RE.test(indiaDm), `Banned phrase in India DM: ${indiaDm}`);

  // 3. All 3 Value-Add Follow-Ups (Stage 1 +6h, Stage 2 +18h, Stage 3 +30h)
  const fu1 = buildValueAddFollowUpEmail({ lead: globalLead, stage: 1, plans: state.plans, settings: state.settings });
  const fu2 = buildValueAddFollowUpEmail({ lead: globalLead, stage: 2, plans: state.plans, settings: state.settings });
  const fu3 = buildValueAddFollowUpEmail({ lead: globalLead, stage: 3, plans: state.plans, settings: state.settings });
  for (const [idx, fu] of [fu1, fu2, fu3].entries()) {
    assert.ok(!BANNED_RE.test(fu.body), `Banned filler in Follow-Up #${idx + 1}: ${fu.body}`);
    assert.ok(!BANNED_RE.test(fu.subject), `Banned filler in Follow-Up #${idx + 1} subject: ${fu.subject}`);
  }
  assert.match(fu1.body, /price|DM/i, 'Follow-up 1 must provide DM price-objection script');
  assert.match(fu2.body, /hook|competitor|top/i, 'Follow-up 2 must share competitor hook insight');
  assert.match(fu3.body, /\bGO\b/i, 'Follow-up 3 must include zero-friction GO close');
  assert.match(fu3.body, /\$99/);

  // 4. Verify dispatchEmailBatch attaches REAL 2-Page Preview PDF binary (base64 %PDF-) to Brevo payload
  const brevoPayloads = [];
  const env = loadEnv({
    NODE_ENV: 'test',
    BREVO_API_KEY: 'brevo-test-pdf',
    DEFAULT_SENDER_EMAILS: 'founder@contentstudio.agency',
    DEFAULT_APP_MODE: 'live',
    START_CLEAN: 'true'
  });
  const liveStore = new StateStore({ env, inMemory: true });
  const liveState = liveStore.getState();
  liveState.emailOutboxQueue.push({
    id: 'out-us-1',
    name: globalLead.name,
    email: globalLead.email,
    niche: globalLead.niche,
    market: 'US',
    painPointBrief: globalLead.painPointBrief,
    status: 'Pending',
    isDemo: false
  });
  const batchRes = await dispatchEmailBatch({
    state: liveState,
    env,
    batchSize: 1,
    simulate: false,
    fetchFn: async (url, opts) => {
      if (url.includes('api.brevo.com')) {
        brevoPayloads.push(JSON.parse(opts.body));
        return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: 'msg-pdf-1' }) };
      }
      return { ok: false, status: 500, text: async () => 'err' };
    }
  });
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.sentCount, 1);
  assert.equal(brevoPayloads.length, 1);
  assert.ok(Array.isArray(brevoPayloads[0].attachment) && brevoPayloads[0].attachment.length === 1, 'Brevo cold email MUST attach 2-Page Preview PDF');
  const attachedBytes = Buffer.from(brevoPayloads[0].attachment[0].content, 'base64');
  assert.equal(attachedBytes.subarray(0, 5).toString('ascii'), '%PDF-', 'Attachment must be a valid PDF binary');
  assert.ok(brevoPayloads[0].attachment[0].name.endsWith('.pdf'));
});

test('V2.2-3: Dual-Market Pricing & AUTO_TIMEZONE IST Smart Scheduling + LIVE Payment Link Warnings', async () => {
  // IST 23:00 (17:30 UTC) -> GLOBAL_USD ($99 / $999)
  const ist2300 = new Date(Date.UTC(2026, 11, 30, 17, 30, 0));
  const globalWin = resolveActiveMarketWindow({ marketMode: 'AUTO_TIMEZONE', now: ist2300 });
  assert.equal(globalWin.activeMarket, 'GLOBAL_USD');
  assert.equal(globalWin.currency, 'USD');
  assert.ok(globalWin.targetCountries.includes('US'));

  // IST 11:00 (05:30 UTC) -> INDIA_UPI (₹999 / ₹1,499)
  const ist1100 = new Date(Date.UTC(2026, 11, 30, 5, 30, 0));
  const indiaWin = resolveActiveMarketWindow({ marketMode: 'AUTO_TIMEZONE', now: ist1100 });
  assert.equal(indiaWin.activeMarket, 'INDIA_UPI');
  assert.equal(indiaWin.currency, 'INR');
  assert.deepEqual(indiaWin.targetCountries, ['IN']);

  // Explicit overrides always win
  assert.equal(resolveActiveMarketWindow({ marketMode: 'GLOBAL_USD', now: ist1100 }).activeMarket, 'GLOBAL_USD');
  assert.equal(resolveActiveMarketWindow({ marketMode: 'INDIA_UPI', now: ist2300 }).activeMarket, 'INDIA_UPI');

  // LIVE mode missing payment link warnings
  const missingUsd = resolvePaymentConfigForMarket({
    settings: { appMode: 'live', stripeLinkBase: '', wiseLinkBase: '' },
    env: {},
    currency: 'USD'
  });
  assert.equal(missingUsd.hasLiveLink, false);
  assert.match(missingUsd.warning, /Stripe|Wise/i);

  const okUsd = resolvePaymentConfigForMarket({
    settings: { appMode: 'live', stripeLinkBase: 'https://buy.stripe.com/live_cs99' },
    env: {},
    currency: 'USD'
  });
  assert.equal(okUsd.hasLiveLink, true);
  assert.equal(okUsd.warning, '');

  // Master AI Command Bar switches marketMode live
  const { server, baseUrl } = await startTestServer({ DEFAULT_APP_MODE: 'live' });
  try {
    const cmd = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Switch market to global usd' }
    });
    assert.equal(cmd.status, 200);
    assert.equal(cmd.json.state.settings.marketMode, 'GLOBAL_USD');
    assert.equal(cmd.json.state.settings.activeCurrency, 'USD');
  } finally {
    server.close();
  }
});

test('V2.2-4, V2.2-5 & V2.2-6: Full ₹1,499 Pro & $99 Global Packs + Custom Add-On Upsell + Luxury Vector PDF Copy-Paste Audit + 1-Click Copy Web View', async () => {
  const { server, baseUrl } = await startTestServer({
    STRIPE_PAYMENT_LINK_URL: 'https://buy.stripe.com/test_global99'
  });

  try {
    // 1. Add a genuine India lead & simulate prospect asking for Custom Add-Ons
    const addLead = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: {
        name: 'Royal Looms Varanasi',
        niche: 'Banarasi Silk Sarees',
        channel: 'WhatsApp Non-Opt-In',
        handle: '+91 98111 22334',
        email: 'owner@royallooms.in',
        market: 'IN',
        planId: 'in-scale' // ₹1,499 Complete AI Sales-Booster Pro Pack
      }
    });
    assert.equal(addLead.status, 201);
    const leadId = addLead.json.lead.id;

    // 2. Simulate prospect asking for "extra 20 product descriptions + Hindi captions"
    const parsedAddons = extractRequestedCustomAddons('Can you include extra 20 product descriptions + Hindi captions?');
    assert.ok(parsedAddons.some((a) => a.type === 'cro_descriptions' && a.count === 20));
    assert.ok(parsedAddons.some((a) => a.type === 'hindi_bilingual'));

    const intentCheck = detectReplyIntent('Can you include extra 20 product descriptions + Hindi captions?');
    assert.equal(intentCheck.intent, 'custom_addon_request');
    assert.equal(intentCheck.isHotLead, true);

    const coachRes = await reqJson(baseUrl, '/api/ai/coach', {
      method: 'POST',
      body: {
        leadId,
        planId: 'in-scale',
        language: 'hinglish',
        clientReply: 'Can you include extra 20 product descriptions + Hindi captions?'
      }
    });
    assert.equal(coachRes.status, 200);
    assert.equal(coachRes.json.coach.intent, 'custom_addon_request');
    assert.equal(coachRes.json.coach.isHotLead, true);
    assert.ok(!/sorry.*cannot|not possible|don't offer/i.test(coachRes.json.coach.reply), 'AI Closer MUST NEVER decline AI-generatable add-ons');
    assert.ok(coachRes.json.coach.customAddons.length >= 2);
    assert.ok(coachRes.json.coach.suggestedUpgradePrice > 1499, 'Must quote tailored upgrade above ₹1,499');

    // Confirm lead is pinned as HOT_LEAD at top of leads array with persisted customAddons
    const hotLead = coachRes.json.state.leads.find((l) => l.id === leadId);
    assert.equal(hotLead.isHotLead, true);
    assert.equal(coachRes.json.state.leads[0].id, leadId, 'Hot lead must be pinned at index 0');
    assert.ok(hotLead.customAddons.length >= 2);

    // 3. Verify 2-Page Custom Preview PDF endpoint (/api/leads/:id/preview.pdf)
    const previewRes = await fetch(`${baseUrl}/api/leads/${leadId}/preview.pdf`);
    assert.equal(previewRes.status, 200);
    assert.match(previewRes.headers.get('content-type') || '', /application\/pdf/);
    const previewPdfBuf = Buffer.from(await previewRes.arrayBuffer());
    assert.equal(previewPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(previewPdfBuf.length > 5000);

    // 4. Deal Won -> carries customAddons & customUpgradePrice into CRM client
    const wonRes = await reqJson(baseUrl, '/api/crm/deal-won', {
      method: 'POST',
      body: { leadId, planId: 'in-scale' }
    });
    assert.equal(wonRes.status, 200);
    const crmClient = wonRes.json.client;
    assert.ok(crmClient.customAddons.length >= 2, 'CRM client must inherit persisted customAddons');
    assert.ok(crmClient.price > 1499, 'CRM price must reflect quoted custom upgrade');

    // 5. Generate Full ₹1,499 India Pro Pack + Custom Add-Ons end-to-end
    const fulfillIn = await reqJson(baseUrl, '/api/agents/fulfill', {
      method: 'POST',
      body: {
        clientId: crmClient.id,
        clientBrief: 'Pure silk Banarasi bridal sarees & festive lehengas from Varanasi. Pan-India COD, ₹3,999–₹12,999.',
        language: 'hinglish'
      }
    });
    assert.equal(fulfillIn.status, 200);
    const pkgIn = fulfillIn.json.package;
    const v22In = pkgIn.v22;
    assert.equal(pkgIn.counts.reelsScripts, 30);
    assert.equal(pkgIn.counts.captionsAndHooks, 30);
    assert.equal(pkgIn.counts.carousels, 15);
    assert.equal(pkgIn.counts.paidAds, 20);
    assert.equal(pkgIn.counts.salesScripts, 25);
    assert.equal(pkgIn.counts.descriptions, 30);
    assert.equal(pkgIn.counts.flashSaleDays, 7);
    assert.equal(pkgIn.counts.emailWaFlows, 14);
    assert.ok(v22In.competitorAndCalendar?.competitorTeardown?.length >= 2);
    assert.equal(v22In.competitorAndCalendar?.postingCalendar30Day?.length, 30);
    assert.ok(v22In.customAddonsSections.length >= 2, 'Must build custom add-on sections automatically');
    const extraDescSec = v22In.customAddonsSections.find((s) => /Extra 20 CRO Product Descriptions/i.test(s.label));
    const hindiSec = v22In.customAddonsSections.find((s) => /Hindi/i.test(s.label));
    assert.ok(extraDescSec && extraDescSec.items.length === 20, 'Must generate all 20 extra CRO product descriptions');
    assert.ok(hindiSec && hindiSec.items.some((t) => /[\u0900-\u097F]/.test(t.copy || '')), 'Must generate true Hindi Devanagari captions');
    assert.ok(!/manual video editing|we will shoot your video|paid ad budget management/i.test(fulfillIn.json.markdown));

    // 6. Generate Full $99 Global AI Sales Accelerator Pack end-to-end
    const globalPkgRes = await runServiceFulfillmentAgent({
      clientName: 'Solstice Glow Co',
      niche: 'Clean Skincare',
      clientBrief: 'Vitamin-C serum & barrier repair moisturizer for US D2C shoppers, $38-$64, free US shipping.',
      planId: 'gl-growth',
      plans: fulfillIn.json.state.plans,
      currency: 'USD',
      language: 'english_us'
    });
    assert.equal(globalPkgRes.ok, true);
    assert.equal(globalPkgRes.package.counts.reelsScripts, 15);
    assert.equal(globalPkgRes.package.counts.captionsAndHooks, 15);
    assert.equal(globalPkgRes.package.counts.carousels, 5);
    assert.equal(globalPkgRes.package.counts.paidAds, 5);
    assert.equal(globalPkgRes.package.counts.salesScripts, 10);
    assert.equal(globalPkgRes.package.counts.descriptions, 5);
    assert.equal(globalPkgRes.package.counts.flashSaleDays, 7);

    // 7. Full Luxury Vector PDF audit (/api/crm/:id/pack.pdf + portal 402 payment lock!)
    const fullPdfRes = await fetch(`${baseUrl}/api/crm/${crmClient.id}/pack.pdf`);
    assert.equal(fullPdfRes.status, 200);
    assert.match(fullPdfRes.headers.get('content-type') || '', /application\/pdf/);
    const fullPdfBuf = Buffer.from(await fullPdfRes.arrayBuffer());
    assert.equal(fullPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    // Confirm internal clickable TOC destinations are embedded in PDF
    const rawLatin = fullPdfBuf.toString('latin1');
    assert.match(rawLatin, /sec-reels/, 'PDF must include clickable TOC destination sec-reels');
    assert.match(rawLatin, /sec-ads/, 'PDF must include clickable TOC destination sec-ads');
    assert.match(rawLatin, /sec-dm-playbook/, 'PDF must include clickable TOC destination sec-dm-playbook');
    assert.match(rawLatin, /sec-addons/, 'PDF must include clickable TOC destination sec-addons');

    // Portal PDF MUST return 402 BEFORE final payment, and 200 AFTER final payment!
    const token = fulfillIn.json.state.crmClients.find((c) => c.id === crmClient.id).portalToken;
    assert.ok(token, 'CRM client must have portalToken');
    const lockedPortalPdf = await fetch(`${baseUrl}/portal/${token}/pack.pdf`);
    assert.equal(lockedPortalPdf.status, 402, 'Full portal PDF must stay locked (402) before final payment');

    await reqJson(baseUrl, `/api/crm/${crmClient.id}`, { method: 'PUT', body: { advancePaid: true, finalPaid: true } });
    const unlockedPortalPdf = await fetch(`${baseUrl}/portal/${token}/pack.pdf`);
    assert.equal(unlockedPortalPdf.status, 200, 'Full portal PDF must unlock (200) after finalPaid=true');

    // 8. Selectable UTF-8 Copy-Paste Extraction via poppler pdftotext / pdfinfo
    if (hasPdftotext()) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-pdf-audit-'));
      try {
        const prevPath = path.join(tmpDir, 'preview.pdf');
        const fullPath = path.join(tmpDir, 'full-pack.pdf');
        fs.writeFileSync(prevPath, previewPdfBuf);
        fs.writeFileSync(fullPath, fullPdfBuf);

        const prevInfo = execFileSync('pdfinfo', [prevPath], { encoding: 'utf8' });
        assert.match(prevInfo, /Pages:\s+2\b/, `Preview PDF must be strictly 2 pages! Info:\n${prevInfo}`);
        const prevText = execFileSync('pdftotext', [prevPath, '-'], { encoding: 'utf8' });
        assert.match(prevText, /Royal Looms Varanasi/);
        assert.match(prevText, /REEL #01/i);
        assert.match(prevText, /DM SCRIPT #01/i);

        const fullText = execFileSync('pdftotext', [fullPath, '-'], { encoding: 'utf8' });
        assert.match(fullText, /Royal Looms Varanasi/);
        assert.match(fullText, /QUICK-START LAUNCH GUIDE/i);
        assert.match(fullText, /TABLE OF CONTENTS/i);
        assert.match(fullText, /VIRAL REELS & SHORTS SALES SCRIPTS/i);
        assert.match(fullText, /PAID ADS CONVERSION VAULT/i);
        assert.match(fullText, /WHATSAPP & DM CLOSING PLAYBOOK/i);
        assert.match(fullText, /CUSTOM ADD-ON DELIVERABLES/i);
        assert.match(fullText, /Page 2 of \d+/i);
        // Verify true selectable Hindi Devanagari UTF-8 text (NOT boxes/garbled/images!)
        assert.ok(/[\u0900-\u097F]{4,}/.test(fullText), 'Full bilingual PDF MUST contain selectable UTF-8 Hindi Devanagari text');
        assert.ok(fullText.includes('₹'), 'Full India PDF MUST preserve selectable ₹ Rupee glyph');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // 9. Companion 1-Click Copy Web View (/api/crm/:id/copy-view)
    const copyViewRes = await fetch(`${baseUrl}/api/crm/${crmClient.id}/copy-view`);
    assert.equal(copyViewRes.status, 200);
    const copyHtml = await copyViewRes.text();
    assert.match(copyHtml, /href="#reels"/);
    assert.match(copyHtml, /href="#ads"/);
    assert.match(copyHtml, /href="#dm-playbook"/);
    assert.match(copyHtml, /href="#addons"/);
    assert.match(copyHtml, /data-copy-text=/);
    assert.ok(/[\u0900-\u097F]{4,}/.test(copyHtml), '1-Click Copy Web View must render crisp Hindi Devanagari');
    assert.ok(!/fonts\.googleapis\.com|cdnjs\.cloudflare|cdn\.jsdelivr|unpkg\.com/i.test(copyHtml), 'Copy Web View must have zero external CDN dependencies');

    // Also verify Global PDF builds cleanly
    const globalPdfBuf = await generateLuxuryVectorPdfBuffer({
      pkg: globalPkgRes.package,
      client: { name: 'Solstice Glow Co', market: 'US', currency: 'USD', price: 99, planName: globalPkgRes.package.planName },
      mode: 'full',
      settings: { agencyName: 'Content Studio' }
    });
    assert.equal(globalPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(globalPdfBuf.length > 10000);
  } finally {
    server.close();
  }
});

test('V2.2-7: Live Render hardening — self-inbox test email, dashboard /api/email/autopilot/run with CRON_SECRET, clean IG/brand parsing & US USD plan assignment', async () => {
  // 1. Snippet parser must NEVER misread email domains (@yahoo.com.) or trailing dots (@gallantjewelry.) as IG handles
  const snipEmailOnly = parseContactsFromSnippet('Email us at leclaireskincare@yahoo.com. Clean beauty.', 'https://leclaireskincare.com/contact');
  assert.ok(snipEmailOnly.emails.includes('leclaireskincare@yahoo.com'));
  assert.equal(snipEmailOnly.instagram, '', `Email domain must not be parsed as IG handle, got: ${snipEmailOnly.instagram}`);

  const snipDotIg = parseContactsFromSnippet('Follow @gallantjewelry. Handmade Jaipur silver.', 'https://gallantjewelry.in');
  assert.equal(snipDotIg.instagram, '@gallantjewelry');

  // 2. US hunt assigns USD ($99) plan (never India ₹999) and replaces generic "Contact information" title with domain brand name
  const brevoSent = [];
  const mockFetch = async (url, opts) => {
    if (url.includes('google.serper.dev/search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          organic: [{
            title: 'Contact information',
            link: 'https://www.naturaltoneskincare.com/contact',
            snippet: 'Clean US skincare. Email wecare@naturaltoneskincare.com | IG @naturaltoneskincare.'
          }]
        })
      };
    }
    if (url.includes('api.brevo.com/v3/smtp/email')) {
      brevoSent.push(JSON.parse(opts.body));
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: 'self-test-ok' }) };
    }
    return { ok: false, status: 404, headers: new Headers(), text: async () => '' };
  };

  const { server, store, baseUrl } = await startTestServer({
    CRON_SECRET: 'super-secret-cron-xyz',
    BREVO_API_KEY: 'brevo-live-key',
    DEFAULT_SENDER_EMAILS: 'founder@myagency.com',
    SERPER_API_KEY: 'serper-live-key',
    DEFAULT_APP_MODE: 'live',
    START_CLEAN: 'true'
  }, mockFetch);

  try {
    // 2a. US hunt -> USD plan ($99) + clean brand name derived from hostname
    const usHunt = await runLiveLeadHunt({
      state: store.getState(),
      country: 'US',
      niche: 'clean skincare shopify',
      maxLeads: 2,
      env: { SERPER_API_KEY: 'serper-live-key' },
      fetchFn: mockFetch,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
    });
    assert.equal(usHunt.totalDiscovered, 1);
    const usLead = store.getState().leads[0];
    assert.equal(usLead.currency, 'USD');
    assert.equal(usLead.planId, 'gl-growth');
    assert.notEqual(usLead.name.toLowerCase(), 'contact information');
    assert.equal(usLead.handle, '@naturaltoneskincare');

    // 2b. External /api/cron/tick still enforces CRON_SECRET (401), while dashboard /api/email/autopilot/run succeeds (200)
    const unauthCron = await reqJson(baseUrl, '/api/cron/tick', { method: 'POST', body: {} });
    assert.equal(unauthCron.status, 401);

    const dashRun = await reqJson(baseUrl, '/api/email/autopilot/run', { method: 'POST', body: { forceRun: true, forceHunt: false } });
    assert.equal(dashRun.status, 200);
    assert.equal(dashRun.json.ok, true);

    // 2c. 1-Click Live Test Email allows sending to user's own Inbox #1 (founder@myagency.com)
    const selfTest = await reqJson(baseUrl, '/api/email/send-test', {
      method: 'POST',
      body: { toEmail: 'founder@myagency.com' }
    });
    assert.equal(selfTest.status, 200, `Self-inbox live test email must succeed, got: ${JSON.stringify(selfTest.json)}`);
    assert.equal(selfTest.json.ok, true);
    assert.ok(brevoSent.some((m) => m.to[0].email === 'founder@myagency.com'));

    // 2d. Saving another runtime key with blank GAS_EMAIL_RELAY_SECRET must NEVER wipe an existing secret
    await reqJson(baseUrl, '/api/integrations/runtime', {
      method: 'POST',
      body: { GAS_EMAIL_RELAY_SECRET: '(my-wrapped#secret)', GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/demo/exec' }
    });
    const afterBlank = await reqJson(baseUrl, '/api/integrations/runtime', {
      method: 'POST',
      body: { GAS_EMAIL_RELAY_SECRET: '', RESEND_API_KEY: '' }
    });
    assert.equal(afterBlank.status, 200);
    assert.equal(afterBlank.json.integrations.emailRelays.gasSecretSet, true, 'Blank form field must NEVER wipe existing GAS_EMAIL_RELAY_SECRET');
  } finally {
    server.close();
  }

  // 3. Verify GAS relay auto-retries unwrapped secret if accidental outer (...) or "..." was pasted in Render
  const seenSecrets = [];
  const { deliverEmailWithRelayFailover } = await import('../server/services/emailRotation.js');
  const gasRes = await deliverEmailWithRelayFailover({
    fromEmail: 'me@gmail.com',
    toEmail: 'lead@brand.com',
    subject: 'Test',
    body: 'Hello',
    env: {
      GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/test/exec',
      GAS_EMAIL_RELAY_SECRET: '(S@nuj#12345)'
    },
    fetchFn: async (_url, opts) => {
      const payload = JSON.parse(opts.body);
      seenSecrets.push(payload.secret);
      if (payload.secret === 'S@nuj#12345') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
      }
      return { ok: true, status: 200, text: async () => '401' };
    }
  });
  assert.equal(gasRes.ok, true);
  assert.deepEqual(seenSecrets, ['(S@nuj#12345)', 'S@nuj#12345']);
});

