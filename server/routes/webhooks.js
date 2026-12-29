import express from 'express';
import {
  getClientIp,
  isValidEmail,
  normalizeHandle,
  safeNumber,
  timingSafeEqualStr,
  verifyMetaSignature,
  verifyRazorpaySignature
} from '../lib/security.js';
import { buildOutreachPitch, findPlanOrFocus, formatMoney } from '../services/aiCoach.js';
import { recordDealWon } from '../services/crmService.js';

export const ALLOWED_IG_KEYWORDS = ['SAMPLE', 'PRICE', 'HOOKS', 'SCRIPTS'];

export function processNewLeadWebhook(state, payload = {}, meta = {}) {
  const name = String(payload.name || payload.fullName || '').trim();
  const rawHandle = String(payload.handle || payload.instagram || payload.phone || payload.whatsapp || payload.email || '').trim();
  const email = String(payload.email || '').trim();
  const niche = String(payload.niche || payload.businessType || 'D2C Brand').trim();
  const market = ['IN', 'US', 'UK', 'UAE', 'EU'].includes(String(payload.market || '').toUpperCase())
    ? String(payload.market).toUpperCase()
    : 'IN';

  if (!name || !rawHandle) {
    return { ok: false, status: 400, error: 'Lead name and at least one handle, phone, or email are required.' };
  }
  if (email && !isValidEmail(email)) {
    return { ok: false, status: 400, error: 'Invalid email address format.' };
  }

  const currency = market === 'IN' ? 'INR' : 'USD';
  const plan = findPlanOrFocus(state.plans, payload.planId, currency);
  const norm = normalizeHandle(rawHandle);
  const existing = state.leads.find((l) => normalizeHandle(l.handle) === norm);

  const nowIso = new Date().toISOString();
  let lead = existing;
  let deduplicated = Boolean(existing);

  if (!existing) {
    lead = {
      id: `lead-web-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name,
      niche,
      channel: 'Website / Form Lead Capture',
      handle: rawHandle,
      email,
      market,
      currency,
      language: market === 'IN' ? 'hinglish' : market === 'UK' ? 'english_uk' : 'english_us',
      britishEnglish: market === 'UK',
      planId: plan.id,
      status: 'Pending',
      stage: 1,
      lastClientReply: String(payload.message || '').trim(),
      lastAiReply: '',
      isDemo: Boolean(meta.isDemo),
      isSample: Boolean(meta.isDemo),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.leads.unshift(lead);
  } else {
    existing.updatedAt = nowIso;
    if (payload.message) existing.lastClientReply = String(payload.message).trim();
  }

  const brochureReply = buildOutreachPitch({ lead, plan, directive: state.strategyDirective, variantIndex: 0 });

  state.webhookEvents.unshift({
    id: `wh-${Date.now()}`,
    at: nowIso,
    channel: 'Website / Form Lead Capture',
    status: deduplicated ? 'DEDUPLICATED' : 'CAPTURED',
    ip: meta.ip || 'internal',
    isDemo: Boolean(meta.isDemo),
    summary: `${name} (${rawHandle}) -> ${plan.name} (${formatMoney(plan.price, plan.currency)})`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 50);

  return { ok: true, deduplicated, lead, brochureReply };
}

export function processRazorpayWebhook(state, payload = {}, meta = {}) {
  const event = String(payload.event || 'payment_link.paid');
  const plEntity = payload?.payload?.payment_link?.entity || payload?.payment_link || payload || {};
  const notes = plEntity.notes || payload.notes || {};
  const handle = String(notes.handle || plEntity.customer?.contact || plEntity.customer?.email || payload.handle || '').trim();
  const name = String(notes.clientName || plEntity.customer?.name || payload.name || 'Paid Client').trim();
  const stage = String(notes.paymentStage || payload.paymentStage || 'advance').toLowerCase(); // 'advance' | 'final' | 'full'
  const planId = notes.planId || payload.planId;
  const paymentLinkId = String(plEntity.id || payload.paymentLinkId || `plink_${Date.now()}`);
  const market = String(notes.market || payload.market || 'IN').toUpperCase();

  if (event !== 'payment_link.paid' && event !== 'payment.captured') {
    return { ok: true, ignored: true, event, message: `Ignored non-settlement Razorpay event: ${event}` };
  }

  if (!handle) {
    return { ok: false, status: 400, error: 'Missing client handle/contact/email in Razorpay payment notes.' };
  }

  const advancePaid = stage === 'advance' || stage === 'full';
  const finalPaid = stage === 'final' || stage === 'full';

  const result = recordDealWon(state, {
    name,
    handle,
    market,
    planId,
    advancePaid,
    finalPaid,
    paymentLinkId
  });

  if (!result.ok) return result;

  const nowIso = new Date().toISOString();
  state.webhookEvents.unshift({
    id: `wh-rzp-${Date.now()}`,
    at: nowIso,
    channel: 'Razorpay Payment Sync',
    status: 'PAID_SYNCED',
    ip: meta.ip || 'internal',
    summary: `${event}: ${result.client.name} (${result.client.handle}) marked ${finalPaid ? 'Final' : '50% Advance'} Paid.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 50);

  return { ok: true, event, client: result.client, deduplicated: result.deduplicated };
}

export function processInstagramCommentWebhook(state, payload = {}, meta = {}) {
  const commentText = String(payload.commentText || payload.text || '').trim();
  const username = String(payload.username || payload.handle || '@ig_prospect').trim();
  const hoursSinceInteraction = safeNumber(payload.hoursSinceInteraction, 0, { min: 0, max: 168 });

  if (hoursSinceInteraction > 24) {
    return {
      ok: false,
      status: 422,
      code: 'META_24H_WINDOW_EXPIRED',
      error: 'Blocked by Meta policy: Cannot send automated Instagram DM outside the 24-hour interaction window.'
    };
  }

  const matchedKeyword = ALLOWED_IG_KEYWORDS.find((kw) =>
    new RegExp(`\\b${kw}\\b`, 'i').test(commentText)
  );

  if (!matchedKeyword) {
    return {
      ok: true,
      triggered: false,
      reason: `Comment did not contain a trigger keyword (${ALLOWED_IG_KEYWORDS.join(', ')}). No automated DM sent.`
    };
  }

  const currency = state.settings.activeCurrency || 'INR';
  const focusPlan = findPlanOrFocus(state.plans, null, currency);
  const replyText =
    `Hi ${username}! Thanks for commenting ${matchedKeyword}. Here is our ${focusPlan.name} (${formatMoney(focusPlan.price, focusPlan.currency)}): ` +
    `${focusPlan.deliverables} (+10% extra copy) + ${focusPlan.bonus}, 48h delivery. Reply YES for 1 FREE niche sample!`;

  const nowIso = new Date().toISOString();
  state.webhookEvents.unshift({
    id: `wh-ig-${Date.now()}`,
    at: nowIso,
    channel: 'Instagram Comment-to-DM (Official API)',
    status: `TRIGGERED:${matchedKeyword}`,
    ip: meta.ip || 'internal',
    summary: `${username} commented "${matchedKeyword}" (within 24h window) -> instant DM queued.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 50);

  return { ok: true, triggered: true, keyword: matchedKeyword, username, replyText };
}

export function processWhatsAppWebhook(state, payload = {}, meta = {}) {
  const phone = String(payload.phone || payload.from || '').trim();
  const optIn = Boolean(payload.optIn);
  const within24hWindow = payload.within24hWindow !== false;
  const messageType = String(payload.messageType || 'service_reply').toLowerCase();

  if (!phone) {
    return { ok: false, status: 400, error: 'Phone number is required.' };
  }

  if (!optIn) {
    return {
      ok: false,
      status: 403,
      code: 'NON_OPT_IN_ROUTED_TO_MANUAL',
      error: 'Policy guard: Non-opt-in cold WhatsApp API sends are strictly forbidden. Use the Manual Outreach Copy-Paste Window instead.'
    };
  }

  if (!within24hWindow && messageType !== 'approved_utility_template') {
    return {
      ok: false,
      status: 422,
      code: 'WHATSAPP_24H_WINDOW_CLOSED',
      error: 'Meta WhatsApp policy: Outside the 24-hour customer service window, only pre-approved opt-in utility templates are permitted.'
    };
  }

  const nowIso = new Date().toISOString();
  state.webhookEvents.unshift({
    id: `wh-wa-${Date.now()}`,
    at: nowIso,
    channel: 'WhatsApp Business Cloud API',
    status: 'OPT_IN_VERIFIED',
    ip: meta.ip || 'internal',
    summary: `Compliant ${messageType} processed for opt-in contact ${phone}.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 50);

  return {
    ok: true,
    phone,
    messageType,
    replyText: `Thank you for messaging ${state.settings.agencyName}! Your opt-in request is active inside the 24h service window.`
  };
}

export function createWebhookRouter({ store, env }) {
  const router = express.Router();

  // 1. Website / Form Lead Capture Webhook
  router.post('/new-lead', (req, res) => {
    if (env.WEBHOOK_SECRET) {
      const provided = req.get('x-webhook-secret') || req.query.secret || '';
      if (!timingSafeEqualStr(provided, env.WEBHOOK_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid or missing X-Webhook-Secret header.' });
      }
    }
    const result = store.update((state) => processNewLeadWebhook(state, req.body, { ip: getClientIp(req) }));
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  // 2. Razorpay Payment Links & Settlement Webhook
  router.post('/razorpay', (req, res) => {
    if (env.RAZORPAY_WEBHOOK_SECRET) {
      const sig = req.get('x-razorpay-signature') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyRazorpaySignature(raw, sig, env.RAZORPAY_WEBHOOK_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Razorpay webhook signature.' });
      }
    }
    const result = store.update((state) => processRazorpayWebhook(state, req.body, { ip: getClientIp(req) }));
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  // 3. Meta Instagram Graph API Webhook (Verification + Comment-to-DM)
  router.get('/meta/instagram', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && env.META_VERIFY_TOKEN && timingSafeEqualStr(token, env.META_VERIFY_TOKEN)) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).json({ ok: false, error: 'Meta webhook verification failed.' });
  });

  router.post('/meta/instagram', (req, res) => {
    if (env.META_APP_SECRET) {
      const sig = req.get('x-hub-signature-256') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyMetaSignature(raw, sig, env.META_APP_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Meta X-Hub-Signature-256.' });
      }
    }
    const result = store.update((state) => processInstagramCommentWebhook(state, req.body, { ip: getClientIp(req) }));
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  // 4. Meta WhatsApp Business Cloud API Webhook (Verification + Opt-In 24h Window)
  router.get('/meta/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && env.META_VERIFY_TOKEN && timingSafeEqualStr(token, env.META_VERIFY_TOKEN)) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).json({ ok: false, error: 'WhatsApp webhook verification failed.' });
  });

  router.post('/meta/whatsapp', (req, res) => {
    if (env.META_APP_SECRET) {
      const sig = req.get('x-hub-signature-256') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyMetaSignature(raw, sig, env.META_APP_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Meta X-Hub-Signature-256.' });
      }
    }
    const result = store.update((state) => processWhatsAppWebhook(state, req.body, { ip: getClientIp(req) }));
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  return router;
}
