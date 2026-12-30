import { isValidEmail, safeNumber } from '../lib/security.js';
import { formatMoney } from './aiCoach.js';

/**
 * Builds a clean India UPI deep link as zero-fee fallback alongside Razorpay.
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
 * Creates a real 50% Advance or 50% Final Balance Razorpay Payment Link via HTTPS REST API
 * (`POST https://api.razorpay.com/v1/payment_links`), attaching exact CRM metadata in `notes`
 * so Razorpay's `payment_link.paid` webhook automatically advances the client to Demo or Full Handover.
 * Falls back cleanly to UPI / configured payment link when Razorpay keys are not yet configured.
 */
export async function createRazorpayPaymentLink({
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
  const totalPrice = safeNumber(plan?.price || client?.price, currency === 'USD' ? 99 : 999, { min: 1 });
  const halfAmount = Math.max(1, Math.round(totalPrice * 0.5 * 100) / 100);
  const amountSubunits = Math.round(halfAmount * 100);
  const agencyName = settings?.agencyName || env?.AGENCY_NAME || 'Content Studio';
  const planName = plan?.name || client?.planName || 'Growth Pack';
  const stageLabel = cleanStage === 'final' ? '50% Final Balance (Full Handover)' : '50% Advance Start';
  const description = `${agencyName} — ${planName} (${stageLabel})`.slice(0, 200);
  const upiUri = currency === 'INR'
    ? buildUpiDeepLink({ upiId: settings?.upiId || env?.DEFAULT_UPI_ID, agencyName, amount: halfAmount, note: `${planName} ${cleanStage}` })
    : '';

  const fallbackUrl = String(settings?.razorpayLinkBase || 'https://rzp.io/l/content-studio').trim();
  const hasRazorpayKeys = Boolean(env?.RAZORPAY_KEY_ID && env?.RAZORPAY_KEY_SECRET && typeof fetchFn === 'function');

  if (!hasRazorpayKeys) {
    return {
      ok: true,
      mode: 'upi_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: fallbackUrl,
      upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
      upiUri,
      note: 'Razorpay API keys not configured on server yet — using configured UPI / fallback link.'
    };
  }

  const customer = { name: String(client?.name || 'Valued Client').slice(0, 80) };
  const candidateEmail = String(client?.clientEmail || client?.email || '').trim().toLowerCase();
  if (isValidEmail(candidateEmail)) {
    customer.email = candidateEmail;
  } else if (isValidEmail(String(client?.handle || '').trim())) {
    customer.email = String(client.handle).trim().toLowerCase();
  }
  const phoneDigits = String(client?.phone || client?.handle || '').replace(/[^\d+]/g, '');
  if (/^\+?\d{10,15}$/.test(phoneDigits)) {
    customer.contact = phoneDigits;
  }

  const payload = {
    amount: amountSubunits,
    currency,
    accept_partial: false,
    description,
    customer,
    notify: {
      email: Boolean(customer.email),
      sms: Boolean(customer.contact)
    },
    reminder_enable: true,
    notes: {
      clientId: String(client?.id || ''),
      clientName: String(client?.name || 'Client').slice(0, 80),
      handle: String(client?.handle || customer.email || customer.contact || '').slice(0, 100),
      email: customer.email || '',
      planId: String(plan?.id || client?.planId || ''),
      market: String(client?.market || (currency === 'INR' ? 'IN' : 'US')),
      paymentStage: cleanStage
    }
  };
  if (portalUrl && /^https?:\/\//i.test(portalUrl)) {
    payload.callback_url = portalUrl;
    payload.callback_method = 'get';
  }

  const authHeader = `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetchFn('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json().catch(() => ({})));
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }

    if (res.ok && json?.short_url) {
      return {
        ok: true,
        mode: 'live_razorpay',
        stage: cleanStage,
        amount: halfAmount,
        currency,
        formattedAmount: formatMoney(halfAmount, currency),
        paymentLinkId: String(json.id || ''),
        shortUrl: String(json.short_url),
        upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
        upiUri
      };
    }

    const errDetail = json?.error?.description || json?.error?.code || text.slice(0, 160) || `HTTP ${res.status}`;
    return {
      ok: true,
      mode: 'upi_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: fallbackUrl,
      upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
      upiUri,
      fallbackReason: `Razorpay API error (${errDetail}) — fallback payment link used.`
    };
  } catch (err) {
    return {
      ok: true,
      mode: 'upi_fallback',
      stage: cleanStage,
      amount: halfAmount,
      currency,
      formattedAmount: formatMoney(halfAmount, currency),
      paymentLinkId: '',
      shortUrl: fallbackUrl,
      upiId: settings?.upiId || env?.DEFAULT_UPI_ID || 'contentstudio@upi',
      upiUri,
      fallbackReason: `Razorpay timeout/error (${err?.message || 'network'}) — fallback payment link used.`
    };
  } finally {
    clearTimeout(timer);
  }
}
