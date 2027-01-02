import Crypto from 'node:crypto';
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
import { buildOutreachPitch, findPlanOrFocus, formatMoney, generateCoachReply } from '../services/aiCoach.js';
import { recordDealWon } from '../services/crmService.js';
import {
  initiateAdvancePayment,
  processInboundEmailReply,
  sendOfficialInstagramReply,
  sendOfficialWhatsAppReply,
  triggerAdvancePaidDemoFlow,
  triggerFinalPaidHandoverFlow
} from '../services/dealPipeline.js';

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

  // If lead gave an email in LIVE mode, also queue for automated email outreach if not already queued
  if (email && !meta.isDemo) {
    if (!Array.isArray(state.emailOutboxQueue)) state.emailOutboxQueue = [];
    const cleanEmail = email.toLowerCase();
    if (!state.emailOutboxQueue.some((x) => String(x.email || '').toLowerCase() === cleanEmail)) {
      state.emailOutboxQueue.unshift({
        id: `outbox-web-${Date.now()}`,
        name,
        email: cleanEmail,
        niche,
        market,
        status: 'Pending',
        followUpStage: 0,
        replied: false,
        optedOut: false,
        closedWon: false,
        sentAt: null,
        sentFrom: '',
        transport: '',
        lastError: '',
        isDemo: false,
        createdAt: nowIso
      });
    }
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
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return { ok: true, deduplicated, lead, brochureReply };
}

export function processRazorpayWebhook(state, payload = {}, meta = {}) {
  const event = String(payload.event || 'payment_link.paid');
  const plEntity = payload?.payload?.payment_link?.entity || payload?.payment_link || payload || {};
  const notes = plEntity.notes || payload.notes || {};
  const handle = String(notes.handle || plEntity.customer?.contact || plEntity.customer?.email || payload.handle || '').trim();
  const email = String(notes.email || plEntity.customer?.email || payload.email || '').trim();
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
    email,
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
    isDemo: Boolean(meta.isDemo),
    summary: `${event}: ${result.client.name} (${result.client.handle}) marked ${finalPaid ? 'Final' : '50% Advance'} Paid.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return { ok: true, event, stage, client: result.client, deduplicated: result.deduplicated };
}

function verifyCashfreeSignature(rawBody, signature, timestamp, secretKey) {
  if (!signature || !timestamp || !secretKey) return false;
  const expected = Crypto
    .createHmac('sha256', secretKey)
    .update(`${timestamp}${rawBody}`)
    .digest('base64');
  return timingSafeEqualStr(expected, signature);
}

export function processCashfreeWebhook(state, payload = {}, meta = {}) {
  const event = String(payload.type || payload.event || '').toUpperCase();
  const data = payload.data || payload;

  // Cashfree Dashboard "Test" button ping -> return 200 OK immediately
  if (!event || event.includes('TEST') || data?.test_object) {
    return { ok: true, ignored: true, event: event || 'WEBHOOK_TEST', message: 'Cashfree webhook endpoint verified.' };
  }

  const paymentStatus = String(data?.payment?.payment_status || data?.link_status || '').toUpperCase();
  const isPaidEvent =
    event === 'PAYMENT_SUCCESS_WEBHOOK' ||
    (event === 'PAYMENT_LINK_EVENT' && paymentStatus === 'PAID');

  if (!isPaidEvent) {
    return { ok: true, ignored: true, event, message: `Ignored non-settlement Cashfree event: ${event}` };
  }

  const order = data.order || {};
  const customer = data.customer_details || data.customer || {};
  const tags = order.order_tags || data.link_notes || payload.notes || {};

  const handle = String(tags.handle || customer.customer_phone || customer.customer_email || payload.handle || '').trim();
  const email = String(tags.email || customer.customer_email || payload.email || '').trim();
  const name = String(tags.clientName || customer.customer_name || payload.name || 'Paid Client').trim();
  const stage = String(tags.paymentStage || payload.paymentStage || 'advance').toLowerCase(); // 'advance' | 'final' | 'full'
  const planId = tags.planId || payload.planId;
  const paymentLinkId = String(order.order_id || data.link_id || data?.payment?.cf_payment_id || `cf_${Date.now()}`);
  const market = String(tags.market || payload.market || 'IN').toUpperCase();

  if (!handle) {
    return { ok: false, status: 400, error: 'Missing client handle/phone/email in Cashfree webhook payload.' };
  }

  const advancePaid = stage === 'advance' || stage === 'full';
  const finalPaid = stage === 'final' || stage === 'full';

  const result = recordDealWon(state, {
    name,
    handle,
    email,
    market,
    planId,
    advancePaid,
    finalPaid,
    paymentLinkId
  });

  if (!result.ok) return result;

  const nowIso = new Date().toISOString();
  state.webhookEvents.unshift({
    id: `wh-cf-${Date.now()}`,
    at: nowIso,
    channel: 'Cashfree Payment Sync',
    status: 'PAID_SYNCED',
    ip: meta.ip || 'internal',
    isDemo: Boolean(meta.isDemo),
    summary: `${event}: ${result.client.name} (${result.client.handle}) marked ${finalPaid ? 'Final' : '50% Advance'} Paid.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return { ok: true, event, stage, client: result.client, deduplicated: result.deduplicated };
}

/**
- Normalizes both official Meta Instagram Graph webhook envelopes and simplified test payloads.
 */
function normalizeInstagramPayload(payload = {}) {
  const changeVal = payload?.entry?.[0]?.changes?.[0]?.value;
  if (changeVal) {
    return {
      commentText: String(changeVal.text || '').trim(),
      username: changeVal.from?.username ? `@${changeVal.from.username}` : '@ig_prospect',
      commentId: String(changeVal.id || ''),
      recipientId: String(changeVal.from?.id || ''),
      hoursSinceInteraction: 0
    };
  }
  return {
    commentText: String(payload.commentText || payload.text || '').trim(),
    username: String(payload.username || payload.handle || '@ig_prospect').trim(),
    commentId: String(payload.commentId || ''),
    recipientId: String(payload.recipientId || ''),
    hoursSinceInteraction: safeNumber(payload.hoursSinceInteraction, 0, { min: 0, max: 168 })
  };
}

export function processInstagramCommentWebhook(state, payload = {}, meta = {}) {
  const norm = normalizeInstagramPayload(payload);
  const { commentText, username, commentId, recipientId, hoursSinceInteraction } = norm;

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
    isDemo: Boolean(meta.isDemo),
    summary: `${username} commented "${matchedKeyword}" (within 24h window) -> instant DM queued.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return { ok: true, triggered: true, keyword: matchedKeyword, username, commentId, recipientId, replyText };
}

/**
- Normalizes both official Meta WhatsApp Business Cloud API webhook envelopes and simplified test payloads.
 */
function normalizeWhatsAppPayload(payload = {}) {
  const value = payload?.entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  if (msg) {
    const contact = value?.contacts?.[0];
    return {
      phone: String(msg.from || '').trim(),
      contactName: String(contact?.profile?.name || 'WhatsApp Client').trim(),
      messageText: String(msg.text?.body || '').trim(),
      optIn: true, // Customer initiated inbound message -> explicit opt-in & open 24h window!
      within24hWindow: true,
      messageType: 'service_reply',
      isCloudApiEnvelope: true
    };
  }
  return {
    phone: String(payload.phone || payload.from || '').trim(),
    contactName: String(payload.name || '').trim(),
    messageText: String(payload.text || payload.message || '').trim(),
    optIn: Boolean(payload.optIn),
    within24hWindow: payload.within24hWindow !== false,
    messageType: String(payload.messageType || 'service_reply').toLowerCase(),
    isCloudApiEnvelope: false
  };
}

export function processWhatsAppWebhook(state, payload = {}, meta = {}) {
  const norm = normalizeWhatsAppPayload(payload);
  const { phone, optIn, within24hWindow, messageType, messageText, contactName } = norm;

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
    isDemo: Boolean(meta.isDemo),
    summary: `Compliant ${messageType} processed for opt-in contact ${phone}.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return {
    ok: true,
    phone,
    contactName,
    messageText,
    messageType,
    replyText: `Thank you for messaging ${state.settings.agencyName}! Your opt-in request is active inside the 24h service window.`
  };
}

export function createWebhookRouter({ store, env, fetchFn = globalThis.fetch }) {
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
  // AUTOMATICALLY triggers Agent #7 Work Generation + Demo Preview + Final 50% Link on Advance Paid,
  // and AUTOMATICALLY unlocks 100% Full Handover Portal + Review Request on Final Paid!
  router.post('/razorpay', async (req, res) => {
    if (env.RAZORPAY_WEBHOOK_SECRET) {
      const sig = req.get('x-razorpay-signature') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyRazorpaySignature(raw, sig, env.RAZORPAY_WEBHOOK_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Razorpay webhook signature.' });
      }
    }
    const state = store.getState();
    const result = processRazorpayWebhook(state, req.body, { ip: getClientIp(req) });
    if (!result.ok || result.ignored) {
      store.update(() => {});
      return res.status(result.ok ? 200 : result.status || 400).json(result);
    }

    let automation = null;
    try {
      if (result.stage === 'final' || result.stage === 'full') {
        automation = await triggerFinalPaidHandoverFlow({
          state,
          client: result.client,
          sendNotification: true,
          env,
          fetchFn
        });
      } else {
        automation = await triggerAdvancePaidDemoFlow({
          state,
          client: result.client,
          sendNotification: true,
          env,
          fetchFn
        });
      }
    } catch {
      // Never lose the paid sync even if outbound notification fails
    }

    store.update(() => {});
    return res.status(200).json({
      ...result,
      portalUrl: automation?.portalUrl || '',
      finalPaymentUrl: automation?.finalPaymentLink?.shortUrl || result.client?.finalPaymentUrl || '',
      automationStage: result.client?.fulfillmentStage || ''
    });
  });

  // 2B. Cashfree Payment Gateway & Payment Links Webhook
  router.post('/cashfree', async (req, res) => {
    const cfSecret = env.CASHFREE_SECRET_KEY || process.env.CASHFREE_SECRET_KEY || '';
    if (cfSecret) {
      const sig = req.get('x-webhook-signature') || '';
      const ts = req.get('x-webhook-timestamp') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyCashfreeSignature(raw, sig, ts, cfSecret)) {
        return res.status(401).json({ ok: false, error: 'Invalid Cashfree webhook signature.' });
      }
    }

    const state = store.getState();
    const result = processCashfreeWebhook(state, req.body, { ip: getClientIp(req) });
    if (!result.ok || result.ignored) {
      store.update(() => {});
      return res.status(result.ok ? 200 : result.status || 400).json(result);
    }

    let automation = null;
    try {
      if (result.stage === 'final' || result.stage === 'full') {
        automation = await triggerFinalPaidHandoverFlow({
          state,
          client: result.client,
          sendNotification: true,
          env,
          fetchFn
        });
      } else {
        automation = await triggerAdvancePaidDemoFlow({
          state,
          client: result.client,
          sendNotification: true,
          env,
          fetchFn
        });
      }
    } catch {
      // Never lose the paid sync even if outbound notification fails
    }

    store.update(() => {});
    return res.status(200).json({
      ...result,
      portalUrl: automation?.portalUrl || '',
      finalPaymentUrl: automation?.finalPaymentLink?.shortUrl || result.client?.finalPaymentUrl || '',
      automationStage: result.client?.fulfillmentStage || ''
    });
  });

  // 3. Inbound Email Reply Webhook (Gmail Reply Watcher / Brevo Inbound -> AI Closer + Auto 50% Advance Link)
  router.post('/email-reply', async (req, res) => {
    if (env.WEBHOOK_SECRET) {
      const provided = req.get('x-webhook-secret') || req.query.secret || '';
      if (!timingSafeEqualStr(provided, env.WEBHOOK_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid or missing X-Webhook-Secret header.' });
      }
    }
    const state = store.getState();
    const result = await processInboundEmailReply({
      state,
      payload: req.body || {},
      meta: { ip: getClientIp(req) },
      env,
      fetchFn
    });
    store.update(() => {});
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  // 4. Meta Instagram Graph API Webhook (Verification + Official Comment-to-DM Auto-Reply)
  router.get('/meta/instagram', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && env.META_VERIFY_TOKEN && timingSafeEqualStr(token, env.META_VERIFY_TOKEN)) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).json({ ok: false, error: 'Meta webhook verification failed.' });
  });

  router.post('/meta/instagram', async (req, res) => {
    if (env.META_APP_SECRET) {
      const sig = req.get('x-hub-signature-256') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyMetaSignature(raw, sig, env.META_APP_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Meta X-Hub-Signature-256.' });
      }
    }
    const state = store.getState();
    const result = processInstagramCommentWebhook(state, req.body, { ip: getClientIp(req) });
    if (result.ok && result.triggered && env.META_IG_ACCESS_TOKEN && (result.commentId || result.recipientId)) {
      result.outboundDelivery = await sendOfficialInstagramReply({
        commentId: result.commentId,
        recipientId: result.recipientId,
        text: result.replyText,
        env,
        fetchFn
      });
    }
    store.update(() => {});
    return res.status(result.ok ? 200 : result.status || 400).json(result);
  });

  // 5. Meta WhatsApp Business Cloud API Webhook (Verification + Opt-In 24h Window AI Closer + Auto Advance Link)
  router.get('/meta/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && env.META_VERIFY_TOKEN && timingSafeEqualStr(token, env.META_VERIFY_TOKEN)) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).json({ ok: false, error: 'WhatsApp webhook verification failed.' });
  });

  router.post('/meta/whatsapp', async (req, res) => {
    if (env.META_APP_SECRET) {
      const sig = req.get('x-hub-signature-256') || '';
      const raw = req.rawBody || JSON.stringify(req.body || {});
      if (!verifyMetaSignature(raw, sig, env.META_APP_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Invalid Meta X-Hub-Signature-256.' });
      }
    }
    const state = store.getState();
    const result = processWhatsAppWebhook(state, req.body, { ip: getClientIp(req) });
    if (!result.ok) {
      store.update(() => {});
      return res.status(result.status || 400).json(result);
    }

    // If customer sent a real message inside 24h window -> run AI Closer + auto 50% Advance link on close intent
    if (result.messageText) {
      const coach = await generateCoachReply({
        lead: {
          name: result.contactName || result.phone,
          handle: result.phone,
          currency: state.settings.activeCurrency || 'INR',
          language: state.settings.defaultLanguage || 'hinglish'
        },
        clientReply: result.messageText,
        plans: state.plans,
        settings: state.settings,
        directive: state.strategyDirective,
        apiKey: env.GEMINI_API_KEY || '',
        model: env.GEMINI_MODEL,
        timeoutMs: env.GEMINI_TIMEOUT_MS,
        fetchFn
      });
      result.replyText = coach.reply;
      result.coachIntent = coach.intent;
      if (coach.intent === 'ready_to_close') {
        const adv = await initiateAdvancePayment({
          state,
          name: result.contactName || result.phone,
          handle: result.phone,
          market: state.settings.activeCurrency === 'USD' ? 'US' : 'IN',
          sendEmail: false,
          env,
          fetchFn
        });
        if (adv.ok) {
          result.replyText = `${coach.reply}\n\n50% Advance Link (${adv.paymentLink.formattedAmount}): ${adv.paymentLink.shortUrl}\nProject Brief & Demo Portal: ${adv.portalUrl}`;
          result.advanceLink = adv.paymentLink.shortUrl;
          result.portalUrl = adv.portalUrl;
        }
      }
    }

    if (env.META_WA_ACCESS_TOKEN && env.META_WA_PHONE_NUMBER_ID) {
      result.outboundDelivery = await sendOfficialWhatsAppReply({
        toPhone: result.phone,
        text: result.replyText,
        env,
        fetchFn
      });
    }

    store.update(() => {});
    return res.status(200).json(result);
  });

  return router;
}
