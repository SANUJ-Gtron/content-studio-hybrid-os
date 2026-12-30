import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../server/data/defaults.js';
import {
  buildFallbackCoachReply,
  detectReplyIntent,
  enforceBritishEnglish,
  generateCoachReply
} from '../server/services/aiCoach.js';
import {
  autoHealEmailSystem,
  deliverEmailWithRelayFailover,
  dispatchEmailBatch,
  expandSpintax,
  resolveSmtpTransportOptions
} from '../server/services/emailRotation.js';
import { broadcastCollectiveDirective, runParallelHunt } from '../server/services/agentsEngine.js';
import {
  computeCommentToDmPct,
  promoteReelWithAds,
  queueReelPost,
  setReelsApproval
} from '../server/services/reelsGuard.js';
import { runServiceFulfillmentAgent } from '../server/services/fulfillmentAgent.js';

test('1. AI Coach zero-cost engine produces crisp <90 word Hinglish & English closer replies and respects negations', async () => {
  const state = createInitialState();
  const inLead = state.leads[0];

  const priceRes = await generateCoachReply({
    lead: inLead,
    clientReply: 'Price zyada hai, thoda discount milega?',
    plans: state.plans,
    settings: state.settings,
    directive: state.strategyDirective,
    apiKey: ''
  });
  assert.equal(priceRes.source, 'zero_cost_fallback');
  assert.equal(priceRes.intent, 'price_objection');
  assert.ok(priceRes.wordCount <= 90, `Reply too long: ${priceRes.wordCount} words`);
  assert.match(priceRes.reply, /\+10%|24h|48h/);
  assert.match(priceRes.reply, /(?:24|48)h/);

  const closeRes = buildFallbackCoachReply({
    lead: inLead,
    clientReply: 'Done, UPI bhejo start karte hain',
    plans: state.plans,
    settings: state.settings,
    directive: state.strategyDirective
  });
  assert.equal(closeRes.stage, 5);
  assert.match(closeRes.reply, /50%/);
  assert.match(closeRes.reply, /contentstudio@upi/);

  // Negated rejection must NOT push payment or sales pitch
  const rejectRes = detectReplyIntent('Not interested, abhi nahi chahiye please');
  assert.equal(rejectRes.intent, 'not_interested');
  const politeExit = buildFallbackCoachReply({
    lead: inLead,
    clientReply: 'abhi nahi chahiye, no thanks',
    plans: state.plans,
    settings: state.settings
  });
  assert.ok(!/UPI|advance|payment link/i.test(politeExit.reply), 'Negated rejection must not push payment');
});

test('2. AI Coach uses Live Gemini when key is present and falls back cleanly on timeout/500', async () => {
  const state = createInitialState();
  const lead = state.leads[0];

  const liveRes = await generateCoachReply({
    lead,
    clientReply: 'Sample dikhao',
    plans: state.plans,
    settings: state.settings,
    apiKey: 'fake-test-key',
    fetchFn: async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Zaroor! 1 FREE sample ready hai. Growth Pack ₹999 mein +10% extra copy aur 48h delivery. 50% advance UPI par start karein?' }] } }]
      })
    })
  });
  assert.equal(liveRes.source, 'live_gemini');
  assert.ok(liveRes.wordCount <= 90);

  const fallbackOnErr = await generateCoachReply({
    lead,
    clientReply: 'Sample dikhao',
    plans: state.plans,
    settings: state.settings,
    apiKey: 'fake-test-key',
    fetchFn: async () => ({ ok: false, status: 503 })
  });
  assert.equal(fallbackOnErr.source, 'zero_cost_fallback');
  assert.match(fallbackOnErr.fallbackReason, /503/);
});

test('3. Strict British English enforcement prevents American spelling leakage on UK clients', async () => {
  const ukText = enforceBritishEnglish('We optimize your color catalog and analyze personalized organization programs.');
  assert.ok(!/\b(color|optimize|catalog|analyze|personalized|organization|program)\b/i.test(ukText), `US spelling leaked: ${ukText}`);
  assert.match(ukText, /optimise/i);
  assert.match(ukText, /colour/i);
  assert.match(ukText, /catalogue/i);
  assert.match(ukText, /analyse/i);
  assert.match(ukText, /personalised/i);
  assert.match(ukText, /organisation/i);

  const state = createInitialState();
  const ukLead = state.leads.find((l) => l.market === 'UK');
  const ukReply = await generateCoachReply({
    lead: ukLead,
    clientReply: 'Send me a sample for our color catalog',
    plans: state.plans,
    settings: state.settings
  });
  assert.equal(ukReply.britishEnglishApplied, true);
  assert.ok(!/\b(color|optimize|catalog|analyze)\b/i.test(ukReply.reply));
});

test('4. Dedicated Agent #7 (Service Fulfillment Agent) builds full plan-matched deliverables from client brief', async () => {
  const state = createInitialState();
  const inGrowth = state.plans.find((p) => p.id === 'in-growth');

  // Verify Agent #7 exists in Layer 2 execution agents
  const agent7 = state.executionAgents.find((a) => a.id === 'exec-fulfillment');
  assert.ok(agent7, '7. Service Fulfillment Agent must exist in executionAgents');

  // Missing brief must return 400 validation error
  const emptyRes = await runServiceFulfillmentAgent({
    clientName: 'Test Brand',
    clientBrief: '',
    plans: state.plans
  });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.status, 400);

  // India Hinglish Instant Sales Starter Pack (₹999) fulfillment
  const resIn = await runServiceFulfillmentAgent({
    clientName: 'Zari Craft Studio',
    niche: 'Ethnic Wear',
    clientBrief: 'Pure silk Banarasi sarees and festive kurtis for Indian brides. 48h COD dispatch across India, ₹2,999 to ₹7,999.',
    targetAudience: 'Indian bridal & festive shoppers 24-40',
    planId: inGrowth.id,
    plans: state.plans,
    directive: state.strategyDirective,
    language: 'hinglish'
  });
  assert.equal(resIn.ok, true);
  assert.equal(resIn.package.counts.reelsScripts, 10);
  assert.equal(resIn.package.counts.captionsAndHooks, 10);
  assert.equal(resIn.package.counts.carousels, 3);
  assert.equal(resIn.package.counts.paidAds, 5);
  assert.equal(resIn.package.counts.salesScripts, 10);
  assert.equal(resIn.package.counts.descriptions, 5);
  assert.equal(resIn.package.counts.flashSaleDays, 5);
  assert.equal(resIn.package.counts.hashtags, 30);
  assert.match(resIn.markdown, /Zari Craft Studio — Content Studio Delivery Package/);
  assert.match(resIn.markdown, /Banarasi/i);

  // UK British English fulfillment enforces zero American spellings
  const resUk = await runServiceFulfillmentAgent({
    clientName: 'Mayfair Linen Co.',
    niche: 'Boutique Home Goods',
    clientBrief: 'Organic linen bedding in muted coastal colors, custom gift packaging, fast UK delivery.',
    planId: 'gl-growth',
    plans: state.plans,
    currency: 'USD',
    language: 'english_uk',
    britishEnglish: true
  });
  assert.equal(resUk.ok, true);
  assert.equal(resUk.package.britishEnglishApplied, true);
  assert.ok(!/\b(color|optimize|catalog|analyze|prioritize)\b/i.test(resUk.markdown), 'US spelling leaked into UK fulfillment pack');
});

test('5. Multi-Inbox Rotation hits cap on Inbox #1 -> CAP HIT · COOLDOWN -> auto-switches to Inbox #2 with unique spintax', async () => {
  const state = createInitialState();
  // Inbox #1 starts at 9/12; firing 6 emails must send 3 via Inbox #1 (hitting 12/12) and 3 via Inbox #2!
  const report = await dispatchEmailBatch({ state, batchSize: 6, simulate: true });

  assert.equal(report.sentCount, 6);
  assert.equal(report.uniqueBodiesCount, 6, 'Every cold email in batch must have unique spintax body');
  assert.equal(report.failoverCount, 1);
  assert.equal(report.failoverEvents[0].event, 'CAP_HIT_AUTO_FAILOVER');
  assert.equal(report.failoverEvents[0].fromInbox, 'Inbox #1');
  assert.equal(report.failoverEvents[0].toInbox, 'Inbox #2');

  assert.equal(state.inboxes[0].sentToday, 12);
  assert.equal(state.inboxes[0].status, 'CAP HIT · COOLDOWN');
  assert.equal(state.inboxes[1].sentToday, 3);
  assert.equal(state.inboxes[1].status, 'SENDING NOW');

  // Circuit breaker failover + Auto-heal recovery
  const errReport = await dispatchEmailBatch({ state, batchSize: 2, simulate: true, simulateFailureOnFirstInbox: true });
  assert.equal(errReport.sentCount, 2);
  assert.equal(state.inboxes[1].status, 'CIRCUIT OPEN');
  assert.equal(state.inboxes[2].status, 'SENDING NOW');
  assert.equal(state.inboxes[2].sentToday, 2);

  const healed = autoHealEmailSystem(state);
  assert.equal(healed.healedInboxes, 1);
  assert.equal(state.inboxes[1].status, 'SENDING NOW');
});

test('6. HTTPS Port-443 Email Relay (GAS -> Brevo failover) & IPv4 Smart-TLS SMTP options', async () => {
  const smtp465 = resolveSmtpTransportOptions({ SMTP_HOST: 'smtp.zoho.com', SMTP_PORT: 465 });
  assert.equal(smtp465.family, 4);
  assert.equal(smtp465.secure, true);
  assert.equal(smtp465.requireTLS, false);

  const smtp587 = resolveSmtpTransportOptions({ SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: 587 });
  assert.equal(smtp587.family, 4);
  assert.equal(smtp587.secure, false);
  assert.equal(smtp587.requireTLS, true);

  // GAS fails with 429 -> seamlessly falls over to Brevo HTTPS API (port 443)
  const calls = [];
  const res = await deliverEmailWithRelayFailover({
    fromEmail: 'outreach1@contentstudio.in',
    toEmail: 'founder@realbrand.com',
    subject: 'Quick sample idea',
    body: 'Unique tailored body',
    simulate: false,
    env: {
      GAS_EMAIL_RELAY_URL: 'https://script.google.com/macros/s/demo/exec',
      BREVO_API_KEY: 'test-brevo-key'
    },
    fetchFn: async (url) => {
      calls.push(url);
      if (url.includes('script.google.com')) return { ok: false, status: 429 };
      return { ok: true, json: async () => ({ messageId: 'brevo-ok-1' }) };
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.transport, 'brevo_api');
  assert.equal(calls.length, 2);

  // Spintax produces distinct variations
  const a = expandSpintax('{Hi|Hello|Hey} {{name}}', { variables: { name: 'Aarav' }, seed: 0 });
  const b = expandSpintax('{Hi|Hello|Hey} {{name}}', { variables: { name: 'Aarav' }, seed: 1 });
  assert.notEqual(a, b);
});

test('7. Layer 1 Collective Strategy Broadcast propagates to all 7 Layer 2 Agents & Parallel Hunts', () => {
  const state = createInitialState();
  const nextDir = broadcastCollectiveDirective(state, { focusMarket: 'UK' });
  assert.equal(nextDir.id, 'DIR-002');
  for (const agent of state.executionAgents) {
    assert.equal(agent.syncedDirectiveId, 'DIR-002', `${agent.name} has stale directive!`);
  }

  const huntRes = runParallelHunt(state, 'hunt-uk-boutiques');
  assert.equal(huntRes.addedLeads.length, 1);
  assert.equal(huntRes.addedLeads[0].britishEnglish, true);
  assert.equal(huntRes.addedLeads[0].directiveId, 'DIR-002');
});

test('8. AI Reels & Ads stays strictly locked until approved, blocks YT duplicates, enforces IG cooldown & >=10% Paid Ads gate', () => {
  const state = createInitialState();

  // Locked by default -> posting & paid ads hard-blocked (403)
  assert.equal(state.reelsGrowth.approved, false);
  const blockedPost = queueReelPost(state, { platform: 'youtube_shorts', videoId: 'REEL-003' });
  assert.equal(blockedPost.ok, false);
  assert.equal(blockedPost.status, 403);
  const blockedAd = promoteReelWithAds(state, { videoId: 'REEL-001' });
  assert.equal(blockedAd.ok, false);
  assert.equal(blockedAd.status, 403);

  // Approve with valid monthly budget
  const badBudget = setReelsApproval(state, { approved: true, monthlyBudgetInr: 200 });
  assert.equal(badBudget.ok, false);
  const approved = setReelsApproval(state, { approved: true, monthlyBudgetInr: 7500, igCooldownDays: 21 });
  assert.equal(approved.ok, true);

  // YouTube Shorts blocks repeating already-posted REEL-001 (100% unique rule!)
  const ytDup = queueReelPost(state, { platform: 'youtube_shorts', videoId: 'REEL-001' });
  assert.equal(ytDup.ok, false);
  assert.equal(ytDup.code, 'YOUTUBE_DUPLICATE_BLOCKED');

  // YouTube Shorts allows brand-new unique REEL-003
  const ytNew = queueReelPost(state, { platform: 'youtube_shorts', videoId: 'REEL-003' });
  assert.equal(ytNew.ok, true);

  // Instagram blocks REEL-002 (posted 5 days ago, cooldown = 21 days)
  const igBlocked = queueReelPost(state, { platform: 'instagram_reels', videoId: 'REEL-002' });
  assert.equal(igBlocked.ok, false);
  assert.equal(igBlocked.code, 'IG_COOLDOWN_ACTIVE');

  // Instagram allows smart-recycling REEL-001 (posted 25 days ago > 21-day cooldown!)
  const igRecycle = queueReelPost(state, { platform: 'instagram_reels', videoId: 'REEL-001' });
  assert.equal(igRecycle.ok, true);
  assert.equal(igRecycle.isRecycle, true);

  // Paid Ads rule: REEL-002 has 6.4% Comment-to-DM (<10%) -> BLOCKED; REEL-001 has 14.4% (>=10%) -> ALLOWED
  assert.ok(computeCommentToDmPct(state.reelsGrowth.reelsCatalog[1]) < 10);
  const adBlockedLow = promoteReelWithAds(state, { videoId: 'REEL-002' });
  assert.equal(adBlockedLow.ok, false);
  assert.equal(adBlockedLow.code, 'CONVERSION_BELOW_THRESHOLD');

  const adAllowedHigh = promoteReelWithAds(state, { videoId: 'REEL-001' });
  assert.equal(adAllowedHigh.ok, true);
  assert.equal(adAllowedHigh.reel.promoted, true);
});
