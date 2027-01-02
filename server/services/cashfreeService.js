import { isValidEmail, safeNumber } from '../lib/security.js';
import { formatMoney } from './aiCoach.js';
import { resolvePaymentConfigForMarket } from './marketScheduler.js';

/**
 * Builds a clean India UPI deep link as zero-fee companion option alongside Cashfree.
 */
export function buildUpiDeepLink({ upiId = 'contentstudio@upi', agencyName = 'Content Studio', amount = 0, note = '' }) {
  const params = new URLSearchParams({
    pa: String(upiId || 'contentstudio@upi').trim(),
    pn: String(agencyName || 'Content Studio').trim(),
    am: String(Math.max(1, Math.round(safeNumber(amount, 0)))),
    cu: 'INR',
    tn: String(note || 'Content Studio Advance').slice(0, 60)
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Resolves the active Cashfree API base URL (`SANDBOX` vs `PRODUCTION`).
 */
export function resolveCashfreeBaseUrl({ settings = {}, env = {} } = {}) {
  const rawMode = String(settings?.cashfreeEnv || env?.CASHFREE_ENV || 'SANDBOX').trim().toUpperCase();
  return rawMode === 'PRODUCTION'
    ? 'https://api.cashfree.com/pg/links'
    : 'https://sandbox.cashfree.com/pg/links';
}

/**
 * Creates a real 50% Advance or 50% Final Balance payment link via Cashfree Payment Links API:
 * - Sandbox: `POST https://sandbox.cashfree.com/pg/links`
 * - Production: `POST https://api.cashfree.com/pg/links`
 * - For Global USD: prioritizes configured Stripe / Wise International Payment Link when set,
 *   or falls back to Cashfree Payment Links API if configured.
 * - Fallback Rule: If Cashfree keys are not configured or in TRY/DEMO mode, falls back ONLY to
 *   `settings.cashfreeLinkBase || env.CASHFREE_PAYMENT_LINK_BASE || ''` (never any third-party dummy link).
 */
export async function createCashfreePaymentLink({
  client = {},
  plan = {},
  stage = 'advance',
  settings = {},
  env = {},
  portalUrl = '',
  fetchFn = globalThis.fetch
}) {
  const cleanStage = stage === 'final' ? 'final' : 'advance';
  const currency = (plan?.currency || client?.currency || 'INR') === 'USD' ? 'USD' : 'INR';
  const totalPrice = safeNumber(client?.price || plan?.price, currency === 'USD' ? 99 : 999, { min: 1 });
  const halfAmount = Math.max(1, Math.round(totalPrice * 0.5 * 100) / 100);
  const agencyName = settings?.agencyName || env?.AGENCY_NAME || 'Content Studio';
  const planName = plan?.name || client?.planName || 'AI Sales Pack';

  const marketPay = resolvePaymentConfigForMarket({ settings, env, currency });
  const isDemoMode = settings?.appMode === 'demo';
  const upiId = marketPay.upiId || (settings?.appMode === 'live' ? '' : (settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi'));
  const upiUri = currency === 'INR' && upiId
    ? buildUpiDeepLink({ upiId, agencyName, amount: halfAmount, note: `${planName} ${cleanStage}` })
    : '';

  // For Global USD, prefer real configured Stripe or Wise International Payment Link directly
  if (currency === 'USD' && (marketPay.stripeLink || marketPay.wiseLink)) {
    const intlUrl = marketPay.stripeLink || marketPay.wiseLink;
    return {
      ok: true,
      mode: marketPay.stripeLink ? 'live_stripe_link' : 'live_wise_link',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: intlUrl,
      upiId: '',
      upiUri: '',
      warning: ''
    };
  }

  const staticCashfreeFallback = String(settings?.cashfreeLinkBase || env?.CASHFREE_PAYMENT_LINK_BASE || '').trim();
  const hasCashfreeKeys = Boolean(env?.CASHFREE_APP_ID && env?.CASHFREE_SECRET_KEY && typeof fetchFn === 'function');

  if (!hasCashfreeKeys || isDemoMode) {
    return {
      ok: true,
      mode: currency === 'USD' ? 'intl_fallback' : 'cashfree_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: staticCashfreeFallback,
      upiId,
      upiUri,
      warning: marketPay.warning || '',
      note: isDemoMode
        ? 'TRY / DEMO MODE active — using configured Cashfree fallback link instead of live API call.'
        : (marketPay.warning || 'Cashfree API keys not configured on server yet — using configured Cashfree fallback link / UPI.')
    };
  }

  const candidateEmail = String(client?.clientEmail || client?.email || '').trim().toLowerCase();
  const handleStr = String(client?.handle || '').trim();
  const customerEmail = isValidEmail(candidateEmail)
    ? candidateEmail
    : isValidEmail(handleStr)
      ? handleStr.toLowerCase()
      : 'client@contentstudio.ai';

  const rawPhoneDigits = String(client?.phone || client?.handle || '').replace(/[^\d]/g, '');
  const customerPhone = rawPhoneDigits.length >= 10
    ? rawPhoneDigits.slice(-10)
    : '9999999999';

  const appBaseUrl = String(env?.APP_BASE_URL || 'https://contentcraft-content-studio.onrender.com').replace(/\/+$/, '');
  const notifyUrl = `${appBaseUrl}/webhook/cashfree`;
  const returnUrl = portalUrl && /^https?:\/\//i.test(portalUrl) ? portalUrl : appBaseUrl;
  const linkId = `cf_${cleanStage}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const payload = {
    link_id: linkId,
    link_amount: halfAmount,
    link_currency: currency,
    link_purpose: 'Content Studio Digital Content Services',
    customer_details: {
      customer_name: String(client?.name || 'Valued Client').slice(0, 80),
      customer_phone: customerPhone,
      customer_email: customerEmail
    },
    link_notify: {
      send_sms: rawPhoneDigits.length >= 10,
      send_email: isValidEmail(candidateEmail) || isValidEmail(handleStr)
    },
    link_meta: {
      notify_url: notifyUrl,
      return_url: returnUrl
    },
    link_notes: {
      clientId: String(client?.id || ''),
      handle: String(client?.handle || customerEmail || customerPhone).slice(0, 100),
      email: customerEmail,
      clientName: String(client?.name || 'Client').slice(0, 80),
      paymentStage: cleanStage,
      planId: String(plan?.id || client?.planId || ''),
      market: String(client?.market || (currency === 'INR' ? 'IN' : 'US'))
    }
  };

  const endpoint = resolveCashfreeBaseUrl({ settings, env });
  const apiVersion = String(env?.CASHFREE_API_VERSION || '2026-01-01').trim() || '2026-01-01';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'x-client-id': String(env.CASHFREE_APP_ID),
        'x-client-secret': String(env.CASHFREE_SECRET_KEY),
        'x-api-version': apiVersion,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json().catch(() => ({})));
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }

    const resolvedLinkUrl = String(json?.link_url || '').trim();
    if (res.ok && resolvedLinkUrl) {
      return {
        ok: true,
        mode: 'live_cashfree',
        environment: String(settings?.cashfreeEnv || env?.CASHFREE_ENV || 'SANDBOX').toUpperCase(),
        stage: cleanStage,
        amount: halfAmount,
        currency,
        formattedAmount: formatMoney(halfAmount, currency),
        paymentLinkId: String(json.link_id || json.cf_link_id || linkId),
        shortUrl: resolvedLinkUrl,
        upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
        upiUri
      };
    }

    const errDetail = json?.message || json?.code || text.slice(0, 160) || `HTTP ${res.status}`;
    return {
      ok: true,
      mode: 'cashfree_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: staticCashfreeFallback,
      upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
      upiUri,
      fallbackReason: `Cashfree API error (${errDetail}) — fallback payment link used.`
    };
  } catch (err) {
    return {
      ok: true,
      mode: 'cashfree_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: staticCashfreeFallback,
      upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
      upiUri,
      fallbackReason: `Cashfree timeout/error (${err?.message || 'network'}) — fallback payment link used.`
    };
  } finally {
    clearTimeout(timer);
  }
}
