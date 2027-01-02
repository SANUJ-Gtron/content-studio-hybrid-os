import { safeDivide, safeNumber } from '../lib/security.js';
import { findPlanOrFocus, formatMoney } from './aiCoach.js';
import { calculateClientFinancials, computeCrmKpis } from './crmService.js';
import { ensureClientPortalFields, buildClientPortalUrl } from './dealPipeline.js';
import { collectUnifiedOutreachLogs, findOutreachLogById, hasAttachedSample, LEGACY_FALLBACK_NOTICE } from './outreachInspector.js';

export function resolvePortalStageFromClient(client = {}) {
  if (client.finalPaid) return 'FINAL_PAID_UNLOCKED';
  if (!client.advancePaid) return 'AWAITING_ADVANCE';
  if (!client.briefSubmitted && !client.deliveryPackage) return 'ADVANCE_PAID_AWAITING_BRIEF';
  return 'DEMO_PREVIEW_READY';
}

function findLinkedEmails(state, { leadId = '', email = '', handle = '', brandName = '' } = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanHandle = String(handle || '').trim().toLowerCase().replace(/^@+/, '');
  const cleanBrand = String(brandName || '').trim().toLowerCase();
  const all = collectUnifiedOutreachLogs(state, { hideDemo: false });
  return all
    .filter((log) => {
      if (leadId && log.leadId && log.leadId === leadId) return true;
      if (cleanEmail && String(log.recipientEmail || '').toLowerCase() === cleanEmail) return true;
      if (cleanHandle && String(log.handle || '').toLowerCase().replace(/^@+/, '') === cleanHandle) return true;
      if (cleanBrand && String(log.brandName || '').toLowerCase() === cleanBrand) return true;
      return false;
    })
    .slice(0, 10)
    .map((log) => ({
      id: log.id,
      sentAt: log.sentAt,
      status: log.status,
      followUpStage: safeNumber(log.followUpStage, 0),
      recipientEmail: log.recipientEmail,
      sentFromInbox: log.sentFromInbox,
      emailSubject: log.emailSubject,
      attachmentName: log.attachmentName || log.attachedFilename || ''
    }));
}

/**
 * Secret-free unified detail resolver backing `GET /api/details/:entityType/:id`.
 * Supports: email (alias outbox), lead, client, inbox, agent, hunt, webhook, failover, plan, kpi.
 */
export function resolveEntityDetail(state, env = {}, rawType = '', rawId = '') {
  const entityType = String(rawType || '').trim().toLowerCase();
  const id = String(rawId || '').trim();
  if (!state || !entityType || !id) return null;

  // 1. Sent Email / Outreach / Outbox Queue Item
  if (entityType === 'email' || entityType === 'outbox') {
    const direct = findOutreachLogById(state, id);
    if (direct) {
      return {
        ...direct,
        attachmentName: direct.attachmentName || direct.attachedFilename || '',
        attachmentUrl: direct.attachmentUrl || direct.samplePdfUrl || '',
        followUpStage: safeNumber(direct.followUpStage, 0)
      };
    }

    const ob = (state.emailOutboxQueue || []).find(
      (x) => x.id === id || (x.outreachLogId && x.outreachLogId === id)
    );
    if (ob) {
      if (ob.outreachLogId) {
        const linked = findOutreachLogById(state, ob.outreachLogId);
        if (linked) return linked;
      }
      const hasBody = Boolean(ob.emailBody && String(ob.emailBody).trim());
      return {
        id: ob.outreachLogId || ob.id,
        outboxId: ob.id,
        sentAt: ob.sentAt || ob.addedAt || new Date().toISOString(),
        leadId: ob.leadId || '',
        brandName: ob.name || ob.email || 'Queued Prospect',
        recipientEmail: ob.email || '',
        handle: ob.handle || '',
        niche: ob.niche || 'D2C Brand',
        market: String(ob.market || 'IN').toUpperCase(),
        channel: ob.sentFrom ? 'Cold Email API' : 'Queued Outbox',
        sentFromInbox: ob.sentFrom || 'Pending Rotation',
        status: ob.replied ? 'REPLIED' : String(ob.status || 'PENDING').toUpperCase(),
        followUpStage: safeNumber(ob.followUpStage, 0),
        emailSubject: ob.emailSubject || ob.subject || (ob.status === 'Pending' ? `Pending personalized pitch for ${ob.name || ob.email}` : `Outreach to ${ob.name || ob.email}`),
        emailBody: hasBody
          ? ob.emailBody
          : (ob.status === 'Pending'
              ? 'This prospect is queued and awaiting the next Auto-Pilot or batch dispatch. Once sent, the exact full personalized email subject, body, and 2-Page Preview PDF will be stored here permanently.'
              : LEGACY_FALLBACK_NOTICE),
        personalizationNotes: Array.isArray(ob.personalizationNotes) ? ob.personalizationNotes : [],
        painPointBrief: ob.painPointBrief || null,
        sampleType: ob.previewPdfAttached ? '2-Page Custom Preview PDF' : 'None',
        sampleContent: null,
        attachmentName: ob.attachmentName || (ob.previewPdfAttached ? `${String(ob.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-2page-sales-preview.pdf` : ''),
        attachmentUrl: ob.attachmentUrl || (ob.previewPdfAttached ? `/api/outreach-inspector/${encodeURIComponent(ob.id)}/sample.pdf` : ''),
        samplePdfUrl: ob.attachmentUrl || (ob.previewPdfAttached ? `/api/outreach-inspector/${encodeURIComponent(ob.id)}/sample.pdf` : ''),
        transport: ob.transport || '',
        errorDetail: ob.lastError || '',
        legacyMetadataOnly: ob.status === 'Sent' && !hasBody,
        isDemo: Boolean(ob.isDemo)
      };
    }
    return null;
  }

  // 2. Lead
  if (entityType === 'lead') {
    const lead = (state.leads || []).find((l) => l.id === id);
    if (!lead) return null;
    const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
    return {
      id: lead.id,
      name: lead.name,
      niche: lead.niche,
      channel: lead.channel,
      handle: lead.handle,
      email: lead.email || '',
      website: lead.website || '',
      market: lead.market || 'IN',
      currency: lead.currency || 'INR',
      language: lead.language || 'hinglish',
      status: lead.status || 'Pending',
      stage: safeNumber(lead.stage, 1),
      isHotLead: Boolean(lead.isHotLead),
      hotLeadReason: lead.hotLeadReason || '',
      targetPlan: plan ? { id: plan.id, name: plan.name, price: plan.price, currency: plan.currency } : null,
      customAddons: Array.isArray(lead.customAddons) ? lead.customAddons : [],
      painPointBrief: lead.painPointBrief || null,
      lastClientReply: lead.lastClientReply || '',
      lastAiReply: lead.lastAiReply || '',
      lastSentEmailSubject: lead.lastSentEmailSubject || '',
      lastSentEmailBody: lead.lastSentEmailBody || '',
      linkedEmails: findLinkedEmails(state, { leadId: lead.id, email: lead.email, handle: lead.handle, brandName: lead.name }),
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
      isDemo: Boolean(lead.isDemo || lead.isSample)
    };
  }

  // 3. CRM Client
  if (entityType === 'client') {
    const client = (state.crmClients || []).find((c) => c.id === id);
    if (!client) return null;
    ensureClientPortalFields(client);
    const fin = calculateClientFinancials(client);
    const portalStage = resolvePortalStageFromClient(client);
    const portalUrl = buildClientPortalUrl(client, env);
    const pkg = client.deliveryPackage || null;
    return {
      id: client.id,
      name: client.name,
      handle: client.handle,
      clientEmail: client.clientEmail || '',
      niche: client.niche || 'D2C Brand',
      market: client.market || 'IN',
      currency: client.currency || 'INR',
      planId: client.planId,
      planName: client.planName,
      deliverables: client.deliverables,
      price: fin.price,
      financials: fin,
      progress: safeNumber(client.progress, 0),
      advancePaid: Boolean(client.advancePaid),
      finalPaid: Boolean(client.finalPaid),
      briefSubmitted: Boolean(client.briefSubmitted),
      portalStage,
      portalUrl,
      portalToken: client.portalToken,
      clientBrief: client.clientBrief || '',
      referenceLinks: client.referenceLinks || '',
      attachments: (client.attachments || []).map((a) => ({
        id: a.id,
        originalName: a.originalName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        uploadedAt: a.uploadedAt,
        downloadUrl: `/api/crm/${encodeURIComponent(client.id)}/attachments/${encodeURIComponent(a.id)}?download=1`
      })),
      customAddons: Array.isArray(client.customAddons) ? client.customAddons : [],
      deliverableCounts: pkg?.counts || null,
      hasDeliveryPackage: Boolean(pkg),
      linkedEmails: findLinkedEmails(state, { leadId: client.leadId || '', email: client.clientEmail, handle: client.handle, brandName: client.name }),
      createdAt: client.createdAt,
      updatedAt: client.updatedAt,
      isDemo: Boolean(client.isDemo || client.isSample)
    };
  }

  // 4. Sending Inbox
  if (entityType === 'inbox') {
    const ib = (state.inboxes || []).find((x) => x.id === id);
    if (!ib) return null;
    const sent = safeNumber(ib.sentToday, 0);
    const cap = safeNumber(ib.dailyCap, 15, { min: 1 });
    const allLogs = collectUnifiedOutreachLogs(state, { hideDemo: false });
    const recentSentEmails = allLogs
      .filter((log) => String(log.sentFromInbox || '').toLowerCase() === String(ib.email || '').toLowerCase())
      .slice(0, 8)
      .map((log) => ({
        id: log.id,
        brandName: log.brandName,
        recipientEmail: log.recipientEmail,
        status: log.status,
        emailSubject: log.emailSubject,
        sentAt: log.sentAt
      }));
    const failoverEvents = (state.emailFailoverLog || [])
      .filter((ev) => String(ev.fromInbox || '').includes(ib.label) || String(ev.toInbox || '').includes(ib.label) || String(ev.detail || '').includes(ib.email))
      .slice(0, 6);
    return {
      id: ib.id,
      label: ib.label,
      email: ib.email,
      provider: ib.provider,
      transport: ib.transport,
      status: ib.status,
      sentToday: sent,
      dailyCap: cap,
      utilizationPct: Math.min(100, Math.round(safeDivide(sent * 100, cap, 0))),
      health: safeNumber(ib.health, 98),
      consecutiveFailures: safeNumber(ib.consecutiveFailures, 0),
      cooldownUntil: ib.cooldownUntil || null,
      lastError: ib.lastError || '',
      recentSentEmails,
      failoverEvents
    };
  }

  // 5. Execution Agent
  if (entityType === 'agent') {
    const ag = (state.executionAgents || []).find((a) => a.id === id);
    if (!ag) return null;
    return {
      ...ag,
      directive: state.strategyDirective || null
    };
  }

  // 6. Parallel Country Hunt
  if (entityType === 'hunt') {
    const hunt = (state.parallelHunts || []).find((h) => h.id === id);
    if (!hunt) return null;
    const plan = findPlanOrFocus(state.plans, hunt.targetPlanId, hunt.currency);
    return {
      ...hunt,
      targetPlan: plan ? { id: plan.id, name: plan.name, price: plan.price, currency: plan.currency } : null
    };
  }

  // 7. Webhook Event
  if (entityType === 'webhook') {
    const list = state.webhookEvents || [];
    let ev = list.find((x) => x.id === id);
    if (!ev && /^webhook-\d+$/.test(id)) {
      const idx = Number(id.split('-')[1]);
      ev = list[idx] || null;
    }
    if (!ev) return null;
    return { ...ev, id: ev.id || id };
  }

  // 8. Failover Log Event
  if (entityType === 'failover') {
    const list = state.emailFailoverLog || [];
    let ev = list.find((x) => x.id === id);
    if (!ev && /^failover-\d+$/.test(id)) {
      const idx = Number(id.split('-')[1]);
      ev = list[idx] || null;
    }
    if (!ev) return null;
    return { ...ev, id: ev.id || id };
  }

  // 9. Pricing Plan
  if (entityType === 'plan') {
    const plan = (state.plans || []).find((p) => p.id === id);
    if (!plan) return null;
    const deals = (state.crmClients || []).filter((c) => c.planId === plan.id);
    const booked = deals.reduce((sum, c) => sum + safeNumber(c.price, plan.price), 0);
    const collected = deals.reduce((sum, c) => sum + calculateClientFinancials(c).collected, 0);
    return {
      ...plan,
      dealsCount: deals.length,
      booked,
      collected,
      due: Math.max(0, booked - collected),
      formattedPrice: formatMoney(plan.price, plan.currency)
    };
  }

  // 10. KPI / Health Monitor Cards
  if (entityType === 'kpi') {
    const kpis = computeCrmKpis(state);
    const inboxes = state.inboxes || [];
    const totalSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0), 0);
    const totalCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15), 0);
    const avgHealth = inboxes.length ? Math.round(inboxes.reduce((s, ib) => s + safeNumber(ib.health, 98), 0) / inboxes.length) : 100;
    const allOutreach = collectUnifiedOutreachLogs(state, { hideDemo: state.settings?.appMode === 'live' });
    const leads = state.leads || [];
    const clients = state.crmClients || [];
    const cur = state.settings?.activeCurrency || 'INR';

    const kpiMap = {
      revenue: {
        title: `Total Revenue (${cur})`,
        subtitle: 'Live booked vs collected revenue breakdown across India (INR) & Global (USD)',
        metrics: [
          { label: 'India Booked (INR)', value: formatMoney(kpis.inr.booked, 'INR') },
          { label: 'India Collected', value: formatMoney(kpis.inr.collected, 'INR') },
          { label: 'Global Booked (USD)', value: formatMoney(kpis.usd.booked, 'USD') },
          { label: 'Global Collected', value: formatMoney(kpis.usd.collected, 'USD') }
        ],
        rows: clients.slice(0, 6).map((c) => ({
          label: c.name,
          value: `${formatMoney(c.price, c.currency)} (${c.finalPaid ? 'Paid' : c.advancePaid ? '50% Adv' : 'Pending'})`,
          entityType: 'client',
          entityId: c.id
        }))
      },
      'india-booked': {
        title: 'India Revenue Ledger (INR)',
        subtitle: 'Cashfree / Instant UPI domestic orders',
        metrics: [
          { label: 'Booked', value: formatMoney(kpis.inr.booked, 'INR') },
          { label: 'Collected', value: formatMoney(kpis.inr.collected, 'INR') },
          { label: 'Balance Due', value: formatMoney(kpis.inr.pending, 'INR') },
          { label: 'Deals', value: String(clients.filter((c) => c.currency === 'INR').length) }
        ],
        rows: clients.filter((c) => c.currency === 'INR').slice(0, 6).map((c) => ({
          label: c.name,
          value: formatMoney(c.price, 'INR'),
          entityType: 'client',
          entityId: c.id
        }))
      },
      'global-booked': {
        title: 'Global Revenue Ledger (USD)',
        subtitle: `International Stripe / Wise orders (FX: 1 USD = ₹${kpis.fxUsdToInr})`,
        metrics: [
          { label: 'Booked', value: formatMoney(kpis.usd.booked, 'USD') },
          { label: 'Collected', value: formatMoney(kpis.usd.collected, 'USD') },
          { label: 'Balance Due', value: formatMoney(kpis.usd.pending, 'USD') },
          { label: 'Deals', value: String(clients.filter((c) => c.currency === 'USD').length) }
        ],
        rows: clients.filter((c) => c.currency === 'USD').slice(0, 6).map((c) => ({
          label: c.name,
          value: formatMoney(c.price, 'USD'),
          entityType: 'client',
          entityId: c.id
        }))
      },
      outreach: {
        title: 'Multi-Channel Outreach Volume',
        subtitle: 'Combined cold email rotation + manual DM queue touches',
        metrics: [
          { label: 'Emails Sent Today', value: `${totalSent} / ${totalCap}` },
          { label: 'Manual Leads Contacted', value: String(leads.filter((l) => l.status !== 'Pending').length) },
          { label: 'Logged Sent Emails', value: String(allOutreach.length) },
          { label: 'Pool Avg Health', value: `${avgHealth}%` }
        ],
        rows: allOutreach.slice(0, 6).map((e) => ({
          label: `${e.brandName} (${e.recipientEmail})`,
          value: e.status,
          entityType: 'email',
          entityId: e.id
        }))
      },
      'paid-clients': {
        title: 'Verified Paid Clients',
        subtitle: 'CRM deals with 50% Advance or 100% Final settled',
        metrics: [
          { label: 'Paid Clients', value: String(clients.filter((c) => c.advancePaid || c.finalPaid).length) },
          { label: '100% Complete', value: String(clients.filter((c) => c.finalPaid).length) },
          { label: 'Total Deals', value: String(kpis.totalDeals) },
          { label: 'Focus Share', value: `${kpis.focusPlanSharePct}%` }
        ],
        rows: clients.filter((c) => c.advancePaid || c.finalPaid).slice(0, 6).map((c) => ({
          label: c.name,
          value: `${c.progress || 0}% · ${formatMoney(c.price, c.currency)}`,
          entityType: 'client',
          entityId: c.id
        }))
      },
      health: {
        title: 'Turnaround SLA & Pool Health',
        subtitle: '24h Express SLA and sending inbox rotation health',
        metrics: [
          { label: 'Average Health', value: `${avgHealth}%` },
          { label: 'Active Inboxes', value: String(inboxes.length) },
          { label: 'Total Daily Cap', value: String(totalCap) },
          { label: 'Sent Today', value: String(totalSent) }
        ],
        rows: inboxes.slice(0, 6).map((ib) => ({
          label: `${ib.label} (${ib.email})`,
          value: `${ib.sentToday}/${ib.dailyCap} · ${ib.health || 98}%`,
          entityType: 'inbox',
          entityId: ib.id
        }))
      },
      'email-cap': {
        title: 'Email Cap Status',
        subtitle: 'Safe daily rotation capacity across all configured inboxes',
        metrics: [
          { label: 'Dispatched Today', value: String(totalSent) },
          { label: 'Safe Daily Cap', value: String(totalCap) },
          { label: 'Utilization', value: `${Math.min(100, Math.round(safeDivide(totalSent * 100, Math.max(1, totalCap), 0)))}%` },
          { label: 'Inboxes Online', value: String(inboxes.filter((i) => !String(i.status || '').includes('CIRCUIT')).length) }
        ],
        rows: inboxes.map((ib) => ({
          label: `${ib.label} — ${ib.email}`,
          value: `${ib.sentToday}/${ib.dailyCap} (${ib.status})`,
          entityType: 'inbox',
          entityId: ib.id
        }))
      },
      'cashfree-webhook': {
        title: 'Cashfree Payments Webhook Monitor',
        subtitle: 'HMAC-SHA256 signature verification & 24h+ idempotency lock',
        metrics: [
          { label: 'Environment', value: String(state.settings?.cashfreeEnv || env?.CASHFREE_ENV || 'SANDBOX').toUpperCase() },
          { label: 'Webhook Path', value: '/webhook/cashfree' },
          { label: 'Events Logged', value: String((state.webhookEvents || []).length) },
          { label: 'Gateway Policy', value: 'Cashfree Only' }
        ],
        rows: (state.webhookEvents || []).slice(0, 6).map((ev, idx) => ({
          label: `${ev.channel || 'Webhook'}: ${ev.summary || ''}`.slice(0, 72),
          value: ev.status || 'OK',
          entityType: 'webhook',
          entityId: ev.id || `webhook-${idx}`
        }))
      },
      sprint: {
        title: 'Weekly Client Sprint Monitor',
        subtitle: 'Genuine closed deals progress against your weekly sprint target',
        metrics: [
          { label: 'Genuine Closed', value: String(kpis.realClosedCount) },
          { label: 'Weekly Sprint Goal', value: String(safeNumber(state.settings?.weeklySprintGoal, 10)) },
          { label: 'Daily Goal', value: String(safeNumber(state.settings?.dailyClientGoal, 20)) },
          { label: 'Active Focus Share', value: `${kpis.focusPlanSharePct}%` }
        ],
        rows: clients.slice(0, 6).map((c) => ({
          label: c.name,
          value: c.finalPaid ? 'WON' : c.advancePaid ? 'ADV PAID' : 'OPEN',
          entityType: 'client',
          entityId: c.id
        }))
      },
      'redis-backups': {
        title: 'Cache & 7-Day Backup Snapshots',
        subtitle: 'Upstash Redis / local TTL cache and rolling backup history',
        metrics: [
          { label: 'Backup Snapshots', value: String((state.backups || []).length) },
          { label: 'Schema Version', value: `v${state.schemaVersion || 2}` },
          { label: 'App Mode', value: String(state.settings?.appMode || 'demo').toUpperCase() },
          { label: 'Last Updated', value: String(state.updatedAt || '').slice(0, 19).replace('T', ' ') }
        ],
        rows: []
      },
      'sent-total': {
        title: 'Total Dispatched Outreach',
        subtitle: 'Click any record below to view exact Subject, Full Email Body & PDF',
        metrics: [
          { label: 'Total Sent', value: String(allOutreach.filter((r) => r.status !== 'FAILED' && r.status !== 'BOUNCED').length) },
          { label: 'With Samples', value: String(allOutreach.filter((r) => hasAttachedSample(r)).length) },
          { label: 'Replies', value: String(allOutreach.filter((r) => r.status === 'REPLIED').length) },
          { label: 'Failed / Bounced', value: String(allOutreach.filter((r) => r.status === 'FAILED' || r.status === 'BOUNCED').length) }
        ],
        rows: allOutreach.slice(0, 8).map((e) => ({
          label: `${e.brandName} — ${e.emailSubject || e.recipientEmail}`,
          value: e.status,
          entityType: 'email',
          entityId: e.id
        }))
      }
    };

    // Map remaining tab KPI aliases cleanly
    const aliasMap = {
      'daily-email': 'email-cap',
      'active-leads': 'outreach',
      'sent-samples': 'sent-total',
      'sent-replies': 'sent-total',
      'sent-failed': 'sent-total',
      'total-leads': 'outreach',
      'messages-sent': 'outreach',
      'closed-won': 'paid-clients',
      'focus-plan': 'revenue',
      'crm-inr': 'india-booked',
      'crm-usd': 'global-booked',
      'crm-combined': 'revenue',
      'crm-focus': 'paid-clients'
    };

    const resolvedKey = kpiMap[id] ? id : aliasMap[id];
    if (!resolvedKey) return null;
    return { id, ...kpiMap[resolvedKey] };
  }

  return null;
}
