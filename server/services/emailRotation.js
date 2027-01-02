import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { isAutomatedSender, isValidEmail, safeNumber } from '../lib/security.js';
import {
  buildPainPointColdEmail,
  buildValueAddFollowUpEmail,
  enforceBritishEnglish,
  findPlanOrFocus
} from './aiCoach.js';
import { buildTwoPagePreviewPack } from './fulfillmentAgent.js';
import { runLiveLeadHunt } from './leadHunter.js';
import { resolveActiveMarketWindow } from './marketScheduler.js';
import { generateLuxuryVectorPdfBuffer } from './pdfGenerator.js';
import { extractSampleContentFromPack, recordOutreachLog } from './outreachInspector.js';

export const RECOMMENDED_MAX_DAILY_CAP = 50;
export const CIRCUIT_BREAKER_THRESHOLD = 3;

/**
 * Expands spintax expressions like "{Hi|Hello|Hey} {{name}}" deterministically per index
 * so cold email batches NEVER send identical copy-pasted text (anti-spam guard).
 */
export function expandSpintax(template, { variables = {}, seed = 0 } = {}) {
  let step = 0;
  let rendered = String(template ?? '').replace(/\{([^{}]+)\}/g, (_match, group) => {
    const options = group.split('|').map((s) => s.trim()).filter(Boolean);
    if (options.length === 0) return '';
    const idx = Math.abs(seed + step * 7) % options.length;
    step += 1;
    return options[idx];
  });

  for (const [key, val] of Object.entries(variables)) {
    const token = new RegExp(`{{\\s*${key}\\s*}}`, 'gi');
    rendered = rendered.replace(token, String(val ?? ''));
  }
  return rendered.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Resolves IPv4-enforced smart-TLS SMTP options (port 465 implicit TLS vs 587 STARTTLS)
 * to avoid IPv6 & STARTTLS hangs experienced on cloud PaaS hosts.
 */
export function resolveSmtpTransportOptions(env) {
  const port = safeNumber(env?.SMTP_PORT, 465, { min: 1, max: 65535 });
  const timeoutMs = safeNumber(env?.SMTP_TIMEOUT_MS, 12000, { min: 1000, max: 60000 });
  return {
    host: env?.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    family: 4, // Enforce IPv4 to prevent IPv6 connect hangs
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    auth: env?.SMTP_USER && env?.SMTP_PASS ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
  };
}

async function safeReadResponsePayload(res) {
  let text = '';
  let json = null;
  if (typeof res?.text === 'function') {
    text = await res.text().catch(() => '');
    try { json = text ? JSON.parse(text) : null; } catch { /* plain text or HTML */ }
  } else if (typeof res?.json === 'function') {
    json = await res.json().catch(() => null);
    text = json ? JSON.stringify(json) : '';
  }
  return { text: String(text || '').trim(), json };
}

/**
 * Delivers an email using HTTPS port-443 relays FIRST (bypassing Render Free SMTP port blocks):
 * Supports optional PDF attachments (`attachments: [{ filename, contentBase64, contentType }]`).
 * Respects `preferredTransport` first (when configured), then automatically fails over across:
 * 1. Gmail Apps Script HTTPS Relay (verifies real JSON `{ ok: true }` — catches Google HTML login/401 traps!)
 * 2. Brevo Transactional HTTPS API (returns detailed error reason if sender is unverified)
 * 3. Resend HTTPS API
 * 4. IPv4 + Smart TLS SMTP fallback
 */
export async function deliverEmailWithRelayFailover({
  fromEmail,
  fromName = 'Content Studio',
  toEmail,
  subject,
  body,
  attachments = [],
  preferredTransport = '',
  env = {},
  simulate = false,
  simulateFailure = false,
  allowSelfTest = false,
  fetchFn = globalThis.fetch
}) {
  if (!isValidEmail(toEmail)) {
    return { ok: false, transport: 'validation', error: `Invalid recipient email: ${toEmail}` };
  }
  const ownCheckList = allowSelfTest ? [] : [fromEmail];
  if (isAutomatedSender(toEmail, { ownEmails: ownCheckList })) {
    return { ok: false, transport: 'validation', error: `Blocked automated/self recipient: ${toEmail}` };
  }

  if (simulateFailure) {
    return { ok: false, transport: 'simulated_error', error: 'Simulated provider timeout / 429 rate limit' };
  }

  const validAttachments = Array.isArray(attachments)
    ? attachments.filter((a) => a?.filename && a?.contentBase64)
    : [];

  const hasLiveProvider = Boolean(
    env?.GAS_EMAIL_RELAY_URL ||
    env?.BREVO_API_KEY ||
    env?.RESEND_API_KEY ||
    (env?.SMTP_HOST && env?.SMTP_USER && env?.SMTP_PASS)
  );

  if (simulate || !hasLiveProvider) {
    if (!simulate && !hasLiveProvider) {
      return {
        ok: false,
        mode: 'live',
        transport: 'no_relay_configured',
        error: 'No live email relay configured (set GAS_EMAIL_RELAY_URL, BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials in Settings / Render).'
      };
    }
    return {
      ok: true,
      mode: 'safe_simulation',
      transport: hasLiveProvider ? 'simulation_override' : 'local_safe_simulator',
      attachedFiles: validAttachments.map((a) => a.filename),
      messageId: `sim-${crypto.randomBytes(6).toString('hex')}`
    };
  }

  const errors = [];
  const defaultOrder = ['https_gas_relay', 'brevo_api', 'resend_api', 'smtp_ipv4'];
  const order = preferredTransport && defaultOrder.includes(preferredTransport)
    ? [preferredTransport, ...defaultOrder.filter((t) => t !== preferredTransport)]
    : defaultOrder;

  for (const transport of order) {
    // 1. Gmail Apps Script HTTPS Port-443 Relay
    if (transport === 'https_gas_relay' && env.GAS_EMAIL_RELAY_URL && typeof fetchFn === 'function') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const rawSecret = String(env.GAS_EMAIL_RELAY_SECRET || '').trim();
        const unwrappedSecret = rawSecret.replace(/^(?:\((.*)\)|"(.*)"|'(.*)')$/, '$1$2$3').trim();
        const secretCandidates = unwrappedSecret && unwrappedSecret !== rawSecret
          ? [rawSecret, unwrappedSecret]
          : [rawSecret];

        let lastStatus = 0;
        let lastText = '';
        let lastHtmlTrap = false;

        for (const candidateSecret of secretCandidates) {
          const gasPayload = {
            secret: candidateSecret,
            from: fromEmail,
            fromName,
            to: toEmail,
            subject,
            text: body
          };
          if (validAttachments.length > 0) {
            gasPayload.attachments = validAttachments.map((a) => ({
              filename: a.filename,
              mimeType: a.contentType || 'application/pdf',
              contentBase64: a.contentBase64
            }));
          }
          const { fetchWithTimeout } = await import('../lib/circuitBreaker.js');
          const res = await fetchWithTimeout(
            fetchFn,
            env.GAS_EMAIL_RELAY_URL,
            {
              method: 'POST',
              redirect: 'follow',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(gasPayload)
            },
            { timeoutMs: 12000, vendor: 'email_relay' }
          );
          const { text, json } = await safeReadResponsePayload(res);
          lastStatus = res.status;
          lastText = text;
          lastHtmlTrap = /<!doctype|<html|accounts\.google\.com|ServiceLogin/i.test(text);
          const isAuthRejected = text === '401' || json?.ok === false || json?.error;
          if (res.ok && !lastHtmlTrap && !isAuthRejected && (json?.ok === true || json?.sent === true || text === '')) {
            return {
              ok: true,
              mode: 'live',
              transport: 'https_gas_relay',
              attachedFiles: validAttachments.map((a) => a.filename),
              messageId: json?.messageId || `gas-${Date.now()}`
            };
          }
          if (text !== '401') break;
        }

        if (lastHtmlTrap) {
          errors.push('GAS Relay returned Google Login/HTML page (redeploy Apps Script Web App with "Who has access: Anyone")');
        } else if (lastText === '401') {
          errors.push(
            `GAS Relay returned 401 (server secret length: ${rawSecret.length} chars — verify Apps Script deployed "New version" matches Render GAS_EMAIL_RELAY_SECRET without extra quotes/brackets or # truncation)`
          );
        } else {
          errors.push(`GAS Relay HTTP ${lastStatus}${lastText ? `: ${lastText.slice(0, 120)}` : ''}`);
        }
      } catch (err) {
        errors.push(`GAS Relay error: ${err.message}`);
      } finally {
        clearTimeout(timer);
      }
    }

    // 2. Brevo Transactional HTTPS API (Port 443)
    if (transport === 'brevo_api' && env.BREVO_API_KEY && typeof fetchFn === 'function') {
      try {
        const { fetchWithTimeout } = await import('../lib/circuitBreaker.js');
        const brevoPayload = {
          sender: { name: fromName, email: fromEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: body
        };
        if (validAttachments.length > 0) {
          brevoPayload.attachment = validAttachments.map((a) => ({
            name: a.filename,
            content: a.contentBase64
          }));
        }
        const res = await fetchWithTimeout(
          fetchFn,
          'https://api.brevo.com/v3/smtp/email',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'api-key': env.BREVO_API_KEY
            },
            body: JSON.stringify(brevoPayload)
          },
          { timeoutMs: 12000, vendor: 'email_relay' }
        );
        const { text, json } = await safeReadResponsePayload(res);
        if (res.ok) {
          return {
            ok: true,
            mode: 'live',
            transport: 'brevo_api',
            attachedFiles: validAttachments.map((a) => a.filename),
            messageId: json?.messageId || `brevo-${Date.now()}`
          };
        }
        const detail = json?.message || json?.code || text.slice(0, 140);
        errors.push(`Brevo HTTP ${res.status}${detail ? ` (${detail})` : ''}`);
      } catch (err) {
        errors.push(`Brevo error: ${err.message}`);
      }
    }

    // 3. Resend HTTPS API (Port 443)
    if (transport === 'resend_api' && env.RESEND_API_KEY && typeof fetchFn === 'function') {
      try {
        const { fetchWithTimeout } = await import('../lib/circuitBreaker.js');
        const resendPayload = {
          from: `${fromName} <${fromEmail}>`,
          to: [toEmail],
          subject,
          text: body
        };
        if (validAttachments.length > 0) {
          resendPayload.attachments = validAttachments.map((a) => ({
            filename: a.filename,
            content: a.contentBase64
          }));
        }
        const res = await fetchWithTimeout(
          fetchFn,
          'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${env.RESEND_API_KEY}`
            },
            body: JSON.stringify(resendPayload)
          },
          { timeoutMs: 12000, vendor: 'email_relay' }
        );
        const { text, json } = await safeReadResponsePayload(res);
        if (res.ok) {
          return {
            ok: true,
            mode: 'live',
            transport: 'resend_api',
            attachedFiles: validAttachments.map((a) => a.filename),
            messageId: json?.id || `resend-${Date.now()}`
          };
        }
        const detail = json?.message || json?.name || text.slice(0, 140);
        errors.push(`Resend HTTP ${res.status}${detail ? ` (${detail})` : ''}`);
      } catch (err) {
        errors.push(`Resend error: ${err.message}`);
      }
    }

    // 4. IPv4 Smart-TLS SMTP Fallback
    if (transport === 'smtp_ipv4' && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport(resolveSmtpTransportOptions(env));
        const info = await transporter.sendMail({
          from: `"${fromName}" <${fromEmail}>`,
          to: toEmail,
          subject,
          text: body,
          attachments: validAttachments.map((a) => ({
            filename: a.filename,
            content: Buffer.from(a.contentBase64, 'base64'),
            contentType: a.contentType || 'application/pdf'
          }))
        });
        return {
          ok: true,
          mode: 'live',
          transport: 'smtp_ipv4',
          attachedFiles: validAttachments.map((a) => a.filename),
          messageId: info.messageId || `smtp-${Date.now()}`
        };
      } catch (err) {
        errors.push(`SMTP error: ${err.message}`);
      }
    }
  }

  return { ok: false, transport: 'all_failed', error: errors.join(' | ') || 'No email relay available' };
}

/**
 * Recomputes inbox rotation statuses so exactly ONE healthy available inbox is `SENDING NOW`,
 * remaining available inboxes are `STANDBY QUEUE`, capped inboxes are `CAP HIT · COOLDOWN`,
 * and tripped circuit breakers are `CIRCUIT OPEN`.
 */
export function normalizeInboxStatuses(inboxes) {
  let activeAssigned = false;
  for (const inbox of inboxes) {
    inbox.dailyCap = safeNumber(inbox.dailyCap, 12, { min: 1, max: 100 });
    inbox.sentToday = safeNumber(inbox.sentToday, 0, { min: 0 });
    inbox.consecutiveFailures = safeNumber(inbox.consecutiveFailures, 0, { min: 0 });
    inbox.health = safeNumber(inbox.health, 98, { min: 0, max: 100 });

    if (inbox.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      inbox.status = 'CIRCUIT OPEN';
    } else if (inbox.sentToday >= inbox.dailyCap) {
      inbox.status = 'CAP HIT · COOLDOWN';
      if (!inbox.cooldownUntil) {
        inbox.cooldownUntil = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      }
    } else if (!activeAssigned) {
      inbox.status = 'SENDING NOW';
      inbox.cooldownUntil = null;
      activeAssigned = true;
    } else {
      inbox.status = 'STANDBY QUEUE';
      inbox.cooldownUntil = null;
    }
  }
  return inboxes;
}

/**
 * Collects real, unsent prospect email targets from `state.emailOutboxQueue` and `state.leads`.
 * Never returns fake `@branddemo-outreach.com` addresses. Carries `painPointBrief` for hyper-personalized outreach.
 */
export function collectPendingRealRecipients(state, maxCount = 50) {
  const seen = new Set();
  const list = [];

  for (const item of state.emailOutboxQueue || []) {
    if (item.status !== 'Pending') continue;
    const email = String(item.email || '').trim().toLowerCase();
    if (!isValidEmail(email) || /@branddemo-outreach\.com$/i.test(email) || seen.has(email)) continue;
    seen.add(email);
    const linkedLead = (state.leads || []).find((l) => String(l.email || '').toLowerCase() === email);
    list.push({
      source: 'outbox',
      sourceId: item.id,
      name: item.name || linkedLead?.name || email.split('@')[0],
      niche: item.niche || linkedLead?.niche || 'D2C Brand',
      email,
      market: item.market || linkedLead?.market || 'IN',
      britishEnglish: (item.market || linkedLead?.market) === 'UK',
      businessSummary: item.businessSummary || linkedLead?.businessSummary || '',
      painPointBrief: item.painPointBrief || linkedLead?.painPointBrief || null
    });
    if (list.length >= maxCount) return list;
  }

  for (const lead of state.leads || []) {
    if (lead.status !== 'Pending' || lead.isDemo === true || lead.isSample === true) continue;
    const email = String(lead.email || '').trim().toLowerCase();
    if (!isValidEmail(email) || /@branddemo-outreach\.com$/i.test(email) || seen.has(email)) continue;
    seen.add(email);
    list.push({
      source: 'lead',
      sourceId: lead.id,
      name: lead.name || email.split('@')[0],
      niche: lead.niche || 'D2C Brand',
      email,
      market: lead.market || 'IN',
      britishEnglish: Boolean(lead.britishEnglish || lead.market === 'UK'),
      businessSummary: lead.businessSummary || '',
      painPointBrief: lead.painPointBrief || null
    });
    if (list.length >= maxCount) return list;
  }

  return list;
}

/**
 * Mandatory AI Auto-Failover Batch Dispatcher (V2.2 Pain-Point-First + 2-Page Preview PDF Attached):
 * - In LIVE MODE (`simulate: false`), STRICTLY sends only to real queued/explicit recipients
 *   (NEVER invents fake `@branddemo-outreach.com` bounce addresses!).
 * - Generates a hyper-personalized 110–160 word founder-to-founder email referencing `painPointBrief`,
 *   attaches a real 2-Page Custom Brand Preview PDF (1 Reel Script + 1 Ad + 2 DM Closers),
 *   and enforces unique bodies + safe daily inbox caps with instant failover.
 */
export async function dispatchEmailBatch({
  state,
  batchSize = 5,
  recipients = [],
  plan = null,
  env = {},
  simulate = true,
  attachPreviewPdf = true,
  simulateFailureOnFirstInbox = false,
  fetchFn = globalThis.fetch
}) {
  const count = safeNumber(batchSize, 5, { min: 1, max: 100 });
  normalizeInboxStatuses(state.inboxes);

  const directive = state.strategyDirective;

  let targetRecipients = [];
  if (Array.isArray(recipients) && recipients.length > 0) {
    targetRecipients = recipients.slice(0, count).filter((r) => isValidEmail(r?.email));
  } else if (!simulate) {
    targetRecipients = collectPendingRealRecipients(state, count);
    if (targetRecipients.length === 0) {
      return {
        ok: false,
        code: 'NO_REAL_RECIPIENTS',
        error: 'LIVE MODE mein koi real recipient email queued nahi hai! API Auto tab mein real prospect emails paste karke "+ Queue Real Emails" karein (ya Live Lead Hunt run karein).',
        requested: count,
        sentCount: 0,
        failedCount: 0,
        queuedForNextDay: 0,
        failoverCount: 0,
        uniqueBodiesCount: 0,
        failoverEvents: [],
        sentItems: [],
        failedItems: [],
        inboxes: state.inboxes
      };
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const idx = i + 1;
      const market = idx % 3 === 0 ? 'UK' : idx % 2 === 0 ? 'US' : 'IN';
      targetRecipients.push({
        name: `Prospect Studio ${idx}`,
        niche: idx % 2 === 0 ? 'Shopify Skincare' : 'Artisan Ethnic Boutique',
        email: `founder${Date.now().toString().slice(-4)}_${idx}@branddemo-outreach.com`,
        market,
        britishEnglish: market === 'UK'
      });
    }
  }

  const sentItems = [];
  const failedItems = [];
  const failoverEvents = [];
  const bodyHashes = new Set();
  let queuedForNextDay = 0;
  let simulatedErrorTriggered = false;

  for (let i = 0; i < targetRecipients.length; i += 1) {
    const recipient = targetRecipients[i];
    let delivered = false;
    let attempts = 0;
    let lastAttemptError = '';

    const recMarket = String(recipient.market || 'IN').toUpperCase();
    const recCurrency = recMarket === 'IN' ? 'INR' : 'USD';
    const recPlan = plan || findPlanOrFocus(state.plans, null, recCurrency);

    // Pre-build 2-page Custom Preview PDF once per recipient (only if needed)
    let previewPack = null;
    let emailAttachments = [];
    if (attachPreviewPdf) {
      try {
        previewPack = buildTwoPagePreviewPack({
          lead: recipient,
          plan: recPlan,
          directive,
          brandProfile: recipient.brandProfile || recipient.brand_profile || null
        });
        const pdfBuf = await generateLuxuryVectorPdfBuffer({
          pkg: previewPack,
          mode: 'preview',
          settings: state.settings
        });
        const safeSlug = String(previewPack.clientName || recipient.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'brand';
        emailAttachments = [{
          filename: `${safeSlug}-2page-sales-preview.pdf`,
          contentType: 'application/pdf',
          contentBase64: pdfBuf.toString('base64')
        }];
      } catch {
        // Never block email delivery if PDF creation encounters unexpected font/env issue
        emailAttachments = [];
      }
    }

    let lastRenderedSubject = '';
    let lastRenderedBody = '';
    let lastPainPointBrief = recipient.painPointBrief || null;
    let lastAttemptedInboxEmail = '';

    while (!delivered && attempts < state.inboxes.length) {
      normalizeInboxStatuses(state.inboxes);
      const currentInbox = state.inboxes.find((ib) => ib.status === 'SENDING NOW');
      if (!currentInbox) {
        state.stalledEmailQueue.push({
          id: `stalled-${Date.now()}-${i}`,
          recipient,
          reason: 'ALL_INBOXES_CAPPED_OR_COOLDOWN',
          parkedAt: new Date().toISOString()
        });
        queuedForNextDay += 1;
        break;
      }

      attempts += 1;
      lastAttemptedInboxEmail = currentInbox.email;
      const pitch = buildPainPointColdEmail({
        lead: recipient,
        plan: recPlan,
        plans: state.plans,
        settings: state.settings,
        variantIndex: i
      });

      let subject = pitch.subject;
      let body = pitch.body;
      if (recipient.britishEnglish || recMarket === 'UK') {
        subject = enforceBritishEnglish(subject);
        body = enforceBritishEnglish(body);
      }

      const hash = crypto.createHash('sha256').update(body).digest('hex');
      if (bodyHashes.has(hash)) {
        body += `\n\nP.S. Built specifically for ${recipient.name} (#${i + 1}).`;
      }
      bodyHashes.add(crypto.createHash('sha256').update(body).digest('hex'));
      lastRenderedSubject = subject;
      lastRenderedBody = body;
      lastPainPointBrief = recipient.painPointBrief || pitch.painPointBrief || lastPainPointBrief;

      const shouldFail = simulateFailureOnFirstInbox && !simulatedErrorTriggered;
      if (shouldFail) simulatedErrorTriggered = true;

      const delivery = await deliverEmailWithRelayFailover({
        fromEmail: currentInbox.email,
        fromName: state.settings.agencyName || 'Content Studio',
        toEmail: recipient.email,
        subject,
        body,
        attachments: emailAttachments,
        preferredTransport: currentInbox.transport || '',
        env,
        simulate,
        simulateFailure: shouldFail,
        fetchFn
      });

      if (!delivery.ok) {
        lastAttemptError = delivery.error;
        currentInbox.consecutiveFailures += 1;
        currentInbox.health = Math.max(40, currentInbox.health - 12);
        currentInbox.lastError = delivery.error;
        if (shouldFail) {
          currentInbox.consecutiveFailures = CIRCUIT_BREAKER_THRESHOLD;
        }
        normalizeInboxStatuses(state.inboxes);
        const nextInbox = state.inboxes.find((ib) => ib.status === 'SENDING NOW');
        const evt = {
          at: new Date().toISOString(),
          event: 'TRANSPORT_FAILOVER',
          fromInbox: currentInbox.label,
          toInbox: nextInbox ? nextInbox.label : 'QUEUED_FOR_AUTO_HEAL',
          detail: `${currentInbox.label} (${currentInbox.email}) error: ${delivery.error} -> switched to ${nextInbox ? nextInbox.label : 'stalled queue'}.`
        };
        failoverEvents.push(evt);
        state.emailFailoverLog.unshift(evt);
        continue;
      }

      const sentAt = new Date().toISOString();
      currentInbox.sentToday += 1;
      currentInbox.consecutiveFailures = 0;
      currentInbox.lastError = '';
      delivered = true;

      const attachmentFilename = emailAttachments[0]?.filename || '';
      const sampleContent = extractSampleContentFromPack(previewPack, body);
      const outreachRec = recordOutreachLog(state, {
        sentAt,
        leadId: recipient.source === 'lead' ? recipient.sourceId : (recipient.leadId || ''),
        brandName: recipient.name || previewPack?.clientName || recipient.email,
        recipientEmail: recipient.email,
        handle: recipient.handle || '',
        niche: recipient.niche || previewPack?.niche || 'D2C Brand',
        market: recMarket,
        sentFromInbox: currentInbox.email,
        status: 'SENT',
        followUpStage: 0,
        emailSubject: subject,
        emailBody: body,
        sampleType: emailAttachments.length > 0
          ? '2-Page Custom Preview PDF'
          : (previewPack ? 'Pain-Point Audit + Copy' : 'Inline Free Sample Hook'),
        painPointBrief: lastPainPointBrief,
        sampleContent,
        attachedFilename: attachmentFilename,
        attachmentName: attachmentFilename,
        transport: delivery.transport,
        messageId: delivery.messageId,
        brandProfile: recipient.brandProfile || recipient.brand_profile || null,
        isDemo: Boolean(simulate || recipient.isDemo)
      });

      // Mark queued outbox / lead item as Sent so the same prospect NEVER gets emailed twice
      if (recipient.source === 'outbox') {
        const entry = (state.emailOutboxQueue || []).find((x) => x.id === recipient.sourceId);
        if (entry) {
          entry.status = 'Sent';
          entry.sentAt = sentAt;
          entry.sentFrom = currentInbox.email;
          entry.transport = delivery.transport;
          entry.messageId = delivery.messageId;
          entry.lastError = '';
          entry.previewPdfAttached = emailAttachments.length > 0;
          entry.outreachLogId = outreachRec?.id || '';
          entry.emailSubject = subject;
          entry.emailBody = body;
          entry.personalizationNotes = outreachRec?.personalizationNotes || [];
          entry.attachmentName = attachmentFilename;
          entry.attachmentUrl = outreachRec?.samplePdfUrl || '';
          entry.followUpStage = safeNumber(entry.followUpStage, 0);
        }
      } else if (recipient.source === 'lead') {
        const lead = (state.leads || []).find((x) => x.id === recipient.sourceId);
        if (lead) {
          lead.status = 'Sent';
          lead.stage = Math.max(safeNumber(lead.stage, 1), 2);
          lead.lastOutreachLogId = outreachRec?.id || '';
          lead.lastSentEmailSubject = subject;
          lead.lastSentEmailBody = body;
          lead.updatedAt = sentAt;
        }
      }

      sentItems.push({
        outreachLogId: outreachRec?.id || '',
        inboxId: currentInbox.id,
        inboxLabel: currentInbox.label,
        fromEmail: currentInbox.email,
        toEmail: recipient.email,
        subject,
        bodyPreview: body,
        wordCount: body.split(/\s+/).filter(Boolean).length,
        attachedPdf: emailAttachments[0]?.filename || '',
        mode: delivery.mode || (simulate ? 'safe_simulation' : 'live'),
        transport: delivery.transport,
        messageId: delivery.messageId
      });

      // Instant CAP HIT -> COOLDOWN failover to next inbox
      if (currentInbox.sentToday >= currentInbox.dailyCap) {
        currentInbox.status = 'CAP HIT · COOLDOWN';
        currentInbox.cooldownUntil = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        normalizeInboxStatuses(state.inboxes);
        const nextInbox = state.inboxes.find((ib) => ib.status === 'SENDING NOW');
        const evt = {
          at: sentAt,
          event: 'CAP_HIT_AUTO_FAILOVER',
          fromInbox: currentInbox.label,
          toInbox: nextInbox ? nextInbox.label : 'ALL_INBOXES_CAPPED',
          detail: `${currentInbox.label} reached safe cap (${currentInbox.sentToday}/${currentInbox.dailyCap}) -> CAP HIT · COOLDOWN. Auto-switched to ${nextInbox ? nextInbox.label : 'Standby until reset'}.`
        };
        failoverEvents.push(evt);
        state.emailFailoverLog.unshift(evt);
      }
    }

    if (!delivered && lastAttemptError) {
      failedItems.push({ email: recipient.email, error: lastAttemptError });
      recordOutreachLog(state, {
        sentAt: new Date().toISOString(),
        leadId: recipient.source === 'lead' ? recipient.sourceId : (recipient.leadId || ''),
        brandName: recipient.name || recipient.email,
        recipientEmail: recipient.email,
        handle: recipient.handle || '',
        niche: recipient.niche || 'D2C Brand',
        market: recMarket,
        sentFromInbox: lastAttemptedInboxEmail,
        status: /bounce|550|invalid recipient/i.test(lastAttemptError) ? 'BOUNCED' : 'FAILED',
        emailSubject: lastRenderedSubject || `Outreach to ${recipient.name || recipient.email}`,
        emailBody: lastRenderedBody,
        sampleType: emailAttachments.length > 0 ? '2-Page Custom Preview PDF' : 'None',
        painPointBrief: lastPainPointBrief,
        sampleContent: extractSampleContentFromPack(previewPack),
        attachedFilename: emailAttachments[0]?.filename || '',
        errorDetail: lastAttemptError,
        isDemo: Boolean(simulate || recipient.isDemo)
      });
      if (recipient.source === 'outbox') {
        const entry = (state.emailOutboxQueue || []).find((x) => x.id === recipient.sourceId);
        if (entry) entry.lastError = lastAttemptError;
      }
    }
  }

  state.emailFailoverLog = state.emailFailoverLog.slice(0, 60);

  const senderAgent = state.executionAgents?.find((a) => a.id === 'exec-sender');
  if (senderAgent && sentItems.length > 0) {
    senderAgent.runsToday += sentItems.length;
    senderAgent.lastRunAt = new Date().toISOString();
    senderAgent.syncedDirectiveId = state.strategyDirective?.id || senderAgent.syncedDirectiveId;
    senderAgent.outputSummary = `Sent ${sentItems.length} pain-point ${simulate ? 'simulated' : 'LIVE'} email(s) with 2-page Preview PDFs (${failoverEvents.length} failovers).`;
  }

  return {
    ok: sentItems.length > 0 || queuedForNextDay > 0,
    requested: count,
    sentCount: sentItems.length,
    failedCount: failedItems.length,
    queuedForNextDay,
    failoverCount: failoverEvents.length,
    uniqueBodiesCount: bodyHashes.size,
    failoverEvents,
    sentItems,
    failedItems,
    inboxes: state.inboxes,
    error: sentItems.length === 0 && failedItems.length > 0 ? failedItems[0].error : ''
  };
}

// V2.2 High-Velocity Value-Add Follow-Up Cadence (hours after initial send):
// Stage 1: +6–8h (DM Price-Objection Reply Script)
// Stage 2: +18–20h (Competitor Hook Insight)
// Stage 3: +30–36h (Polite 24h Express Slot Urgency Close)
export const FOLLOWUP_HOURS = [6, 18, 30];

/**
 * V2.2 Automated 3-Step Value-Add Follow-Up Engine (+6h / +18h / +30h):
 * NEVER sends "Just checking in" or "Following up" — strictly delivers concrete value per touch
 * and stops immediately when a prospect replies, opts out, or closes won.
 */
export async function dispatchFollowUpEmails({
  state,
  maxCount = 3,
  env = {},
  simulate = false,
  nowMs = Date.now(),
  fetchFn = globalThis.fetch
}) {
  const limit = safeNumber(maxCount, 3, { min: 1, max: 15 });
  const due = [];

  for (const item of state.emailOutboxQueue || []) {
    if (item.status !== 'Sent' || item.isDemo === true) continue;
    if (item.replied || item.optedOut || item.closedWon) continue;
    const stage = safeNumber(item.followUpStage, 0, { min: 0, max: 3 });
    if (stage >= 3) continue;
    const anchorIso = item.sentAt;
    if (!anchorIso) continue;
    const hoursRequired = FOLLOWUP_HOURS[stage];
    const elapsedHours = (nowMs - new Date(anchorIso).getTime()) / (3600 * 1000);
    // Also require at least 6h spacing since previous follow-up so multiple stages never burst at once
    const sinceLastFuHours = item.lastFollowUpAt
      ? (nowMs - new Date(item.lastFollowUpAt).getTime()) / (3600 * 1000)
      : Infinity;
    if (elapsedHours >= hoursRequired && sinceLastFuHours >= 6) {
      due.push({ item, nextStage: stage + 1, hourMark: hoursRequired });
      if (due.length >= limit) break;
    }
  }

  if (due.length === 0) {
    return { ok: true, sentCount: 0, items: [] };
  }

  const agencyName = state.settings?.agencyName || 'Content Studio';
  const sentFollowUps = [];

  for (const entry of due) {
    normalizeInboxStatuses(state.inboxes || []);
    const inbox = (state.inboxes || []).find((i) => i.status === 'SENDING NOW');
    if (!inbox) break;

    const { item, nextStage, hourMark } = entry;
    const linkedLead = (state.leads || []).find((l) => String(l.email || '').toLowerCase() === String(item.email || '').toLowerCase());
    const fu = buildValueAddFollowUpEmail({
      item,
      lead: linkedLead,
      stage: nextStage,
      plans: state.plans,
      settings: state.settings
    });

    const delivery = await deliverEmailWithRelayFailover({
      fromEmail: inbox.email,
      fromName: agencyName,
      toEmail: item.email,
      subject: fu.subject,
      body: fu.body,
      preferredTransport: inbox.transport || '',
      env,
      simulate,
      fetchFn
    });

    if (delivery.ok) {
      const nowIso = new Date(nowMs).toISOString();
      inbox.sentToday += 1;
      item.followUpStage = nextStage;
      item.lastFollowUpAt = nowIso;
      const fuRec = recordOutreachLog(state, {
        sentAt: nowIso,
        leadId: linkedLead?.id || item.leadId || '',
        brandName: item.name || linkedLead?.name || item.email,
        recipientEmail: item.email,
        handle: linkedLead?.handle || item.handle || '',
        niche: item.niche || linkedLead?.niche || 'D2C Brand',
        market: item.market || linkedLead?.market || 'IN',
        channel: `Follow-Up #${nextStage}`,
        sentFromInbox: inbox.email,
        status: 'FOLLOWUP_SENT',
        followUpStage: nextStage,
        emailSubject: fu.subject,
        emailBody: fu.body,
        sampleType: 'Inline Free Sample Hook',
        painPointBrief: linkedLead?.painPointBrief || item.painPointBrief || null,
        sampleContent: extractSampleContentFromPack(null, fu.body),
        transport: delivery.transport,
        messageId: delivery.messageId,
        isDemo: Boolean(simulate || item.isDemo)
      });
      if (!Array.isArray(item.followUpHistory)) item.followUpHistory = [];
      item.followUpHistory.push({
        stage: nextStage,
        sentAt: nowIso,
        subject: fu.subject,
        body: fu.body,
        outreachLogId: fuRec?.id || ''
      });
      item.lastOutreachLogId = fuRec?.id || item.lastOutreachLogId || '';
      item.emailSubject = fu.subject;
      item.emailBody = fu.body;
      sentFollowUps.push({
        outreachLogId: fuRec?.id || '',
        email: item.email,
        hourMark,
        stage: nextStage,
        subject: fu.subject,
        bodyPreview: fu.body,
        transport: delivery.transport
      });
      normalizeInboxStatuses(state.inboxes || []);
    } else if (delivery.error) {
      recordOutreachLog(state, {
        sentAt: new Date(nowMs).toISOString(),
        leadId: linkedLead?.id || item.leadId || '',
        brandName: item.name || linkedLead?.name || item.email,
        recipientEmail: item.email,
        handle: linkedLead?.handle || item.handle || '',
        niche: item.niche || linkedLead?.niche || 'D2C Brand',
        market: item.market || linkedLead?.market || 'IN',
        channel: `Follow-Up #${nextStage}`,
        sentFromInbox: inbox.email,
        status: 'FAILED',
        followUpStage: nextStage,
        emailSubject: fu.subject,
        emailBody: fu.body,
        painPointBrief: linkedLead?.painPointBrief || item.painPointBrief || null,
        sampleType: 'None',
        errorDetail: delivery.error,
        transport: delivery.transport,
        isDemo: Boolean(simulate || item.isDemo)
      });
    }
  }

  if (sentFollowUps.length > 0) {
    const fuAgent = (state.executionAgents || []).find((a) => a.id === 'exec-followup');
    if (fuAgent) {
      fuAgent.runsToday = safeNumber(fuAgent.runsToday, 0) + sentFollowUps.length;
      fuAgent.lastRunAt = new Date(nowMs).toISOString();
      fuAgent.outputSummary = `[${state.strategyDirective?.id}] Dispatched ${sentFollowUps.length} value-add follow-up(s) (+6h/+18h/+30h sequence).`;
    }
  }

  return { ok: true, sentCount: sentFollowUps.length, items: sentFollowUps };
}

/**
 * Runs one full Autonomous Auto-Pilot cycle (background timer + external cron pings):
 * 1. Auto-resets daily inbox caps when a new calendar date begins.
 * 2. Auto-heals transient transport circuits.
 * 3. Resolves Dual-Market Smart Schedule (`AUTO_TIMEZONE` -> IST 10 PM–6 AM Global USD; IST 9 AM–6 PM India UPI).
 * 4. Auto-Hunts fresh real businesses in the active market window when pending queue is empty.
 * 5. Dispatches due +6h / +18h / +30h value-add follow-ups AND pain-point cold emails with 2-page Preview PDFs.
 */
export async function runAutoPilotCycle({
  state,
  env = {},
  fetchFn = globalThis.fetch,
  lookupFn,
  forceResetCaps = false,
  bypassInterval = false,
  forceHunt = false,
  nowMs = Date.now()
}) {
  const now = new Date(nowMs);
  const nowIso = now.toISOString();
  const todayDate = nowIso.slice(0, 10);
  const marketWindow = resolveActiveMarketWindow({ marketMode: state.settings?.marketMode || 'AUTO_TIMEZONE', now });

  if (!state.autoPilot) {
    state.autoPilot = {
      enabled: false,
      autoHuntEnabled: true,
      autoFollowUpEnabled: true,
      autoReplyEnabled: true,
      intervalMinutes: 15,
      batchSizePerRun: 3,
      huntCursor: 0,
      lastRunAt: null,
      lastHuntAt: null,
      lastCapResetDate: todayDate,
      lastRunSummary: 'Auto-Pilot initialized.',
      totalAutoSent: 0,
      totalFollowUpsSent: 0,
      totalAutoHunted: 0
    };
  }

  let capsReset = false;
  if (forceResetCaps || state.autoPilot.lastCapResetDate !== todayDate) {
    resetDailyInboxCaps(state);
    state.autoPilot.lastCapResetDate = todayDate;
    capsReset = true;
  }

  const heal = autoHealEmailSystem(state);

  if (state.settings?.appMode !== 'live') {
    return { skipped: true, reason: 'TRY_DEMO_MODE', marketWindow, capsReset, heal, sentCount: 0, followUpsSent: 0, huntedCount: 0 };
  }
  if (!state.autoPilot.enabled) {
    return { skipped: true, reason: 'AUTOPILOT_PAUSED', marketWindow, capsReset, heal, sentCount: 0, followUpsSent: 0, huntedCount: 0 };
  }

  const intervalMs = safeNumber(state.autoPilot.intervalMinutes, 15, { min: 5, max: 180 }) * 60 * 1000;
  if (!bypassInterval && state.autoPilot.lastRunAt) {
    const elapsed = nowMs - new Date(state.autoPilot.lastRunAt).getTime();
    if (elapsed < intervalMs) {
      return {
        skipped: true,
        reason: 'INTERVAL_COOLDOWN',
        nextRunInSec: Math.ceil((intervalMs - elapsed) / 1000),
        marketWindow,
        capsReset,
        heal,
        sentCount: 0,
        followUpsSent: 0,
        huntedCount: 0
      };
    }
  }

  const batchCap = safeNumber(state.autoPilot.batchSizePerRun, 3, { min: 1, max: 15 });
  let pending = collectPendingRealRecipients(state, batchCap);
  let huntedCount = 0;

  // Step A: Dual-Market Smart Auto-Hunt matching active IST window (`GLOBAL_USD` vs `INDIA_UPI`)
  const huntCooldownElapsed = !state.autoPilot.lastHuntAt
    || (nowMs - new Date(state.autoPilot.lastHuntAt).getTime()) >= 30 * 60 * 1000;
  if (pending.length === 0 && state.autoPilot.autoHuntEnabled !== false && (forceHunt || huntCooldownElapsed)) {
    const preferredCountries = new Set(marketWindow.targetCountries);
    const activeHunts = (state.parallelHunts || []).filter((h) => h.status === 'RUNNING');
    const windowHunts = activeHunts.filter((h) => preferredCountries.has(String(h.country || '').toUpperCase()));
    const pool = windowHunts.length > 0 ? windowHunts : activeHunts;
    const chosenHunt = pool.length > 0
      ? pool[safeNumber(state.autoPilot.huntCursor, 0) % pool.length]
      : null;
    try {
      const huntRes = await runLiveLeadHunt({
        state,
        huntId: chosenHunt?.id || 'ALL',
        country: chosenHunt?.country || marketWindow.targetCountries[0],
        maxLeads: 6,
        env,
        fetchFn,
        lookupFn
      });
      huntedCount = huntRes?.totalDiscovered || 0;
      pending = collectPendingRealRecipients(state, batchCap);
    } catch {
      // Keep cycle resilient if external search times out
    }
  }

  // Step B: Dispatch Due +6h / +18h / +30h Value-Add Follow-Ups
  let followUpRes = { sentCount: 0, items: [] };
  if (state.autoPilot.autoFollowUpEnabled !== false) {
    followUpRes = await dispatchFollowUpEmails({
      state,
      maxCount: Math.min(batchCap, 3),
      env,
      simulate: false,
      nowMs,
      fetchFn
    });
    if (followUpRes.sentCount > 0) {
      state.autoPilot.totalFollowUpsSent = safeNumber(state.autoPilot.totalFollowUpsSent, 0) + followUpRes.sentCount;
    }
  }

  if (pending.length === 0 && followUpRes.sentCount === 0) {
    state.autoPilot.lastRunAt = nowIso;
    const hasSearch = Boolean(env?.SERPER_API_KEY || env?.TAVILY_API_KEY);
    state.autoPilot.lastRunSummary = huntedCount > 0
      ? `[${marketWindow.activeMarket}] Auto-Hunted ${huntedCount} real brand(s) into Manual DM Queue; waiting for new email targets.`
      : `[${marketWindow.activeMarket}] Auto-Pilot active (${hasSearch ? 'Serper/Tavily LIVE' : 'Directory mode'}) — click Run Live Hunt or paste emails to feed next batch.`;
    return {
      skipped: true,
      reason: 'NO_PENDING_RECIPIENTS',
      marketWindow,
      capsReset,
      heal,
      sentCount: 0,
      followUpsSent: 0,
      huntedCount
    };
  }

  let report = { sentCount: 0, failoverCount: 0, error: '' };
  if (pending.length > 0) {
    report = await dispatchEmailBatch({
      state,
      batchSize: pending.length,
      recipients: pending,
      env,
      simulate: false,
      fetchFn
    });
  }

  state.autoPilot.lastRunAt = nowIso;
  state.autoPilot.totalAutoSent = safeNumber(state.autoPilot.totalAutoSent, 0) + report.sentCount;
  const parts = [];
  if (huntedCount > 0) parts.push(`hunted ${huntedCount} real lead(s)`);
  if (report.sentCount > 0) parts.push(`sent ${report.sentCount} live email(s) + Preview PDF`);
  if (followUpRes.sentCount > 0) parts.push(`sent ${followUpRes.sentCount} value follow-up(s)`);
  state.autoPilot.lastRunSummary = parts.length > 0
    ? `Auto-Pilot [${marketWindow.activeMarket}] (${nowIso.slice(11, 16)} UTC): ${parts.join(' · ')}.`
    : `Auto-Pilot [${marketWindow.activeMarket}] attempted ${pending.length} email(s) — ${report.error || 'all inboxes capped or relay error'}.`;

  return {
    skipped: false,
    marketWindow,
    capsReset,
    heal,
    report,
    sentCount: report.sentCount,
    followUpsSent: followUpRes.sentCount,
    huntedCount
  };
}

/**
 * Auto-heals stalled leads and circuit-broken inboxes after temporary transport timeouts.
 */
export function autoHealEmailSystem(state) {
  let healedInboxes = 0;
  for (const inbox of state.inboxes) {
    if (inbox.status === 'CIRCUIT OPEN' || inbox.consecutiveFailures > 0) {
      inbox.consecutiveFailures = 0;
      inbox.lastError = '';
      inbox.health = Math.min(98, Math.max(85, inbox.health + 10));
      healedInboxes += 1;
    }
  }
  const healedQueuedLeads = state.stalledEmailQueue.length;
  state.stalledEmailQueue = [];
  normalizeInboxStatuses(state.inboxes);

  if (healedInboxes > 0 || healedQueuedLeads > 0) {
    state.emailFailoverLog.unshift({
      at: new Date().toISOString(),
      event: 'AUTO_HEAL_COMPLETE',
      fromInbox: 'Circuit Guard',
      toInbox: state.inboxes.find((i) => i.status === 'SENDING NOW')?.label || 'Queue',
      detail: `Auto-healed ${healedInboxes} inbox circuit(s) and released ${healedQueuedLeads} parked lead(s).`
    });
    state.emailFailoverLog = state.emailFailoverLog.slice(0, 60);
  }
  return { healedInboxes, healedQueuedLeads, inboxes: state.inboxes };
}

export function resetDailyInboxCaps(state) {
  for (const inbox of state.inboxes) {
    inbox.sentToday = 0;
    inbox.cooldownUntil = null;
    inbox.consecutiveFailures = 0;
    inbox.lastError = '';
  }
  normalizeInboxStatuses(state.inboxes);
  state.emailFailoverLog.unshift({
    at: new Date().toISOString(),
    event: 'DAILY_CAP_RESET',
    fromInbox: 'All Inboxes',
    toInbox: state.inboxes[0]?.label || 'Inbox #1',
    detail: `Reset daily send counters across ${state.inboxes.length} inbox(es) for the new cycle.`
  });
  state.emailFailoverLog = state.emailFailoverLog.slice(0, 60);
  return state.inboxes;
}
