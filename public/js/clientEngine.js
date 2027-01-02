/* ============================================================================
   Content Studio — Hybrid OS | Client Engine + Offline/Standalone Mirror
   - Safe try/catch localStorage wrapper (never crashes in incognito/private mode)
   - Strict XSS escapeHtml() helper
   - Timeout-guarded API bridge with zero-downtime local fallback engine
   - Full client parity for AI Coach, Service Fulfillment Agent #7, Multi-Inbox
     Auto-Failover, 2-Layer Strategy Bus, CRM Deduplication & Reels Policy Guard
   ============================================================================ */

export const STORAGE_KEY_STATE = 'cs_hybrid_os_state_v2';
export const STORAGE_KEY_GEMINI = 'cs_hybrid_os_gemini_key_v1';
export const STORAGE_KEY_API_KEYS = 'cs_hybrid_os_api_keys_v1';
export const STORAGE_KEY_GUIDE_HIDDEN = 'cs_hybrid_os_guide_hidden_v1';
export const STORAGE_KEY_LAYOUT = 'cs_hybrid_os_layout_v2';
export const STORAGE_KEY_THEME_ACCENT = 'cs_glass_theme_accent_v3';
export const STORAGE_KEY_NIGHT_MODE = 'cs_glass_night_mode_v3';

export const SERVER_ONLY_SECRET_KEYS = [
  'GEMINI_API_KEY',
  'CASHFREE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'UPSTASH_REDIS_REST_TOKEN',
  'META_APP_SECRET',
  'META_IG_ACCESS_TOKEN',
  'META_WA_ACCESS_TOKEN',
  'WEBHOOK_SECRET',
  'GAS_EMAIL_RELAY_SECRET',
  'BREVO_API_KEY',
  'RESEND_API_KEY',
  'SMTP_PASS',
  'SERPER_API_KEY',
  'TAVILY_API_KEY'
];

export function debounce(fn, delayMs = 300) {
  let timer = null;
  return function debounced(...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, delayMs);
  };
}

export const DEFAULT_LAYOUT_WIDGETS = [
  { id: 'widget-revenue-trend', title: 'Revenue & Profit Trend', visible: true },
  { id: 'widget-funnel', title: 'Outreach-to-Close Funnel', visible: true },
  { id: 'widget-plan-mix', title: 'Plan Sales Mix', visible: true },
  { id: 'widget-inbox-health', title: 'Multi-Inbox Health & Safe-Cap', visible: true },
  { id: 'widget-velocity-gauge', title: 'Weekly Sprint & 20/Day Velocity', visible: true }
];

export function normalizeLayoutConfig(raw) {
  const density = raw?.density === 'compact' ? 'compact' : 'spacious';
  const accentIntensity = ['normal', 'vibrant', 'minimal'].includes(raw?.accentIntensity)
    ? raw.accentIntensity
    : 'normal';
  const seen = new Set();
  const widgets = [];
  if (Array.isArray(raw?.widgets)) {
    for (const item of raw.widgets) {
      const def = DEFAULT_LAYOUT_WIDGETS.find((w) => w.id === item?.id);
      if (def && !seen.has(def.id)) {
        seen.add(def.id);
        widgets.push({ id: def.id, title: def.title, visible: item.visible !== false });
      }
    }
  }
  for (const def of DEFAULT_LAYOUT_WIDGETS) {
    if (!seen.has(def.id)) widgets.push({ ...def });
  }
  return { density, accentIntensity, widgets };
}

export function loadLocalLayout() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LAYOUT);
    if (raw) return normalizeLayoutConfig(JSON.parse(raw));
  } catch {
    // Private browsing safe
  }
  return normalizeLayoutConfig(null);
}

export function saveLocalLayout(layoutConfig) {
  const normalized = normalizeLayoutConfig(layoutConfig);
  try {
    window.localStorage.setItem(STORAGE_KEY_LAYOUT, JSON.stringify(normalized));
  } catch {
    // Private browsing safe
  }
  return normalized;
}

export function loadLocalApiKeys() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_API_KEYS);
    const parsed = raw ? JSON.parse(raw) : {};
    // Point 10 Security: ONLY non-secret public endpoints & config values live in browser storage.
    // All server secrets stay strictly server-side (Render Env / runtime vault) and are never hydrated here.
    return {
      UPSTASH_REDIS_REST_URL: parsed.UPSTASH_REDIS_REST_URL || '',
      GAS_EMAIL_RELAY_URL: parsed.GAS_EMAIL_RELAY_URL || '',
      SMTP_HOST: parsed.SMTP_HOST || '',
      SMTP_PORT: parsed.SMTP_PORT || '465',
      SMTP_USER: parsed.SMTP_USER || '',
      CASHFREE_APP_ID: parsed.CASHFREE_APP_ID || '',
      CASHFREE_ENV: parsed.CASHFREE_ENV || 'SANDBOX',
      CASHFREE_API_VERSION: parsed.CASHFREE_API_VERSION || '2026-01-01',
      CASHFREE_PAYMENT_LINK_BASE: parsed.CASHFREE_PAYMENT_LINK_BASE || '',
      STRIPE_PAYMENT_LINK_URL: parsed.STRIPE_PAYMENT_LINK_URL || '',
      WISE_PAYMENT_LINK_URL: parsed.WISE_PAYMENT_LINK_URL || '',
      META_VERIFY_TOKEN: parsed.META_VERIFY_TOKEN || '',
      META_WA_PHONE_NUMBER_ID: parsed.META_WA_PHONE_NUMBER_ID || ''
    };
  } catch {
    return {};
  }
}

export function saveLocalApiKeys(partial = {}) {
  const current = loadLocalApiKeys();
  const safePartial = { ...(partial || {}) };
  // Point 10 Security: NEVER persist any server secret/API key in client localStorage.
  for (const secretKey of SERVER_ONLY_SECRET_KEYS) {
    delete safePartial[secretKey];
  }
  const merged = { ...current, ...safePartial };
  for (const secretKey of SERVER_ONLY_SECRET_KEYS) {
    delete merged[secretKey];
  }
  try {
    window.localStorage.setItem(STORAGE_KEY_API_KEYS, JSON.stringify(merged));
    window.localStorage.removeItem(STORAGE_KEY_GEMINI);
  } catch {
    // Private browsing safe
  }
  return merged;
}

export function isDemoItem(rec) {
  return Boolean(rec && (rec.isDemo === true || rec.isSample === true));
}

export function hasDemoEmails(state) {
  return (state?.inboxes || []).some((ib) => /@contentstudio(\.in|-global\.com)$/i.test(String(ib.email || '')));
}

export function hasDemoRecords(state) {
  return (state?.leads || []).some((l) => isDemoItem(l) || /^lead-10[1-5]$/.test(l.id))
    || (state?.crmClients || []).some((c) => isDemoItem(c))
    || (state?.reviews || []).some((r) => isDemoItem(r))
    || (state?.analyticsSeries || []).some((p) => isDemoItem(p))
    || (state?.reelsGrowth?.reelsCatalog || []).some((r) => isDemoItem(r));
}

export function countGenuineAndDemo(state) {
  const leads = state?.leads || [];
  const crm = state?.crmClients || [];
  const reviews = state?.reviews || [];
  const demoLeads = leads.filter((l) => isDemoItem(l) || /^lead-10[1-5]$/.test(l.id)).length;
  const demoCrm = crm.filter((c) => isDemoItem(c)).length;
  const demoReviews = reviews.filter((r) => isDemoItem(r)).length;
  return {
    genuineLeads: leads.length - demoLeads,
    demoLeads,
    genuineCrm: crm.length - demoCrm,
    demoCrm,
    genuineReviews: reviews.length - demoReviews,
    demoReviews,
    totalGenuine: (leads.length - demoLeads) + (crm.length - demoCrm) + (reviews.length - demoReviews),
    totalDemo: demoLeads + demoCrm + demoReviews
  };
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeNumber(value, fallback = 0, { min = -Infinity, max = Infinity } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function safeDivide(a, b, fallback = 0) {
  const n = Number(a);
  const d = Number(b);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return fallback;
  const r = n / d;
  return Number.isFinite(r) ? r : fallback;
}

export function normalizeHandle(raw) {
  return String(raw ?? '').trim().toLowerCase().replace(/^@+/, '').replace(/\s+/g, '');
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const t = email.trim();
  if (t.length < 5 || t.length > 254 || /\s/.test(t)) return false;
  return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(t);
}

export function formatMoney(amount, currency = 'INR') {
  const n = safeNumber(amount, 0, { min: 0 });
  if (currency === 'USD') {
    return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function sanitizeCsvCell(value) {
  let str = String(value ?? '').replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(str)) str = `'${str}`;
  if (/[",]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

/* --- Safe localStorage wrapper (never throws in incognito/sandboxed iframes) --- */
export function safeStorageGet(key, fallback = null) {
  try {
    const val = window.localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

export function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key) {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/* --- British English Enforcer (UK Hunts & UK Clients) --- */
const UK_RULES = [
  [/\bcolors\b/gi, 'colours'],
  [/\bcolor\b/gi, 'colour'],
  [/\borganizations\b/gi, 'organisations'],
  [/\borganization\b/gi, 'organisation'],
  [/\banalyze\b/gi, 'analyse'],
  [/\boptimize\b/gi, 'optimise'],
  [/\boptimized\b/gi, 'optimised'],
  [/\bpersonalize\b/gi, 'personalise'],
  [/\bpersonalized\b/gi, 'personalised'],
  [/\bcatalogs\b/gi, 'catalogues'],
  [/\bcatalog\b/gi, 'catalogue'],
  [/\bcenter\b/gi, 'centre'],
  [/\bprogram\b/gi, 'programme'],
  [/\bfavorite\b/gi, 'favourite'],
  [/\bbehavior\b/gi, 'behaviour'],
  [/\bprioritize\b/gi, 'prioritise'],
  [/\bcustomize\b/gi, 'customise']
];

export function enforceBritishEnglish(text) {
  let out = String(text ?? '');
  for (const [re, rep] of UK_RULES) {
    out = out.replace(re, (m) => {
      if (m === m.toUpperCase()) return rep.toUpperCase();
      if (m[0] === m[0].toUpperCase()) return rep[0].toUpperCase() + rep.slice(1);
      return rep;
    });
  }
  return out;
}

export function cleanHumanCopy(text, { maxWords = 88, britishEnglish = false } = {}) {
  let out = String(text ?? '')
    .replace(/\b(synergy|leverage|turnkey|delve|game-changer|unlock your potential|seamless ecosystem|cutting-edge)\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  if (britishEnglish) out = enforceBritishEnglish(out);
  const words = out.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) out = words.slice(0, maxWords).join(' ').replace(/[,;:-]+$/, '') + '.';
  return out;
}

export function findPlanOrFocus(plans = [], planId, currency = 'INR') {
  const exact = plans.find((p) => p.id === planId);
  if (exact) return exact;
  const filtered = plans.filter((p) => p.currency === currency);
  return filtered.find((p) => p.isFocus) || filtered[0] || plans[0];
}

export function findStarterPlan(plans = [], currency = 'INR') {
  const filtered = plans.filter((p) => p.currency === currency);
  if (!filtered.length) return plans[0];
  return [...filtered].sort((a, b) => a.price - b.price)[0];
}

export function buildOutreachPitch({ lead, plan, variantIndex = 0 }) {
  const currency = plan?.currency || lead?.currency || 'INR';
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');
  const brand = lead?.name || 'there';
  const niche = lead?.niche || 'brand';
  const obs = lead?.painPointBrief?.brand_observation
    ? String(lead.painPointBrief.brand_observation).replace(/\.$/, '').slice(0, 88)
    : `Aapka ${niche} page dekha, visuals kaafi clean hain`;

  if (isHinglish) {
    const v = [
      `Hey ${brand} team! ${obs}.\n\nEk quick cheez notice ki — products solid hain, par 3-sec Reel hooks aur "Price?" DM replies tighten karke daily orders fast badh sakte hain.\n\nAapke liye free 2-page custom sample (1 Reel script + 1 Ad + 2 DM replies) ready kiya hai — yahan bhej doon?`,
      `Hi ${brand}! Aapka ${niche} catalog dekha.\n\nZyada tar buyers 2 seconds mein scroll kar jaate hain ya DM mein "Price?" pooch kar silent ho jaate hain.\n\nMaine ${brand} ke liye free 2-page preview pack banaya hai (Reel script + Ad + DM closers) — share karun?`,
      `Hello ${brand} team — loved your ${niche} lineup!\n\nReel hooks + WhatsApp/IG DM objection scripts add karne se warm inquiries direct orders mein convert ho sakti hain.\n\nFree 2-page custom sample ready hai (₹999/₹1,499 packs in 24h) — okay if I drop it here?`
    ];
    return cleanHumanCopy(v[Math.abs(variantIndex) % v.length], { maxWords: 68 });
  }
  const obsEn = lead?.painPointBrief?.brand_observation
    ? String(lead.painPointBrief.brand_observation).replace(/\.$/, '').slice(0, 88)
    : `Loved browsing ${brand}'s ${niche} lineup`;
  const en = [
    `Hey ${brand} team — ${obsEn}.\n\nQuick note: your ${niche} products stand out, but weak 3-sec Reel hooks and unscripted "Price?" DMs quietly leak daily orders.\n\nMade a free 2-page custom sample for ${brand} (1 Reel script + 1 Ad + 2 DM replies) — okay if I drop it here?`,
    `Hi ${brand}! Checked out your ${niche} store.\n\nMost buyers love the visuals, scroll past in 2 seconds, or DM "Price?" and disappear without a sharp objection reply.\n\nI built a free 2-page sample tailored for ${brand} — mind if I send it over?`,
    `Hey ${brand} — quick note on your ${niche} catalog.\n\nSharper 3-second Reel hooks, PAS ad copy, and fast DM closing scripts can lift orders without extra ad spend.\n\nAlready built a free 2-page preview PDF for ${brand} — okay if I share it here?`
  ];
  return cleanHumanCopy(en[Math.abs(variantIndex) % en.length], { maxWords: 68, britishEnglish: isUk });
}

export function buildWhatsappPricingMenu(plans = [], currency = 'INR', settings = {}) {
  const list = plans.filter((p) => p.currency === currency);
  const agency = settings.agencyName || 'Content Studio';
  if (currency === 'INR') {
    const lines = [
      `*${agency} — Content Growth Packs (+10% Extra Copy + FREE Bonus)*`,
      ''
    ];
    for (const p of list) {
      lines.push(`${p.isFocus ? '★ ' : '• '}*${p.name} — ${formatMoney(p.price, 'INR')}*${p.isFocus ? ' (Most Popular)' : ''}`);
      lines.push(`  ${p.deliverables}`);
      lines.push(`  Bonus: ${p.bonus} | ${p.deliveryHours || 48}h Delivery`);
      lines.push('');
    }
    lines.push(`Start process: 50% advance via UPI (${settings.upiId || 'contentstudio@upi'}), baaki 50% delivery par.`);
    lines.push('Kaunsa pack aapke brand ke liye best rahega?');
    return lines.join('\n');
  }
  const lines = [
    `*${agency} — Global Copywriting Packs (+10% Extra Volume + FREE Bonus)*`,
    ''
  ];
  for (const p of list) {
    lines.push(`${p.isFocus ? '★ ' : '• '}*${p.name} — ${formatMoney(p.price, 'USD')}*${p.isFocus ? ' (Recommended)' : ''}`);
    lines.push(`  ${p.deliverables}`);
    lines.push(`  Bonus: ${p.bonus} | ${p.deliveryHours || 48}h Turnaround`);
    lines.push('');
  }
  lines.push(`Simple start: 50% deposit (${settings.cashfreeLinkBase || 'Cashfree payment link'}), remaining 50% on delivery.`);
  lines.push('Which pack would you like to lock in today?');
  return lines.join('\n');
}

export function calculateClientFinancials(client) {
  const price = safeNumber(client?.price, 0, { min: 0 });
  const half = Math.round(price * 0.5 * 100) / 100;
  const collected = client.advancePaid && client.finalPaid ? price : (client.advancePaid || client.finalPaid ? half : 0);
  const balanceDue = Math.max(0, Math.round((price - collected) * 100) / 100);
  return { price, half, collected, balanceDue };
}

export function computeCrmKpis(state) {
  const fx = safeNumber(state.settings?.fxUsdToInr, 85, { min: 1, max: 500 });
  const focusIds = new Set((state.plans || []).filter((p) => p.isFocus).map((p) => p.id));
  const totals = {
    INR: { count: 0, booked: 0, collected: 0, pending: 0 },
    USD: { count: 0, booked: 0, collected: 0, pending: 0 }
  };
  let focusCount = 0;
  let realClosedCount = 0;

  for (const c of state.crmClients || []) {
    const cur = c.currency === 'USD' ? 'USD' : 'INR';
    const fin = calculateClientFinancials(c);
    totals[cur].count += 1;
    totals[cur].booked = Math.round((totals[cur].booked + fin.price) * 100) / 100;
    totals[cur].collected = Math.round((totals[cur].collected + fin.collected) * 100) / 100;
    totals[cur].pending = Math.round((totals[cur].pending + fin.balanceDue) * 100) / 100;
    if (focusIds.has(c.planId)) focusCount += 1;
    if (!isDemoItem(c)) realClosedCount += 1;
  }

  const totalDeals = (state.crmClients || []).length;
  return {
    inr: totals.INR,
    usd: totals.USD,
    fxUsdToInr: fx,
    combinedBookedEstimateInr: Math.round(totals.INR.booked + totals.USD.booked * fx),
    combinedCollectedEstimateInr: Math.round(totals.INR.collected + totals.USD.collected * fx),
    totalDeals,
    realClosedCount,
    focusPlanSharePct: totalDeals === 0 ? 0 : Math.round(safeDivide(focusCount * 100, totalDeals, 0))
  };
}

export function calculateScaleMetrics({
  targetClientsPerDay = 20,
  conversionRatePct = 2.5,
  dailyCapPerInbox = 35,
  manualDmTouchesPerDay = 60,
  focusPlanInrPrice = 999,
  focusPlanUsdPrice = 99
} = {}) {
  const clients = safeNumber(targetClientsPerDay, 20, { min: 1, max: 500 });
  const convPct = safeNumber(conversionRatePct, 2.5, { min: 0.1, max: 100 });
  const capPerInbox = safeNumber(dailyCapPerInbox, 35, { min: 1, max: 100 });
  const manualTouches = safeNumber(manualDmTouchesPerDay, 60, { min: 0, max: 1000 });
  const inrPrice = safeNumber(focusPlanInrPrice, 999, { min: 1 });
  const usdPrice = safeNumber(focusPlanUsdPrice, 99, { min: 1 });

  const requiredDailyTouches = Math.ceil(safeDivide(clients * 100, convPct, clients * 40));
  const emailTouchesNeeded = Math.max(0, requiredDailyTouches - manualTouches);
  const requiredSafeInboxes = emailTouchesNeeded === 0 ? 0 : Math.ceil(safeDivide(emailTouchesNeeded, capPerInbox, 1));

  return {
    targetClientsPerDay: clients,
    conversionRatePct: convPct,
    dailyCapPerInbox: capPerInbox,
    capWarning: capPerInbox > 50 ? 'Warning: Daily cap above 50/inbox risks spam placement.' : '',
    requiredDailyTouches,
    manualDmTouchesPerDay: manualTouches,
    emailTouchesNeeded,
    requiredSafeInboxes,
    projectedDailyInr: clients * inrPrice,
    projectedMonthlyInr: clients * inrPrice * 26,
    projectedDailyUsd: clients * usdPrice,
    projectedMonthlyUsd: clients * usdPrice * 26
  };
}

export function computeCommentToDmPct(reel) {
  const comments = safeNumber(reel?.comments, 0, { min: 0 });
  const dms = safeNumber(reel?.dmsTriggered, 0, { min: 0 });
  if (comments <= 0) return 0;
  return Number(safeDivide(dms * 100, comments, 0).toFixed(1));
}

export function exportCrmCsvString(crmClients = []) {
  const headers = [
    'Client Name', 'Handle / ID', 'Market', 'Currency', 'Plan', 'Price',
    'Deliverables', 'Progress (%)', '50% Advance Paid', '50% Final Paid',
    'Collected', 'Balance Due', 'Updated At'
  ];
  const rows = [headers.map(sanitizeCsvCell).join(',')];
  for (const c of crmClients) {
    const fin = calculateClientFinancials(c);
    rows.push([
      c.name, c.handle, c.market, c.currency, c.planName, fin.price,
      c.deliverables, safeNumber(c.progress, 0, { min: 0, max: 100 }),
      c.advancePaid ? 'Paid' : 'Pending', c.finalPaid ? 'Paid' : 'Pending',
      fin.collected, fin.balanceDue, c.updatedAt
    ].map(sanitizeCsvCell).join(','));
  }
  return rows.join('\n') + '\n';
}

/* --- Timeout-guarded API bridge with zero infinite spinners --- */
export async function apiFetch(path, { method = 'GET', body = null, timeoutMs = 12000, includeGeminiKey = false, extraHeaders = {} } = {}) {
  const isOfflineStandalone = typeof window !== 'undefined' && (
    window.location.protocol === 'file:' ||
    window.location.search.includes('offline=1')
  );
  if (isOfflineStandalone) {
    return { offline: true, ok: false, error: 'Standalone offline HTML mode active.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { ...(extraHeaders || {}) };
  if (body !== null && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (includeGeminiKey) {
    const key = safeStorageGet(STORAGE_KEY_GEMINI, '');
    if (key) headers['X-Gemini-Key'] = key;
  }

  try {
    const res = await fetch(path, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    return { offline: false, status: res.status, ...data };
  } catch (err) {
    return {
      offline: true,
      ok: false,
      error: err?.name === 'AbortError' ? 'Server wake-up timed out — using instant local engine.' : 'Offline — using local engine.'
    };
  } finally {
    clearTimeout(timer);
  }
}

/* --- Offline Fallback Seed State (Used only in standalone HTML or when backend unreachable) --- */
export function createLocalSeedState() {
  const nowIso = new Date().toISOString();
  const daysAgo = (d) => new Date(Date.now() - d * 86400 * 1000).toISOString();
  return {
    schemaVersion: 2,
    updatedAt: nowIso,
    settings: {
      agencyName: 'Content Studio',
      upiId: 'contentstudio@upi',
      cashfreeLinkBase: '',
      cashfreeEnv: 'SANDBOX',
      stripeLinkBase: '',
      wiseLinkBase: '',
      marketMode: 'AUTO_TIMEZONE',
      activeCurrency: 'INR',
      appMode: 'demo',
      fxUsdToInr: 85,
      dailyClientGoal: 20,
      weeklySprintGoal: 10,
      conversionRatePct: 2.5,
      defaultLanguage: 'hinglish',
      defaultEmailCap: 15,
      warmupRampEnabled: true,
      enforceUkSpelling: true
    },
    layoutConfig: {
      density: 'spacious',
      accentIntensity: 'normal',
      widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w }))
    },
    plans: [
      { id: 'in-growth', tier: 'STARTER', currency: 'INR', name: 'STARTER — AI Sales-Booster Pack', price: 999, assetCount: 67, deliverables: 'Brand Audit · 15 Viral Reels Scripts · 15 Social Captions · 5 Carousel Decks · 5 Paid Ads (PAS/AIDA) · 10 DM & WA Closing Scripts · 5 CRO Product Desc + Bio/Hero · 7-Day Flash Sale Kit', bonus: 'FREE Segmented Niche Hashtag Clusters + Luxury Copy-Paste PDF + 1-Click Copy Web View', deliveryHours: 24, edgeNote: 'Locked STARTER Tier | 24-Hour Express Delivery via Instant UPI', isFocus: true, isRetainer: false },
      { id: 'in-scale', tier: 'PRO', currency: 'INR', name: 'PRO — Complete AI Revenue & Growth OS', price: 1499, assetCount: 181, deliverables: 'Brand Audit · 30 Viral Reels Scripts · 30 Captions · 15 Carousels · Competitor Spy Teardown · 20 Paid Ads Vault · Website/Shopify CRO + 30 CRO Product Desc + 10 FAQs · 14 Email/WA Flows · 25 DM Closers', bonus: 'FREE Offer Psychology Blueprint + 30-Day Calendar (Exact Asset IDs) + UGC/Review Templates + Hashtag Clusters + Luxury PDF + 1-Click Copy Portal', deliveryHours: 24, edgeNote: 'Locked PRO Tier | Full Brand Revenue OS for ₹1,499', isFocus: false, isRetainer: false },
      { id: 'gl-growth', tier: 'STARTER', currency: 'USD', name: 'STARTER — AI Sales Accelerator Pack', price: 99, assetCount: 67, deliverables: 'Brand Audit · 15 Viral Reels/Shorts/TikTok Scripts · 15 Captions · 5 Carousels · 5 Direct-Response Paid Ads (PAS/AIDA) · 10 DM & WA Scripts · 5 CRO Product Desc + Bio/Hero · 7-Day Flash Sale Kit', bonus: 'FREE Segmented Niche Hashtag Clusters + Luxury Copy-Paste PDF + 1-Click Copy Web View', deliveryHours: 24, edgeNote: 'Locked STARTER Tier | 24-Hour Express Global Delivery', isFocus: true, isRetainer: false },
      { id: 'gl-scale', tier: 'PRO', currency: 'USD', name: 'PRO — Complete AI Revenue & Growth OS', price: 199, assetCount: 181, deliverables: 'Brand Audit · 30 Viral Reels Scripts · 30 Captions · 15 Carousels · Competitor Spy Teardown · 20 Paid Ads Vault · Full Website/Shopify CRO + 30 Product Desc + 10 FAQs · 14 Automated Flows · 25 DM Closing Playbook', bonus: 'FREE Offer Psychology Blueprint + 30-Day Posting & Sales Calendar + UGC/Review Templates + Hashtag Clusters + Luxury PDF + 1-Click Copy Portal', deliveryHours: 48, edgeNote: 'Locked PRO Tier | Complete Agency-Grade Global Growth OS', isFocus: false, isRetainer: false }
    ],
    leads: [
      { id: 'lead-101', name: 'Aarav Botanicals', niche: 'Ayurvedic Skincare D2C', channel: 'Instagram Cold DM', handle: '@aaravbotanicals.in', email: '', market: 'IN', currency: 'INR', language: 'hinglish', britishEnglish: false, planId: 'in-growth', status: 'Pending', stage: 1, isHotLead: false, hotLeadReason: '', customAddons: [], painPointBrief: { brand_observation: 'Strong Ayurvedic saffron & kumkumadi visuals on Instagram.', revenue_leaks: ['Weak 3-second Reel hooks causing high early swipe-away.', 'Commenters asking "Price?" in DMs go cold without instant objection scripts.'], tailored_angle: 'Deliver 20 Hinglish Reel scripts, 10 Meta ads & 20 WA/DM closers in 24h.' }, lastClientReply: '', lastAiReply: '', isDemo: true, isSample: true, createdAt: nowIso, updatedAt: nowIso },
      { id: 'lead-102', name: 'Kora Loom Jaipur', niche: 'Handblock Ethnic Wear', channel: 'Non-Opt-In WhatsApp', handle: '+91 98290 44120', email: '', market: 'IN', currency: 'INR', language: 'hinglish', britishEnglish: false, planId: 'in-growth', status: 'Negotiating', stage: 4, isHotLead: true, hotLeadReason: 'Price & Sample Inquiry', customAddons: [], painPointBrief: { brand_observation: 'Standout Jaipur handblock festive sarees and cotton kurtis.', revenue_leaks: ['Feature-only captions without urgency CTA.', 'No 7-day WhatsApp flash-sale push to recover warm inquiries.'], tailored_angle: 'Close on ₹1,499 Complete Sales-Booster Pro Pack via Instant UPI.' }, lastClientReply: 'Price zyada hai, pehle 2-page sample dikhao.', lastAiReply: '', isDemo: true, isSample: true, createdAt: nowIso, updatedAt: nowIso },
      { id: 'lead-103', name: 'Mayfair Linen Co.', niche: 'UK Boutique Bedding & Home', channel: 'LinkedIn Cold DM', handle: 'linkedin.com/in/claire-mayfair-linen', email: 'hello@mayfairlinenco.co.uk', market: 'UK', currency: 'USD', language: 'english_uk', britishEnglish: true, planId: 'gl-growth', status: 'Pending', stage: 1, isHotLead: false, hotLeadReason: '', customAddons: [], painPointBrief: { brand_observation: 'Refined coastal British organic linen bedding catalogue.', revenue_leaks: ['Missing 3-second scroll-stopper Reels hooks.', 'No PAS retargeting ads or abandoned DM follow-up scripts.'], tailored_angle: 'Deliver $99 AI Sales Accelerator Pack in crisp British English within 24h.' }, lastClientReply: '', lastAiReply: '', isDemo: true, isSample: true, createdAt: nowIso, updatedAt: nowIso }
    ],
    inboxes: [
      { id: 'inbox-1', label: 'Inbox #1', email: 'outreach1@contentstudio.in', provider: 'Gmail Apps Script (HTTPS 443)', transport: 'https_gas_relay', dailyCap: 12, sentToday: 9, health: 99, consecutiveFailures: 0, status: 'SENDING NOW', cooldownUntil: null, lastError: '' },
      { id: 'inbox-2', label: 'Inbox #2', email: 'outreach2@contentstudio.in', provider: 'Brevo API (HTTPS 443)', transport: 'brevo_api', dailyCap: 12, sentToday: 0, health: 100, consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: '' },
      { id: 'inbox-3', label: 'Inbox #3', email: 'growth@contentstudio.in', provider: 'Resend API (HTTPS 443)', transport: 'resend_api', dailyCap: 15, sentToday: 0, health: 98, consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: '' },
      { id: 'inbox-4', label: 'Inbox #4', email: 'hello@contentstudio-global.com', provider: 'Google Workspace (HTTPS Relay)', transport: 'https_gas_relay', dailyCap: 15, sentToday: 0, health: 97, consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: '' },
      { id: 'inbox-5', label: 'Inbox #5', email: 'uk@contentstudio-global.com', provider: 'Zoho Mail (IPv4 Smart TLS)', transport: 'smtp_ipv4', dailyCap: 15, sentToday: 0, health: 96, consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: '' },
      { id: 'inbox-6', label: 'Inbox #6', email: 'scale@contentstudio-global.com', provider: 'Custom SMTP (IPv4 Port 465)', transport: 'smtp_ipv4', dailyCap: 15, sentToday: 0, health: 95, consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: '' }
    ],
    emailOutboxQueue: [],
    outreachLogs: [
      {
        id: 'out-demo-101',
        sentAt: new Date(Date.now() - 22 * 60 * 1000).toISOString(),
        leadId: 'lead-101',
        brandName: 'Kora Loom Jaipur',
        recipientEmail: 'founder@koraloom.in',
        handle: '@koraloom.jaipur',
        niche: 'Handloom Ethnic Wear',
        market: 'IN',
        channel: 'Apps Script Relay',
        sentFromInbox: 'outreach1@contentstudio.in',
        status: 'REPLIED',
        followUpStage: 0,
        emailSubject: 'Free 2-Page Sales Sample for Kora Loom Jaipur — Fix Silent Instagram DMs',
        emailBody: 'Namaste Kora Loom Jaipur team,\n\nI audited your ethnic wear catalog and prepared a FREE 2-Page Custom Sales Preview PDF with a CRO product description, 2 viral Hinglish Reels hooks, and a WhatsApp price-objection closing script.\n\nReply "YES" to unlock the full 24-hour AI Sales-Booster pack.\n\n— Content Studio',
        personalizationNotes: [
          'Strong handloom Reels views, but 60%+ DM price inquiries drop off without structured Hinglish closing scripts.',
          'Fabric-only product descriptions without emotional festive hooks',
          'No structured 3-step WhatsApp price follow-up',
          'Quick Win: Deploy 3-second Reels scroll-stopper + instant UPI closing script.'
        ],
        sampleType: '2-Page Custom Preview PDF',
        painPointBrief: {
          diagnosis: 'Strong handloom Reels views, but 60%+ DM price inquiries drop off without structured Hinglish closing scripts.',
          gaps: ['Fabric-only product descriptions without emotional festive hooks', 'No structured 3-step WhatsApp price follow-up'],
          quickWin: 'Deploy 3-second Reels scroll-stopper + instant UPI closing script.'
        },
        sampleContent: {
          productDescriptions: ['Handwoven Chanderi Silk Saree — Breathable festive drape with hand-loomed zari border, shipped in 48h with prepaid UPI dispatch priority.'],
          captionsAndHooks: ['Hook: "₹2,000 wali saree bhi ₹12,000 jaisi lag sakti hai — bas weave aur drape check karo!"'],
          paidAds: ['Cold Prospecting · PAS\nHeadline: Handwoven Chanderi Saree — Direct Artisan Price\nStop overpaying for festive silk marked up 3x at retail. Shop direct with UPI & COD.\nCTA: Shop Now'],
          whatsappScript: 'Price? Ji ma’am! Pure handloom piece ₹2,499 hai — aaj UPI book karne par FREE express shipping + tassel finishing included hai.',
          hashtags: '#HandloomIndia #JaipurSarees #EthnicWearIndia #D2CIndia',
          plainText: 'Sample Product Copy + Viral Hinglish Hook + Paid Ad + WhatsApp Price Closer for Kora Loom Jaipur.'
        },
        samplePdfUrl: '/api/outreach-inspector/out-demo-101/sample.pdf',
        attachmentUrl: '/api/outreach-inspector/out-demo-101/sample.pdf',
        attachedFilename: 'kora-loom-jaipur-2page-sales-preview.pdf',
        attachmentName: 'kora-loom-jaipur-2page-sales-preview.pdf',
        isDemo: true
      }
    ],
    autoPilot: {
      enabled: false,
      autoHuntEnabled: true,
      autoFollowUpEnabled: true,
      autoReplyEnabled: true,
      intervalMinutes: 15,
      batchSizePerRun: 3,
      lastRunAt: null,
      lastHuntAt: null,
      lastCapResetDate: nowIso.slice(0, 10),
      lastRunSummary: 'Auto-Pilot ready. Connect email relay + turn Auto-Pilot ON to automatically hunt real leads, send emails, follow up, and deliver client demos.',
      totalAutoSent: 0,
      totalFollowUpsSent: 0,
      totalAutoHunted: 0
    },
    emailFailoverLog: [{ at: nowIso, event: 'SYSTEM_READY', fromInbox: 'Inbox #1', toInbox: 'Inbox #2', detail: '6-inbox safe rotation armed (offline/standalone ready).', isDemo: true }],
    stalledEmailQueue: [],
    webhookEvents: [],
    strategyDirective: {
      id: 'DIR-001', version: 1, updatedAt: nowIso, targetMarkets: ['IN', 'US', 'UK', 'UAE'],
      marketNeed: 'D2C brands and Instagram boutiques losing buyer clicks due to weak product copy and slow DM replies.',
      trendingFormat: '3-second curiosity hook + benefit-led product story + keyword CTA.',
      qualitySpec: 'Under 90 words, zero robotic AI clichés, strict British English for UK clients, natural Hinglish for India.',
      pricingAnchor: 'Lead with Growth Focus Plan (₹999 INR / $99 USD) + 10% extra copy + FREE Hashtag & CTA Bonus.',
      contributors: [
        { agent: 'Global Market Analyst Agent', status: 'ACTIVE', insight: 'India D2C & US/UK Shopify stores convert fastest on 48h turnkey copy bundles.' },
        { agent: 'Competitor Spy Agent', status: 'ACTIVE', insight: 'Our +10% volume + FREE hashtag/CTA pack beats standard market pricing.' },
        { agent: 'Quality Director Agent', status: 'ACTIVE', insight: 'Enforcing <90-word clarity and strict UK British English.' }
      ]
    },
    executionAgents: [
      { id: 'exec-hunter', order: 1, name: '1. Hunter Agent', channel: 'Multi-Country Lead Discovery', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 14, lastRunAt: nowIso, outputSummary: 'Qualified 14 leads across IN, US, UK, UAE.' },
      { id: 'exec-sample', order: 2, name: '2. Sample Maker', channel: 'Instant Mini-Sample Generator', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 11, lastRunAt: nowIso, outputSummary: 'Built 11 tailored micro-samples.' },
      { id: 'exec-sender', order: 3, name: '3. Auto-Sender', channel: 'Multi-Inbox Safe Email Rotation', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 28, lastRunAt: nowIso, outputSummary: 'Sent 28 spintax emails via safe rotation.' },
      { id: 'exec-followup', order: 4, name: '4. Follow-Up Bot (Day 2 / 4 / 7)', channel: 'Non-Spammy Value Follow-Ups', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 9, lastRunAt: nowIso, outputSummary: 'Queued Day 2/4 value nudges.' },
      { id: 'exec-closer', order: 5, name: '5. AI Closer', channel: 'Live Hinglish/English Negotiation', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 7, lastRunAt: nowIso, outputSummary: 'Closing objections under 90 words.' },
      { id: 'exec-review', order: 6, name: '6. Review Collector', channel: 'Post-Delivery 5★ Reviews', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 2, lastRunAt: nowIso, outputSummary: 'Watching 100%-complete CRM orders.' },
      { id: 'exec-fulfillment', order: 7, name: '7. Service Fulfillment Agent', channel: 'Client-Brief -> Complete Service Pack Builder', status: 'ACTIVE', syncedDirectiveId: 'DIR-001', runsToday: 4, lastRunAt: nowIso, outputSummary: 'Generates complete product descriptions, hooks, WA scripts & bonus packs from customer description.' }
    ],
    parallelHunts: [
      { id: 'hunt-in-d2c', name: 'India D2C & Ethnic Boutiques', country: 'IN', currency: 'INR', language: 'hinglish', britishEnglish: false, niche: 'D2C Skincare & Ethnic Wear', targetPlanId: 'in-growth', channelMix: 'Instagram Cold DM + Non-Opt-In WA + Email', status: 'RUNNING', leadsFound: 18, dailyTarget: 60 },
      { id: 'hunt-us-shopify', name: 'USA Shopify & DTC Brands', country: 'US', currency: 'USD', language: 'english_us', britishEnglish: false, niche: 'Shopify Home & Beauty', targetPlanId: 'gl-growth', channelMix: 'Cold Email + LinkedIn Cold DM', status: 'RUNNING', leadsFound: 14, dailyTarget: 50 },
      { id: 'hunt-uk-boutiques', name: 'UK Boutiques (British English)', country: 'UK', currency: 'USD', language: 'english_uk', britishEnglish: true, niche: 'UK Boutiques & Jewellery', targetPlanId: 'gl-growth', channelMix: 'Cold Email + IG Cold DM', status: 'RUNNING', leadsFound: 11, dailyTarget: 40 },
      { id: 'hunt-uae-luxury', name: 'UAE Luxury Clinics & Perfumery', country: 'UAE', currency: 'USD', language: 'english_global', britishEnglish: false, niche: 'Dubai Luxury & Aesthetics', targetPlanId: 'gl-scale', channelMix: 'LinkedIn Cold DM + Email', status: 'RUNNING', leadsFound: 8, dailyTarget: 30 }
    ],
    crmClients: [
      { id: 'crm-sample-in-1', name: '[SAMPLE] Zari Craft Studio', handle: '@zaricraft.sample', currency: 'INR', market: 'IN', planId: 'in-growth', planName: 'Growth Pack', price: 999, deliverables: '17 Desc · 14 Captions/Hooks · 17 WA Scripts + FREE 30 Hashtags + High-Convert CTA Sheet', progress: 60, advancePaid: true, finalPaid: false, paymentLinkId: '', clientBrief: 'Handcrafted Banarasi & Zari festive ethnic wear for Indian wedding shoppers aged 22-40.', deliveryPackage: null, isDemo: true, isSample: true, createdAt: daysAgo(1), updatedAt: nowIso },
      { id: 'crm-sample-gl-1', name: '[SAMPLE] Solstice Candle Co.', handle: '@solsticecandle.sample', currency: 'USD', market: 'US', planId: 'gl-growth', planName: 'Global Growth', price: 99, deliverables: '28 SEO Desc · 22 Viral Hooks · 11 DM Scripts + FREE 50 Hashtags + CTA Playbook', progress: 100, advancePaid: true, finalPaid: true, paymentLinkId: '', clientBrief: 'Small-batch vegan soy wax aromatherapy candles poured in Austin, TX.', deliveryPackage: null, isDemo: true, isSample: true, createdAt: daysAgo(2), updatedAt: nowIso }
    ],
    reviews: [
      { id: 'rev-sample-1', clientName: '[SAMPLE] Rhea Malhotra — Ethnic Wear', market: 'IN', rating: 5, quote: '[SAMPLE] 48 hours mein 17 descriptions aur WA scripts mili — DM replies double fast ho gaye.', isDemo: true, isSample: true, createdAt: daysAgo(2) },
      { id: 'rev-sample-2', clientName: '[SAMPLE] Oliver Grant — UK Boutique', market: 'UK', rating: 5, quote: '[SAMPLE] Crisp British English product copy and high-converting hooks delivered ahead of schedule.', isDemo: true, isSample: true, createdAt: daysAgo(3) }
    ],
    analyticsSeries: [
      { day: 'Day 1', label: 'Mon', inrBooked: 999, inrCollected: 500, usdBooked: 49, usdCollected: 49, touches: 42, replies: 7, isDemo: true },
      { day: 'Day 2', label: 'Tue', inrBooked: 1998, inrCollected: 1499, usdBooked: 99, usdCollected: 50, touches: 58, replies: 11, isDemo: true },
      { day: 'Day 3', label: 'Wed', inrBooked: 1499, inrCollected: 999, usdBooked: 99, usdCollected: 99, touches: 64, replies: 13, isDemo: true },
      { day: 'Day 4', label: 'Thu', inrBooked: 2498, inrCollected: 1998, usdBooked: 199, usdCollected: 100, touches: 72, replies: 15, isDemo: true },
      { day: 'Day 5', label: 'Fri', inrBooked: 2997, inrCollected: 2498, usdBooked: 99, usdCollected: 99, touches: 81, replies: 18, isDemo: true },
      { day: 'Day 6', label: 'Sat', inrBooked: 1998, inrCollected: 1499, usdBooked: 148, usdCollected: 148, touches: 68, replies: 14, isDemo: true },
      { day: 'Day 7', label: 'Sun', inrBooked: 2498, inrCollected: 1998, usdBooked: 199, usdCollected: 150, touches: 75, replies: 16, isDemo: true }
    ],
    reelsGrowth: {
      approved: false, approvedAt: null, monthlyBudgetInr: 7500, igCooldownDays: 21, minAdConversionPct: 10,
      youtubePostedRegistry: [{ videoId: 'REEL-001', contentHash: 'yt-hash-reel001', title: '3 Hooks That Fix Dead Shopify Product Pages', postedAt: daysAgo(18), isDemo: true }],
      instagramPostHistory: [
        { videoId: 'REEL-001', title: '3 Hooks That Fix Dead Shopify Product Pages', postedAt: daysAgo(25), isDemo: true },
        { videoId: 'REEL-002', title: 'Why Your Instagram Bio Loses WhatsApp Buyers', postedAt: daysAgo(5), isDemo: true }
      ],
      reelsCatalog: [
        { videoId: 'REEL-001', contentHash: 'yt-hash-reel001', title: '3 Hooks That Fix Dead Shopify Product Pages', triggerKeyword: 'HOOKS', views: 14200, comments: 180, dmsTriggered: 26, promoted: false, lastIgPostedAt: daysAgo(25), ytPosted: true, isDemo: true },
        { videoId: 'REEL-002', contentHash: 'yt-hash-reel002', title: 'Why Your Instagram Bio Loses WhatsApp Buyers', triggerKeyword: 'SCRIPTS', views: 8600, comments: 110, dmsTriggered: 7, promoted: false, lastIgPostedAt: daysAgo(5), ytPosted: false, isDemo: true },
        { videoId: 'REEL-003', contentHash: 'yt-hash-reel003', title: 'Before vs After: ₹999 Copy Rewrite Case Study', triggerKeyword: 'SAMPLE', views: 11400, comments: 140, dmsTriggered: 19, promoted: false, lastIgPostedAt: null, ytPosted: false, isDemo: true }
      ],
      activityLog: [{ at: nowIso, level: 'info', message: 'AI Reels & Ads is LOCKED (Standby). Zero ad spend until approved.', isDemo: true }]
    }
  };
}

/* --- Local Offline Engines (Parity for Standalone HTML / Offline Mode) --- */
export function runLocalCoachFallback({ state, lead, clientReply, planId, language }) {
  const currency = lead?.currency || state.settings.activeCurrency || 'INR';
  const plan = findPlanOrFocus(state.plans, planId || lead?.planId, currency);
  const starter = findStarterPlan(state.plans, currency);
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || language === 'english_uk');
  const isHinglish = language === 'hinglish' || (plan.currency === 'INR' && !isUk && language !== 'english_us' && language !== 'english_global');
  const text = String(clientReply || '').toLowerCase();
  const priceText = formatMoney(plan.price, plan.currency);
  const adv = formatMoney(Math.round(plan.price * 0.5), plan.currency);
  const upi = state.settings.upiId || 'contentstudio@upi';
  const globalPayLink = state.settings.stripeLinkBase || state.settings.wiseLinkBase || state.settings.cashfreeLinkBase || 'our secure Cashfree payment link';
  const payStep = plan.currency === 'INR'
    ? (state.settings.cashfreeLinkBase ? `50% advance (${adv}) via Cashfree (${state.settings.cashfreeLinkBase}) or UPI: ${upi}` : `50% advance (${adv}) UPI: ${upi}`)
    : `50% deposit (${adv}) via ${globalPayLink}`;
  let intent = 'value_anchor';
  let stage = 3;
  let isHotLead = false;
  let suggestedUpgradePrice = null;
  let reply = '';
  const hours = plan.deliveryHours || 24;

  if (/\b(not interested|no thanks|nahi chahiye|abhi nahi|stop|unsubscribe)\b/i.test(text)) {
    intent = 'not_interested';
    stage = 4;
    reply = isHinglish
      ? `Bilkul koi baat nahi! Aapke time ke liye shukriya. Jab bhi future mein Reels scripts, ads ya WhatsApp scripts chahiye hon, bas ping kar dijiyega.`
      : `Completely understood — thank you for your time. Whenever you need fresh Reel scripts, paid ads, or DM closing copy later, feel free to reach out.`;
  } else if (/\b(extra|more|additional|\+|bilingual|hindi\s+captions?|hindi\s+scripts?|skus?|cold\s+email|youtube\s+desc|google\s+business|custom\s+funnel)\b/i.test(text)) {
    intent = 'custom_addon_request';
    stage = 4;
    isHotLead = true;
    suggestedUpgradePrice = plan.currency === 'USD'
      ? (plan.price <= 99 ? 199 : plan.price + 100)
      : (plan.price <= 999 ? 1499 : plan.price + 500);
    const upStr = formatMoney(suggestedUpgradePrice, plan.currency);
    const upAdv = formatMoney(Math.round(suggestedUpgradePrice * 0.5), plan.currency);
    const upPay = plan.currency === 'INR' ? `50% advance (${upAdv}) UPI: ${upi}` : `50% deposit (${upAdv}) via ${globalPayLink}`;
    reply = isHinglish
      ? `Bilkul kar denge — 100% included! Aapke extra deliverables + bilingual captions Luxury PDF & 1-Click Copy Pack mein add karke tailored upgrade ${upStr} mein ${hours}h ke andar ready kar denge. Lock karne ke liye ${upPay} share karun?`
      : `Absolutely, 100% included inside your Luxury PDF + 1-Click Copy Pack! Tailored upgrade total is ${upStr} (${hours}h delivery). Ready to lock your custom bundle with ${upPay}?`;
  } else if (/\b(done|upi|bhejo|send link|ready to pay|confirm|start)\b/i.test(text)) {
    intent = 'ready_to_close';
    stage = 5;
    isHotLead = true;
    reply = isHinglish
      ? `Awesome, let's start! ${plan.name} (${priceText}): ${plan.deliverables} (+10% extra copy) + ${plan.bonus}, ${hours}h delivery. Start karne ke liye ${payStep} send karke screenshot bhej dijiye.`
      : `Wonderful! ${plan.name} (${priceText}) includes ${plan.deliverables} (+10% extra volume) + ${plan.bonus}, delivered in ${hours}h. Send ${payStep} and share your product links to begin.`;
  } else if (/\b(advance kyun|why advance|trust|after delivery|50%)\b/i.test(text)) {
    intent = 'advance_objection';
    stage = 4;
    reply = isHinglish
      ? `Fair question! 50% advance (${adv}) aapka ${hours}h priority slot lock karta hai — baaki 50% poora ${plan.name} Demo Preview review karne ke baad. Pehle 2-page FREE custom sample PDF dekhenge?`
      : `Fair question! The 50% deposit (${adv}) locks your ${hours}h delivery slot, and the balance is due only after you review your Demo Preview. Want a free 2-page custom sample PDF first?`;
  } else if (/\b(499|starter|chhota|basic|49\$|\$49|999)\b/i.test(text)) {
    intent = 'starter_request';
    stage = 4;
    isHotLead = true;
    const sPrice = formatMoney(starter.price, starter.currency);
    const sAdv = formatMoney(Math.round(starter.price * 0.5), starter.currency);
    reply = isHinglish
      ? `Bilkul! ${starter.name} (${sPrice}) mein ${starter.deliverables} (+10% extra) + ${starter.bonus} milta hai (${hours}h delivery). Lock karne ke liye 50% advance (${sAdv}) UPI: ${upi} share karun?`
      : `Of course! ${starter.name} (${sPrice}) includes ${starter.deliverables} (+10% extra) + ${starter.bonus} in ${hours}h. Ready to lock it with 50% deposit (${sAdv})?`;
  } else if (/\b(price zyada|mehenga|mehnga|expensive|costly|budget|discount|price)\b/i.test(text)) {
    intent = 'price_objection';
    stage = 4;
    isHotLead = true;
    reply = isHinglish
      ? `Samajhta hoon! ${plan.name} (${priceText}) mein market se +10% extra copy milti hai: ${plan.deliverables} + ${plan.bonus} (${hours}h delivery). Chota start chahiye toh ${starter.name} (${formatMoney(starter.price, starter.currency)}) bhi open hai.`
      : `I hear you! ${plan.name} (${priceText}) packs +10% extra volume vs market: ${plan.deliverables} + ${plan.bonus} in ${hours}h. Or start smaller with ${starter.name} (${formatMoney(starter.price, starter.currency)}).`;
  } else if (/\b(sample|dikhao|demo|example)\b/i.test(text)) {
    intent = 'sample_request';
    stage = 2;
    isHotLead = true;
    reply = isHinglish
      ? `Zaroor! Quick sample for ${lead?.name || 'your brand'}: "Premium ${lead?.niche || 'D2C'} quality, zero compromise — aaj hi order lock karein." Full ${plan.name} (${priceText}): ${plan.deliverables} + ${plan.bonus}, ${hours}h delivery. Start with ${payStep}?`
      : `Gladly! Quick line for ${lead?.name || 'your brand'}: "Crafted to optimize everyday ${lead?.niche || 'D2C'} quality — order today for fast dispatch." Full ${plan.name} (${priceText}): ${plan.deliverables} + ${plan.bonus}. Lock slot with ${payStep}?`;
  } else {
    reply = isHinglish
      ? `${plan.name} (${priceText}) mein ${plan.deliverables} (+10% extra copy) + ${plan.bonus} milta hai — ${hours}h delivery. Start: ${payStep}, baaki 50% delivery par. Slot reserve karun?`
      : `${plan.name} (${priceText}) includes ${plan.deliverables} (+10% extra volume) + ${plan.bonus} within ${hours}h. Simple start: ${payStep}, balance on delivery. Shall I reserve today's slot?`;
  }

  const finalText = cleanHumanCopy(reply, { maxWords: 88, britishEnglish: isUk });
  return {
    source: 'zero_cost_fallback',
    intent,
    stage,
    isHotLead,
    suggestedUpgradePrice,
    wordCount: finalText.split(/\s+/).filter(Boolean).length,
    britishEnglishApplied: isUk,
    directiveId: state.strategyDirective?.id || 'DIR-001',
    planUsed: { id: plan.id, name: plan.name, price: suggestedUpgradePrice || plan.price, currency: plan.currency, advanceAmount: adv },
    reply: finalText,
    nextAction: stage === 5 ? 'Collect 50% advance & click Deal Won!' : 'Send reply and guide toward 50% advance.'
  };
}

export function runLocalFulfillmentFallback({ state, clientName, niche, clientBrief, targetAudience, tone, planId, currency, language, britishEnglish }) {
  const plan = findPlanOrFocus(state.plans, planId, currency || state.settings.activeCurrency);
  const isUk = Boolean(britishEnglish || language === 'english_uk');
  const isHinglish = language === 'hinglish' && !isUk;
  const fmt = (t) => (isUk ? enforceBritishEnglish(t) : t);
  const extractNum = (re, fb) => {
    const m = `${plan.deliverables} ${plan.bonus}`.match(re);
    return m ? safeNumber(m[1], fb, { min: 1, max: 50 }) : fb;
  };
  const dCount = extractNum(/(\d+)\s*(?:seo\s*)?(?:desc|asset)/i, 12);
  const cCount = extractNum(/(\d+)\s*(?:viral\s*)?(?:caption|hook)/i, 10);
  const sCount = extractNum(/(\d+)\s*(?:wa|whatsapp|dm)\s*(?:script|repl)/i, 10);
  const hCount = extractNum(/(\d+)\s*hashtag/i, 30);
  const briefShort = String(clientBrief || '').trim().slice(0, 140) || `${clientName} signature ${niche} lineup`;
  const aud = String(targetAudience || '').trim() || 'daily quality-focused buyers';

  const descriptions = Array.from({ length: dCount }, (_, i) => fmt(
    isHinglish
      ? `${clientName} Pick #${i + 1}: ${briefShort}. Specially ${aud} ke liye — fast dispatch, clean quality. Aaj hi order lock karein.`
      : `${clientName} Spotlight #${i + 1}: ${briefShort}. Built for ${aud} to optimize daily style and color-true quality. Shop now.`
  ));
  const captionsAndHooks = Array.from({ length: cCount }, (_, i) => fmt(
    isHinglish
      ? `Hook #${i + 1}: "${niche} buy karne se pehle ye 3-second check zaroor dekhein!" Caption: ${briefShort}. Comment 'PRICE' details ke liye.`
      : `Hook #${i + 1}: "Stop scrolling if your ${niche} catalog still blends in." Caption: ${briefShort}. Comment 'LINK' to shop.`
  ));
  const salesScripts = Array.from({ length: sCount }, (_, i) => fmt(
    isHinglish
      ? `Script #${i + 1}: "Hi! ${clientName} mein swagat hai. ${briefShort} abhi ready stock mein hai — kya aapka variant reserve kar dun?"`
      : `Script #${i + 1}: "Hi! Thanks for messaging ${clientName}. ${briefShort} is in stock today — shall I send the direct checkout link?"`
  ));
  const slug = String(clientName || 'studio').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'studio';
  const hashtags = Array.from({ length: hCount }, (_, i) => i === 0 ? `#${slug}` : `#${slug}pick${i}`);
  const ctaSheet = isHinglish
    ? ['Comment "PRICE" instant DM ke liye.', 'WhatsApp par "ORDER" bhejein — 48h dispatch.', 'Save & share this reel!']
    : [fmt('Comment "INFO" for instant catalog DM.'), fmt('Tap bio to reserve your color today.'), 'Save this post for your next upgrade.'];

  const pkg = {
    id: `pkg-${Date.now()}`,
    generatedAt: new Date().toISOString(),
    source: 'zero_cost_fulfillment_engine',
    agentName: '7. Service Fulfillment Agent',
    directiveId: state.strategyDirective?.id || 'DIR-001',
    clientName,
    niche,
    planId: plan.id,
    planName: plan.name,
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    britishEnglishApplied: isUk,
    clientBrief,
    targetAudience: aud,
    tone,
    counts: { descriptions: descriptions.length, captionsAndHooks: captionsAndHooks.length, salesScripts: salesScripts.length, hashtags: hashtags.length, ctaLines: ctaSheet.length },
    deliverables: { descriptions, captionsAndHooks, salesScripts, hashtags, ctaSheet }
  };

  const markdown = [
    `# ${pkg.clientName} — Content Studio Delivery Package`,
    `Plan: ${pkg.planName} | Language: ${pkg.language} | Directive: ${pkg.directiveId}`,
    '', '## Client Brief', pkg.clientBrief,
    '', `## 1. Product Descriptions (${descriptions.length})`, ...descriptions.map((x, i) => `${i + 1}. ${x}`),
    '', `## 2. Viral Captions & Hooks (${captionsAndHooks.length})`, ...captionsAndHooks.map((x, i) => `${i + 1}. ${x}`),
    '', `## 3. WhatsApp / DM Sales Scripts (${salesScripts.length})`, ...salesScripts.map((x, i) => `${i + 1}. ${x}`),
    '', `## 4. FREE Hashtags (${hashtags.length})`, hashtags.join(' '),
    '', '## 5. CTA Sheet', ...ctaSheet.map((x) => `- ${x}`)
  ].join('\n');

  return { ok: true, package: pkg, markdown };
}

/* ============================================================================
   V2 GENUINE-ONLY DATA HELPERS (Offline / Standalone Parity)
   ============================================================================ */
export function localLoadDemoData(state) {
  const fresh = createLocalSeedState();
  const nowIso = new Date().toISOString();

  const existingLeads = new Set((state.leads || []).map((l) => String(l.handle || '').toLowerCase().trim()));
  for (const dl of fresh.leads) {
    if (!existingLeads.has(String(dl.handle || '').toLowerCase().trim())) state.leads.push(dl);
  }
  const existingCrm = new Set((state.crmClients || []).map((c) => String(c.handle || '').toLowerCase().trim()));
  for (const dc of fresh.crmClients) {
    if (!existingCrm.has(String(dc.handle || '').toLowerCase().trim())) state.crmClients.push(dc);
  }
  const existingRevs = new Set((state.reviews || []).map((r) => r.id));
  for (const dr of fresh.reviews) {
    if (!existingRevs.has(dr.id)) state.reviews.push(dr);
  }
  if (!Array.isArray(state.outreachLogs)) state.outreachLogs = [];
  const existingOut = new Set(state.outreachLogs.map((o) => o.id));
  for (const dl of fresh.outreachLogs || []) {
    if (!existingOut.has(dl.id)) state.outreachLogs.push(dl);
  }
  if (!Array.isArray(state.analyticsSeries) || state.analyticsSeries.length === 0) {
    state.analyticsSeries = fresh.analyticsSeries;
  }
  if (state.reelsGrowth) {
    const ids = new Set((state.reelsGrowth.reelsCatalog || []).map((r) => r.videoId));
    for (const r of fresh.reelsGrowth.reelsCatalog) if (!ids.has(r.videoId)) state.reelsGrowth.reelsCatalog.push(r);
    const ytIds = new Set((state.reelsGrowth.youtubePostedRegistry || []).map((r) => r.videoId));
    for (const y of fresh.reelsGrowth.youtubePostedRegistry) if (!ytIds.has(y.videoId)) state.reelsGrowth.youtubePostedRegistry.push(y);
    const igIds = new Set((state.reelsGrowth.instagramPostHistory || []).map((r) => r.videoId));
    for (const ig of fresh.reelsGrowth.instagramPostHistory) if (!igIds.has(ig.videoId)) state.reelsGrowth.instagramPostHistory.push(ig);
  }
  state.updatedAt = nowIso;
  return state;
}

export function localClearDemoData(state) {
  const nowIso = new Date().toISOString();
  state.leads = (state.leads || []).filter((l) => !isDemoItem(l) && !/^lead-10[1-5]$/.test(l.id));
  state.crmClients = (state.crmClients || []).filter((c) => !isDemoItem(c));
  state.reviews = (state.reviews || []).filter((r) => !isDemoItem(r));
  state.outreachLogs = (state.outreachLogs || []).filter((o) => !isDemoItem(o));
  state.analyticsSeries = (state.analyticsSeries || []).filter((p) => !isDemoItem(p));

  let firstActive = false;
  for (const ib of state.inboxes || []) {
    ib.sentToday = 0;
    ib.consecutiveFailures = 0;
    ib.cooldownUntil = null;
    ib.lastError = '';
    ib.health = 100;
    ib.status = firstActive ? 'STANDBY QUEUE' : 'SENDING NOW';
    firstActive = true;
  }
  state.stalledEmailQueue = [];
  state.webhookEvents = (state.webhookEvents || []).filter((e) => !isDemoItem(e));
  state.emailFailoverLog = (state.emailFailoverLog || []).filter((e) => !isDemoItem(e));
  if (state.emailFailoverLog.length === 0) {
    state.emailFailoverLog = [{ at: nowIso, event: 'CLEAN_LIVE_READY', detail: 'All demo data erased. Genuine live workspace ready.', isDemo: false }];
  }
  for (const a of state.executionAgents || []) a.runsToday = 0;
  for (const h of state.parallelHunts || []) {
    h.leadsFound = state.leads.filter((l) => l.market === h.country).length;
  }
  if (state.reelsGrowth) {
    state.reelsGrowth.approved = false;
    state.reelsGrowth.approvedAt = null;
    state.reelsGrowth.youtubePostedRegistry = (state.reelsGrowth.youtubePostedRegistry || []).filter((x) => !isDemoItem(x));
    state.reelsGrowth.instagramPostHistory = (state.reelsGrowth.instagramPostHistory || []).filter((x) => !isDemoItem(x));
    state.reelsGrowth.reelsCatalog = (state.reelsGrowth.reelsCatalog || []).filter((x) => !isDemoItem(x));
    state.reelsGrowth.activityLog = [{ at: nowIso, level: 'info', message: 'Demo reels cleared. Module remains LOCKED until approved.', isDemo: false }];
  }
  state.updatedAt = nowIso;
  return state;
}

/* ============================================================================
   V2 MASTER AI CONTROL AGENT — LOCAL INTENT ENGINE (Offline / Fallback Parity)
   ============================================================================ */
const LOCAL_TAB_ALIASES = [
  { tab: 'analytics', re: /\b(analytics|dashboard|chart|charts|graph|graphs|stats|metrics|overview|report)\b/i },
  { tab: 'manual', re: /\b(manual|outreach|dm|coach|reply|leads|prospects|queue)\b/i },
  { tab: 'global', re: /\b(global|agent|agents|hunt|hunts|multi-?hunt|strategy|sprint|reviews|scale)\b/i },
  { tab: 'api', re: /\b(api|automation|inbox|inboxes|email rotation|failover|webhook|webhooks)\b/i },
  { tab: 'crm', re: /\b(crm|payment|payments|ledger|clients|deals|revenue|csv)\b/i },
  { tab: 'reels', re: /\b(reel|reels|shorts|ads|paid ads|youtube|instagram reels)\b/i },
  { tab: 'plans', re: /\b(plan|plans|pricing|price|prices|pack|packs|retainer)\b/i },
  { tab: 'app', re: /\b(setting|settings|setup|config|keys|api keys|layout|app|install|upi)\b/i }
];

const LOCAL_WIDGET_ALIASES = [
  { id: 'widget-revenue-trend', re: /\b(revenue|profit|trend|area|line)\b/i },
  { id: 'widget-funnel', re: /\b(funnel|outreach|conversion|bar)\b/i },
  { id: 'widget-plan-mix', re: /\b(plan|mix|donut|sales mix|share)\b/i },
  { id: 'widget-inbox-health', re: /\b(inbox|health|cap|email)\b/i },
  { id: 'widget-velocity-gauge', re: /\b(velocity|gauge|sprint|20\/day|scale)\b/i }
];

export function runLocalMasterAgentCommand(rawCommand, state) {
  const cmd = String(rawCommand || '').trim();
  const lower = cmd.toLowerCase();
  if (!cmd) return { ok: false, error: 'Please enter or speak a command.' };

  const actions = [];
  if (/\b(live mode|go live|production mode|switch to live|live on|live karo|live chalu)\b/i.test(lower)) {
    actions.push({ type: 'set_app_mode', mode: 'live' });
  } else if (/\b(demo mode|try mode|dry mode|dry run|sandbox|switch to demo|switch to try|switch to dry|demo on|try karo|dry karo)\b/i.test(lower)) {
    actions.push({ type: 'set_app_mode', mode: 'demo' });
  }

  if (/\b(clear|delete|remove|wipe|hatao|saaf)\b.*\b(demo|sample)\b/i.test(lower) || /\b(genuine only)\b/i.test(lower)) {
    actions.push({ type: 'clear_demo_data' });
  } else if (/\b(load|restore|add|inject)\b.*\b(demo|sample)\b/i.test(lower)) {
    actions.push({ type: 'load_demo_data' });
  }

  if (/\b(usd|dollar|global currency|switch to usd)\b/i.test(lower) && !/\bplan\b/i.test(lower)) {
    actions.push({ type: 'set_currency', currency: 'USD' });
  } else if (/\b(inr|rupee|india currency|switch to inr)\b/i.test(lower) && !/\bplan\b/i.test(lower)) {
    actions.push({ type: 'set_currency', currency: 'INR' });
  }

  const priceByOldNum = cmd.match(/(?:change|update|set|make|edit)\s+(?:₹|\$)?(\d+(?:\.\d+)?)\s*(?:plan|pack)?\s+(?:price\s+)?(?:to|ko|=)\s*(?:₹|\$)?(\d+(?:\.\d+)?)/i);
  const priceByName = cmd.match(/(?:change|update|set|make|edit)\s+(starter|growth|scale|global starter|global growth|global scale)\s*(?:pack|plan)?\s*(?:price\s+)?(?:to|ko|=)\s*(?:₹|\$)?(\d+(?:\.\d+)?)/i);
  if (priceByOldNum) {
    actions.push({ type: 'update_plan_price', matchPrice: Number(priceByOldNum[1]), newPrice: Number(priceByOldNum[2]) });
  } else if (priceByName) {
    actions.push({ type: 'update_plan_price', matchName: priceByName[1].trim(), newPrice: Number(priceByName[2]) });
  }

  const focusByPrice = cmd.match(/(?:set|make)\s+(?:₹|\$)?(\d+(?:\.\d+)?)\s*(?:plan|pack)?\s+(?:as\s+)?(?:default\s+)?focus/i);
  const focusByName = cmd.match(/(?:set|make)\s+(starter|growth|scale|global starter|global growth|global scale)\s*(?:pack|plan)?\s+(?:as\s+)?(?:default\s+)?focus/i);
  if (focusByPrice) actions.push({ type: 'set_focus_plan', matchPrice: Number(focusByPrice[1]) });
  else if (focusByName) actions.push({ type: 'set_focus_plan', matchName: focusByName[1].trim() });

  const renameMatch = cmd.match(/rename\s+(.+?)\s+to\s+(.+)/i);
  if (renameMatch) actions.push({ type: 'rename_plan', matchName: renameMatch[1].trim(), newName: renameMatch[2].trim() });

  const addLeadMatch = cmd.match(/\badd\s+(?:new\s+)?(?:lead|client|prospect)\s+(.+)/i);
  if (addLeadMatch) {
    const rest = addLeadMatch[1].trim();
    const hm = rest.match(/(@[a-zA-Z0-9._-]+|\+?\d[\d\s-]{7,15}|https?:\/\/\S+|linkedin\.com\/\S+|fb\.com\/\S+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const handle = hm ? hm[1].trim() : `@${rest.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18)}`;
    const name = hm ? rest.replace(hm[0], '').replace(/[-,|]+/g, ' ').trim() || handle : rest;
    actions.push({ type: 'add_lead', name: name.slice(0, 80), handle: handle.slice(0, 120) });
  }

  const addInboxMatch = cmd.match(/\badd\s+(?:email\s+)?inbox\s+([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:.*?\bcap\s*(\d+))?/i);
  if (addInboxMatch) {
    actions.push({ type: 'add_inbox', email: addInboxMatch[1].trim(), dailyCap: addInboxMatch[2] ? Number(addInboxMatch[2]) : 15 });
  }

  if (/\b(run|launch|start|find)\b.*\b(hunt|leads)\b/i.test(lower) && !addLeadMatch) {
    const huntId = /\buk\b/i.test(lower) ? 'hunt-uk-boutiques' : /\busa?\b/i.test(lower) ? 'hunt-us-shopify' : /\buae|dubai\b/i.test(lower) ? 'hunt-uae-luxury' : /\bindia\b/i.test(lower) ? 'hunt-in-d2c' : 'ALL';
    actions.push({ type: 'launch_hunt', huntId });
  }

  if (/\b(broadcast|update strategy|strategy brief|collective brief|directive)\b/i.test(lower)) {
    actions.push({ type: 'broadcast_directive' });
  }

  if (/\b(compact)\b.*\b(layout|mode|density|view)\b/i.test(lower) || /\bswitch to compact\b/i.test(lower)) {
    actions.push({ type: 'update_layout', density: 'compact' });
  } else if (/\b(spacious|comfortable|normal)\b.*\b(layout|mode|density|view)\b/i.test(lower)) {
    actions.push({ type: 'update_layout', density: 'spacious' });
  }
  if (/\b(vibrant|high glow|more gold)\b/i.test(lower)) actions.push({ type: 'update_layout', accentIntensity: 'vibrant' });
  else if (/\b(minimal|subtle|calm)\b.*\b(glow|accent|background|liquid)\b/i.test(lower)) actions.push({ type: 'update_layout', accentIntensity: 'minimal' });
  else if (/\b(reset)\b.*\b(layout|widgets|dashboard)\b/i.test(lower)) actions.push({ type: 'update_layout', reset: true });

  const hideW = /\b(hide|chhupao|band karo)\b/i.test(lower) && /\b(widget|chart|graph|card|funnel|revenue|mix|inbox|velocity|gauge)\b/i.test(lower);
  const showW = /\b(show|dikhao|unhide|enable)\b/i.test(lower) && /\b(widget|chart|graph|card|funnel|revenue|mix|inbox|velocity|gauge)\b/i.test(lower);
  const moveTop = /\b(move|put|pin)\b.*\b(top|first)\b/i.test(lower);
  if (hideW || showW || moveTop) {
    const mw = LOCAL_WIDGET_ALIASES.find((w) => w.re.test(lower));
    if (mw) {
      if (hideW) actions.push({ type: 'update_layout', toggleWidget: { id: mw.id, visible: false } });
      else if (showW) actions.push({ type: 'update_layout', toggleWidget: { id: mw.id, visible: true } });
      if (moveTop) actions.push({ type: 'update_layout', moveToTop: mw.id });
    }
  }

  const explicitNav = /\b(open|go to|switch to|show|kholo|jao|dikhao|tab|view)\b/i.test(lower);
  if (explicitNav || actions.length === 0) {
    for (const entry of LOCAL_TAB_ALIASES) {
      if (entry.re.test(lower)) {
        if (actions.length === 0 || (/\b(kholo|open|go to)\b/i.test(lower) && entry.tab !== 'plans' && entry.tab !== 'api')) {
          actions.push({ type: 'navigate_tab', tab: entry.tab });
        }
        break;
      }
    }
  }

  const executed = [];
  const clientDirectives = { navigateTab: null, openConfirmClearDemo: false };

  for (const act of actions) {
    if (act.type === 'navigate_tab') {
      clientDirectives.navigateTab = act.tab;
      executed.push(`Switched view to "${act.tab}" tab.`);
    } else if (act.type === 'set_app_mode') {
      state.settings.appMode = act.mode === 'live' ? 'live' : 'demo';
      executed.push(act.mode === 'live' ? 'Activated LIVE MODE (real APIs enabled; simulations blocked).' : 'Switched to TRY / DEMO MODE (safe sandbox active).');
    } else if (act.type === 'set_currency') {
      state.settings.activeCurrency = act.currency;
      executed.push(`Switched currency to ${act.currency}.`);
    } else if (act.type === 'update_plan_price') {
      const nextPrice = safeNumber(act.newPrice, -1);
      const plan = act.matchPrice !== undefined
        ? state.plans.find((p) => Number(p.price) === Number(act.matchPrice))
        : state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
      if (plan && nextPrice > 0) {
        const oldText = formatMoney(plan.price, plan.currency);
        plan.price = Math.round(nextPrice * 100) / 100;
        for (const c of state.crmClients || []) if (c.planId === plan.id) c.price = plan.price;
        executed.push(`Updated "${plan.name}" price ${oldText} → ${formatMoney(plan.price, plan.currency)} (synced everywhere).`);
      }
    } else if (act.type === 'set_focus_plan') {
      const plan = act.matchPrice !== undefined
        ? state.plans.find((p) => Number(p.price) === Number(act.matchPrice))
        : state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
      if (plan) {
        for (const p of state.plans) if (p.currency === plan.currency) p.isFocus = p.id === plan.id;
        executed.push(`Set "${plan.name}" (${formatMoney(plan.price, plan.currency)}) as Default Focus Plan (★).`);
      }
    } else if (act.type === 'rename_plan') {
      const plan = state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
      if (plan && act.newName) {
        const oldName = plan.name;
        plan.name = act.newName.slice(0, 60);
        for (const c of state.crmClients || []) if (c.planId === plan.id) c.planName = plan.name;
        executed.push(`Renamed "${oldName}" → "${plan.name}".`);
      }
    } else if (act.type === 'add_lead') {
      const norm = normalizeHandle(act.handle);
      if (!state.leads.some((l) => normalizeHandle(l.handle) === norm)) {
        const cur = state.settings.activeCurrency || 'INR';
        const plan = findPlanOrFocus(state.plans, null, cur);
        state.leads.unshift({
          id: `lead-ai-${Date.now()}`, name: act.name, niche: 'D2C Brand',
          channel: act.handle.startsWith('+') ? 'Non-Opt-In WhatsApp' : 'Instagram Cold DM',
          handle: act.handle, email: isValidEmail(act.handle) ? act.handle : '',
          market: cur === 'INR' ? 'IN' : 'US', currency: cur,
          language: cur === 'INR' ? 'hinglish' : 'english_us', britishEnglish: false,
          planId: plan.id, status: 'Pending', stage: 1, lastClientReply: '', lastAiReply: '',
          isDemo: false, isSample: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        });
        clientDirectives.navigateTab = 'manual';
        executed.push(`Added genuine lead "${act.name}" (${act.handle}).`);
      }
    } else if (act.type === 'add_inbox' && isValidEmail(act.email)) {
      if (!state.inboxes.some((i) => i.email.toLowerCase() === act.email.toLowerCase())) {
        state.inboxes.push({
          id: `inbox-ai-${Date.now()}`, label: `Inbox #${state.inboxes.length + 1}`, email: act.email,
          provider: 'Gmail Apps Script (HTTPS 443)', transport: 'https_gas_relay',
          dailyCap: safeNumber(act.dailyCap, 15, { min: 1, max: 100 }), sentToday: 0, health: 100,
          consecutiveFailures: 0, status: 'STANDBY QUEUE', cooldownUntil: null, lastError: ''
        });
        clientDirectives.navigateTab = 'api';
        executed.push(`Added inbox ${act.email}.`);
      }
    } else if (act.type === 'launch_hunt') {
      const isDemo = state.settings.appMode !== 'live';
      const targets = act.huntId === 'ALL' ? state.parallelHunts : state.parallelHunts.filter((h) => h.id === act.huntId);
      for (const h of targets) {
        h.leadsFound += 1;
        const p = findPlanOrFocus(state.plans, h.targetPlanId, h.currency);
        state.leads.unshift({
          id: `lead-h-${Date.now()}-${h.leadsFound}`, name: `${h.country} Brand #${h.leadsFound}`, niche: h.niche,
          channel: h.country === 'IN' ? 'Instagram Cold DM' : 'LinkedIn Cold DM',
          handle: `@${h.country.toLowerCase()}studio_${h.leadsFound}`, email: '', market: h.country, currency: h.currency,
          language: h.language, britishEnglish: h.britishEnglish, planId: p.id, status: 'Pending', stage: 1,
          lastClientReply: '', lastAiReply: '', isDemo, isSample: isDemo,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        });
      }
      executed.push(`Launched hunt (${act.huntId}) — added ${targets.length} lead(s).`);
    } else if (act.type === 'broadcast_directive') {
      const nextV = safeNumber(state.strategyDirective?.version, 1) + 1;
      const nextId = `DIR-${String(nextV).padStart(3, '0')}`;
      state.strategyDirective.version = nextV;
      state.strategyDirective.id = nextId;
      for (const a of state.executionAgents || []) a.syncedDirectiveId = nextId;
      executed.push(`Broadcasted Strategy Directive ${nextId} to all 7 agents.`);
    } else if (act.type === 'clear_demo_data') {
      clientDirectives.openConfirmClearDemo = true;
      executed.push('Opened Clear All Demo Data confirmation modal (genuine records stay safe).');
    } else if (act.type === 'load_demo_data') {
      localLoadDemoData(state);
      executed.push('Loaded sample/demo data safely without overwriting genuine records.');
    } else if (act.type === 'update_layout') {
      state.layoutConfig = normalizeLayoutConfig(state.layoutConfig);
      if (act.reset) {
        state.layoutConfig = normalizeLayoutConfig(null);
        executed.push('Reset dashboard layout to defaults.');
      }
      if (act.density) {
        state.layoutConfig.density = act.density;
        executed.push(`Switched UI density to ${act.density}.`);
      }
      if (act.accentIntensity) {
        state.layoutConfig.accentIntensity = act.accentIntensity;
        executed.push(`Switched liquid glow to ${act.accentIntensity}.`);
      }
      if (act.toggleWidget?.id) {
        const w = state.layoutConfig.widgets.find((x) => x.id === act.toggleWidget.id);
        if (w) {
          w.visible = Boolean(act.toggleWidget.visible);
          executed.push(`${w.visible ? 'Shown' : 'Hidden'} "${w.title}" widget.`);
          clientDirectives.navigateTab = 'analytics';
        }
      }
      if (act.moveToTop) {
        const idx = state.layoutConfig.widgets.findIndex((x) => x.id === act.moveToTop);
        if (idx > 0) {
          const [picked] = state.layoutConfig.widgets.splice(idx, 1);
          state.layoutConfig.widgets.unshift(picked);
          executed.push(`Moved "${picked.title}" to top of Analytics Dashboard.`);
          clientDirectives.navigateTab = 'analytics';
        }
      }
      saveLocalLayout(state.layoutConfig);
    } else if (act.type === 'auto_heal_inboxes') {
      for (const ib of (state.inboxes || [])) {
        ib.consecutiveFailures = 0;
        ib.lastError = '';
        ib.health = Math.max(safeNumber(ib.health, 92), 92);
      }
      clientDirectives.navigateTab = 'api';
      executed.push('Auto-healed all inboxes & cleared stale error flags.');
    } else if (act.type === 'toggle_autopilot') {
      if (!state.autoPilot) state.autoPilot = { enabled: false, intervalMinutes: 15, batchSizePerRun: 3 };
      state.autoPilot.enabled = Boolean(act.enabled);
      clientDirectives.navigateTab = 'api';
      executed.push(state.autoPilot.enabled ? 'Enabled 24/7 Auto-Pilot.' : 'Paused 24/7 Auto-Pilot.');
    }
  }

  let reply = executed.length > 0 ? executed.join(' ') : '';
  if (!reply) {
    const mode = state.settings?.appMode === 'live' ? 'LIVE' : 'DRY / TRY';
    const errs = (state.inboxes || []).filter((ib) => ib.lastError).map((ib) => `${ib.label}: ${ib.lastError}`);
    if (/\b(heal|auto-?heal|fix inbox)\b/i.test(lower)) {
      for (const ib of (state.inboxes || [])) { ib.consecutiveFailures = 0; ib.lastError = ''; }
      clientDirectives.navigateTab = 'api';
      executed.push('Auto-healed all inboxes.');
      reply = 'Sabhi inboxes heal kar diye aur purane errors clear ho gaye ✓';
    } else if (/\b(api|key|serper|gemini|cashfree|stripe|wise|upstash)\b/i.test(lower) && /\b(kahan|where|milega|daalu|change|setup)\b/i.test(lower)) {
      clientDirectives.navigateTab = 'app';
      clientDirectives.scrollToSection = 'setup-apis-card';
      reply = '📍 Saari API Keys (Gemini, Serper, Email Relay, Cashfree Payments, Stripe/Wise, Upstash) 08 Settings → 02 Live Server Credential Audit & API Vault mein hain. Maine open kar diya hai!';
    } else if (/\b(email|relay|code\.gs|apps script|inbox)\b/i.test(lower) && /\b(kahan|where|milega|daalu|change|replace)\b/i.test(lower)) {
      clientDirectives.navigateTab = 'api';
      clientDirectives.scrollToSection = 'api-inline-relay-drawer';
      reply = '📍 Email Relay, Copy Exact Code.gs, Test Email, Auto-Pilot aur Sending Inboxes sab 04 API Auto mein hi hain — Settings jaane ki zaroorat nahi! Maine open kar diya hai.';
    } else {
      const pending = (state.emailOutboxQueue || []).filter((r) => r.status === 'Pending').length;
      const errBlock = errs.length > 0
        ? `\n⚠️ Active Errors:\n• ${errs.slice(0, 3).join('\n• ')}`
        : (mode !== 'LIVE' ? '\n⚠️ Note: System DRY / TRY sandbox mode mein hai — real sends ke liye "Switch to Live Mode" bolein.' : '\n✅ Koi local inbox error nahi hai.');
      reply = `🩺 System Snapshot — Mode: ${mode} | Inboxes: ${(state.inboxes || []).length} | Pending Emails: ${pending} | Leads: ${(state.leads || []).length} | CRM: ${(state.crmClients || []).length}.${errBlock}\n\nAap mujhse koi bhi error, setting location, ya command pooch sakte hain (e.g. "Email kyun nahi ja raha?", "API keys kahan hain?", "Heal inboxes", "Switch to Live Mode").`;
    }
  }

  return {
    ok: true,
    source: 'local_diagnostic_engine',
    command: cmd,
    actionsExecuted: executed,
    clientDirectives,
    reply
  };
}


