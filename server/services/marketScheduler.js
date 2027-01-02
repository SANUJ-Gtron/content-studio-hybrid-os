/**
 * V2.2 Dual-Market Smart Timezone Scheduler & Payment Link Guard:
 * - AUTO_TIMEZONE:
 *     - IST 22:00 – 06:00 -> GLOBAL_USD (US/UK/UAE/AU brands during active business hours; $99 / $999 + Stripe/Wise)
 *     - IST 09:00 – 18:00 -> INDIA_UPI  (Indian D2C, boutiques, coaches, clinics & salons; ₹999 / ₹1,499 + Cashfree/UPI)
 *     - Transition hours  -> Bridge mode (IST 18:00–22:00 prioritizes India/UAE; IST 06:00–09:00 prioritizes Global/UAE)
 * - GLOBAL_USD / INDIA_UPI explicit overrides always respected.
 */
export function resolveActiveMarketWindow({ marketMode = 'AUTO_TIMEZONE', now = new Date() } = {}) {
  const mode = ['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'].includes(String(marketMode || '').toUpperCase())
    ? String(marketMode).toUpperCase()
    : 'AUTO_TIMEZONE';

  const dateObj = now instanceof Date ? now : new Date(now);
  const istMs = dateObj.getTime() + 330 * 60 * 1000; // UTC + 5:30
  const istDate = new Date(istMs);
  const istHour = istDate.getUTCHours();
  const istMinute = istDate.getUTCMinutes();
  const istTimeLabel = `${String(istHour).padStart(2, '0')}:${String(istMinute).padStart(2, '0')} IST`;

  if (mode === 'GLOBAL_USD') {
    return {
      marketMode: mode,
      activeMarket: 'GLOBAL_USD',
      currency: 'USD',
      targetCountries: ['US', 'UK', 'UAE'],
      istHour,
      istTimeLabel,
      windowLabel: `Global USD Mode (${istTimeLabel}) — Targeting US/UK/UAE ($99 / $999)`
    };
  }

  if (mode === 'INDIA_UPI') {
    return {
      marketMode: mode,
      activeMarket: 'INDIA_UPI',
      currency: 'INR',
      targetCountries: ['IN'],
      istHour,
      istTimeLabel,
      windowLabel: `India Instant-UPI Mode (${istTimeLabel}) — Targeting India D2C/Local (₹999 / ₹1,499)`
    };
  }

  // AUTO_TIMEZONE
  if (istHour >= 22 || istHour < 6) {
    return {
      marketMode: mode,
      activeMarket: 'GLOBAL_USD',
      currency: 'USD',
      targetCountries: ['US', 'UK', 'UAE'],
      istHour,
      istTimeLabel,
      windowLabel: `AUTO (${istTimeLabel}) → GLOBAL_USD Window (10 PM–6 AM IST · $99 / $999)`
    };
  }

  if (istHour >= 9 && istHour < 18) {
    return {
      marketMode: mode,
      activeMarket: 'INDIA_UPI',
      currency: 'INR',
      targetCountries: ['IN'],
      istHour,
      istTimeLabel,
      windowLabel: `AUTO (${istTimeLabel}) → INDIA_UPI Window (9 AM–6 PM IST · ₹999 / ₹1,499)`
    };
  }

  // Bridge hours (6–9 AM IST -> Global UK/AU/UAE; 6–10 PM IST -> India/UAE)
  const isEvening = istHour >= 18;
  return {
    marketMode: mode,
    activeMarket: isEvening ? 'INDIA_UPI' : 'GLOBAL_USD',
    currency: isEvening ? 'INR' : 'USD',
    targetCountries: isEvening ? ['IN', 'UAE'] : ['UK', 'UAE', 'US'],
    istHour,
    istTimeLabel,
    windowLabel: isEvening
      ? `AUTO Bridge (${istTimeLabel}) → India & UAE Prime Window`
      : `AUTO Bridge (${istTimeLabel}) → UK/UAE/US Early Window`
  };
}

/**
 * Resolves real payment links strictly from settings/env vars (NEVER returns dummy placeholder links in LIVE mode).
 */
export function resolvePaymentConfigForMarket({ settings = {}, env = {}, currency = 'INR' } = {}) {
  const isLive = settings?.appMode === 'live';
  const cur = currency === 'USD' ? 'USD' : 'INR';

  const rawUpi = String(settings?.upiId || env?.DEFAULT_UPI_ID || '').trim();
  const isDefaultDummyUpi = !rawUpi || rawUpi.toLowerCase() === 'contentstudio@upi';

  const rawCashfreeFallback = String(settings?.cashfreeLinkBase || env?.CASHFREE_PAYMENT_LINK_BASE || '').trim();
  const cashfreeLinkBase = rawCashfreeFallback && !/merchant\.cashfree\.com|dashboard\.cashfree\.com|www\.cashfree\.com|\/webhook|razorpay\.io|rzp\.io/i.test(rawCashfreeFallback)
    ? rawCashfreeFallback
    : '';
  const hasCashfreeApi = Boolean(env?.CASHFREE_APP_ID && env?.CASHFREE_SECRET_KEY);

  const stripeLink = String(settings?.stripeLinkBase || env?.STRIPE_PAYMENT_LINK_URL || '').trim();
  const wiseLink = String(settings?.wiseLinkBase || env?.WISE_PAYMENT_LINK_URL || '').trim();

  if (cur === 'USD') {
    const primaryUrl = stripeLink || wiseLink || (hasCashfreeApi ? '' : cashfreeLinkBase);
    const missingInLive = isLive && !primaryUrl && !hasCashfreeApi;
    return {
      currency: 'USD',
      primaryUrl: missingInLive ? '' : (primaryUrl || (!isLive ? 'https://buy.stripe.com/demo-preview' : '')),
      stripeLink,
      wiseLink,
      hasLiveLink: Boolean(stripeLink || wiseLink || hasCashfreeApi || cashfreeLinkBase),
      warning: missingInLive
        ? 'LIVE MODE Warning: Configure STRIPE_PAYMENT_LINK_URL or WISE_PAYMENT_LINK_URL (or Cashfree) in Settings/Render before sending Global USD checkout links.'
        : ''
    };
  }

  const primaryUrl = cashfreeLinkBase;
  const missingInLive = isLive && isDefaultDummyUpi && !hasCashfreeApi && !primaryUrl;
  return {
    currency: 'INR',
    primaryUrl: missingInLive ? '' : primaryUrl,
    upiId: isLive && isDefaultDummyUpi ? '' : (rawUpi || 'contentstudio@upi'),
    hasLiveLink: Boolean(hasCashfreeApi || !isDefaultDummyUpi || primaryUrl),
    warning: missingInLive
      ? 'LIVE MODE Warning: Configure your real India UPI ID (DEFAULT_UPI_ID) or Cashfree Payments API keys in Settings/Render before collecting INR payments.'
      : ''
  };
}
