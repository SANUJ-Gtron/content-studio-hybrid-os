import crypto from 'node:crypto';
import { isAutomatedSender, isValidEmail, normalizeHandle, safeNumber } from '../lib/security.js';
import { findPlanOrFocus, formatMoney, generateCoachReply } from './aiCoach.js';
import { recordDealWon } from './crmService.js';
import { deliverEmailWithRelayFailover, normalizeInboxStatuses } from './emailRotation.js';
import { runServiceFulfillmentAgent } from './fulfillmentAgent.js';
import { fetchWithTimeout } from '../lib/circuitBreaker.js';
import { createCashfreePaymentLink } from './cashfreeService.js';
import { extractSampleContentFromPack, markOutreachLogReplied, recordOutreachLog } from './outreachInspector.js';

/**
 * Guarantees every CRM client has a secure random portal token and lifecycle tracking fields
 * for Demo Preview -> 50% Final Payment -> 100% Unlocked Handover.
 */
export function ensureClientPortalFields(client) {
  if (!client) return client;
  if (!client.portalToken) {
    client.portalToken = crypto.randomBytes(12).toString('hex');
  }
  if (!client.fulfillmentStage) {
    if (client.finalPaid && client.progress >= 100) client.fulfillmentStage = 'delivered_full';
    else if (client.advancePaid && client.deliveryPackage) client.fulfillmentStage = 'demo_sent';
    else if (client.advancePaid) client.fulfillmentStage = 'advance_paid';
    else client.fulfillmentStage = 'awaiting_advance';
  }
  if (typeof client.clientEmail !== 'string') {
    client.clientEmail = isValidEmail(String(client.handle || '').trim())
      ? String(client.handle).trim().toLowerCase()
      : '';
  }
  if (typeof client.advancePaymentUrl !== 'string') client.advancePaymentUrl = '';
  if (typeof client.finalPaymentUrl !== 'string') client.finalPaymentUrl = '';
  if (typeof client.briefSubmitted !== 'boolean') {
    client.briefSubmitted = Boolean(client.deliveryPackage && client.advancePaid);
  }
  if (!Array.isArray(client.attachments)) client.attachments = [];
  if (typeof client.referenceLinks !== 'string') client.referenceLinks = '';
  return client;
}

export function buildClientPortalUrl(client, env = {}) {
  ensureClientPortalFields(client);
  const base = String(env?.APP_BASE_URL || 'https://contentcraft-content-studio.onrender.com').replace(/\/+$/, '');
  return `${base}/portal/${client.portalToken}`;
}

function resolveClientRecipientEmail(client, state) {
  const direct = String(client?.clientEmail || client?.email || '').trim().toLowerCase();
  if (isValidEmail(direct)) return direct;
  const handle = String(client?.handle || '').trim().toLowerCase();
  if (isValidEmail(handle)) return handle;
  // Look up linked lead with same normalized handle
  const norm = normalizeHandle(client?.handle || '');
  const matchedLead = (state?.leads || []).find((l) => normalizeHandle(l.handle) === norm && isValidEmail(l.email));
  if (matchedLead) return matchedLead.email.trim().toLowerCase();
  return '';
}

function pickSendingInbox(state) {
  normalizeInboxStatuses(state.inboxes || []);
  return (state.inboxes || []).find((i) => i.status === 'SENDING NOW') || state.inboxes?.[0] || null;
}

/**
 * Official Meta WhatsApp Cloud API outbound sender (strictly inside 24h opt-in service window).
 */
export async function sendOfficialWhatsAppReply({ toPhone, text, env = {}, fetchFn = globalThis.fetch }) {
  const token = String(env?.META_WA_ACCESS_TOKEN || '').trim();
  const phoneId = String(env?.META_WA_PHONE_NUMBER_ID || '').trim();
  const cleanTo = String(toPhone || '').replace(/[^\d]/g, '');
  if (!token || !phoneId || !cleanTo || typeof fetchFn !== 'function') {
    return { ok: false, skipped: true, reason: 'META_WA_NOT_CONFIGURED' };
  }
  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanTo,
          type: 'text',
          text: { body: String(text || '').slice(0, 1024) }
        })
      },
      { timeoutMs: 10000, vendor: 'meta_graph' }
    );
    const json = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, messageId: json?.messages?.[0]?.id || '', error: res.ok ? '' : (json?.error?.message || `HTTP ${res.status}`) };
  } catch (err) {
    return { ok: false, error: err?.message || 'WhatsApp Cloud API request failed' };
  }
}

/**
 * Official Meta Instagram Graph API outbound Comment-to-DM / Private Reply sender (24h window only).
 */
export async function sendOfficialInstagramReply({ commentId = '', recipientId = '', text, env = {}, fetchFn = globalThis.fetch }) {
  const token = String(env?.META_IG_ACCESS_TOKEN || '').trim();
  if (!token || (!commentId && !recipientId) || typeof fetchFn !== 'function') {
    return { ok: false, skipped: true, reason: 'META_IG_NOT_CONFIGURED' };
  }
  try {
    const body = commentId
      ? { recipient: { comment_id: String(commentId) }, message: { text: String(text || '').slice(0, 950) } }
      : { recipient: { id: String(recipientId) }, message: { text: String(text || '').slice(0, 950) } };
    const res = await fetchWithTimeout(
      fetchFn,
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      },
      { timeoutMs: 10000, vendor: 'meta_graph' }
    );
    const json = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, messageId: json?.message_id || '', error: res.ok ? '' : (json?.error?.message || `HTTP ${res.status}`) };
  } catch (err) {
    return { ok: false, error: err?.message || 'Instagram Graph API request failed' };
  }
}

/**
 * STEP A OF DEAL LIFECYCLE:
 * Creates a CRM deal (idempotent) + real 50% Advance Cashfree Payment Link (or fallback),
 * and optionally dispatches the Advance Payment + Brief Portal email to the client.
 */
export async function initiateAdvancePayment({
  state,
  clientId = '',
  leadId = '',
  name = '',
  handle = '',
  clientEmail = '',
  market = 'IN',
  planId = '',
  sendEmail = true,
  env = {},
  fetchFn = globalThis.fetch
}) {
  let client = clientId ? (state.crmClients || []).find((c) => c.id === clientId) : null;
  if (!client) {
    const won = recordDealWon(state, { leadId, name, handle, market, planId });
    if (!won.ok) return won;
    client = won.client;
  }

  ensureClientPortalFields(client);
  if (clientEmail && isValidEmail(clientEmail)) {
    client.clientEmail = clientEmail.trim().toLowerCase();
  } else if (!client.clientEmail) {
    client.clientEmail = resolveClientRecipientEmail(client, state);
  }

  const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
  const portalUrl = buildClientPortalUrl(client, env);

  const linkRes = await createCashfreePaymentLink({
    client,
    plan,
    stage: 'advance',
    settings: state.settings,
    env,
    portalUrl,
    fetchFn
  });

  const nowIso = new Date().toISOString();
  client.advancePaymentUrl = linkRes.shortUrl;
  if (linkRes.paymentLinkId) client.paymentLinkId = linkRes.paymentLinkId;
  if (!client.advancePaid) client.fulfillmentStage = 'awaiting_advance';
  client.updatedAt = nowIso;

  let emailDelivery = { skipped: true };
  const toEmail = resolveClientRecipientEmail(client, state);
  const inbox = pickSendingInbox(state);
  const isLive = state.settings?.appMode === 'live';

  if (sendEmail && toEmail && inbox) {
    const agencyName = state.settings?.agencyName || 'Content Studio';
    const subject = `50% Advance Link & Project Brief — ${client.name} (${plan.name})`;
    const body = [
      `Hi ${client.name} team,`,
      '',
      `Excited to start your ${plan.name} (${formatMoney(plan.price, plan.currency)}: ${plan.deliverables} + ${plan.bonus}, 48h delivery)!`,
      '',
      `Step 1 — Pay 50% Advance (${linkRes.formattedAmount}):`,
      linkRes.shortUrl ? `Payment Link: ${linkRes.shortUrl}` : '',
      plan.currency === 'INR' && linkRes.upiId ? `Or India UPI ID: ${linkRes.upiId}` : '',
      '',
      `Step 2 — Share Your Brand / Product Description here:`,
      `${portalUrl}`,
      '',
      `Once your 50% advance is confirmed, our studio prepares your deliverables and sends your live Demo Preview first. You pay the final 50% only after checking your demo, and the full pack unlocks instantly!`,
      '',
      `— ${agencyName}`
    ].filter(Boolean).join('\n');

    emailDelivery = await deliverEmailWithRelayFailover({
      fromEmail: inbox.email,
      fromName: agencyName,
      toEmail,
      subject,
      body,
      preferredTransport: inbox.transport || '',
      env,
      simulate: !isLive,
      fetchFn
    });
    recordOutreachLog(state, {
      sentAt: nowIso,
      leadId: client.leadId || client.id,
      brandName: client.name,
      recipientEmail: toEmail,
      handle: client.handle,
      niche: client.niche || 'D2C Brand',
      market: client.market || 'IN',
      sentFromInbox: inbox.email,
      status: emailDelivery.ok ? 'SENT' : 'FAILED',
      followUpStage: 0,
      emailSubject: subject,
      emailBody: body,
      personalizationNotes: [
        `50% Advance link issued for ${plan.name} (${formatMoney(plan.price, plan.currency)})`,
        `Client Portal: ${portalUrl}`
      ],
      sampleType: 'Pain-Point Audit + Copy',
      sampleContent: extractSampleContentFromPack(null, body),
      transport: emailDelivery.transport,
      messageId: emailDelivery.messageId,
      errorDetail: emailDelivery.ok ? '' : (emailDelivery.error || ''),
      isDemo: Boolean(!isLive || client.isDemo)
    });
  }

  return {
    ok: true,
    client,
    portalUrl,
    paymentLink: linkRes,
    emailDelivery
  };
}

/**
 * STEP B OF DEAL LIFECYCLE (AUTOMATIC ON 50% ADVANCE PAID):
 * 1. Marks 50% Advance Paid.
 * 2. Runs Agent #7 Service Fulfillment automatically using the client's brief/niche to generate full deliverables.
 * 3. Creates the 50% Final Balance Cashfree Payment Link automatically.
 * 4. Opens the Branded Client Demo Preview Portal (`/portal/:token` — 25% unlocked preview, 75% locked until final payment).
 * 5. Emails (and/or WhatsApps) the client their Demo Preview + Final 50% Payment Link!
 */
export async function triggerAdvancePaidDemoFlow({
  state,
  client,
  forceRegenerate = false,
  sendNotification = true,
  env = {},
  fetchFn = globalThis.fetch
}) {
  if (!client) return { ok: false, status: 404, error: 'CRM client not found.' };
  ensureClientPortalFields(client);
  const nowIso = new Date().toISOString();

  client.advancePaid = true;
  if (!client.clientEmail) {
    client.clientEmail = resolveClientRecipientEmail(client, state);
  }

  const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
  const effectiveBrief = String(client.clientBrief || '').trim()
    || `${client.name} (${client.niche || 'D2C Brand'}, ${client.market || 'IN'}). Ordered ${plan.name}: ${plan.deliverables} + ${plan.bonus}. Focus on high-converting copy, clear USPs, and fast buyer action.`;

  if (!client.clientBrief) {
    client.clientBrief = effectiveBrief;
  }

  // 1. Automatically build deliverables via Agent #7 if not already generated
  if (!client.deliveryPackage || forceRegenerate) {
    const fulfilled = await runServiceFulfillmentAgent({
      client,
      clientName: client.name,
      niche: client.niche || 'D2C Brand',
      clientBrief: effectiveBrief,
      planId: plan.id,
      plans: state.plans,
      currency: client.currency,
      directive: state.strategyDirective,
      language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish',
      britishEnglish: client.market === 'UK',
      apiKey: env?.GEMINI_API_KEY || '',
      model: env?.GEMINI_MODEL || 'gemini-2.5-flash',
      timeoutMs: Math.max(safeNumber(env?.GEMINI_TIMEOUT_MS, 12000), 12000),
      fetchFn
    });
    if (fulfilled.ok && fulfilled.package) {
      client.deliveryPackage = fulfilled.package;
      const agent = (state.executionAgents || []).find((a) => a.id === 'exec-fulfillment');
      if (agent) {
        agent.runsToday = safeNumber(agent.runsToday, 0) + 1;
        agent.syncedDirectiveId = state.strategyDirective?.id || agent.syncedDirectiveId;
        agent.lastRunAt = nowIso;
        agent.outputSummary = `[${state.strategyDirective?.id}] Auto-built Demo & Full Pack for ${client.name} (${fulfilled.package.counts.descriptions} desc, ${fulfilled.package.counts.captionsAndHooks} hooks, ${fulfilled.package.counts.salesScripts} scripts).`;
      }
    }
  }

  // 2. Automatically generate 50% Final Balance Cashfree Payment Link
  const portalUrl = buildClientPortalUrl(client, env);
  const finalLink = await createCashfreePaymentLink({
    client,
    plan,
    stage: 'final',
    settings: state.settings,
    env,
    portalUrl,
    fetchFn
  });

  client.finalPaymentUrl = finalLink.shortUrl;
  client.progress = Math.max(safeNumber(client.progress, 0), 85);
  client.fulfillmentStage = client.finalPaid ? 'delivered_full' : 'demo_sent';
  client.demoSentAt = nowIso;
  client.updatedAt = nowIso;

  // 3. Automatically notify client with Demo Preview URL + Final 50% Balance Link
  let emailDelivery = { skipped: true };
  const toEmail = resolveClientRecipientEmail(client, state);
  const inbox = pickSendingInbox(state);
  const isLive = state.settings?.appMode === 'live';

  if (sendNotification && toEmail && inbox) {
    const agencyName = state.settings?.agencyName || 'Content Studio';
    const counts = client.deliveryPackage?.counts || { descriptions: 17, captionsAndHooks: 14, salesScripts: 17, hashtags: 30 };
    const subject = `Your Demo Preview is Ready — ${client.name} (${plan.name})`;
    const body = [
      `Hi ${client.name} team,`,
      '',
      `Great news! Your ${plan.name} deliverables (${counts.descriptions} Descriptions, ${counts.captionsAndHooks} Hooks/Captions, ${counts.salesScripts} Sales Scripts + ${counts.hashtags} Hashtags & CTA Sheet) are READY!`,
      '',
      `1) Inspect Your Live Demo Preview (first 25% unlocked):`,
      `${portalUrl}`,
      '(You can also refine your brand brief directly on this page anytime.)',
      '',
      `2) Pay Final 50% Balance (${finalLink.formattedAmount}) to Instantly Unlock 100% Full Handover & Download:`,
      `Final Payment Link: ${finalLink.shortUrl}`,
      plan.currency === 'INR' ? `Or India UPI ID: ${finalLink.upiId}` : '',
      '',
      `The moment your final payment completes, your portal automatically unlocks all 100% deliverables for instant copy & download!`,
      '',
      `— ${agencyName}`
    ].filter(Boolean).join('\n');

    emailDelivery = await deliverEmailWithRelayFailover({
      fromEmail: inbox.email,
      fromName: agencyName,
      toEmail,
      subject,
      body,
      preferredTransport: inbox.transport || '',
      env,
      simulate: !isLive,
      fetchFn
    });
    recordOutreachLog(state, {
      sentAt: nowIso,
      leadId: client.leadId || client.id,
      brandName: client.name,
      recipientEmail: toEmail,
      handle: client.handle,
      niche: client.niche || 'D2C Brand',
      market: client.market || 'IN',
      sentFromInbox: inbox.email,
      status: emailDelivery.ok ? 'SENT' : 'FAILED',
      emailSubject: subject,
      emailBody: body,
      sampleType: '2-Page Custom Preview PDF',
      sampleContent: extractSampleContentFromPack(client.deliveryPackage, body),
      samplePdfUrl: `/portal/${encodeURIComponent(client.portalToken)}/preview.pdf`,
      attachedFilename: `${String(client.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-demo-preview.pdf`,
      transport: emailDelivery.transport,
      messageId: emailDelivery.messageId,
      errorDetail: emailDelivery.ok ? '' : (emailDelivery.error || ''),
      isDemo: Boolean(!isLive || client.isDemo)
    });
  }

  state.webhookEvents.unshift({
    id: `wh-demo-${Date.now()}`,
    at: nowIso,
    channel: 'Auto-Fulfillment & Demo Engine',
    status: 'DEMO_READY_SENT',
    ip: 'pipeline',
    isDemo: Boolean(client.isDemo),
    summary: `Built work & sent Demo Preview + Final 50% link (${finalLink.formattedAmount}) for ${client.name}.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return {
    ok: true,
    client,
    portalUrl,
    finalPaymentLink: finalLink,
    emailDelivery
  };
}

/**
 * STEP C OF DEAL LIFECYCLE (AUTOMATIC ON 50% FINAL PAYMENT PAID):
 * 1. Marks 50% Final Paid + 100% Complete (`fulfillmentStage = 'delivered_full'`).
 * 2. Ensures full deliveryPackage exists.
 * 3. Unlocks 100% of `/portal/:token` for full copy & .md download + 5★ review submission.
 * 4. Emails (and/or WhatsApps) the client their Full Unlocked Handover link + 5★ review invite!
 */
export async function triggerFinalPaidHandoverFlow({
  state,
  client,
  sendNotification = true,
  env = {},
  fetchFn = globalThis.fetch
}) {
  if (!client) return { ok: false, status: 404, error: 'CRM client not found.' };
  ensureClientPortalFields(client);
  const nowIso = new Date().toISOString();

  client.advancePaid = true;
  client.finalPaid = true;
  client.progress = 100;
  client.fulfillmentStage = 'delivered_full';
  client.finalHandoverSentAt = nowIso;
  client.updatedAt = nowIso;

  const plan = findPlanOrFocus(state.plans, client.planId, client.currency);

  if (!client.deliveryPackage) {
    const fulfilled = await runServiceFulfillmentAgent({
      client,
      clientName: client.name,
      niche: client.niche || 'D2C Brand',
      clientBrief: client.clientBrief || `${client.name} — ${plan.name} deliverables.`,
      planId: plan.id,
      plans: state.plans,
      currency: client.currency,
      directive: state.strategyDirective,
      language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish',
      britishEnglish: client.market === 'UK',
      apiKey: env?.GEMINI_API_KEY || '',
      model: env?.GEMINI_MODEL || 'gemini-2.5-flash',
      timeoutMs: Math.max(safeNumber(env?.GEMINI_TIMEOUT_MS, 12000), 12000),
      fetchFn
    });
    if (fulfilled.ok && fulfilled.package) {
      client.deliveryPackage = fulfilled.package;
    }
  }

  const portalUrl = buildClientPortalUrl(client, env);
  const downloadUrl = `${portalUrl}/download`;
  const pdfUrl = `${portalUrl}/pack.pdf`;
  const copyViewUrl = `${portalUrl}/copy-view`;

  let emailDelivery = { skipped: true };
  const toEmail = resolveClientRecipientEmail(client, state);
  const inbox = pickSendingInbox(state);
  const isLive = state.settings?.appMode === 'live';

  if (sendNotification && toEmail && inbox) {
    const agencyName = state.settings?.agencyName || 'Content Studio';
    const subject = `100% Unlocked Full Handover — ${client.name} (${plan.name})`;
    const body = [
      `Hi ${client.name} team,`,
      '',
      `Thank you! Your final 50% payment is confirmed and your complete ${plan.name} package is now 100% UNLOCKED!`,
      '',
      `1-Click Copy Web View (mobile & desktop friendly):`,
      `${copyViewUrl}`,
      '',
      `Download Luxury Copy-Paste PDF:`,
      `${pdfUrl}`,
      '',
      `Client Portal & Markdown Export:`,
      `${portalUrl}  |  ${downloadUrl}`,
      '',
      `If you loved the quality and turnaround speed, please leave a quick 1-tap 5-star review right at the bottom of your portal page — it means the world to us!`,
      '',
      `— ${agencyName}`
    ].join('\n');

    emailDelivery = await deliverEmailWithRelayFailover({
      fromEmail: inbox.email,
      fromName: agencyName,
      toEmail,
      subject,
      body,
      preferredTransport: inbox.transport || '',
      env,
      simulate: !isLive,
      fetchFn
    });
    recordOutreachLog(state, {
      sentAt: nowIso,
      leadId: client.leadId || client.id,
      brandName: client.name,
      recipientEmail: toEmail,
      handle: client.handle,
      niche: client.niche || 'D2C Brand',
      market: client.market || 'IN',
      sentFromInbox: inbox.email,
      status: emailDelivery.ok ? 'SENT' : 'FAILED',
      emailSubject: subject,
      emailBody: body,
      sampleType: '2-Page Custom Preview PDF',
      sampleContent: extractSampleContentFromPack(client.deliveryPackage, body),
      samplePdfUrl: `/portal/${encodeURIComponent(client.portalToken)}/pack.pdf`,
      attachedFilename: `${String(client.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-full-pack.pdf`,
      transport: emailDelivery.transport,
      messageId: emailDelivery.messageId,
      errorDetail: emailDelivery.ok ? '' : (emailDelivery.error || ''),
      isDemo: Boolean(!isLive || client.isDemo)
    });
  }

  const reviewAgent = (state.executionAgents || []).find((a) => a.id === 'exec-review');
  if (reviewAgent) {
    reviewAgent.runsToday = safeNumber(reviewAgent.runsToday, 0) + 1;
    reviewAgent.lastRunAt = nowIso;
    reviewAgent.outputSummary = `[${state.strategyDirective?.id}] Unlocked 100% Full Handover (Luxury PDF + 1-Click Copy View) & sent 5★ review link to ${client.name}.`;
  }

  state.webhookEvents.unshift({
    id: `wh-handover-${Date.now()}`,
    at: nowIso,
    channel: 'Auto-Handover & Review Collector',
    status: 'FULL_HANDOVER_UNLOCKED',
    ip: 'pipeline',
    isDemo: Boolean(client.isDemo),
    summary: `Final 50% settled for ${client.name} -> 100% Full Handover Luxury PDF & 1-Click Copy View unlocked.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return {
    ok: true,
    client,
    portalUrl,
    downloadUrl,
    pdfUrl,
    copyViewUrl,
    emailDelivery
  };
}

/**
 * AUTONOMOUS INBOUND EMAIL REPLY HANDLER (`POST /webhook/email-reply`):
 * Triggered by Gmail Apps Script Reply Watcher or Brevo Inbound Parse when a prospect replies!
 * 1. Blocks automated/noreply/own senders (zero reply loops!).
 * 2. Stops cold follow-up sequence immediately (`replied = true`).
 * 3. Runs AI Closer (`generateCoachReply`) with Custom Add-On Upsell detection + Hot-Lead pinning.
 * 4. Pins `HOT_LEAD` to the top of the dashboard & persists any requested `customAddons`.
 * 5. If prospect is ready to start (`ready_to_close`), AUTOMATICALLY generates a real 50% Advance Payment Link!
 */
export async function processInboundEmailReply({ state, payload = {}, meta = {}, env = {}, fetchFn = globalThis.fetch }) {
  const fromEmail = String(payload.fromEmail || payload.from || payload.sender || '').trim().toLowerCase();
  const replyText = String(payload.body || payload.text || payload.message || '').trim();
  const fromName = String(payload.fromName || payload.name || '').trim();
  const subject = String(payload.subject || 'Re: Content Studio').trim();

  if (!isValidEmail(fromEmail) || !replyText) {
    return { ok: false, status: 400, error: 'Valid sender email (fromEmail) and reply text (body) are required.' };
  }

  const ownEmails = (state.inboxes || []).map((i) => i.email);
  if (isAutomatedSender(fromEmail, { headers: payload.headers || {}, ownEmails })) {
    return { ok: true, ignored: true, reason: 'AUTOMATED_OR_OWN_SENDER_BLOCKED' };
  }

  const nowIso = new Date().toISOString();

  // 1. Mark outbox prospect as replied so follow-ups stop immediately!
  const outboxEntry = (state.emailOutboxQueue || []).find((x) => String(x.email || '').toLowerCase() === fromEmail);
  if (outboxEntry) {
    outboxEntry.replied = true;
    outboxEntry.status = 'Replied';
    outboxEntry.lastReplyAt = nowIso;
  }
  markOutreachLogReplied(state, { email: fromEmail, replySnippet: replyText });

  // 2. Find or create matching genuine lead in Manual/CRM tracking
  let lead = (state.leads || []).find(
    (l) => String(l.email || '').toLowerCase() === fromEmail || normalizeHandle(l.handle) === normalizeHandle(fromEmail)
  );
  if (!lead) {
    const market = outboxEntry?.market || 'IN';
    const currency = market === 'IN' ? 'INR' : 'USD';
    const focus = findPlanOrFocus(state.plans, null, currency);
    lead = {
      id: `lead-reply-${Date.now()}`,
      name: fromName || outboxEntry?.name || fromEmail.split('@')[0],
      niche: outboxEntry?.niche || 'D2C Brand',
      channel: 'Cold Email Reply',
      handle: fromEmail,
      email: fromEmail,
      market,
      currency,
      language: market === 'IN' ? 'hinglish' : market === 'UK' ? 'english_uk' : 'english_us',
      britishEnglish: market === 'UK',
      planId: focus.id,
      status: 'Negotiating',
      stage: 3,
      isHotLead: false,
      hotLeadReason: '',
      customAddons: [],
      painPointBrief: outboxEntry?.painPointBrief || null,
      lastClientReply: replyText,
      lastAiReply: '',
      isDemo: Boolean(meta.isDemo),
      isSample: Boolean(meta.isDemo),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.leads.unshift(lead);
  }

  // 3. Run AI Negotiation Closer (with Dynamic Custom Add-On Upsell Engine + Hot-Lead tagging)
  const coach = await generateCoachReply({
    lead,
    clientReply: replyText,
    plans: state.plans,
    settings: state.settings,
    env,
    directive: state.strategyDirective,
    apiKey: env?.GEMINI_API_KEY || '',
    model: env?.GEMINI_MODEL || 'gemini-2.5-flash',
    timeoutMs: env?.GEMINI_TIMEOUT_MS || 10000,
    fetchFn
  });

  lead.lastClientReply = replyText;
  lead.stage = coach.stage;
  lead.status = coach.intent === 'not_interested' ? 'Opted Out' : 'Negotiating';
  lead.updatedAt = nowIso;

  // Persist any requested Custom Add-Ons & upgrade price onto lead + linked CRM client
  if (Array.isArray(coach.customAddons) && coach.customAddons.length > 0) {
    const map = new Map((lead.customAddons || []).map((a) => [a.key, a]));
    for (const a of coach.customAddons) map.set(a.key, a);
    lead.customAddons = [...map.values()];
    if (coach.suggestedUpgradePrice) {
      lead.customUpgradePrice = coach.suggestedUpgradePrice;
    }
    const existingCrm = (state.crmClients || []).find((c) => normalizeHandle(c.handle) === normalizeHandle(lead.handle));
    if (existingCrm) {
      existingCrm.customAddons = [...lead.customAddons];
      if (coach.suggestedUpgradePrice) existingCrm.price = coach.suggestedUpgradePrice;
    }
  }

  // Pin HOT_LEAD to the top of dashboard on positive reply, price inquiry, or add-on request!
  if (coach.isHotLead) {
    lead.isHotLead = true;
    lead.hotLeadReason = coach.hotLeadReason || 'Inbound Prospect Reply';
    lead.hotLeadAt = nowIso;
    const idx = state.leads.indexOf(lead);
    if (idx > 0) {
      state.leads.splice(idx, 1);
      state.leads.unshift(lead);
    }
  } else if (coach.intent === 'not_interested') {
    lead.isHotLead = false;
  }

  if (coach.intent === 'not_interested' && outboxEntry) {
    outboxEntry.optedOut = true;
    outboxEntry.status = 'Opted Out';
  }

  // 4. If prospect is ready to close -> AUTOMATICALLY create CRM deal + real 50% Advance Payment Link!
  let replyBody = coach.reply;
  let advanceFlow = null;
  if (coach.intent === 'ready_to_close') {
    advanceFlow = await initiateAdvancePayment({
      state,
      leadId: lead.id,
      name: lead.name,
      handle: lead.handle,
      clientEmail: fromEmail,
      market: lead.market,
      planId: lead.planId,
      sendEmail: false,
      env,
      fetchFn
    });
    if (advanceFlow?.ok) {
      if (outboxEntry) outboxEntry.closedWon = true;
      replyBody = [
        coach.reply,
        '',
        advanceFlow.paymentLink.shortUrl
          ? `50% Advance Payment Link (${advanceFlow.paymentLink.formattedAmount}): ${advanceFlow.paymentLink.shortUrl}`
          : `50% Advance (${advanceFlow.paymentLink.formattedAmount}) — Reply for instant invoice / UPI details.`,
        `Share Your Brand Brief / Track Demo Preview: ${advanceFlow.portalUrl}`
      ].join('\n');
    }
  }

  lead.lastAiReply = replyBody;

  // 5. Auto-dispatch AI Closer reply in LIVE MODE when autoReplyEnabled is ON (and never reply on opt-out!)
  let emailReplySent = { skipped: true };
  const isLive = state.settings?.appMode === 'live';
  const autoReplyOn = state.autoPilot?.autoReplyEnabled !== false;
  const inbox = pickSendingInbox(state);

  if (autoReplyOn && coach.intent !== 'not_interested' && inbox && (isLive || meta.isDemo)) {
    const replySubject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
    emailReplySent = await deliverEmailWithRelayFailover({
      fromEmail: inbox.email,
      fromName: state.settings?.agencyName || 'Content Studio',
      toEmail: fromEmail,
      subject: replySubject,
      body: replyBody,
      preferredTransport: inbox.transport || '',
      env,
      simulate: !isLive,
      fetchFn
    });
    recordOutreachLog(state, {
      sentAt: nowIso,
      leadId: lead.id,
      brandName: lead.name,
      recipientEmail: fromEmail,
      handle: lead.handle,
      niche: lead.niche,
      market: lead.market,
      sentFromInbox: inbox.email,
      status: emailReplySent.ok ? 'REPLIED' : 'FAILED',
      emailSubject: replySubject,
      emailBody: replyBody,
      sampleType: 'Pain-Point Audit + Copy',
      painPointBrief: lead.painPointBrief || null,
      sampleContent: extractSampleContentFromPack(null, replyBody),
      transport: emailReplySent.transport,
      messageId: emailReplySent.messageId,
      errorDetail: emailReplySent.ok ? '' : (emailReplySent.error || ''),
      isDemo: Boolean(!isLive || meta.isDemo)
    });
  }

  const closerAgent = (state.executionAgents || []).find((a) => a.id === 'exec-closer');
  if (closerAgent) {
    closerAgent.runsToday = safeNumber(closerAgent.runsToday, 0) + 1;
    closerAgent.lastRunAt = nowIso;
    closerAgent.outputSummary = `[${state.strategyDirective?.id}] Auto-replied to ${lead.name} (intent: ${coach.intent}${lead.isHotLead ? ' 🔥 HOT LEAD' : ''}${advanceFlow?.ok ? ' + 50% Advance Link' : ''}).`;
  }

  state.webhookEvents.unshift({
    id: `wh-reply-${Date.now()}`,
    at: nowIso,
    channel: 'Inbound Email AI Closer',
    status: advanceFlow?.ok ? 'ADVANCE_LINK_SENT' : (lead.isHotLead ? `HOT_LEAD:${coach.intent.toUpperCase()}` : `REPLIED:${coach.intent.toUpperCase()}`),
    ip: meta.ip || 'webhook',
    isDemo: Boolean(meta.isDemo),
    summary: `${lead.name} (${fromEmail}) replied -> AI Closer (${coach.intent})${lead.isHotLead ? ' [PINNED HOT LEAD]' : ''}${advanceFlow?.ok ? ` + 50% Advance link (${advanceFlow.paymentLink.shortUrl})` : ''}.`
  });
  state.webhookEvents = state.webhookEvents.slice(0, 60);

  return {
    ok: true,
    lead,
    coach,
    replyBody,
    advanceFlow: advanceFlow?.ok ? {
      clientId: advanceFlow.client.id,
      portalUrl: advanceFlow.portalUrl,
      paymentLink: advanceFlow.paymentLink
    } : null,
    emailReplySent
  };
}
