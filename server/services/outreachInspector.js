import crypto from 'node:crypto';
import { safeNumber } from '../lib/security.js';
import { findPlanOrFocus } from './aiCoach.js';
import { buildTwoPagePreviewPack } from './fulfillmentAgent.js';
import { generateLuxuryVectorPdfBuffer } from './pdfGenerator.js';

export const LEGACY_FALLBACK_NOTICE = 'Sent before inspector logging enabled — metadata only';
const MAX_OUTREACH_LOGS = 500;

function scrubSecretStrings(text) {
  return String(text || '')
    .replace(/(?:sk|pk|cfsk|xkeysib|AIza|re)_[A-Za-z0-9_\-]{12,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{16,}/gi, 'Bearer [REDACTED]');
}

export function mapTransportToChannel(transport = '', explicitChannel = '') {
  if (explicitChannel) return String(explicitChannel).trim();
  const t = String(transport || '').toLowerCase();
  if (t.includes('gas')) return 'Apps Script Relay';
  if (t.includes('brevo') || t.includes('resend') || t.includes('smtp') || t.includes('sim')) return 'Cold Email API';
  return 'Cold Email API';
}

/**
 * Extracts crisp structured sample copy + copy-paste plain text from a
 * 2-Page Preview Pack or Fulfillment Package so the Inspector displays the
 * exact sample deliverables alongside the exact email sent.
 */
export function extractSampleContentFromPack(pack = null, fallbackHook = '') {
  if (!pack || typeof pack !== 'object') {
    const cleanHook = String(fallbackHook || '').trim();
    if (!cleanHook) return null;
    return {
      productDescriptions: [],
      captionsAndHooks: [cleanHook],
      paidAds: [],
      whatsappScript: '',
      hashtags: '',
      plainText: cleanHook
    };
  }

  const v22 = pack.v22 && typeof pack.v22 === 'object' ? pack.v22 : {};

  // 1. CRO Product Descriptions (supports v22.croCopy, top-level productDescriptions, legacy deliverables, and brandProfile.products)
  const rawProds = [
    ...(Array.isArray(v22.croCopy?.productDescriptions) ? v22.croCopy.productDescriptions : []),
    ...(Array.isArray(pack.productDescriptions) ? pack.productDescriptions : []),
    ...(Array.isArray(pack.deliverables?.descriptions) ? pack.deliverables.descriptions : [])
  ];
  let productDescriptions = rawProds.slice(0, 3).map((p) => {
    if (typeof p === 'string') return p.trim();
    const title = p.title || p.name || 'Flagship Product';
    const headline = p.headline ? ` — ${p.headline}` : '';
    const body = p.copy || p.description || p.text || '';
    return `${title}${headline}\n${body}`.trim();
  }).filter(Boolean);

  if (productDescriptions.length === 0 && Array.isArray(pack.brandProfile?.products) && pack.brandProfile.products.length > 0) {
    productDescriptions = pack.brandProfile.products.slice(0, 2).map((p) => {
      const price = p.price ? ` (${p.price})` : '';
      const lines = [
        `${p.name || 'Signature Product'}${price}`,
        p.key_ingredients_or_features ? `Key Craft / Features: ${p.key_ingredients_or_features}` : '',
        p.pain_point_solved ? `Solves: ${p.pain_point_solved}` : '',
        p.usp ? `Conversion Edge: ${p.usp}` : ''
      ].filter(Boolean);
      return lines.join('\n');
    }).filter(Boolean);
  }

  // 2. Viral Reels Scripts & High-Converting Captions (supports v22.reelsScripts & v22.captions + legacy top-level)
  const rawReels = [
    ...(Array.isArray(v22.reelsScripts) ? v22.reelsScripts : []),
    ...(Array.isArray(pack.reelsScripts) ? pack.reelsScripts : [])
  ];
  const reels = rawReels.slice(0, 3).map((r) => {
    const title = r.angle || r.title || r.id || 'Viral Reel Script';
    const hookVal = r.hook0to3s || r.hook || '';
    const visualVal = r.visualCue || r.visual || '';
    const scriptVal = r.spokenScriptAndOverlay || r.spokenScript || r.script || '';
    const ctaVal = r.cta || '';
    return [
      title,
      hookVal ? `Hook (0-3s): ${hookVal}` : '',
      visualVal ? `Visual Shot: ${visualVal}` : '',
      scriptVal ? `Script: ${scriptVal}` : '',
      ctaVal ? `CTA: ${ctaVal}` : ''
    ].filter(Boolean).join('\n');
  }).filter(Boolean);

  const rawCaptions = [
    ...(Array.isArray(v22.captions) ? v22.captions : []),
    ...(Array.isArray(pack.captions) ? pack.captions : []),
    ...(Array.isArray(pack.deliverables?.captionsAndHooks) ? pack.deliverables.captionsAndHooks : [])
  ];
  const captions = rawCaptions.slice(0, 3).map((c) => {
    if (typeof c === 'string') return c.trim();
    const angle = c.angle || c.id || '';
    const hook = c.hook ? `Hook: ${c.hook}` : '';
    const body = c.copy || c.caption || c.body || c.text || '';
    const cta = c.cta ? `CTA: ${c.cta}` : '';
    return [angle, hook, body, cta].filter(Boolean).join('\n');
  }).filter(Boolean);

  const captionsAndHooks = [...reels, ...captions].slice(0, 4);

  // 3. Direct-Response Paid Ads (PAS / AIDA)
  const rawAds = [
    ...(Array.isArray(v22.paidAds) ? v22.paidAds : []),
    ...(Array.isArray(pack.paidAds) ? pack.paidAds : [])
  ];
  const paidAds = rawAds.slice(0, 2).map((ad) => {
    const stage = [ad.funnelStage || ad.stage, ad.framework].filter(Boolean).join(' · ');
    const headline = ad.headline ? `Headline: ${ad.headline}` : '';
    const body = ad.primaryText || ad.body || ad.copy || '';
    const cta = ad.cta ? `CTA: ${ad.cta}` : '';
    return [stage, headline, body, cta].filter(Boolean).join('\n');
  }).filter(Boolean);

  // 4. WhatsApp / IG DM Sales-Closing Scripts
  const rawDms = [
    ...(Array.isArray(v22.dmPlaybook) ? v22.dmPlaybook : []),
    ...(Array.isArray(pack.dmClosingScripts) ? pack.dmClosingScripts : []),
    ...(Array.isArray(pack.whatsappScripts) ? pack.whatsappScripts : []),
    ...(Array.isArray(pack.deliverables?.salesScripts) ? pack.deliverables.salesScripts : [])
  ];
  const whatsappScript = rawDms.slice(0, 2).map((dm) => {
    if (typeof dm === 'string') return dm.trim();
    const header = dm.objective || dm.objection || dm.scenario || dm.id || 'DM Sales Script';
    const says = dm.customerSays ? `Prospect: ${dm.customerSays}` : '';
    const reply = dm.exactReply || dm.reply || dm.script || '';
    const nudge = dm.followUpNudge ? `Follow-Up Nudge: ${dm.followUpNudge}` : '';
    return [header, says, reply ? `Reply: ${reply}` : '', nudge].filter(Boolean).join('\n');
  }).filter(Boolean).join('\n\n').trim();

  // 5. Clean Bonus Niche Hashtags
  const adTags = rawAds.map((a) => a.hashtags).filter(Boolean).join(' ').split(/\s+/).filter((t) => t.startsWith('#'));
  const clusterTags = Array.isArray(pack.hashtagClusters)
    ? pack.hashtagClusters.flatMap((c) => (Array.isArray(c.tags) ? c.tags : (Array.isArray(c.hashtags) ? c.hashtags : [])))
    : (pack.hashtagClusters && typeof pack.hashtagClusters === 'object'
        ? Object.values(pack.hashtagClusters).flatMap((v) => (Array.isArray(v) ? v : []))
        : []);
  const topTags = Array.isArray(pack.hashtags)
    ? pack.hashtags
    : (Array.isArray(pack.deliverables?.hashtags) ? pack.deliverables.hashtags : []);
  const hashtags = [...new Set([...adTags, ...clusterTags, ...topTags].map((t) => String(t || '').trim()).filter(Boolean))].slice(0, 18).join(' ').trim();

  const sections = [];
  if (productDescriptions.length > 0) {
    sections.push(`=== SAMPLE CRO PRODUCT SPOTLIGHT ===\n${productDescriptions.join('\n\n')}`);
  }
  if (captionsAndHooks.length > 0) {
    sections.push(`=== SAMPLE VIRAL REELS HOOKS & CAPTIONS ===\n${captionsAndHooks.join('\n\n')}`);
  }
  if (paidAds.length > 0) {
    sections.push(`=== SAMPLE DIRECT-RESPONSE PAID AD ===\n${paidAds.join('\n\n')}`);
  }
  if (whatsappScript) {
    sections.push(`=== SAMPLE WHATSAPP / DM CLOSING SCRIPTS ===\n${whatsappScript}`);
  }
  if (hashtags) {
    sections.push(`=== BONUS NICHE HASHTAGS ===\n${hashtags}`);
  }

  return {
    productDescriptions,
    captionsAndHooks,
    paidAds,
    whatsappScript,
    hashtags,
    plainText: sections.join('\n\n').trim() || String(fallbackHook || '').trim()
  };
}

/**
 * Builds clean, secret-scrubbed personalization hooks / pain-point notes array
 * from either inspector brief format ({ diagnosis, gaps, quickWin }) or lead brief
 * format ({ brand_observation, revenue_leaks, tailored_angle }), plus explicit notes.
 */
export function extractPersonalizationNotes(painPointBrief = null, explicitNotes = null) {
  const notes = [];
  const push = (val) => {
    const clean = scrubSecretStrings(val || '').trim();
    if (clean && !notes.includes(clean)) notes.push(clean);
  };

  if (Array.isArray(explicitNotes)) {
    for (const n of explicitNotes) push(n);
  } else if (typeof explicitNotes === 'string' && explicitNotes.trim()) {
    push(explicitNotes);
  }

  if (painPointBrief && typeof painPointBrief === 'object') {
    if (painPointBrief.brand_observation) push(painPointBrief.brand_observation);
    if (painPointBrief.diagnosis) push(painPointBrief.diagnosis);
    else if (painPointBrief.summary) push(painPointBrief.summary);

    const list = Array.isArray(painPointBrief.gaps)
      ? painPointBrief.gaps
      : (Array.isArray(painPointBrief.revenue_leaks) ? painPointBrief.revenue_leaks : []);
    for (const g of list) push(g);

    if (painPointBrief.quickWin) push(`Quick Win: ${painPointBrief.quickWin}`);
    else if (painPointBrief.tailored_angle) push(`Angle: ${painPointBrief.tailored_angle}`);
  } else if (typeof painPointBrief === 'string' && painPointBrief.trim()) {
    push(painPointBrief);
  }

  return notes.slice(0, 12);
}

/**
 * Persists a clean, secret-free outreach record into `state.outreachLogs`.
 */
export function recordOutreachLog(state, entry = {}) {
  if (!state || typeof state !== 'object') return null;
  if (!Array.isArray(state.outreachLogs)) state.outreachLogs = [];

  const id = String(entry.id || `out-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`).trim();
  const sentAt = entry.sentAt || new Date().toISOString();
  const market = String(entry.market || 'IN').toUpperCase();
  const validMarket = ['IN', 'US', 'UK', 'UAE', 'EU'].includes(market) ? market : 'IN';
  const rawStatus = String(entry.status || 'SENT').toUpperCase();
  const validStatus = ['SENT', 'REPLIED', 'BOUNCED', 'FAILED', 'FOLLOWUP_SENT'].includes(rawStatus)
    ? rawStatus
    : 'SENT';

  const sampleType = String(entry.sampleType || 'None').trim() || 'None';
  const attachedFilename = String(entry.attachedFilename || entry.attachmentName || '').trim().slice(0, 160);
  const hasPdfSample = sampleType === '2-Page Custom Preview PDF' || Boolean(attachedFilename) || Boolean(entry.samplePdfUrl) || Boolean(entry.attachmentUrl);

  const rawBrief = entry.painPointBrief;
  const painPointBrief = rawBrief && typeof rawBrief === 'object'
    ? {
        diagnosis: scrubSecretStrings(rawBrief.diagnosis || rawBrief.summary || rawBrief.brand_observation || ''),
        gaps: Array.isArray(rawBrief.gaps)
          ? rawBrief.gaps.map((g) => scrubSecretStrings(g)).slice(0, 8)
          : (Array.isArray(rawBrief.revenue_leaks)
              ? rawBrief.revenue_leaks.map((g) => scrubSecretStrings(g)).slice(0, 8)
              : []),
        quickWin: scrubSecretStrings(rawBrief.quickWin || rawBrief.tailored_angle || '')
      }
    : (typeof rawBrief === 'string' && rawBrief.trim()
        ? { diagnosis: scrubSecretStrings(rawBrief.trim()), gaps: [], quickWin: '' }
        : null);

  const resolvedPdfUrl = entry.samplePdfUrl || entry.attachmentUrl
    ? String(entry.samplePdfUrl || entry.attachmentUrl).trim()
    : (hasPdfSample ? `/api/outreach-inspector/${encodeURIComponent(id)}/sample.pdf` : '');
  const personalizationNotes = extractPersonalizationNotes(rawBrief, entry.personalizationNotes);

  const record = {
    id,
    sentAt,
    leadId: String(entry.leadId || '').trim(),
    brandName: String(entry.brandName || 'Brand Prospect').trim().slice(0, 120),
    recipientEmail: String(entry.recipientEmail || '').trim().toLowerCase().slice(0, 160),
    handle: String(entry.handle || '').trim().slice(0, 120),
    niche: String(entry.niche || 'D2C Brand').trim().slice(0, 100),
    market: validMarket,
    channel: mapTransportToChannel(entry.transport, entry.channel),
    sentFromInbox: String(entry.sentFromInbox || '').trim().toLowerCase().slice(0, 160),
    status: validStatus,
    followUpStage: safeNumber(entry.followUpStage, 0, { min: 0, max: 10 }),
    emailSubject: scrubSecretStrings(entry.emailSubject || '').slice(0, 300),
    emailBody: scrubSecretStrings(entry.emailBody || '').slice(0, 50000),
    personalizationNotes,
    sampleType,
    painPointBrief,
    sampleContent: entry.sampleContent || null,
    samplePdfUrl: resolvedPdfUrl,
    attachmentUrl: resolvedPdfUrl,
    attachedFilename,
    attachmentName: attachedFilename,
    transport: String(entry.transport || '').trim().slice(0, 60),
    messageId: String(entry.messageId || '').trim().slice(0, 120),
    errorDetail: scrubSecretStrings(entry.errorDetail || '').slice(0, 400),
    brandProfile: entry.brandProfile || null,
    isDemo: Boolean(entry.isDemo)
  };

  state.outreachLogs.unshift(record);
  if (state.outreachLogs.length > MAX_OUTREACH_LOGS) {
    state.outreachLogs = state.outreachLogs.slice(0, MAX_OUTREACH_LOGS);
  }
  return record;
}

/**
 * Updates matching outreach records to `REPLIED` when an inbound reply webhook fires.
 */
export function markOutreachLogReplied(state, { email = '', leadId = '', replySnippet = '' } = {}) {
  if (!state || !Array.isArray(state.outreachLogs)) return 0;
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanLeadId = String(leadId || '').trim();
  if (!cleanEmail && !cleanLeadId) return 0;

  let updated = 0;
  const nowIso = new Date().toISOString();
  for (const log of state.outreachLogs) {
    const emailMatch = cleanEmail && String(log.recipientEmail || '').toLowerCase() === cleanEmail;
    const leadMatch = cleanLeadId && log.leadId && log.leadId === cleanLeadId;
    if (emailMatch || leadMatch) {
      log.status = 'REPLIED';
      log.repliedAt = nowIso;
      if (replySnippet) log.replySnippet = scrubSecretStrings(replySnippet).slice(0, 280);
      updated += 1;
    }
  }
  return updated;
}

/**
 * Collects unified outreach logs newest-first, seamlessly including backward-compatible
 * legacy records from `emailOutboxQueue` that were sent before inspector logging existed.
 */
export function collectUnifiedOutreachLogs(state, { hideDemo = false } = {}) {
  const logs = Array.isArray(state?.outreachLogs) ? state.outreachLogs : [];
  const unified = [];
  const seenKey = new Set();

  for (const item of logs) {
    if (!item || typeof item !== 'object') continue;
    if (hideDemo && item.isDemo === true) continue;
    const key = `${String(item.recipientEmail || '').toLowerCase()}::${String(item.sentAt || '').slice(0, 16)}`;
    seenKey.add(key);

    const hasPdf = item.sampleType === '2-Page Custom Preview PDF' || Boolean(item.attachedFilename) || Boolean(item.samplePdfUrl);
    const sc = item.sampleContent;
    const hasStructuredSample = Boolean(
      sc && (
        (sc.productDescriptions || []).length > 0 ||
        (sc.captionsAndHooks || []).length > 0 ||
        (sc.paidAds || []).length > 0 ||
        sc.whatsappScript ||
        sc.hashtags
      )
    );
    let resolvedSampleContent = sc || null;
    if (hasPdf && !hasStructuredSample) {
      const mkt = String(item.market || 'IN').toUpperCase();
      const cur = mkt === 'IN' ? 'INR' : 'USD';
      const plan = findPlanOrFocus(state?.plans || [], null, cur);
      const hydratedPack = buildTwoPagePreviewPack({
        lead: {
          name: item.brandName || 'Brand Prospect',
          niche: item.niche || 'D2C Brand',
          market: mkt,
          currency: cur,
          handle: item.handle || item.recipientEmail || '',
          painPointBrief: item.painPointBrief || null
        },
        plan,
        directive: state?.strategyDirective || null,
        brandProfile: item.brandProfile || null
      });
      resolvedSampleContent = extractSampleContentFromPack(hydratedPack);
    }

    const resolvedPdfUrl = item.samplePdfUrl || item.attachmentUrl || (hasPdf
      ? `/api/outreach-inspector/${encodeURIComponent(item.id)}/sample.pdf`
      : '');
    const resolvedAttachName = item.attachmentName || item.attachedFilename || '';
    const resolvedNotes = Array.isArray(item.personalizationNotes) && item.personalizationNotes.length > 0
      ? item.personalizationNotes
      : extractPersonalizationNotes(item.painPointBrief);

    unified.push({
      ...item,
      followUpStage: safeNumber(item.followUpStage, 0, { min: 0, max: 10 }),
      personalizationNotes: resolvedNotes,
      sampleContent: resolvedSampleContent,
      samplePdfUrl: resolvedPdfUrl,
      attachmentUrl: resolvedPdfUrl,
      attachedFilename: resolvedAttachName,
      attachmentName: resolvedAttachName
    });
  }

  // Backward compatibility: surface older `emailOutboxQueue` sent rows missing from `outreachLogs`
  for (const ob of state?.emailOutboxQueue || []) {
    if (!ob || ob.status !== 'Sent') continue;
    if (hideDemo && ob.isDemo === true) continue;
    const email = String(ob.email || '').toLowerCase().trim();
    const sentAt = ob.sentAt || ob.addedAt || new Date().toISOString();
    const key = `${email}::${String(sentAt).slice(0, 16)}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    const legacyId = ob.outreachLogId || `legacy-${ob.id || crypto.createHash('md5').update(key).digest('hex').slice(0, 8)}`;
    const hasBody = Boolean(ob.emailBody && String(ob.emailBody).trim());
    const attachName = ob.attachmentName || (ob.previewPdfAttached ? `${String(ob.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-2page-sales-preview.pdf` : '');
    const attachUrl = ob.attachmentUrl || (ob.previewPdfAttached ? `/api/outreach-inspector/${encodeURIComponent(legacyId)}/sample.pdf` : '');
    unified.push({
      id: legacyId,
      sentAt,
      leadId: ob.leadId || '',
      brandName: ob.name || 'Prospect Brand',
      recipientEmail: email,
      handle: ob.handle || '',
      niche: ob.niche || 'D2C Brand',
      market: String(ob.market || 'IN').toUpperCase(),
      channel: mapTransportToChannel(ob.transport, ''),
      sentFromInbox: ob.sentFrom || '',
      status: ob.replied ? 'REPLIED' : 'SENT',
      followUpStage: safeNumber(ob.followUpStage, 0, { min: 0, max: 10 }),
      emailSubject: ob.emailSubject || ob.subject || `Outreach to ${ob.name || email}`,
      emailBody: hasBody ? ob.emailBody : LEGACY_FALLBACK_NOTICE,
      personalizationNotes: Array.isArray(ob.personalizationNotes) && ob.personalizationNotes.length > 0
        ? ob.personalizationNotes
        : extractPersonalizationNotes(ob.painPointBrief),
      sampleType: ob.previewPdfAttached ? '2-Page Custom Preview PDF' : 'None',
      painPointBrief: ob.painPointBrief || null,
      sampleContent: null,
      samplePdfUrl: attachUrl,
      attachmentUrl: attachUrl,
      attachedFilename: attachName,
      attachmentName: attachName,
      transport: ob.transport || '',
      messageId: ob.messageId || '',
      errorDetail: ob.lastError || '',
      legacyMetadataOnly: !hasBody,
      isDemo: Boolean(ob.isDemo)
    });
  }

  unified.sort((a, b) => new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime());
  return unified;
}

export function hasAttachedSample(record) {
  if (!record) return false;
  return Boolean(
    (record.sampleType && record.sampleType !== 'None') ||
    record.samplePdfUrl ||
    record.attachedFilename ||
    (record.sampleContent && (record.sampleContent.plainText || (record.sampleContent.captionsAndHooks || []).length > 0))
  );
}

/**
 * Filtered, paginated query for `GET /api/outreach-inspector`.
 */
export function queryOutreachInspector(state, filters = {}) {
  const hideDemo = filters.hideDemo === true || String(filters.hideDemo || '').toLowerCase() === 'true';
  const all = collectUnifiedOutreachLogs(state, { hideDemo });

  const summary = {
    totalSent: all.filter((r) => r.status !== 'FAILED' && r.status !== 'BOUNCED').length,
    withSamples: all.filter((r) => hasAttachedSample(r)).length,
    repliedCount: all.filter((r) => r.status === 'REPLIED').length,
    failedCount: all.filter((r) => r.status === 'FAILED' || r.status === 'BOUNCED').length
  };

  let filtered = all;
  const search = String(filters.search || filters.q || '').trim().toLowerCase();
  const market = String(filters.market || '').trim().toUpperCase();
  const status = String(filters.status || '').trim().toUpperCase();
  const channel = String(filters.channel || '').trim().toLowerCase();
  const withSample = filters.withSample === true || String(filters.withSample || '').toLowerCase() === 'true';

  if (search) {
    filtered = filtered.filter((r) => {
      const hay = `${r.brandName || ''} ${r.recipientEmail || ''} ${r.handle || ''} ${r.niche || ''} ${r.emailSubject || ''} ${r.sentFromInbox || ''} ${r.channel || ''}`.toLowerCase();
      return hay.includes(search);
    });
  }
  if (market && market !== 'ALL') {
    filtered = filtered.filter((r) => String(r.market || '').toUpperCase() === market);
  }
  if (status && status !== 'ALL') {
    filtered = filtered.filter((r) => String(r.status || '').toUpperCase() === status);
  }
  if (channel && channel !== 'all') {
    filtered = filtered.filter((r) => String(r.channel || '').toLowerCase().includes(channel));
  }
  if (withSample) {
    filtered = filtered.filter((r) => hasAttachedSample(r));
  }

  const page = safeNumber(filters.page, 1, { min: 1, max: 10000 });
  const limit = safeNumber(filters.limit, 20, { min: 1, max: 100 });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;
  const items = filtered.slice(offset, offset + limit);

  return {
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    summary
  };
}

export function findOutreachLogById(state, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const all = collectUnifiedOutreachLogs(state, { hideDemo: false });
  return all.find((r) => r.id === cleanId) || null;
}

/**
 * Generates or streams the exact 2-Page Custom Brand Preview PDF on demand for an outreach record.
 */
export async function generateOutreachSamplePdf(state, record) {
  const market = String(record.market || 'IN').toUpperCase();
  const currency = market === 'IN' ? 'INR' : 'USD';
  const plan = findPlanOrFocus(state.plans, null, currency);
  const linkedLead = (state.leads || []).find((l) =>
    (record.leadId && l.id === record.leadId) ||
    (record.recipientEmail && String(l.email || '').toLowerCase() === String(record.recipientEmail || '').toLowerCase())
  );

  const leadLike = {
    ...(linkedLead || {}),
    name: record.brandName || linkedLead?.name || 'Client Brand',
    niche: record.niche || linkedLead?.niche || 'D2C Brand',
    market,
    currency,
    handle: record.handle || linkedLead?.handle || record.recipientEmail || '',
    email: record.recipientEmail || linkedLead?.email || '',
    painPointBrief: record.painPointBrief || linkedLead?.painPointBrief || null
  };

  const previewPack = buildTwoPagePreviewPack({
    lead: leadLike,
    plan,
    directive: state.strategyDirective,
    brandProfile: record.brandProfile || linkedLead?.brandProfile || null
  });

  const pdfBuf = await generateLuxuryVectorPdfBuffer({
    pkg: previewPack,
    mode: 'preview',
    settings: state.settings
  });

  const safeSlug = String(record.brandName || 'brand')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36) || 'brand';

  return {
    buffer: pdfBuf,
    filename: record.attachedFilename || `${safeSlug}-2page-sales-preview.pdf`
  };
}

/**
 * Builds rich demo outreach records (strictly tagged `isDemo: true`) so TRY/DEMO mode
 * showcases the Sent Emails & Samples Inspector cleanly and erases 100% on Clear Demo Data.
 */
export function buildDemoOutreachLogs(plans = [], settings = {}) {
  const now = Date.now();
  const inFocus = findPlanOrFocus(plans, null, 'INR');
  const usFocus = findPlanOrFocus(plans, null, 'USD');

  const packIn = buildTwoPagePreviewPack({
    lead: { name: 'Kora Loom Jaipur', niche: 'Handloom Ethnic Wear', market: 'IN', currency: 'INR', handle: '@koraloom.jaipur' },
    plan: inFocus
  });
  const packUs = buildTwoPagePreviewPack({
    lead: { name: 'Velvet Botanica Skincare', niche: 'Clean Shopify Skincare', market: 'US', currency: 'USD', handle: '@velvetbotanica' },
    plan: usFocus
  });

  return [
    {
      id: 'out-demo-101',
      sentAt: new Date(now - 22 * 60 * 1000).toISOString(),
      leadId: 'lead-101',
      brandName: 'Kora Loom Jaipur',
      recipientEmail: 'founder@koraloom.in',
      handle: '@koraloom.jaipur',
      niche: 'Handloom Ethnic Wear',
      market: 'IN',
      channel: 'Apps Script Relay',
      sentFromInbox: settings?.agencyName ? 'outreach@contentstudio.in' : 'outreach@contentstudio.in',
      status: 'REPLIED',
      followUpStage: 0,
      emailSubject: 'Free 2-Page Sales Sample for Kora Loom Jaipur — Fix Silent Instagram DMs',
      emailBody: `Namaste Kora Loom Jaipur team,\n\nI audited your ethnic wear catalog and noticed strong product photography, but most Instagram Reels lack a 3-second scroll-stopper hook and WhatsApp "Price?" replies aren't converting into instant UPI checkouts.\n\nTo prove quality upfront, I created a FREE 2-Page Custom Sales Preview PDF for Kora Loom Jaipur (attached) including:\n• 1 CRO Product Description rewrite\n• 2 Viral Hinglish Reels Hooks + Shot Cues\n• 1 Word-for-Word WhatsApp Price Objection Reply\n\nIf you love the sample, we can deliver the Complete AI Sales-Booster Pro Pack (${inFocus?.name || 'Pro Pack'} — ₹${inFocus?.price || 1499}) in 24 hours.\n\nReply "YES" and I'll share the instant 50% advance checkout link.\n\nBest,\n${settings?.agencyName || 'Content Studio'}`,
      personalizationNotes: [
        'High organic Reels views on handloom sarees, but 60%+ DM price inquiries drop off without structured Hinglish closing replies.',
        'Product descriptions list fabric specs without emotional festive-occasion hooks',
        'No 3-step WhatsApp follow-up after "Price?" inquiries',
        'Missing urgency CTA for limited artisan weaving batches',
        'Quick Win: Deploy 3-second comparison hook Reels + instant WhatsApp price-anchor script to double prepaid UPI conversions.'
      ],
      sampleType: '2-Page Custom Preview PDF',
      painPointBrief: {
        diagnosis: 'High organic Reels views on handloom sarees, but 60%+ DM price inquiries drop off without structured Hinglish closing replies.',
        gaps: [
          'Product descriptions list fabric specs without emotional festive-occasion hooks',
          'No 3-step WhatsApp follow-up after "Price?" inquiries',
          'Missing urgency CTA for limited artisan weaving batches'
        ],
        quickWin: 'Deploy 3-second comparison hook Reels + instant WhatsApp price-anchor script to double prepaid UPI conversions.'
      },
      sampleContent: extractSampleContentFromPack(packIn),
      samplePdfUrl: '/api/outreach-inspector/out-demo-101/sample.pdf',
      attachmentUrl: '/api/outreach-inspector/out-demo-101/sample.pdf',
      attachedFilename: 'kora-loom-jaipur-2page-sales-preview.pdf',
      attachmentName: 'kora-loom-jaipur-2page-sales-preview.pdf',
      transport: 'https_gas_relay',
      messageId: 'demo-msg-101',
      errorDetail: '',
      isDemo: true
    },
    {
      id: 'out-demo-102',
      sentAt: new Date(now - 95 * 60 * 1000).toISOString(),
      leadId: 'lead-102',
      brandName: 'Velvet Botanica Skincare',
      recipientEmail: 'growth@velvetbotanica.com',
      handle: '@velvetbotanica',
      niche: 'Clean Shopify Skincare',
      market: 'US',
      channel: 'Cold Email API',
      sentFromInbox: 'global@contentstudio.in',
      status: 'SENT',
      followUpStage: 0,
      emailSubject: 'Quick conversion teardown + free 2-page ad & Reels sample for Velvet Botanica',
      emailBody: `Hi Velvet Botanica team,\n\nLoved your clean botanical serum line on Shopify. Looking at your recent Reels and product pages, two quick revenue leaks stood out: top-of-funnel hooks start with product names instead of skin-barrier pain points, and product copy buries clinical ingredient proof below the fold.\n\nI attached a FREE 2-Page Custom Preview PDF crafted strictly for Velvet Botanica (1 CRO product page rewrite, 2 direct-response Meta/TikTok hooks, and an objection-handling DM script).\n\nWant the full AI Sales Accelerator Pack ($${usFocus?.price || 99} · 24-hour express delivery) built for your top SKUs?\n\nBest regards,\n${settings?.agencyName || 'Content Studio'}`,
      personalizationNotes: [
        'Strong brand aesthetic on Shopify, but Meta ad hooks and PDP hero copy under-index on concrete barrier-repair transformation proof.',
        'Cold video ads open on slow packaging pans rather than 3-second problem hooks',
        'Missing PAS direct-response retargeting copy for cart abandoners',
        'Instagram bio lacks direct bundle anchor CTA',
        'Quick Win: Swap top-of-funnel hook to skin-barrier pain angle + add benefit-first ingredient stack above the fold.'
      ],
      sampleType: '2-Page Custom Preview PDF',
      painPointBrief: {
        diagnosis: 'Strong brand aesthetic on Shopify, but Meta ad hooks and PDP hero copy under-index on concrete barrier-repair transformation proof.',
        gaps: [
          'Cold video ads open on slow packaging pans rather than 3-second problem hooks',
          'Missing PAS direct-response retargeting copy for cart abandoners',
          'Instagram bio lacks direct bundle anchor CTA'
        ],
        quickWin: 'Swap top-of-funnel hook to skin-barrier pain angle + add benefit-first ingredient stack above the fold.'
      },
      sampleContent: extractSampleContentFromPack(packUs),
      samplePdfUrl: '/api/outreach-inspector/out-demo-102/sample.pdf',
      attachmentUrl: '/api/outreach-inspector/out-demo-102/sample.pdf',
      attachedFilename: 'velvet-botanica-2page-sales-preview.pdf',
      attachmentName: 'velvet-botanica-2page-sales-preview.pdf',
      transport: 'brevo_api',
      messageId: 'demo-msg-102',
      errorDetail: '',
      isDemo: true
    }
  ];
}
