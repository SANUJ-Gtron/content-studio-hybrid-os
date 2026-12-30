import crypto from 'node:crypto';
import { isValidEmail, normalizeHandle, safeDivide, safeNumber, sanitizeCsvCell } from '../lib/security.js';
import { findPlanOrFocus } from './aiCoach.js';

/**
 * Calculates balance due for a CRM client cleanly (50% advance + 50% final, zero NaN/negative).
 */
export function calculateClientFinancials(client) {
  const price = safeNumber(client?.price, 0, { min: 0 });
  const half = Math.round(price * 0.5 * 100) / 100;
  let collected = 0;
  if (client.advancePaid && client.finalPaid) {
    collected = price;
  } else if (client.advancePaid || client.finalPaid) {
    collected = half;
  }
  const balanceDue = Math.max(0, Math.round((price - collected) * 100) / 100);
  return { price, half, collected, balanceDue };
}

/**
 * Computes CRM revenue KPIs with STRICT currency separation (INR & USD NEVER silently added raw!).
 * Also provides an explicit FX-converted combined estimate labeled with the active FX rate,
 * plus Focus Plan Share % guarded against divide-by-zero.
 */
export function computeCrmKpis(state) {
  const fx = safeNumber(state.settings?.fxUsdToInr, 85, { min: 1, max: 500 });
  const focusIds = new Set(state.plans.filter((p) => p.isFocus).map((p) => p.id));

  const totals = {
    INR: { count: 0, booked: 0, collected: 0, pending: 0 },
    USD: { count: 0, booked: 0, collected: 0, pending: 0 }
  };

  let focusCount = 0;
  let realClosedCount = 0;

  for (const client of state.crmClients) {
    const cur = client.currency === 'USD' ? 'USD' : 'INR';
    const fin = calculateClientFinancials(client);
    totals[cur].count += 1;
    totals[cur].booked = Math.round((totals[cur].booked + fin.price) * 100) / 100;
    totals[cur].collected = Math.round((totals[cur].collected + fin.collected) * 100) / 100;
    totals[cur].pending = Math.round((totals[cur].pending + fin.balanceDue) * 100) / 100;

    if (focusIds.has(client.planId)) focusCount += 1;
    if (!client.isSample) realClosedCount += 1;
  }

  const totalDeals = state.crmClients.length;
  const focusPlanSharePct = totalDeals === 0 ? 0 : Math.round(safeDivide(focusCount * 100, totalDeals, 0));

  // Explicit FX-converted estimate (clearly labeled, never raw un-converted addition!)
  const combinedBookedEstimateInr = Math.round(totals.INR.booked + totals.USD.booked * fx);
  const combinedCollectedEstimateInr = Math.round(totals.INR.collected + totals.USD.collected * fx);

  return {
    inr: totals.INR,
    usd: totals.USD,
    fxUsdToInr: fx,
    combinedBookedEstimateInr,
    combinedCollectedEstimateInr,
    totalDeals,
    realClosedCount,
    focusPlanSharePct
  };
}

/**
 * Idempotent "Deal Won" -> CRM promotion.
 * Deduplicates strictly by normalized handle/ID so clicking "Deal Won" multiple times
 * NEVER creates duplicate CRM entries.
 */
export function recordDealWon(state, {
  leadId = null,
  name,
  handle,
  email = '',
  market = 'IN',
  currency,
  planId,
  advancePaid = false,
  finalPaid = false,
  paymentLinkId = ''
}) {
  const lead = leadId ? state.leads.find((l) => l.id === leadId) : null;
  const resolvedName = String(name || lead?.name || '').trim();
  const resolvedHandle = String(handle || lead?.handle || lead?.email || '').trim();
  const resolvedEmail = [email, lead?.email, resolvedHandle]
    .map((v) => String(v || '').trim().toLowerCase())
    .find((v) => isValidEmail(v)) || '';

  if (!resolvedName || !resolvedHandle) {
    return { ok: false, status: 400, error: 'Client name and handle/ID are required.' };
  }

  const resolvedCurrency = currency || lead?.currency || (market === 'IN' ? 'INR' : 'USD');
  const plan = findPlanOrFocus(state.plans, planId || lead?.planId, resolvedCurrency);
  const normHandle = normalizeHandle(resolvedHandle);
  const nowIso = new Date().toISOString();

  const mergedAddonsMap = new Map();
  for (const addon of [...(lead?.customAddons || []), ...(Array.isArray(lead?.custom_addons) ? lead.custom_addons : [])]) {
    if (addon?.key) mergedAddonsMap.set(addon.key, addon);
  }
  const mergedAddons = [...mergedAddonsMap.values()];
  const effectivePrice = safeNumber(lead?.customUpgradePrice, 0, { min: 0 }) > plan.price
    ? safeNumber(lead.customUpgradePrice, plan.price, { min: 1 })
    : plan.price;
  const addonSummary = mergedAddons.length > 0 ? ` + Add-Ons: ${mergedAddons.map((a) => a.label).join(', ')}` : '';

  if (lead) {
    lead.status = 'Closed Won';
    lead.stage = 5;
    lead.planId = plan.id;
    lead.isHotLead = false;
    lead.updatedAt = nowIso;
  }

  const existing = state.crmClients.find((c) => normalizeHandle(c.handle) === normHandle);
  if (existing) {
    existing.name = resolvedName;
    existing.planId = plan.id;
    existing.planName = plan.name;
    existing.price = effectivePrice;
    existing.currency = plan.currency;
    existing.deliverables = `${plan.deliverables} + ${plan.bonus}${addonSummary}`;
    if (mergedAddons.length > 0) {
      const existingMap = new Map((existing.customAddons || []).map((a) => [a.key, a]));
      for (const a of mergedAddons) existingMap.set(a.key, a);
      existing.customAddons = [...existingMap.values()];
    }
    if (lead?.painPointBrief && !existing.painPointBrief) {
      existing.painPointBrief = lead.painPointBrief;
    }
    if (resolvedEmail && !existing.clientEmail) existing.clientEmail = resolvedEmail;
    if (!existing.portalToken) existing.portalToken = crypto.randomBytes(12).toString('hex');
    if (advancePaid) existing.advancePaid = true;
    if (finalPaid) existing.finalPaid = true;
    if (paymentLinkId) existing.paymentLinkId = paymentLinkId;
    if (existing.finalPaid) existing.fulfillmentStage = 'delivered_full';
    else if (existing.advancePaid && existing.deliveryPackage) existing.fulfillmentStage = 'demo_sent';
    else if (existing.advancePaid) existing.fulfillmentStage = 'advance_paid';
    else if (!existing.fulfillmentStage) existing.fulfillmentStage = 'awaiting_advance';
    existing.isDemo = false;
    existing.isSample = false;
    existing.updatedAt = nowIso;
    return { ok: true, deduplicated: true, client: existing };
  }

  const client = {
    id: `crm-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    portalToken: crypto.randomBytes(12).toString('hex'),
    name: resolvedName,
    niche: lead?.niche || 'D2C Brand',
    handle: resolvedHandle,
    clientEmail: resolvedEmail,
    currency: plan.currency,
    market: market || lead?.market || (plan.currency === 'INR' ? 'IN' : 'US'),
    planId: plan.id,
    planName: plan.name,
    price: effectivePrice,
    deliverables: `${plan.deliverables} + ${plan.bonus}${addonSummary}`,
    customAddons: mergedAddons,
    painPointBrief: lead?.painPointBrief || null,
    progress: finalPaid ? 100 : 0,
    advancePaid: Boolean(advancePaid),
    finalPaid: Boolean(finalPaid),
    fulfillmentStage: finalPaid ? 'delivered_full' : advancePaid ? 'advance_paid' : 'awaiting_advance',
    advancePaymentUrl: '',
    finalPaymentUrl: '',
    paymentLinkId: String(paymentLinkId || ''),
    clientBrief: lead?.businessSummary || '',
    deliveryPackage: null,
    demoSentAt: null,
    finalHandoverSentAt: null,
    isDemo: false,
    isSample: false,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  state.crmClients.unshift(client);
  return { ok: true, deduplicated: false, client };
}

/**
 * Syncs plan edits (price, name, deliverables, bonus) cleanly across existing CRM clients using that plan.
 */
export function syncPlanChangesToCrm(state, updatedPlan) {
  for (const client of state.crmClients) {
    if (client.planId === updatedPlan.id) {
      client.planName = updatedPlan.name;
      client.price = updatedPlan.price;
      client.currency = updatedPlan.currency;
      client.deliverables = `${updatedPlan.deliverables} + ${updatedPlan.bonus}`;
      client.updatedAt = new Date().toISOString();
    }
  }
}

/**
 * Exports CRM ledger as clean RFC-4180 CSV with spreadsheet formula-injection neutralization.
 */
export function exportCrmToCsv(crmClients = []) {
  const headers = [
    'Client Name',
    'Handle / ID',
    'Market',
    'Currency',
    'Plan',
    'Price',
    'Deliverables',
    'Progress (%)',
    '50% Advance Paid',
    '50% Final Paid',
    'Collected',
    'Balance Due',
    'Updated At'
  ];

  const rows = [headers.map(sanitizeCsvCell).join(',')];
  for (const c of crmClients) {
    const fin = calculateClientFinancials(c);
    rows.push([
      c.name,
      c.handle,
      c.market,
      c.currency,
      c.planName,
      fin.price,
      c.deliverables,
      safeNumber(c.progress, 0, { min: 0, max: 100 }),
      c.advancePaid ? 'Paid' : 'Pending',
      c.finalPaid ? 'Paid' : 'Pending',
      fin.collected,
      fin.balanceDue,
      c.updatedAt
    ].map(sanitizeCsvCell).join(','));
  }

  return rows.join('\n') + '\n';
}
