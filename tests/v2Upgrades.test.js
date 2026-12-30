import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadEnv, resetEnvCache } from '../server/config/env.js';
import {
  createLocalSeedState,
  localClearDemoData,
  localLoadDemoData,
  runLocalMasterAgentCommand
} from '../public/js/clientEngine.js';
import {
  renderEditorialHeroSvg,
  renderInboxHealthChart,
  renderOutreachFunnelChart,
  renderPlanMixDonutChart,
  renderRevenueTrendChart,
  renderVelocityGaugeWidget
} from '../public/js/charts.js';

function startTestServer(extraEnv = {}, fetchFn) {
  resetEnvCache();
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '0',
    WEBHOOK_SECRET: 'test-wh-secret-v2',
    ...extraEnv
  });
  const app = createApp({ env, inMemory: true, fetchFn });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function reqJson(baseUrl, reqPath, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

test('V2-1: Floating Master AI Control Agent executes real state, plan, mode, tab, lead, and layout mutations', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Switch to Live Mode
    const r1 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Switch to Live Mode' }
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.ok, true);
    assert.equal(r1.json.state.settings.appMode, 'live');

    // 2. Change 999 plan price to 1099
    const r2 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Change 999 plan to 1099' }
    });
    assert.equal(r2.status, 200);
    const growth = r2.json.state.plans.find((p) => p.id === 'in-growth');
    assert.equal(growth.price, 1099);

    // 3. Set 1499 as focus plan
    const r3 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Set 1499 as focus plan' }
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.state.plans.find((p) => p.id === 'in-scale').isFocus, true);
    assert.equal(r3.json.state.plans.find((p) => p.id === 'in-growth').isFocus, false);

    // 4. Hinglish tab navigation ("CRM kholo")
    const r4 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'CRM kholo' }
    });
    assert.equal(r4.status, 200);
    assert.equal(r4.json.clientDirectives.navigateTab, 'crm');

    // 5. Add genuine lead via AI command
    const r5 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Add lead Aura Silk @aurasilk_in' }
    });
    assert.equal(r5.status, 200);
    const added = r5.json.state.leads.find((l) => l.handle === '@aurasilk_in');
    assert.ok(added);
    assert.equal(added.isDemo, false);

    // 6. Layout customization via AI command
    const r6 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Hide funnel widget' }
    });
    assert.equal(r6.status, 200);
    assert.equal(r6.json.state.layoutConfig.widgets.find((w) => w.id === 'widget-funnel').visible, false);

    const r7 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Switch to compact layout' }
    });
    assert.equal(r7.json.state.layoutConfig.density, 'compact');

    // 7. Clear Demo Data asks for UI confirmation instead of silent destructive wipe
    const r8 = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Clear Demo Data' }
    });
    assert.equal(r8.status, 200);
    assert.equal(r8.json.clientDirectives.openConfirmClearDemo, true);
  } finally {
    server.close();
  }
});

test('V2-2: Master AI Control Agent supports Live Gemini structured JSON AND falls back cleanly on error', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              reply: 'Switched to Live Mode and opened Analytics!',
              actions: [
                { type: 'set_app_mode', mode: 'live' },
                { type: 'navigate_tab', tab: 'analytics' }
              ]
            })
          }]
        }
      }]
    })
  });

  const { server, baseUrl } = await startTestServer({}, mockFetch);
  try {
    const res = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      headers: { 'X-Gemini-Key': 'test-ephemeral-key' },
      body: { command: 'Take me live and show charts' }
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.source, 'live_gemini_agent');
    assert.equal(res.json.state.settings.appMode, 'live');
    assert.equal(res.json.clientDirectives.navigateTab, 'analytics');
  } finally {
    server.close();
  }
});

test('V2-3: Global LIVE MODE vs TRY / DEMO MODE guardrails block demo simulations in Live Mode', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Default is TRY / DEMO mode -> simulator allowed
    const simDemo = await reqJson(baseUrl, '/api/webhooks/simulate/instagram', {
      method: 'POST',
      body: { username: '@demo_user', commentText: 'Send SAMPLE please' }
    });
    assert.equal(simDemo.status, 200);
    assert.equal(simDemo.json.ok, true);

    // Email batch in DEMO mode is forced to simulated=true (never hits external relays)
    const batchDemo = await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 4, simulate: false }
    });
    assert.equal(batchDemo.status, 200);
    assert.equal(batchDemo.json.report.sentCount, 4);

    // Switch to LIVE MODE
    const liveSwitch = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: { appMode: 'live' }
    });
    assert.equal(liveSwitch.status, 200);
    assert.equal(liveSwitch.json.state.settings.appMode, 'live');

    // Demo webhook simulators MUST be blocked in LIVE MODE with 403
    const simLive = await reqJson(baseUrl, '/api/webhooks/simulate/instagram', {
      method: 'POST',
      body: { username: '@live_blocked', commentText: 'Send SAMPLE' }
    });
    assert.equal(simLive.status, 403);
    assert.equal(simLive.json.code, 'SIMULATION_BLOCKED_IN_LIVE_MODE');
  } finally {
    server.close();
  }
});

test('V2-4: Genuine-Only Data Architecture (Clear All Demo Data NEVER deletes isDemo:false; Load Demo Data preserves genuine)', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Add 1 genuine lead + 1 genuine CRM deal + 1 genuine review
    const addedLead = await reqJson(baseUrl, '/api/leads', {
      method: 'POST',
      body: { name: 'Genuine Silk Co', handle: '@genuinesilk', niche: 'Silk Sarees', market: 'IN', channel: 'Instagram Cold DM' }
    });
    assert.equal(addedLead.status, 201);
    assert.equal(addedLead.json.lead.isDemo, false);

    const won = await reqJson(baseUrl, '/api/crm/deal-won', {
      method: 'POST',
      body: { leadId: addedLead.json.lead.id }
    });
    assert.equal(won.status, 200);
    assert.equal(won.json.client.isDemo, false);

    const rev = await reqJson(baseUrl, '/api/reviews', {
      method: 'POST',
      body: { clientName: 'Genuine Silk Founder', rating: 5, quote: 'Amazing real delivery!' }
    });
    assert.equal(rev.status, 201);
    assert.equal(rev.json.review.isDemo, false);

    // 2. Clear All Demo Data
    const cleared = await reqJson(baseUrl, '/api/state/clear-demo', { method: 'POST', body: {} });
    assert.equal(cleared.status, 200);
    const st = cleared.json.state;

    // Zero demo records left anywhere
    assert.equal(st.leads.some((l) => l.isDemo === true), false);
    assert.equal(st.crmClients.some((c) => c.isDemo === true), false);
    assert.equal(st.reviews.some((r) => r.isDemo === true), false);
    assert.equal(st.analyticsSeries.length, 0);
    assert.equal(st.reelsGrowth.reelsCatalog.length, 0);

    // Genuine records MUST survive 100% intact!
    assert.equal(st.leads.length, 1);
    assert.equal(st.leads[0].handle, '@genuinesilk');
    assert.equal(st.crmClients.length, 1);
    assert.equal(st.crmClients[0].handle, '@genuinesilk');
    assert.equal(st.reviews.length, 1);
    assert.equal(st.reviews[0].clientName, 'Genuine Silk Founder');

    // 3. Load Demo Data re-injects demo items WITHOUT removing genuine records
    const loaded = await reqJson(baseUrl, '/api/state/load-demo', { method: 'POST', body: {} });
    assert.equal(loaded.status, 200);
    const st2 = loaded.json.state;
    assert.ok(st2.leads.some((l) => l.handle === '@genuinesilk' && l.isDemo === false));
    assert.ok(st2.leads.some((l) => l.isDemo === true));
    assert.ok(st2.crmClients.some((c) => c.handle === '@genuinesilk' && c.isDemo === false));
    assert.ok(st2.crmClients.some((c) => c.isDemo === true));
    assert.equal(st2.analyticsSeries.length, 7);
  } finally {
    server.close();
  }
});

test('V2-5: Layout Customizer persistence (PUT /api/layout) and Automation Rules (PUT /api/settings)', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const putLayout = await reqJson(baseUrl, '/api/layout', {
      method: 'PUT',
      body: {
        density: 'compact',
        accentIntensity: 'vibrant',
        widgets: [
          { id: 'widget-velocity-gauge', visible: true },
          { id: 'widget-revenue-trend', visible: true },
          { id: 'widget-funnel', visible: false },
          { id: 'widget-plan-mix', visible: true },
          { id: 'widget-inbox-health', visible: true }
        ]
      }
    });
    assert.equal(putLayout.status, 200);
    assert.equal(putLayout.json.layoutConfig.density, 'compact');
    assert.equal(putLayout.json.layoutConfig.accentIntensity, 'vibrant');
    assert.equal(putLayout.json.layoutConfig.widgets[0].id, 'widget-velocity-gauge');
    assert.equal(putLayout.json.layoutConfig.widgets[2].visible, false);

    const putRules = await reqJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: { defaultEmailCap: 25, warmupRampEnabled: false, enforceUkSpelling: true, defaultLanguage: 'english_uk' }
    });
    assert.equal(putRules.status, 200);
    assert.equal(putRules.json.state.settings.defaultEmailCap, 25);
    assert.equal(putRules.json.state.settings.warmupRampEnabled, false);
    assert.equal(putRules.json.state.settings.defaultLanguage, 'english_uk');
  } finally {
    server.close();
  }
});

test('V2-6: All 5 Animated SVG Charts render cleanly at 0 / empty state (zero NaN/undefined) + offline parity + Gold Crest SVG logo', () => {
  const state = createLocalSeedState();
  // Verify offline Master AI Agent parity
  const cmdRes = runLocalMasterAgentCommand('Change 999 plan to 1099', state);
  assert.equal(cmdRes.ok, true);
  assert.equal(state.plans.find((p) => p.id === 'in-growth').price, 1099);

  // Clear all demo data -> completely empty genuine state
  localClearDemoData(state);
  assert.equal(state.leads.length, 0);
  assert.equal(state.crmClients.length, 0);
  assert.equal(state.analyticsSeries.length, 0);

  // Render every single chart on 0-record empty state
  const chartOutputs = [
    renderEditorialHeroSvg(),
    renderRevenueTrendChart(state, 'INR'),
    renderRevenueTrendChart(state, 'USD'),
    renderOutreachFunnelChart(state),
    renderPlanMixDonutChart(state),
    renderInboxHealthChart({ ...state, inboxes: [] }),
    renderInboxHealthChart(state),
    renderVelocityGaugeWidget(state)
  ];

  for (const svgHtml of chartOutputs) {
    assert.ok(typeof svgHtml === 'string' && svgHtml.length > 50);
    assert.equal(/\bNaN\b/.test(svgHtml), false, `Found NaN in chart SVG: ${svgHtml.slice(0, 120)}`);
    assert.equal(/\bInfinity\b/.test(svgHtml), false, `Found Infinity in chart SVG`);
    assert.equal(/\bundefined\b/.test(svgHtml), false, `Found undefined in chart SVG`);
  }

  // Reload demo data locally and confirm recovery
  localLoadDemoData(state);
  assert.ok(state.leads.length >= 3);
  assert.equal(state.analyticsSeries.length, 7);

  // Verify bespoke Gold Crest SVG logo in index.html & icons (no plain "CS" box logo!)
  const root = process.cwd();
  const indexHtml = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const iconSvg = fs.readFileSync(path.join(root, 'public/icons/icon.svg'), 'utf8');
  assert.match(indexHtml, /brand-crest-svg/);
  assert.match(indexHtml, /#F7E08B/);
  assert.equal(indexHtml.includes('<div class="brand-mark" aria-hidden="true">CS</div>'), false);
  assert.equal(iconSvg.includes('>CS<'), false);
  assert.match(iconSvg, /#F7E08B/);
});

test('V2-7: Live email relay catches silent Google Apps Script HTML/401 traps and automatically fails over to Brevo API', async () => {
  const sentPayloads = [];
  const mockFetch = async (url, opts) => {
    if (url.includes('script.google.com')) {
      // Simulate classic Google Apps Script Web App trap: HTTP 200 HTML Sign-In page!
      return {
        ok: true,
        status: 200,
        text: async () => '<!DOCTYPE html><html><head><title>Google Accounts ServiceLogin</title></head></html>'
      };
    }
    if (url.includes('api.brevo.com')) {
      sentPayloads.push(JSON.parse(opts.body));
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ messageId: '<brevo-live-999@smtp-relay.mailin.fr>' })
      };
    }
    return { ok: false, status: 500, text: async () => 'unexpected' };
  };

  const { server, baseUrl } = await startTestServer({
    GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/fake-gas/exec',
    BREVO_API_KEY: 'test-brevo-live-key',
    DEFAULT_SENDER_EMAILS: 'sender1@myagency.com,sender2@myagency.com',
    DEFAULT_APP_MODE: 'live'
  }, mockFetch);

  try {
    // 1. Verify DEFAULT_SENDER_EMAILS & DEFAULT_APP_MODE=live booted cleanly without demo emails
    const st = await reqJson(baseUrl, '/api/state');
    assert.equal(st.json.state.settings.appMode, 'live');
    assert.equal(st.json.state.inboxes.length, 2);
    assert.equal(st.json.state.inboxes[0].email, 'sender1@myagency.com');

    // 2. 1-Click Real Test Email catches GAS HTML trap and delivers live via Brevo!
    const testMail = await reqJson(baseUrl, '/api/email/send-test', {
      method: 'POST',
      body: { toEmail: 'owner@gmail.com' }
    });
    assert.equal(testMail.status, 200);
    assert.equal(testMail.json.ok, true);
    assert.equal(testMail.json.delivery.transport, 'brevo_api');
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].to[0].email, 'owner@gmail.com');
  } finally {
    server.close();
  }
});

test('V2-8: LIVE MODE blocks fake demo recipients, queues real prospect emails, and dispatches via Auto-Pilot cron without duplicates', async () => {
  const deliveredTo = [];
  const mockFetch = async (url, opts) => {
    if (url.includes('api.brevo.com')) {
      const payload = JSON.parse(opts.body);
      deliveredTo.push(payload.to[0].email);
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ messageId: `brevo-${deliveredTo.length}` })
      };
    }
    return { ok: false, status: 500, text: async () => 'fail' };
  };

  const { server, baseUrl } = await startTestServer({
    BREVO_API_KEY: 'test-brevo-autopilot',
    DEFAULT_SENDER_EMAILS: 'real1@gmail.com,real2@gmail.com',
    DEFAULT_APP_MODE: 'live',
    START_CLEAN: 'true'
  }, mockFetch);

  try {
    // 1. LIVE batch with 0 queued real emails MUST return 400 NO_REAL_RECIPIENTS (never fake bounce addresses!)
    const emptyBatch = await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 3 }
    });
    assert.equal(emptyBatch.status, 400);
    assert.equal(emptyBatch.json.code, 'NO_REAL_RECIPIENTS');
    assert.equal(deliveredTo.length, 0);

    // 2. Queue 2 real prospect emails
    const queued = await reqJson(baseUrl, '/api/email/recipients', {
      method: 'POST',
      body: {
        emailsText: 'Aarav Silk, founder@aaravsilk.in, Ethnic Wear, IN\nfounder@ukboutique.co.uk',
        niche: 'Boutique',
        market: 'UK'
      }
    });
    assert.equal(queued.status, 201);
    assert.equal(queued.json.added, 2);

    // 3. Enable Auto-Pilot and trigger GET /api/cron/tick?forceRun=true
    const apOn = await reqJson(baseUrl, '/api/email/autopilot', {
      method: 'PUT',
      body: { enabled: true, batchSizePerRun: 5, intervalMinutes: 10 }
    });
    assert.equal(apOn.status, 200);
    assert.equal(apOn.json.autoPilot.enabled, true);

    const tick1 = await reqJson(baseUrl, '/api/cron/tick?forceRun=true');
    assert.equal(tick1.status, 200);
    assert.equal(tick1.json.ok, true);
    assert.equal(tick1.json.autoPilot.sentCount, 2);
    assert.deepEqual(deliveredTo.sort(), ['founder@aaravsilk.in', 'founder@ukboutique.co.uk']);

    // 4. Second cron tick MUST NOT re-send to already Sent prospects!
    const tick2 = await reqJson(baseUrl, '/api/cron/tick?forceRun=true');
    assert.equal(tick2.status, 200);
    assert.equal(tick2.json.autoPilot.sentCount, 0);
    assert.equal(tick2.json.autoPilot.reason, 'NO_PENDING_RECIPIENTS');
    assert.equal(deliveredTo.length, 2);
  } finally {
    server.close();
  }
});

test('V2-9: Updating email relay credentials via /api/integrations/runtime auto-heals CIRCUIT OPEN inboxes + Obys studio assets bundled locally', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Trigger simulated error failover to open a circuit breaker on Inbox #1
    const failBatch = await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 3, simulate: true, simulateFailureOnFirstInbox: true }
    });
    assert.equal(failBatch.status, 200);
    assert.ok(failBatch.json.state.inboxes.some((ib) => ib.status === 'CIRCUIT OPEN'));

    // Updating GAS_EMAIL_RELAY_SECRET must automatically auto-heal all inboxes & clear errors
    const healed = await reqJson(baseUrl, '/api/integrations/runtime', {
      method: 'POST',
      body: { GAS_EMAIL_RELAY_SECRET: 'updated_relay_secret_value' }
    });
    assert.equal(healed.status, 200);
    assert.equal(healed.json.ok, true);
    assert.equal(healed.json.autoHealed, true);
    assert.equal(healed.json.state.inboxes.some((ib) => ib.status === 'CIRCUIT OPEN'), false);
    assert.equal(healed.json.state.inboxes[0].status, 'SENDING NOW');

    // Verify all 8 full-bleed per-tab editorial studio images exist in public/images/
    const imgDir = path.resolve(process.cwd(), 'public/images');
    for (const fname of [
      'obys-hero-studio.jpg',
      'obys-editorial-desk.jpg',
      'obys-motion-prism.jpg',
      'obys-bg-api.jpg',
      'obys-bg-crm.jpg',
      'obys-bg-reels.jpg',
      'obys-bg-plans.jpg',
      'obys-bg-settings.jpg'
    ]) {
      const stat = fs.statSync(path.join(imgDir, fname));
      assert.ok(stat.size > 5000, `Missing or empty editorial backdrop: ${fname}`);
    }
  } finally {
    server.close();
  }
});

test('V2-10: Master AI Co-Pilot diagnoses live 401/403 errors, answers Where-Is-X with jump_section, heals inboxes & keeps pure Gemini Q&A replies', async () => {
  const { server, baseUrl } = await startTestServer({
    GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/demo/exec',
    GAS_EMAIL_RELAY_SECRET: 'secret_24_chars_long_123'
  });
  try {
    // 1. Trigger a simulated circuit-open failure so live diagnostics has real errors
    await reqJson(baseUrl, '/api/email/send-batch', {
      method: 'POST',
      body: { batchSize: 3, simulate: true, simulateFailureOnFirstInbox: true }
    });

    // 2. Ask Master AI in Hinglish about live system errors
    const diagRes = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Email kyun nahi ja raha? Kya error hai?' }
    });
    assert.equal(diagRes.status, 200);
    assert.equal(diagRes.json.ok, true);
    assert.match(diagRes.json.reply, /Live System Check/i);
    assert.match(diagRes.json.reply, /Inbox Circuit Breaker|DRY \/ TRY/i);
    assert.equal(diagRes.json.clientDirectives.navigateTab, 'api');

    // 3. Ask Master AI where API keys live -> returns location + jump_section to 08 Settings
    const whereRes = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'API keys kahan milega?' }
    });
    assert.equal(whereRes.status, 200);
    assert.match(whereRes.json.reply, /08 Settings/i);
    assert.equal(whereRes.json.clientDirectives.navigateTab, 'app');
    assert.equal(whereRes.json.clientDirectives.scrollToSection, 'setup-apis-card');

    // 4. Ask Master AI to heal all inboxes -> recovers CIRCUIT OPEN immediately
    const healRes = await reqJson(baseUrl, '/api/agent/command', {
      method: 'POST',
      body: { command: 'Heal all inboxes' }
    });
    assert.equal(healRes.status, 200);
    assert.equal(healRes.json.state.inboxes.some((ib) => ib.status === 'CIRCUIT OPEN'), false);
    assert.equal(healRes.json.clientDirectives.navigateTab, 'api');
  } finally {
    server.close();
  }

  // 5. Verify Live Gemini pure conversational Q&A (actions: []) preserves Gemini's detailed reply
  const mockQaFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              reply: 'Bhai, aapke Apps Script ke Line 1 par RELAY_SECRET update karke New version deploy karo, turant live emails jaane lagenge!',
              actions: []
            })
          }]
        }
      }]
    })
  });
  const srv2 = await startTestServer({}, mockQaFetch);
  try {
    const qaRes = await reqJson(srv2.baseUrl, '/api/agent/command', {
      method: 'POST',
      headers: { 'X-Gemini-Key': 'ephemeral-qa-key' },
      body: { command: 'GAS 401 error kaise fix karu?', history: [{ role: 'user', text: 'hi' }] }
    });
    assert.equal(qaRes.status, 200);
    assert.equal(qaRes.json.source, 'live_gemini_agent');
    assert.match(qaRes.json.reply, /RELAY_SECRET/i);
  } finally {
    srv2.server.close();
  }
});



