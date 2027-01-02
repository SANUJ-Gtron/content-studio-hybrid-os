import { safeNumber } from '../lib/security.js';
import { resolvePaymentConfigForMarket } from './marketScheduler.js';
import {
  sanitizeBrandName,
  scrubContactAndJunkText,
  smartTruncate
} from './brandScraper.js';

const BRITISH_REPLACEMENTS = [
  [/\bcolors\b/gi, 'colours'],
  [/\bcolor\b/gi, 'colour'],
  [/\bcolored\b/gi, 'coloured'],
  [/\bcoloring\b/gi, 'colouring'],
  [/\borganizations\b/gi, 'organisations'],
  [/\borganization\b/gi, 'organisation'],
  [/\borganize\b/gi, 'organise'],
  [/\borganized\b/gi, 'organised'],
  [/\banalyze\b/gi, 'analyse'],
  [/\banalyzed\b/gi, 'analysed'],
  [/\banalyzing\b/gi, 'analysing'],
  [/\boptimize\b/gi, 'optimise'],
  [/\boptimized\b/gi, 'optimised'],
  [/\boptimizing\b/gi, 'optimising'],
  [/\boptimization\b/gi, 'optimisation'],
  [/\bpersonalize\b/gi, 'personalise'],
  [/\bpersonalized\b/gi, 'personalised'],
  [/\bcatalogs\b/gi, 'catalogues'],
  [/\bcatalog\b/gi, 'catalogue'],
  [/\bcenters\b/gi, 'centres'],
  [/\bcenter\b/gi, 'centre'],
  [/\bprograms\b/gi, 'programmes'],
  [/\bprogram\b/gi, 'programme'],
  [/\bfavor\b/gi, 'favour'],
  [/\bfavorite\b/gi, 'favourite'],
  [/\bbehavior\b/gi, 'behaviour'],
  [/\bspecialized\b/gi, 'specialised'],
  [/\bcustomizing\b/gi, 'customising'],
  [/\bcustomize\b/gi, 'customise'],
  [/\bcustomized\b/gi, 'customised'],
  [/\bfinalize\b/gi, 'finalise'],
  [/\brecognize\b/gi, 'recognise'],
  [/\bprioritize\b/gi, 'prioritise'],
  [/\bmodernize\b/gi, 'modernise'],
  [/\bmaximize\b/gi, 'maximise'],
  [/\bminimize\b/gi, 'minimise']
];

const BANNED_ROBOTIC_PATTERNS = [
  /\bdear\s+(?:sir\s*\/?\s*madam|sir|madam|valued\s+customer)\b[,:\s]*/gi,
  /\bi\s+hope\s+this\s+(?:email|message)\s+finds\s+you\s+well\b[.,!\s]*/gi,
  /\bwe\s+are\s+a\s+(?:leading|premier|top|full-service)\s+(?:digital\s+marketing\s+)?agency\b[.,!\s]*/gi,
  /\bwe\s+are\s+a\s+digital\s+marketing\s+agency\b[.,!\s]*/gi,
  /\bjust\s+checking\s+in\b[.,!\s—-]*/gi,
  /\bjust\s+following\s+up\b[.,!\s—-]*/gi,
  /\bquick\s+follow-?up\b[.,!\s—-]*/gi,
  /\bguaranteed\s+\d+x\s+(?:sales|revenue|roi)(?:\s+in\s+\d+\s+days?)?\b/gi,
  /\b(synergy|leverage|turnkey|delve|game-changer|unlock your potential|revolutionize|revolutionise|seamless ecosystem|cutting-edge)\b/gi
];

function matchCase(source, target) {
  if (source === source.toUpperCase()) return target.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

/**
 * Enforces strict British English spelling for UK hunts & UK clients.
 * Prevents American spelling leakage (color -> colour, optimize -> optimise, analyze -> analyse).
 */
export function enforceBritishEnglish(text) {
  let out = String(text ?? '');
  for (const [pattern, replacement] of BRITISH_REPLACEMENTS) {
    out = out.replace(pattern, (m) => matchCase(m, replacement));
  }
  return out;
}

/**
 * Strips robotic agency spam, banned cold-outreach clichés, and fabricated revenue guarantees.
 */
export function stripRoboticSpam(text) {
  let out = String(text ?? '');
  for (const pattern of BANNED_ROBOTIC_PATTERNS) {
    out = out.replace(pattern, '');
  }
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strips robotic AI buzzwords / spam phrases and trims replies cleanly under maxWords.
 */
export function cleanHumanCopy(text, { maxWords = 88, britishEnglish = false } = {}) {
  let out = stripRoboticSpam(text);

  if (britishEnglish) {
    out = enforceBritishEnglish(out);
  }

  const words = out.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    // Preserve paragraph newlines up to maxWords
    const tokens = out.match(/\S+|\s+/g) || [];
    let count = 0;
    let built = '';
    for (const tok of tokens) {
      if (/\S/.test(tok)) {
        if (count >= maxWords) break;
        count += 1;
      }
      built += tok;
    }
    out = built.trim().replace(/[,;:-]+$/, '');
    if (out && !/[.!?]$/.test(out)) out += '.';
  }
  return out.trim();
}

export function formatMoney(amount, currency = 'INR') {
  const n = safeNumber(amount, 0, { min: 0 });
  if (currency === 'USD') {
    return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function getCurrencyPlans(plans = [], currency = 'INR') {
  return plans.filter((p) => p.currency === currency);
}

export function findPlanOrFocus(plans = [], planId, currency = 'INR') {
  const exact = plans.find((p) => p.id === planId);
  if (exact) return exact;
  const sameCurrency = getCurrencyPlans(plans, currency);
  return sameCurrency.find((p) => p.isFocus) || sameCurrency[0] || plans[0];
}

export function findStarterPlan(plans = [], currency = 'INR') {
  const sameCurrency = getCurrencyPlans(plans, currency);
  if (sameCurrency.length === 0) return plans[0];
  return [...sameCurrency].sort((a, b) => a.price - b.price)[0];
}

export function findProUpgradePlan(plans = [], currency = 'INR') {
  const sameCurrency = getCurrencyPlans(plans, currency);
  if (sameCurrency.length === 0) return plans[0];
  return [...sameCurrency].sort((a, b) => b.price - a.price)[0];
}

/**
 * Extracts requested AI-generatable custom add-ons from a client's reply or brief
 * so AI Closer NEVER declines extra deliverables and persists them for PDF generation.
 */
export function extractRequestedCustomAddons(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const lower = text.toLowerCase();
  const addons = [];
  const seen = new Set();

  const pushAddon = (key, label, count, type) => {
    if (seen.has(key)) return;
    seen.add(key);
    addons.push({ key, label, count, type, requestedAt: new Date().toISOString() });
  };

  // Extra product descriptions / SKUs (e.g. "extra 20 product descriptions", "50 SKUs")
  const skuMatch = lower.match(/(?:extra|more|additional|\+)?\s*(\d{1,3})?\s*(?:cro\s*)?(?:product\s*desc(?:riptions?)?|skus?|catalog(?:ue)?\s*items?)/i);
  if (skuMatch && (/(extra|more|additional|\+|need|want|also|add)/i.test(lower) || skuMatch[1])) {
    const count = safeNumber(skuMatch[1], 20, { min: 5, max: 60 });
    pushAddon('extra_product_descriptions', `Extra ${count} CRO Product Descriptions`, count, 'cro_descriptions');
  }

  // Bilingual Hindi / Devanagari captions & scripts
  if (/\b(hindi\s+captions?|hindi\s+scripts?|hindi\s+reels?|bilingual|devanagari|hindi\s+version|hindi\s+mein|हिंदी)\b/i.test(text)) {
    const countMatch = lower.match(/(\d{1,2})\s*hindi/i);
    const count = safeNumber(countMatch?.[1], 15, { min: 5, max: 40 });
    pushAddon('bilingual_hindi_pack', `Bilingual Hindi (हिंदी) + Hinglish Captions & Scripts (${count})`, count, 'hindi_bilingual');
  }

  // Cold email sequences / email flows
  if (/\b(cold\s+email|email\s+sequence|email\s+funnel|outreach\s+emails?|newsletter\s+sequence)\b/i.test(lower)) {
    const countMatch = lower.match(/(\d{1,2})\s*(?:cold\s*)?email/i);
    const count = safeNumber(countMatch?.[1], 7, { min: 3, max: 20 });
    pushAddon('cold_email_sequence', `${count}-Part Cold Email / Revenue Sequence`, count, 'cold_emails');
  }

  // YouTube descriptions / SEO titles
  if (/\b(youtube\s+desc|youtube\s+seo|yt\s+desc|youtube\s+titles?|youtube\s+scripts?)\b/i.test(lower)) {
    const countMatch = lower.match(/(\d{1,2})\s*(?:youtube|yt)/i);
    const count = safeNumber(countMatch?.[1], 10, { min: 3, max: 30 });
    pushAddon('youtube_descriptions', `${count} YouTube SEO Descriptions & Hook Titles`, count, 'youtube_seo');
  }

  // Google Business Profile posts
  if (/\b(google\s+business|gbp\s+posts?|gmb\s+posts?|google\s+maps?\s+posts?)\b/i.test(lower)) {
    const countMatch = lower.match(/(\d{1,2})\s*(?:google|gbp|gmb)/i);
    const count = safeNumber(countMatch?.[1], 10, { min: 5, max: 30 });
    pushAddon('gbp_posts', `${count} Google Business Profile Promo Posts`, count, 'gbp_posts');
  }

  // Custom funnel / landing page / website copy
  if (/\b(custom\s+funnel|funnel\s+copy|sales\s+page|landing\s+page\s+copy|checkout\s+copy|vsl\s+script)\b/i.test(lower)) {
    pushAddon('custom_funnel_copy', 'Custom Sales Funnel & Landing Page Conversion Copy', 5, 'funnel_copy');
  }

  // Extra reels / ads requested explicitly
  if (/\b(extra|more|additional)\s+(\d{1,2}\s+)?(?:reels?|shorts?|tiktok|ads?|ad\s+cop|carousels?)\b/i.test(lower)) {
    const countMatch = lower.match(/(?:extra|more|additional)\s+(\d{1,2})/i);
    const count = safeNumber(countMatch?.[1], 10, { min: 5, max: 30 });
    pushAddon('extra_reels_ads', `Extra ${count} Viral Reels Scripts & Paid Ad Copies`, count, 'extra_reels_ads');
  }

  return addons;
}

/**
 * Classifies client reply intent with explicit negation support, Custom Add-On detection,
 * and Hot-Lead tagging so positive replies, price queries, and add-ons pin immediately.
 */
export function detectReplyIntent(rawReply) {
  const text = String(rawReply ?? '').trim();
  const lower = text.toLowerCase();
  if (!lower) return { intent: 'empty', stage: 1, isHotLead: false, requestedAddons: [] };

  // 1. Check explicit rejections / opt-out FIRST (negation safety guard)
  if (
    /\b(not interested|no thanks|no thank you|stop messaging|unsubscribe|remove me|don'?t contact|do not contact|nahi chahiye|abhi nahi|not needed|mat bhejo|band karo)\b/i.test(lower)
  ) {
    return { intent: 'not_interested', stage: 4, isHotLead: false, requestedAddons: [] };
  }

  // 2. Dynamic Custom Add-On / Upsell request (AI Closer NEVER declines AI-generatable extras!)
  const requestedAddons = extractRequestedCustomAddons(text);
  if (requestedAddons.length > 0 || /\b(custom\s+pack|custom\s+bundle|add-?on|can you also write|can you also add|extra deliverables?)\b/i.test(lower)) {
    return {
      intent: 'custom_addon_request',
      stage: 4,
      isHotLead: true,
      hotLeadReason: `Custom Add-On Upsell (${requestedAddons.map((a) => a.label).join(' + ') || 'Custom Bundle'})`,
      requestedAddons
    };
  }

  // 3. Ready to close / UPI / Payment link / Micro-CTA "YES" or "GO"
  if (
    /^(yes|go|interested|sure|ok|okay|yep|haan|ha)[.!?\s]*$/i.test(lower) ||
    /\b(done|upi|bhejo|send link|payment link|ready to pay|let'?s start|lets start|book it|confirm|kar do|shuru karo|start karte|pay now|invoice|cashfree|stripe|wise|lock it|reply go|reply yes)\b/i.test(lower)
  ) {
    return { intent: 'ready_to_close', stage: 5, isHotLead: true, hotLeadReason: 'Ready to Pay / Requested Link', requestedAddons: [] };
  }

  // 4. Asking why advance / trust concern
  if (
    /\b(advance kyun|why advance|pehle paisa|pay later|after delivery|trust|scam|fake|guarantee|refund|50%|half payment)\b/i.test(lower)
  ) {
    return { intent: 'advance_objection', stage: 4, isHotLead: true, hotLeadReason: 'Payment / Trust Inquiry', requestedAddons: [] };
  }

  // 5. Wants starter / smaller tier (e.g. ₹999 starter, ₹499, $99, small pack)
  if (
    /\b(499|starter|chhota|chota|small pack|basic plan|49\$|\$49|entry pack|try small|kam wala)\b/i.test(lower)
  ) {
    return { intent: 'starter_request', stage: 4, isHotLead: true, hotLeadReason: 'Starter Pack Inquiry', requestedAddons: [] };
  }

  // 6. Price objection
  if (
    /\b(price zyada|mehenga|mehnga|mahanga|costly|expensive|too much|budget tight|discount|kam karo|less price|out of budget|zyada hai)\b/i.test(lower)
  ) {
    return { intent: 'price_objection', stage: 4, isHotLead: true, hotLeadReason: 'Price Negotiation', requestedAddons: [] };
  }

  // 7. Sample request
  if (
    /\b(sample|dikhao|example|portfolio|previous work|demo|show me|proof|kaisa hoga|send it|drop it|bhej do)\b/i.test(lower)
  ) {
    return { intent: 'sample_request', stage: 2, isHotLead: true, hotLeadReason: 'Requested Free Sample', requestedAddons: [] };
  }

  // 8. General interest / price / details / delivery
  if (
    /\b(details|tell me more|how does|price|pricing|rates|kitna|kya milega|deliverables|time|kab tak|pro pack|revenue os|1499|999)\b/i.test(lower)
  ) {
    return { intent: 'value_anchor', stage: 3, isHotLead: true, hotLeadReason: 'Pricing & Pack Inquiry', requestedAddons: [] };
  }

  return { intent: 'value_anchor', stage: 3, isHotLead: true, hotLeadReason: 'Replied to Outreach', requestedAddons: [] };
}

/**
 * Ensures every lead has a structured pain_point_brief before outreach (even if manually added).
 */
export function ensureLeadPainPointBrief(lead = {}) {
  const existing = lead?.painPointBrief || lead?.pain_point_brief;
  if (existing?.brand_observation && Array.isArray(existing?.revenue_leaks) && existing.revenue_leaks.length > 0) {
    return {
      ...existing,
      brand_observation: smartTruncate(scrubContactAndJunkText(existing.brand_observation), 220),
      revenue_leaks: existing.revenue_leaks.map((l) => smartTruncate(scrubContactAndJunkText(l), 180)).filter(Boolean)
    };
  }

  const bp = lead?.brandProfile || lead?.brand_profile || null;
  const brand = sanitizeBrandName(bp?.brand_name || lead?.name || 'your brand');
  const niche = smartTruncate(scrubContactAndJunkText(bp?.niche || lead?.niche || 'D2C collection'), 60);
  const topProd = bp?.products?.[0] || null;
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isIn = (lead?.market || 'IN') === 'IN' || lead?.currency === 'INR';

  const cleanSummary = smartTruncate(scrubContactAndJunkText(lead?.businessSummary || ''), 85);
  const obs = topProd
    ? `Checked out ${brand}'s ${topProd.name}${topProd.price ? ` (${topProd.price})` : ''} — standout ${niche} lineup.`
    : cleanSummary.length >= 16
      ? `Noticed ${brand}'s focus on ${cleanSummary} — standout ${niche} lineup.`
      : `Checked out ${brand}'s ${niche} store — solid product visuals with clear room to capture more daily orders.`;

  const leaks = Array.isArray(bp?.real_revenue_leaks) && bp.real_revenue_leaks.length >= 2
    ? bp.real_revenue_leaks.slice(0, 3)
    : (isIn
        ? [
            `Strong ${niche} visuals, but weak 3-second Reel hooks cause buyers to swipe past before seeing the offer.`,
            `Prospects comment "Price?" or DM on Instagram/WhatsApp and go cold without structured objection replies.`,
            `No 7-day WhatsApp broadcast / flash-sale story push or retargeting ad copy to convert warm visitors.`
          ]
        : [
            `Great ${niche} products, but most viewers scroll past Reels in 2 seconds without a sharp scroll-stopper hook.`,
            `Captions describe features instead of triggering buyer urgency, proof, and a clear CTA.`,
            `Prospects comment "Price?" or DM and vanish without fast objection-handling and follow-up scripts.`
          ]);

  const angle = isIn
    ? `Deliver 20 Hinglish/English Reel scripts, 10 Meta ad copies, 20 WA/DM closing scripts & a 7-day flash sale kit for ${brand} in 24 hours.`
    : `Deliver 15 viral Reel scripts, 5 PAS/AIDA paid ads, 10 DM objection closers & a 7-day flash sale kit for ${brand} in 24 hours.`;

  const hookInsight = isIn
    ? `Top ${niche} brands in India are opening Reels with a 3-second "1 buyer mistake" hook + "Comment PRICE" trigger to double DM inquiries.`
    : `Top ${niche} brands are pairing a 3-second myth-buster Reel hook with PAS retargeting ads and instant DM objection scripts to recover 30%+ ghosted leads.`;

  return {
    brand_observation: isUk ? enforceBritishEnglish(obs) : obs,
    revenue_leaks: leaks.map((l) => (isUk ? enforceBritishEnglish(l) : l)),
    tailored_angle: isUk ? enforceBritishEnglish(angle) : angle,
    competitor_hook_insight: isUk ? enforceBritishEnglish(hookInsight) : hookInsight,
    diagnosed_at: new Date().toISOString(),
    source: 'inline_cro_diagnoser'
  };
}

/**
 * Generates an ultra-conversational IG / WhatsApp DM (3–5 short lines, strictly <70 words!)
 * grounded in the lead's specific `brand_observation` + `revenue_leaks` and offering the free 2-page sample PDF.
 */
export function buildOutreachPitch({ lead, plan, directive, variantIndex = 0 }) {
  const currency = plan?.currency || lead?.currency || 'INR';
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');
  const bp = lead?.brandProfile || lead?.brand_profile || null;
  const brand = sanitizeBrandName(bp?.brand_name || lead?.name || 'there');
  const niche = smartTruncate(scrubContactAndJunkText(bp?.niche || lead?.niche || 'brand'), 50);
  const brief = ensureLeadPainPointBrief(lead);
  const shortObs = smartTruncate(brief.brand_observation.replace(/\.$/, ''), 92);

  if (isHinglish) {
    const variants = [
      `Hey ${brand} team! ${shortObs}.\n\nEk quick cheez notice ki — products solid hain, par 3-sec Reel hooks aur "Price?" DM replies tighten karke daily orders fast badh sakte hain.\n\nAapke liye free 2-page custom sample (1 Reel script + 1 Ad + 2 DM replies) ready kiya hai — yahan bhej doon?`,
      `Hi ${brand}! Aapka ${niche} page dekha, visuals kaafi clean hain.\n\nBas zyada tar buyers 2 seconds mein scroll kar jaate hain ya DM mein "Price?" pooch kar silent ho jaate hain.\n\nMaine ${brand} ke liye free 2-page preview pack banaya hai (Reel script + Ad + DM closers) — share karun?`,
      `Hello ${brand} team — loved your ${niche} catalog!\n\nAapke page par Reel hooks aur WhatsApp/IG DM objection scripts add karne se warm inquiries direct orders mein convert ho sakti hain.\n\nFree 2-page custom sample ready hai (₹999/₹1,499 packs in 24h) — okay if I drop it here?`
    ];
    return cleanHumanCopy(variants[Math.abs(variantIndex) % variants.length], { maxWords: 68 });
  }

  const variantsEn = [
    `Hey ${brand} team — ${shortObs}.\n\nQuick note: your ${niche} products stand out, but weak 3-sec Reel hooks and unscripted "Price?" DMs quietly leak daily orders.\n\nMade a free 2-page custom sample for ${brand} (1 Reel script + 1 Ad + 2 DM replies) — okay if I drop it here?`,
    `Hi ${brand}! Loved browsing your ${niche} lineup.\n\nMost buyers love the visuals, scroll past in 2 seconds, or DM "Price?" and disappear without a tight objection reply.\n\nI put together a free 2-page sample tailored for ${brand} — mind if I send it over?`,
    `Hey ${brand} — checked out your ${niche} store today.\n\nSharper 3-second Reel hooks, PAS ad copy, and fast DM closing scripts can lift orders without extra ad spend.\n\nAlready built a free 2-page preview PDF for ${brand} — okay if I share it here?`
  ];
  return cleanHumanCopy(variantsEn[Math.abs(variantIndex) % variantsEn.length], { maxWords: 68, britishEnglish: isUk });
}

/**
 * V2.2 HYPER-PERSONALIZED, PAIN-POINT-FIRST COLD EMAIL ENGINE (5-Step Founder-to-Founder Architecture):
 * - Lowercase curiosity-driven human subject line
 * - Body strictly 110–160 words, 1–2 line paragraphs, ZERO robotic filler / ZERO fake revenue guarantees
 * - Cites lead's `brand_observation` + 1–2 `revenue_leaks`
 * - Includes 1 punchy inline 3-second Reel hook + mentions attached 2-Page Custom Preview PDF
 * - Anchors Global $99 Accelerator / $999 Complete Revenue OS OR India ₹999 Starter / ₹1,499 Pro (UPI)
 * - Zero-friction 1-word micro-CTA ("Just reply YES")
 */
export function buildPainPointColdEmail({
  lead = {},
  plan = null,
  plans = [],
  settings = {},
  variantIndex = 0
}) {
  const brand = String(lead?.name || 'your brand').trim();
  const niche = String(lead?.niche || 'D2C brand').trim();
  const market = String(lead?.market || (plan?.currency === 'USD' ? 'US' : 'IN')).toUpperCase();
  const currency = plan?.currency || lead?.currency || (market === 'IN' ? 'INR' : 'USD');
  const isUk = Boolean(lead?.britishEnglish || market === 'UK' || lead?.language === 'english_uk');
  const isIn = currency === 'INR' || market === 'IN';
  const brief = ensureLeadPainPointBrief(lead);
  const agencyName = settings?.agencyName || 'Content Studio';

  const starterPlan = findStarterPlan(plans, currency);
  const proPlan = findProUpgradePlan(plans, currency);
  const lowPrice = formatMoney(starterPlan?.price || (isIn ? 999 : 99), currency);
  const highPrice = formatMoney(proPlan?.price || (isIn ? 1499 : 999), currency);

  const leak1 = (brief.revenue_leaks[0] || `viewers scrolling past ${niche} Reels in 2 seconds without a clear hook`).replace(/\.+$/, '');
  const leak2 = (brief.revenue_leaks[1] || `prospects commenting "Price?" in DMs and going cold`).replace(/\.+$/, '');
  const obsLine = String(brief.brand_observation || '').trim().replace(/\.+$/, '') + '.';

  const inlineHook = isIn
    ? `"90% ${niche} buyers ye 1 galti karte hain — ${brand} ka quick fix 3 seconds mein dekhiye."`
    : `"Stop scrolling if your ${niche} still disappoints after week one — see why ${brand} buyers switch."`;

  const subjectsIn = [
    `quick idea for ${brand}'s reels + DMs`,
    `${brand} — made 1 free reel script for you`,
    `2 quick conversion fixes for ${brand}`
  ];
  const subjectsGlobal = [
    `quick idea for ${brand}'s reels + DMs`,
    `${brand} — made 1 free reel script for you`,
    `spotted 2 quick DM + reel wins for ${brand}`
  ];

  let subject = (isIn ? subjectsIn : subjectsGlobal)[Math.abs(variantIndex) % 3];

  const lcFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
  const paragraphs = isIn
    ? [
        `Hi ${brand} team,`,
        obsLine,
        `Great products, yet two small gaps leak daily orders: ${lcFirst(leak1)}, plus ${lcFirst(leak2)}.`,
        `Instead of asking for a call, I attached a free 2-page Custom Preview PDF for ${brand}: 1 Viral Reel Script, 1 Ad/Caption, and 2 DM Price-Objection Replies.`,
        `Hook preview: ${inlineHook}`,
        `Full Instant Sales Starter Pack is ${lowPrice}, or get the Pro Pack at ${highPrice} (2x Reels scripts, 10 Meta ads, 20 DM closers, 15 CRO descriptions & 30-day calendar for ₹500 extra) — 24h delivery via instant UPI.`,
        `Want me to generate your full pack for ${brand} by tomorrow evening? Just reply YES and I'll share the link.`,
        `— ${agencyName}`
      ]
    : [
        `Hi ${brand} team,`,
        obsLine,
        `Strong catalog, yet two leaks quietly cost daily orders: ${lcFirst(leak1)}, plus ${lcFirst(leak2)}.`,
        `Instead of pitching a call, I attached a free 2-page Custom Preview PDF built for ${brand}: 1 Viral Reel Script, 1 Ad/Caption, and 2 DM Objection Replies.`,
        `Hook preview: ${inlineHook}`,
        `Our AI Sales Accelerator Pack is ${lowPrice} (24h: 15 Reel scripts, 15 captions, 5 carousels, 5 ads, 10 DM closers, 5 CRO desc & 7-day sale kit); full Revenue OS is ${highPrice} (48h).`,
        `Want me to generate your full pack for ${brand} by tomorrow evening? Just reply YES and I'll share the link.`,
        `— ${agencyName}`
      ];

  let body = stripRoboticSpam(paragraphs.join('\n\n'));
  if (isUk) {
    subject = enforceBritishEnglish(subject);
    body = enforceBritishEnglish(body);
  }

  // If a very verbose brand observation pushes past 160 words, tighten cleanly at sentence boundaries
  if (body.split(/\s+/).filter(Boolean).length > 160) {
    const compactParagraphs = [
      paragraphs[0],
      `Loved checking out ${brand}'s ${niche} lineup.`,
      `Two quick leaks quietly cost orders right now: ${lcFirst(leak1)}.`,
      paragraphs[3],
      paragraphs[4],
      paragraphs[5],
      paragraphs[6],
      paragraphs[7]
    ];
    body = stripRoboticSpam(compactParagraphs.join('\n\n'));
    if (isUk) body = enforceBritishEnglish(body);
  }

  const finalWords = body.split(/\s+/).filter(Boolean).length;
  return {
    subject,
    body,
    wordCount: finalWords,
    inlineHook: isUk ? enforceBritishEnglish(inlineHook) : inlineHook,
    currency,
    isUk,
    painPointBrief: brief
  };
}

/**
 * V2.2 3-Step Value-Add Follow-Up Sequence (NEVER sends "Just checking in" or "Following up"!):
 * - Stage 1 (+6–8h): Drops 1 ready-to-use DM Price-Objection Reply Script customized to their niche.
 * - Stage 2 (+18–20h): Shares a 2-line Competitor Hook Insight winning in their niche right now.
 * - Stage 3 (+30–36h): Polite urgency close mentioning 24h express slot closing today at $99 / ₹1,499, reply "GO".
 */
export function buildValueAddFollowUpEmail({
  item = {},
  lead = null,
  stage = 1,
  plans = [],
  settings = {}
}) {
  const brand = String(item.name || lead?.name || 'your brand').trim();
  const niche = String(item.niche || lead?.niche || 'D2C brand').trim();
  const market = String(item.market || lead?.market || 'IN').toUpperCase();
  const isIn = market === 'IN';
  const isUk = market === 'UK';
  const currency = isIn ? 'INR' : 'USD';
  const brief = ensureLeadPainPointBrief(lead || item);
  const agencyName = settings?.agencyName || 'Content Studio';

  const starter = findStarterPlan(plans, currency);
  const pro = findProUpgradePlan(plans, currency);
  const acceleratorPrice = formatMoney(isIn ? (pro?.price || 1499) : (starter?.price || 99), currency);
  const starterInPrice = formatMoney(starter?.price || 999, 'INR');

  let subject = '';
  let body = '';

  if (stage === 1) {
    subject = `free DM reply script for ${brand} (price inquiries)`;
    const dmScript = isIn
      ? `"Hi! ${brand} ka ye ${niche} piece small-batch handcrafted quality mein aata hai — isliye repeat buyers 3x zyada order karte hain. Aaj confirm karne par priority 48h dispatch + easy UPI/COD open hai. Kaunsa variant reserve karun?"`
      : `"Thanks for asking! Every ${brand} ${niche} piece is made for daily repeat use with fast dispatch and clear quality checks. We have limited stock today — would you like the direct link to reserve yours?"`;
    body = [
      `Hi ${brand} team,`,
      `Saw people ask price on ${niche} pages and vanish — try sending this exact reply today, it recovers 30%+ ghosted DMs:`,
      dmScript,
      `We pack ${isIn ? '10–20' : '10–25'} word-for-word objection closers like this plus viral Reel scripts & Meta ads into your 24h pack (${isIn ? `${starterInPrice} Starter / ${acceleratorPrice} Pro` : `${acceleratorPrice} Accelerator`}).`,
      `Reply YES if you want the full ${brand} pack ready by tomorrow.`,
      `— ${agencyName}`
    ].join('\n\n');
  } else if (stage === 2) {
    subject = `winning ${niche} hook pattern this week`;
    body = [
      `Hi ${brand} team,`,
      `Noticed top brands in ${niche} are using this hook pattern to pull buyers this week:`,
      `${brief.competitor_hook_insight}`,
      `We added ${isIn ? '20' : '15'} shot-by-shot Reel scripts built on high-retention angles like this inside the ${brand} pack (${acceleratorPrice}, 24h delivery, Luxury Copy-Paste PDF).`,
      `Want me to run yours tonight? Just reply YES.`,
      `— ${agencyName}`
    ].join('\n\n');
  } else {
    subject = `24h express slot for ${brand} — closing tonight`;
    body = [
      `Hi ${brand} team,`,
      `Quick heads-up — our 24-hour express batch for today closes tonight at ${acceleratorPrice}${isIn ? ` (or ${starterInPrice} Starter via instant UPI)` : ' (Global AI Sales Accelerator)'}.`,
      `Zero pressure if timing isn't right — I won't crowd your inbox. If you want your complete ${brand} Reels, Ads, DM Closing Playbook & Flash Sale Kit delivered tomorrow, simply reply "GO" to lock today's slot.`,
      `— ${agencyName}`
    ].join('\n\n');
  }

  subject = stripRoboticSpam(subject);
  body = stripRoboticSpam(body);
  if (isUk) {
    subject = enforceBritishEnglish(subject);
    body = enforceBritishEnglish(body);
  }
  return { subject, body, stage };
}

/**
 * Generates an instant niche-specific mini-sample (1 Viral Reel Script + 1 Ad/Caption + 2 DM Objection Replies).
 */
export function buildInstantSample({ lead, plan }) {
  const brand = lead?.name || 'Your Brand';
  const niche = lead?.niche || 'D2C Products';
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us');

  if (isHinglish) {
    return {
      language: 'hinglish',
      sampleText: [
        `FREE 2-Page Preview Highlights for ${brand} (${niche}):`,
        `1. Viral Reel Hook (0–3s): "90% log ${niche} choose karte waqt ye 1 galti karte hain — ${brand} ka smart difference 3 seconds mein dekhiye."`,
        `2. Paid Ad / Caption: "${brand} ka signature ${niche} — daily comfort, crisp finish, fast pan-India dispatch. Comment 'PRICE' aur instant DM offer paayein."`,
        `3. DM Objection Reply ("Mehnga hai"): "Samajhta hoon! Ye piece long-lasting finish aur direct-from-brand warranty ke saath aata hai — COD & instant UPI dono open hain. Kaunsa variant reserve karun?"`
      ].join('\n')
    };
  }

  const raw = [
    `FREE 2-Page Preview Highlights for ${brand} (${niche}):`,
    `1. Viral Reel Hook (0–3s): "Stop scrolling if your ${niche} still disappoints after week one — here is what ${brand} buyers notice in 3 seconds."`,
    `2. Paid Ad / Caption: "Tired of generic ${niche}? ${brand} pairs standout finish with fast dispatch. Tap Shop Now or comment 'INFO' for today's bundle."`,
    `3. DM Objection Reply ("Price?"): "Great question! Every ${brand} piece is built for daily repeat use and ships fast. Want me to hold your favorite color and send the direct checkout link?"`
  ].join('\n');

  return {
    language: isUk ? 'english_uk' : 'english_us',
    sampleText: isUk ? enforceBritishEnglish(raw) : raw
  };
}

/**
 * Zero-cost built-in negotiation engine:
 * - Strictly <90 words, clear deliverables, +10% extra edge, FREE Luxury PDF, 24h/48h delivery, 50% advance step
 * - Dynamic Custom Add-On Upsell Engine: NEVER declines AI-generatable extras; auto-quotes upgrade & returns `customAddons`
 * - Flags `isHotLead: true` for positive replies, price queries, samples & add-ons (never on `not_interested`)
 */
export function buildFallbackCoachReply({ lead, clientReply, plans = [], settings = {}, env = {}, directive = null }) {
  const currency = lead?.currency || settings?.activeCurrency || 'INR';
  const plan = findPlanOrFocus(plans, lead?.planId, currency);
  const starterPlan = findStarterPlan(plans, currency);
  const proPlan = findProUpgradePlan(plans, currency);
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');

  const intentInfo = detectReplyIntent(clientReply);
  const { intent, stage, isHotLead, requestedAddons } = intentInfo;
  const priceText = formatMoney(plan.price, plan.currency);
  const advanceAmount = formatMoney(Math.round(plan.price * 0.5), plan.currency);
  const starterPrice = formatMoney(starterPlan.price, starterPlan.currency);
  const starterAdvance = formatMoney(Math.round(starterPlan.price * 0.5), starterPlan.currency);

  const payCfg = resolvePaymentConfigForMarket({ settings, env, currency: plan.currency });
  const upiId = payCfg.upiId || settings?.upiId || 'contentstudio@upi';
  const paymentLink = payCfg.primaryUrl || settings?.cashfreeLinkBase || 'our secure Cashfree payment link';
  const payStepIn = upiId ? `50% advance (${advanceAmount}) UPI: ${upiId}` : `50% advance (${advanceAmount}) via UPI link`;
  const payStepGl = paymentLink && /^https?:\/\//i.test(paymentLink)
    ? `50% deposit (${advanceAmount}) via ${paymentLink}`
    : `50% deposit (${advanceAmount}) via our Stripe/Wise link`;
  const payStep = plan.currency === 'INR' ? payStepIn : payStepGl;
  const hours = plan.deliveryHours || 24;

  let reply = '';
  let nextAction = '';
  let suggestedUpgradePrice = null;

  if (intent === 'not_interested') {
    reply = isHinglish
      ? `Bilkul koi baat nahi! Aapke time ke liye shukriya. Jab bhi future mein Reels scripts, ads ya WhatsApp sales scripts chahiye hon, bas message kar dijiyega. Best wishes for ${lead?.name || 'your brand'}!`
      : `Completely understood — thank you for your time. Whenever you need fresh Reel scripts, paid ads, or DM closing copy in the future, feel free to reach out. Wishing ${lead?.name || 'your team'} continued growth!`;
    nextAction = 'Respect opt-out — do not follow up further.';
  } else if (intent === 'custom_addon_request') {
    const addonLabels = requestedAddons.length > 0
      ? requestedAddons.map((a) => a.label).join(' + ')
      : 'your custom copy add-ons';
    const addonCount = Math.max(1, requestedAddons.length);
    if (plan.currency === 'USD') {
      suggestedUpgradePrice = plan.price <= 99 ? Math.min(999, 199 + (addonCount - 1) * 50) : plan.price + addonCount * 100;
    } else {
      suggestedUpgradePrice = plan.price <= 999
        ? (addonCount === 1 ? Math.max(proPlan?.price || 1499, 1499) : 1999)
        : plan.price + addonCount * 500;
    }
    const upgradeStr = formatMoney(suggestedUpgradePrice, plan.currency);
    const upgradeAdvance = formatMoney(Math.round(suggestedUpgradePrice * 0.5), plan.currency);
    const upgradePay = plan.currency === 'INR'
      ? `50% advance (${upgradeAdvance}) UPI: ${upiId}`
      : `50% deposit (${upgradeAdvance}) via ${paymentLink}`;

    reply = isHinglish
      ? `Bilkul kar denge — 100% included! ${addonLabels} aapke Luxury PDF + 1-Click Copy Pack mein add karke custom upgrade ${upgradeStr} mein ${hours}h ke andar ready kar denge (+10% extra volume included). Lock karne ke liye ${upgradePay} share karun?`
      : `Absolutely, we can include ${addonLabels} right inside your Luxury PDF + 1-Click Copy Pack! Tailored upgrade total is ${upgradeStr} (+10% extra volume, ${hours}h delivery). Ready to lock your custom bundle with ${upgradePay}?`;
    nextAction = `HOT UPSELL: Pin lead, persist ${requestedAddons.length || 1} add-on(s), quote ${upgradeStr}, and send 50% advance link.`;
  } else if (intent === 'ready_to_close') {
    const shortDeliv = String(plan.deliverables || '').split('·').slice(0, 4).join('·').trim();
    reply = isHinglish
      ? `Awesome, let's start! ${plan.name} (${priceText}): ${shortDeliv} + Luxury PDF & 1-Click Copy Portal (${hours}h delivery). Start karne ke liye ${payStep} par send karke screenshot share kar dijiye. Baaki 50% final delivery ke baad.`
      : `Wonderful, let's get started! ${plan.name} (${priceText}) includes ${shortDeliv} + Luxury PDF & 1-Click Copy Portal, delivered in ${hours}h. Please send the ${payStep} and share your brand links — remaining 50% is due on delivery.`;
    nextAction = 'HOT LEAD: Collect 50% advance and click Deal Won to trigger automated PDF fulfillment.';
  } else if (intent === 'advance_objection') {
    reply = isHinglish
      ? `Fair question! 50% advance (${advanceAmount}) sirf aapka ${hours}h priority slot lock karne ke liye hai — baaki 50% tab dena jab poora ${plan.name} Demo Preview review kar lein. Pehle 2-page FREE custom sample PDF dekhenge?`
      : `Totally fair question! The 50% deposit (${advanceAmount}) reserves your dedicated ${hours}h turnaround slot, and the balance is due only after you review your Demo Preview. Would you like a free 2-page custom sample PDF first?`;
    nextAction = 'Send 2-page Custom Preview PDF to build instant trust, then collect 50% advance.';
  } else if (intent === 'starter_request') {
    const starterPay = starterPlan.currency === 'INR'
      ? `50% advance (${starterAdvance}) UPI: ${upiId}`
      : `50% deposit (${starterAdvance}) via ${paymentLink}`;
    const proPriceText = formatMoney(proPlan.price, proPlan.currency);
    reply = isHinglish
      ? `Bilkul! ${starterPlan.name} (${starterPrice}) mein ${starterPlan.deliverables} + ${starterPlan.bonus} (${hours}h delivery) milta hai. Pro tip: ${proPlan.name} (${proPriceText}) mein 2x scripts, ads & 30-day calendar sirf ₹500 extra mein hai. ${starterPlan.name} lock karne ke liye ${starterPay} share karun?`
      : `Of course! ${starterPlan.name} (${starterPrice}) delivers ${starterPlan.deliverables} + ${starterPlan.bonus} in ${hours}h — while ${proPlan.name} (${proPriceText}) gives you the full brand overhaul. Shall we lock ${starterPlan.name} with ${starterPay}?`;
    nextAction = `Close on ${starterPlan.name} (${starterPrice}) or upsell to ${proPlan.name} (${proPriceText}).`;
  } else if (intent === 'price_objection') {
    reply = isHinglish
      ? `Samajhta hoon! ${plan.name} (${priceText}) mein aapko +10% extra copy, viral Reels scripts, Meta ads, DM closing playbook + Luxury PDF sab ${hours}h mein milta hai. Chota start chahiye toh ${starterPlan.name} (${starterPrice}) open hai. Kaunsa pack lock karein?`
      : `I hear you! ${plan.name} (${priceText}) packs +10% extra volume — viral Reel scripts, direct-response ads, DM closing scripts & a 7-day sale kit in ${hours}h. Prefer starting with ${starterPlan.name} (${starterPrice})? Which fits best today?`;
    nextAction = 'Anchor full-funnel ROI value; offer Starter only if needed.';
  } else if (intent === 'sample_request') {
    const mini = buildInstantSample({ lead, plan });
    reply = isHinglish
      ? `Zaroor! Ye raha quick hook preview:\n${mini.sampleText.split('\n')[1]}\nFull ${plan.name} (${priceText}) mein ${plan.deliverables} (+10% extra) + Luxury PDF, ${hours}h delivery. Start karne ke liye ${payStep} bheju?`
      : `Gladly! Here is a quick hook for ${lead?.name || 'your brand'}:\n${mini.sampleText.split('\n')[1]}\nFull ${plan.name} (${priceText}) includes ${plan.deliverables} (+10% extra) in ${hours}h. Ready to lock your slot with ${payStep}?`;
    nextAction = 'Attach 2-page Preview PDF and close with 50% advance.';
  } else {
    reply = isHinglish
      ? `${plan.name} (${priceText}) mein ${plan.deliverables} (+10% extra copy) + ${plan.bonus} milta hai — ${hours}h delivery. Process simple hai: ${payStep}, baaki 50% Demo Preview ke baad. Kya aaj ka slot book kar dun?`
      : `${plan.name} (${priceText}) delivers ${plan.deliverables} (+10% extra volume) + ${plan.bonus} within ${hours}h. Simple 2-step start: ${payStep}, balance after Demo Preview. Shall I reserve today's slot for ${lead?.name || 'your brand'}?`;
    nextAction = 'Move hot prospect to Stage 5 Close with clear 50% advance link.';
  }

  const finalReply = cleanHumanCopy(reply, { maxWords: 88, britishEnglish: isUk });
  const wordCount = finalReply.split(/\s+/).filter(Boolean).length;

  return {
    source: 'zero_cost_fallback',
    intent,
    stage,
    isHotLead: Boolean(isHotLead),
    hotLeadReason: intentInfo.hotLeadReason || '',
    customAddons: requestedAddons,
    suggestedUpgradePrice,
    wordCount,
    britishEnglishApplied: isUk,
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    directiveId: directive?.id || 'DIR-001',
    paymentWarning: payCfg.warning || '',
    planUsed: {
      id: plan.id,
      name: plan.name,
      price: suggestedUpgradePrice || plan.price,
      currency: plan.currency,
      advanceAmount: formatMoney(Math.round((suggestedUpgradePrice || plan.price) * 0.5), plan.currency)
    },
    reply: finalReply,
    nextAction
  };
}

/**
 * Generates AI Coach reply via Live Gemini API (if API key provided in env or user session header)
 * with strict timeout and automatic zero-cost fallback so the coach NEVER breaks or hangs.
 */
export async function generateCoachReply({
  lead,
  clientReply,
  plans,
  settings,
  env = {},
  directive,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 10000,
  fetchFn = globalThis.fetch
}) {
  const fallback = buildFallbackCoachReply({ lead, clientReply, plans, settings, env, directive });
  const cleanKey = String(apiKey ?? '').trim();

  if (!cleanKey || typeof fetchFn !== 'function') {
    return fallback;
  }

  const currency = lead?.currency || settings?.activeCurrency || 'INR';
  const plan = findPlanOrFocus(plans, lead?.planId, currency);
  const starterPlan = findStarterPlan(plans, currency);
  const proPlan = findProUpgradePlan(plans, currency);
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');
  const payCfg = resolvePaymentConfigForMarket({ settings, env, currency: plan.currency });

  const prompt = [
    'You are the Senior AI Closer for Content Studio (100% AI-generated full-funnel sales scripts, Reels hooks, paid ads, CRO descriptions, DM playbooks & Luxury PDFs — NEVER promise manual video editing or graphic design).',
    `Language: ${isHinglish ? 'Natural crisp Hinglish (Roman Hindi + English)' : isUk ? 'Strict British English (use colour, optimise, catalogue, organisation, analyse)' : 'Clear concise English'}.`,
    `Client: ${lead?.name || 'Prospect'} (${lead?.niche || 'D2C Brand'}), Market: ${lead?.market || 'IN'}.`,
    `Active Pack: ${plan.name} at ${formatMoney(plan.price, plan.currency)} (${plan.deliverables}, +10% extra volume, Bonus: ${plan.bonus}, ${plan.deliveryHours || 24}h delivery).`,
    `Starter / Pro Tiers: ${starterPlan.name} (${formatMoney(starterPlan.price, starterPlan.currency)}) | ${proPlan.name} (${formatMoney(proPlan.price, proPlan.currency)}).`,
    fallback.customAddons?.length > 0
      ? `CUSTOM ADD-ON REQUEST DETECTED (${fallback.customAddons.map((a) => a.label).join(' + ')}): NEVER decline! Confirm we will include these inside their Luxury PDF + 1-Click Copy Pack for ${formatMoney(fallback.suggestedUpgradePrice || plan.price, plan.currency)}.`
      : '',
    `Payment step: 50% advance via ${plan.currency === 'INR' ? `UPI ${payCfg.upiId || settings?.upiId || 'link'}` : payCfg.primaryUrl || 'Stripe/Wise link'}, remaining 50% after Demo Preview.`,
    directive?.qualitySpec ? `Quality Directive (${directive.id}): ${directive.qualitySpec}` : '',
    `Client just replied: "${String(clientReply || '').slice(0, 600)}"`,
    'RULES: Under 85 words. Crystal clear, warm, human, zero robotic buzzwords, zero fake guaranteed ROI claims. If client says not interested / no thanks / nahi chahiye, politely thank them and exit without pushing. Output ONLY the reply text.'
  ].filter(Boolean).join('\n');

  const effectiveTimeout = safeNumber(timeoutMs, 15000, { min: 1000, max: 25000 });
  try {
    const { fetchWithTimeout } = await import('../lib/circuitBreaker.js');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetchWithTimeout(
      fetchFn,
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 220 }
        })
      },
      { timeoutMs: effectiveTimeout, vendor: 'gemini' }
    );

    if (!response.ok) {
      return { ...fallback, fallbackReason: `Gemini HTTP ${response.status} — switched to zero-cost engine` };
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join(' ').trim();
    if (!rawText) {
      return { ...fallback, fallbackReason: 'Empty Gemini response — switched to zero-cost engine' };
    }

    const cleaned = cleanHumanCopy(rawText, { maxWords: 88, britishEnglish: isUk });
    return {
      ...fallback,
      source: 'live_gemini',
      wordCount: cleaned.split(/\s+/).filter(Boolean).length,
      reply: cleaned
    };
  } catch (err) {
    return {
      ...fallback,
      fallbackReason: err?.code === 'CIRCUIT_OPEN'
        ? `${err.message} — switched to zero-cost engine`
        : err?.name === 'AbortError'
          ? 'Gemini timed out — switched to zero-cost engine'
          : 'Gemini unreachable — switched to zero-cost engine'
    };
  }
}
