import express from 'express';
import {
  getClientIp,
  isValidEmail,
  normalizeHandle,
  safeNumber,
  timingSafeEqualStr,
  verifyCashfreeSignature,
  verifyMetaSignature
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

/**
 * Processes Cashfree Payments webhook events:
 * - Returns 200 OK immediately on Dashboard Test pings (`WEBHOOK_TEST` / `test_object`).
 * - Handles `PAYMENT_SUCCESS_WEBHOOK` and `PAYMENT_LINK_EVENT` (when `link_status === 'PAID'`).
 * - Extracts client metadata from `data.order.order_tags` / `data.link_notes` / `data.customer_details`.
 */
export function processCashfreeWebhook(state, payload = {}, meta = {}) {
  const eventType = String(payload.type || payload.event || '').trim().toUpperCase();
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};

  // Cashfree Dashboard endpoint verification ping
  if (
    eventType === 'WEBHOOK_TEST' ||
    Boolean(payload?.test_object) ||
    Boolean(data?.test_object)
  ) {
    return {
      ok: true,
      testPing: true,
      ignored: true,
      event: eventType || 'WEBHOOK_TEST',
      message: 'Cashfree webhook test ping acknowledged.'
    };
  }

  const linkStatus = String(data.link_status || payload.link_status || '').trim().toUpperCase();
  const paymentStatus = String(data.payment?.payment_status || payload.payment_status || '').trim().toUpperCase();

  const isPaymentSuccess =
    eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
    (eventType === 'PAYMENT_LINK_EVENT' && linkStatus === 'PAID') ||
    (!eventType && (linkStatus === 'PAID' || paymentStatus === 'SUCCESS' || Boolean(payload.handle)));

  if (!isPaymentSuccess) {
    return {
      ok: true,
      ignored: true,
      event: eventType || 'UNKNOWN',
      message: `Ignored non-settlement Cashfree event: ${eventType || 'UNKNOWN'}${linkStatus ? ` (${linkStatus})` : ''}`
    };
  }

  const orderTags = data.order?.order_tags && typeof data.order.order_tags === 'object' ? data.order.order_tags : {};
  const linkNotes = data.link_notes && typeof data.link_notes === 'object' ? data.link_notes : {};
  const customer = data.customer_details && typeof data.customer_details === 'object'
    ? data.customer_details
    : (data.order?.customer_details && typeof data.order.customer_details === 'object' ? data.order.customer_details : {});

  const notes = { ...orderTags, ...linkNotes, ...(payload.notes || {}) };
  const handle = String(
    notes.handle ||
    customer.customer_phone ||
    customer.customer_email ||
    payload.handle ||
    ''
  ).trim();
  const email = String(notes.email || customer.customer_email || payload.email || '').trim();
  const name = String(notes.clientName || customer.customer_name || payload.name || 'Paid Client').trim();
  const stage = String(notes.paymentStage || payload.paymentStage || 'advance').toLowerCase(); // 'advance' | 'final' | 'full'
  const planId = notes.planId || payload.planId;
  const paymentLinkId = String(
    data.link_id ||
    data.cf_link_id ||
    data.order?.order_id ||
    data.payment?.cf_payment_id ||
    payload.paymentLinkId ||
    `cf_${Date.now()}`
  );
  const market = String(notes.market || payload.market || 'IN').toUpperCase();

  if (!handle) {
    return { ok: false, status: 400, error: 'Missing client handle/phone/email in Cashfree webhook metadata.' };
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
    summary: `${eventType || 'PAYMENT_LINK_EVENT'}: ${result.client.name} (${result.client.handle}) marked ${finalPaid ? 'Final' : '50% Advance'} Paid.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return { ok: true, event: eventType || 'PAYMENT_LINK_EVENT', stage, client: result.client, deduplicated: result.deduplicated };
}

/**
 * Normalizes both official Meta Instagram Graph webhook envelopes and simplified test payloads.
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
 * Normalizes both official Meta WhatsApp Business Cloud API webhook envelopes and simplified test payloads.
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

export function createWebhookRouter({ store, env, cache = null, fetchFn = globalThis.fetch }) {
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

  // 2. Cashfree Payments Webhook (`/webhook/cashfree`)
  // Verifies `x-webhook-signature` + `x-webhook-timestamp` against exact `req.rawBody` using `CASHFREE_SECRET_KEY`.
  // Enforces 24h+ Redis-backed idempotency_key deduplication so Cashfree retries NEVER double-charge or duplicate CRM rows.
  // Returns 200 OK immediately on Cashfree Dashboard Test pings (`WEBHOOK_TEST` / `test_object`).
  // AUTOMATICALLY triggers Agent #7 Demo Preview + Final 50% Link on Advance Paid,
  // and AUTOMATICALLY unlocks 100% Full Handover Portal + Review Request on Final Paid!
  router.post('/cashfree', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const eventType = String(body.type || body.event || '').trim().toUpperCase();
    const isTestPing =
      eventType === 'WEBHOOK_TEST' ||
      Boolean(body.test_object) ||
      Boolean(body.data?.test_object);

    if (env.CASHFREE_SECRET_KEY) {
      const sig = req.get('x-webhook-signature') || '';
      const ts = req.get('x-webhook-timestamp') || '';
      const raw = typeof req.rawBody === 'string' ? req.rawBody : '';
      // Cashfree Dashboard Test pings may omit signature on bare probe OR sign with client secret;
      // enforce strict HMAC whenever NOT an unsigned test probe, and always verify when signature header is sent!
      if (!isTestPing || sig) {
        if (!raw || !sig || !ts || !verifyCashfreeSignature(raw, sig, ts, env.CASHFREE_SECRET_KEY)) {
          return res.status(401).json({ ok: false, error: 'Invalid Cashfree webhook signature.' });
        }
      }
    }

    if (isTestPing) {
      return res.status(200).json({
        ok: true,
        testPing: true,
        event: eventType || 'WEBHOOK_TEST',
        message: 'Cashfree webhook endpoint verified.'
      });
    }

    // 24h+ Idempotency Guard (header `idempotency-key` / `x-idempotency-key`, body `idempotency_key`, or natural payment ID)
    const dataObj = body.data && typeof body.data === 'object' ? body.data : {};
    const explicitIdemKey = String(
      req.get('idempotency-key') ||
      req.get('x-idempotency-key') ||
      body.idempotency_key ||
      body.idempotencyKey ||
      ''
    ).trim();
    const naturalIdemKey = String(
      dataObj.payment?.cf_payment_id ||
      (dataObj.link_id ? `${eventType}:${dataObj.link_id}:${dataObj.link_status || ''}` : '') ||
      (dataObj.order?.order_id ? `${eventType}:${dataObj.order.order_id}:${dataObj.payment?.payment_status || ''}` : '')
    ).trim();
    const idemKey = explicitIdemKey || naturalIdemKey;

    if (cache && idemKey) {
      const lock = await cache.checkOrLockIdempotency('cashfree_webhook', idemKey, 86400);
      if (lock.duplicate) {
        const replayBase = lock.cachedResponse && typeof lock.cachedResponse === 'object' ? lock.cachedResponse : {};
        return res.status(200).json({
          ...replayBase,
          ok: true,
          idempotentReplay: true,
          deduplicated: true,
          idempotencyKey: idemKey
        });
      }
    }

    const state = store.getState();
    const result = processCashfreeWebhook(state, body, { ip: getClientIp(req) });
    if (!result.ok || result.ignored) {
      store.update(() => {});
      const errOut = { ...result };
      if (cache && idemKey && result.ok) {
        await cache.completeIdempotency('cashfree_webhook', idemKey, errOut, 86400);
      }
      return res.status(result.ok ? 200 : result.status || 400).json(errOut);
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
    const finalResponse = {
      ...result,
      portalUrl: automation?.portalUrl || '',
      finalPaymentUrl: automation?.finalPaymentLink?.shortUrl || result.client?.finalPaymentUrl || '',
      automationStage: result.client?.fulfillmentStage || '',
      ...(idemKey ? { idempotencyKey: idemKey } : {})
    };
    if (cache && idemKey) {
      await cache.completeIdempotency('cashfree_webhook', idemKey, finalResponse, 86400);
    }
    return res.status(200).json(finalResponse);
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

