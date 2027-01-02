import { isValidEmail, safeNumber } from '../lib/security.js';
import { fetchWithTimeout } from '../lib/circuitBreaker.js';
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
 * Validates that a URL is a genuine customer-facing checkout/payment URL and NEVER
 * a Cashfree merchant login/landing page (`merchant.cashfree.com`, `www.cashfree.com`,
 * `dashboard.cashfree.com`), an API host, a webhook endpoint (`/webhook/...`), or a legacy gateway.
 */
export function isValidCheckoutPaymentUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return false;
  if (/^upi:\/\/pay\?/i.test(value)) return true;

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) return false;

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  // Reject legacy gateways
  if (/(^|\.)(razorpay\.io|rzp\.io|razorpay\.com)$/i.test(host)) return false;
  // Reject any webhook callback URL mistakenly pasted as a payment link
  if (pathname.includes('/webhook')) return false;
  // Reject Cashfree merchant dashboard, API hosts, docs, and marketing landing pages
  if (
    host === 'merchant.cashfree.com' ||
    host === 'dashboard.cashfree.com' ||
    host === 'www.cashfree.com' ||
    host === 'api.cashfree.com' ||
    host === 'sandbox.cashfree.com' ||
    host === 'docs.cashfree.com' ||
    (host === 'cashfree.com' && !/^\/(links|forms|pg\/view)\b/i.test(pathname))
  ) {
    return false;
  }

  return true;
}

export function sanitizeCheckoutPaymentUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  return isValidCheckoutPaymentUrl(clean) ? clean : '';
}

function cleanCredential(val) {
  return String(val || '').trim().replace(/^['"]|['"]$/g, '');
}

/**
 * Resolves the active Cashfree environment (`SANDBOX` vs `PRODUCTION`).
 * Auto-detects from official Cashfree key prefixes (`TEST...` / `cfsk_ma_test_` vs `cfsk_ma_prod_`)
 * so an accidental CASHFREE_ENV mismatch never causes unnecessary 401 authentication errors.
 */
export function resolveCashfreeEnvironment({ settings = {}, env = {} } = {}) {
  const appId = cleanCredential(env?.CASHFREE_APP_ID);
  const secretKey = cleanCredential(env?.CASHFREE_SECRET_KEY);
  if (/^cfsk_ma_test_/i.test(secretKey) || /^TEST/i.test(appId)) {
    return 'SANDBOX';
  }
  if (/^cfsk_ma_prod_/i.test(secretKey)) {
    return 'PRODUCTION';
  }
  const rawMode = String(env?.CASHFREE_ENV || settings?.cashfreeEnv || 'SANDBOX').trim().toUpperCase();
  return rawMode === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
}

/**
 * Resolves the active Cashfree API base URL (`SANDBOX` vs `PRODUCTION`).
 */
export function resolveCashfreeBaseUrl({ settings = {}, env = {} } = {}) {
  const resolved = resolveCashfreeEnvironment({ settings, env });
  return resolved === 'PRODUCTION'
    ? 'https://api.cashfree.com/pg/links'
    : 'https://sandbox.cashfree.com/pg/links';
}

/**
 * Creates a real 50% Advance or 50% Final Balance payment link via Cashfree Payment Links API:
 * - Sandbox: `POST https://sandbox.cashfree.com/pg/links`
 * - Production: `POST https://api.cashfree.com/pg/links`
 * - Automatically detects SANDBOX vs PRODUCTION from key prefixes and retries the alternate
 *   endpoint once on HTTP 401 (`authentication Failed`) when keys have no explicit prefix.
 * - For Global USD: prioritizes configured Stripe / Wise International Payment Link when set,
 *   or falls back to Cashfree Payment Links API if configured.
 * - Fallback Rule: Only falls back to a validated checkout URL (`payments.cashfree.com/forms/...`),
 *   NEVER to `merchant.cashfree.com`, `/webhook/cashfree`, or legacy gateways.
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
  const halfAmount = currency === 'INR'
    ? Math.max(1, Math.round(totalPrice * 0.5))
    : Math.max(1, Math.round(totalPrice * 0.5 * 100) / 100);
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
    const intlUrl = sanitizeCheckoutPaymentUrl(marketPay.stripeLink || marketPay.wiseLink);
    if (intlUrl) {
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
  }

  const staticCashfreeFallback = sanitizeCheckoutPaymentUrl(settings?.cashfreeLinkBase || env?.CASHFREE_PAYMENT_LINK_BASE || '');
  const appId = cleanCredential(env?.CASHFREE_APP_ID);
  const secretKey = cleanCredential(env?.CASHFREE_SECRET_KEY);
  const hasCashfreeKeys = Boolean(appId && secretKey && typeof fetchFn === 'function');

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

  const primaryEnv = resolveCashfreeEnvironment({ settings, env });
  const altEnv = primaryEnv === 'PRODUCTION' ? 'SANDBOX' : 'PRODUCTION';
  const endpointFor = (mode) => (mode === 'PRODUCTION'
    ? 'https://api.cashfree.com/pg/links'
    : 'https://sandbox.cashfree.com/pg/links');
  const apiVersion = String(env?.CASHFREE_API_VERSION || '2026-01-01').trim() || '2026-01-01';

  const attemptCreate = async (targetEnv) => {
    const res = await fetchWithTimeout(
      fetchFn,
      endpointFor(targetEnv),
      {
        method: 'POST',
        headers: {
          'x-client-id': appId,
          'x-client-secret': secretKey,
          'x-api-version': apiVersion,
          'Content-Type': 'application/json',
          ...(client?._idempotencyKey ? { 'x-idempotency-key': String(client._idempotencyKey).slice(0, 64) } : {})
        },
        body: JSON.stringify(payload)
      },
      { timeoutMs: 10000, vendor: 'cashfree' }
    );
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json().catch(() => ({})));
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    return { res, text, json, targetEnv };
  };

  try {
    let attempt = await attemptCreate(primaryEnv);
    // If primary host rejects authentication (401), automatically retry the alternate environment
    // once in case CASHFREE_ENV didn't match whether keys are Production vs Sandbox.
    if (attempt.res.status === 401) {
      const retry = await attemptCreate(altEnv);
      if (retry.res.ok && sanitizeCheckoutPaymentUrl(retry.json?.link_url)) {
        attempt = retry;
      }
    }

    const resolvedLinkUrl = sanitizeCheckoutPaymentUrl(attempt.json?.link_url);
    if (attempt.res.ok && resolvedLinkUrl) {
      return {
        ok: true,
        mode: 'live_cashfree',
        environment: attempt.targetEnv,
        stage: cleanStage,
        amount: halfAmount,
        currency,
        formattedAmount: formatMoney(halfAmount, currency),
        paymentLinkId: String(attempt.json.link_id || attempt.json.cf_link_id || linkId),
        shortUrl: resolvedLinkUrl,
        upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
        upiUri
      };
    }

    const errDetail = attempt.json?.message || attempt.json?.code || attempt.text.slice(0, 160) || `HTTP ${attempt.res.status}`;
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
      fallbackReason: `Cashfree API error (${errDetail}) — verify CASHFREE_APP_ID & CASHFREE_SECRET_KEY in Render match Cashfree Payment Gateway API keys.`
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
      fallbackReason: `Cashfree timeout/error (${err?.message || 'network'}) — fallback payment option shown.`
    };
  }
}
