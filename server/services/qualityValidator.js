import {
  scrubContactAndJunkText,
  smartTruncate
} from './brandScraper.js';

export const TIER_MINIMUMS = {
  STARTER: {
    brandAudit: true,
    reels: 15,
    captions: 15,
    carousels: 5,
    paid_ads: 5,
    dm_scripts: 10,
    product_descriptions: 5,
    flash_sale_days: 7,
    hashtag_clusters: true,
    competitor_teardown: false,
    website_cro_audit: false,
    faqs: 0,
    automated_flows: 0,
    offer_psychology_blueprint: false,
    calendar_days: 0,
    ugc_review_templates: false
  },
  PRO: {
    brandAudit: true,
    reels: 30,
    captions: 30,
    carousels: 15,
    competitor_teardown: true,
    paid_ads: 20,
    website_cro_audit: true,
    product_descriptions: 30,
    faqs: 10,
    automated_flows: 14,
    dm_scripts: 25,
    offer_psychology_blueprint: true,
    calendar_days: 30,
    ugc_review_templates: true,
    flash_sale_days: 0,
    hashtag_clusters: true
  }
};

const FORBIDDEN_HASHTAG_WORDS = new Set([
  'support', 'customerservice', 'customercare', 'helpline', 'contact', 'contactus',
  'contacts', 'phone', 'phonenumber', 'email', 'gmail', 'yahoo', 'outlook', 'hotmail',
  'http', 'https', 'www', 'com', 'org', 'net', 'null', 'undefined', 'nan',
  'shopifyhomegoods', 'supportteam', 'helpdesk', 'tollfree', 'complaints', 'pissedconsumer'
]);

const SIMILARITY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'our', 'this', 'that', 'from', 'into', 'have',
  'will', 'are', 'you', 'they', 'their', 'about', 'just', 'here', 'only', 'more', 'when',
  'what', 'why', 'how', 'can', 'all', 'out', 'one', 'not', 'but', 'was', 'were', 'has',
  'had', 'been', 'its', 'also', 'than', 'then', 'them', 'very', 'most', 'like', 'want',
  'need', 'get', 'make', 'see', 'try', 'use', 'day', 'today', 'now', 'new',
  // Common Hinglish function words
  'hai', 'hain', 'aur', 'aap', 'aapka', 'aapke', 'aapki', 'mein', 'liye', 'kya', 'kar',
  'karein', 'karo', 'bhi', 'toh', 'par', 'nahi', 'nahin', 'yeh', 'woh', 'hum', 'har',
  'ek', 'sirf', 'abhi', 'aaj', 'milta', 'milti', 'milega', 'wala', 'wali', 'raha', 'rahi'
]);

const MAX_HASHTAG_LEN = 22; // Strict <= 22 chars including '#'

function cleanSingleHashtag(raw) {
  const slug = String(raw || '').toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9]+/g, '');
  if (slug.length < 3 || slug.length > MAX_HASHTAG_LEN - 1) return '';
  if (!/^[a-z]/.test(slug)) return '';
  if (/^\d+$/.test(slug) || /\d{4,}/.test(slug)) return '';
  if (FORBIDDEN_HASHTAG_WORDS.has(slug)) return '';
  return `#${slug}`;
}

/**
 * Generates cleaned & segmented Niche Hashtag Clusters (Small / Medium / Broad).
 * Enforces strict <= 22-char limit, zero numeric-only tags, zero phone/email/support fragments.
 */
export function buildSegmentedHashtagClusters(brandProfile = {}, totalTarget = 36) {
  const brandSlug = String(brandProfile.brand_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
  const nicheTokens = String(brandProfile.niche || '')
    .toLowerCase()
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'your', 'goods', 'brand', 'store', 'shop', 'online', 'modern'].includes(w));

  const prodTokens = (brandProfile.products || [])
    .flatMap((p) => String(p.name || '').toLowerCase().replace(/[^a-z\s]+/g, ' ').split(/\s+/))
    .filter((w) => w.length >= 4 && !['edition', 'bundle', 'combo', 'signature', 'collection', 'pack', 'starter', 'page', 'copy'].includes(w));

  const isIn = String(brandProfile.currency || '').toUpperCase() === 'INR';

  const makeUnique = (rawList, seen, limit) => {
    const out = [];
    for (const r of rawList) {
      const tag = cleanSingleHashtag(r);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
      if (out.length >= limit) break;
    }
    return out;
  };

  const seen = new Set();
  const perTier = Math.max(8, Math.ceil(totalTarget / 3));

  const smallRaw = [
    brandSlug,
    brandSlug ? `${brandSlug}co` : '',
    brandSlug ? `${brandSlug}hq` : '',
    ...(nicheTokens.length >= 2 ? [`${nicheTokens[0]}${nicheTokens[1]}`] : []),
    ...prodTokens.slice(0, 8).map((t) => `${t}lovers`),
    ...prodTokens.slice(0, 6).map((t) => `${t}edit`),
    ...nicheTokens.map((t) => `${t}finds`),
    ...nicheTokens.map((t) => `${t}craft`),
    'smallbatchcraft', 'artisanmade', 'boutiquepick', 'curateddrop', 'handpickededit',
    'directfrombrand', 'studioedition', 'dailyritualkit', 'freshbatch', 'consciouscraft'
  ];

  const mediumRaw = [
    ...nicheTokens,
    ...prodTokens.slice(0, 10),
    ...(isIn
      ? ['d2cindia', 'indianbrands', 'madeinindia', 'shopindia', 'indianboutique', 'vocalforlocal', 'reelsindia', 'desistyle', 'indianshoppers', 'giftingindia']
      : ['indiebrand', 'shopsmallbiz', 'boutiquefinds', 'everydayluxury', 'd2cbrand', 'modernhome', 'cleanliving', 'giftguide', 'directbuy', 'craftsmanship']),
    'qualityfirst', 'realresults', 'limitedbatch', 'customerfave', 'trustedpick', 'worthyupgrade'
  ];

  const broadRaw = [
    'bestseller', 'newarrival', 'musthave', 'shopnow', 'trendingnow', 'dailyessentials',
    'giftideas', 'styleupgrade', 'onlineshopping', 'instashop', 'shoponline', 'brandstory',
    'toprated', 'freshdrop', 'handcrafted', 'fastdispatch', 'editorspick', 'modernliving',
    'everydaystyle', 'smartshopping', 'reelsviral', 'shoppingguide', 'luxuryfeel', 'minimalstyle'
  ];

  const small = makeUnique(smallRaw, seen, perTier);
  const medium = makeUnique(mediumRaw, seen, perTier);
  const broad = makeUnique(broadRaw, seen, perTier);

  const flat = [...small, ...medium, ...broad];
  let idx = 1;
  const base = (nicheTokens[0] || brandSlug || 'studio').slice(0, 12);
  while (flat.length < totalTarget) {
    const tag = cleanSingleHashtag(`${base}pick${idx}`);
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      small.push(tag);
      flat.push(tag);
    }
    idx += 1;
  }

  return {
    small,
    medium,
    broad,
    flat: flat.slice(0, Math.max(totalTarget, flat.length))
  };
}

/**
 * Backward-compatible flat clean hashtag array generator (strict <= 22 chars per tag).
 */
export function buildCleanHashtags(brandProfile = {}, count = 30) {
  return buildSegmentedHashtagClusters(brandProfile, count).flat.slice(0, count);
}

/**
 * Scrubs any hashtag string to ensure ZERO numeric/phone/email/support tags or tags > 22 chars survive.
 */
export function sanitizeHashtagString(rawTags = '', fallbackTags = []) {
  const parts = String(rawTags || '').match(/#[^\s#,]+/g) || [];
  const valid = [];
  const seen = new Set();
  for (const tag of parts) {
    const body = tag.slice(1);
    const isCleanLatin = /^[A-Za-z][A-Za-z0-9]{2,20}$/.test(body)
      && tag.length <= MAX_HASHTAG_LEN
      && !/\d{4,}/.test(body)
      && !FORBIDDEN_HASHTAG_WORDS.has(body.toLowerCase());
    const isCleanDevanagari = /^[\u0900-\u097F]{2,20}$/.test(body) && tag.length <= MAX_HASHTAG_LEN;
    if (!isCleanLatin && !isCleanDevanagari) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(`#${body}`);
  }
  if (valid.length >= 3) return valid.join(' ');
  const fb = (Array.isArray(fallbackTags) ? fallbackTags : []).filter((t) => String(t).length <= MAX_HASHTAG_LEN);
  return [...new Set([...valid, ...fb])].slice(0, 6).join(' ');
}

/**
 * Deep formatting sanitizer for every piece of deliverable copy:
 * - Strips raw LaTeX/math syntax (`$(PAS)\bullet PAS$`, `\bullet`, `$...$`)
 * - Deduplicates repeated framework tags (`Cold Prospecting (PAS) • PAS` -> `Cold Prospecting — PAS Framework`)
 * - Strips leaked phone numbers, emails, customer-service noise, stray markdown (`**`, `###`), and placeholders
 */
export function cleanDeliverableText(text = '') {
  let out = scrubContactAndJunkText(text);
  out = out
    .replace(/\(\s*(PAS|AIDA|BAB|FAB|4P)\s*\)\s*[•·\-–—|]*\s*\1\b/gi, '— $1 Framework')
    .replace(/\b(PAS|AIDA)\s*[•·]\s*\1\b/gi, '$1 Framework')
    .replace(/\\(?:text|textbf|emph)\{([^}]+)\}/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\bShopify\s+Home\s+Goods(?:,\s*Fitness\s*(?:&|and)\s*Beauty)?\b/gi, 'Curated D2C Collection')
    .replace(/\[(?:Brand|Your\s+Brand|Company|Product\s+Name)\]/gi, 'your storefront')
    .replace(/\s+\|\s+\|/g, ' | ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

/**
 * Scans ANY text or object tree for forbidden leaks (phone numbers, emails, LaTeX, markdown, unreplaced placeholders).
 */
export function detectTextLeaks(text = '') {
  const s = String(text ?? '');
  const hits = [];
  if (/(?:\+?\d{1,3}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b|\b(?:1[-.\s]?)?(?:800|888|877|866|855)[-.\s]?\d{3}[-.\s]?\d{4}\b|(?:\+91|0?91)[\s.-]?\d{5}[\s.-]?\d{5}\b/.test(s)) {
    hits.push('raw_phone_number');
  }
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(s)) {
    hits.push('raw_email_address');
  }
  if (/\\(?:bullet|cdot|times|rightarrow|text)\b|\$\s*\([^)]+\)|\$\s*[A-Za-z][A-Za-z0-9\s/()-]{1,24}\s*\$/.test(s)) {
    hits.push('raw_latex_syntax');
  }
  if (/\*\*[^*]+\*\*|^#{2,6}\s/m.test(s)) {
    hits.push('stray_markdown');
  }
  if (/\bShopify\s+Home\s+Goods\b|\[Brand\]|\[Product\]|\[Company\]|\[Your\s+Brand\]/i.test(s)) {
    hits.push('unreplaced_placeholder');
  }
  return hits;
}

export function scanPackForLeaks(pack = {}) {
  const leaks = [];
  const walk = (node, pathStr) => {
    if (typeof node === 'string') {
      const found = detectTextLeaks(node);
      if (found.length > 0) {
        leaks.push({ path: pathStr, reasons: found, sample: smartTruncate(node, 90) });
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${pathStr}[${i}]`));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (['qualityAudit', 'brandProfile', 'painPointBrief', 'source', 'generatedAt', 'id', 'url'].includes(k)) continue;
        walk(v, pathStr ? `${pathStr}.${k}` : k);
      }
    }
  };
  walk(pack?.v22 || {}, 'v22');
  walk(pack?.brandAudit || null, 'brandAudit');
  walk(pack?.websiteCroAudit || null, 'websiteCroAudit');
  walk(pack?.offerPsychologyBlueprint || null, 'offerPsychologyBlueprint');
  walk(pack?.ugcReviewTemplates || null, 'ugcReviewTemplates');
  return leaks;
}

/**
 * Tokenizes copy for anti-duplication Jaccard + 3-gram similarity detection.
 */
function tokenizeContent(text = '', ignoreWords = new Set()) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !SIMILARITY_STOP_WORDS.has(w) && !ignoreWords.has(w));
  return words;
}

export function computeTextSimilarity(a = '', b = '', ignoreWords = new Set()) {
  const wordsA = tokenizeContent(a, ignoreWords);
  const wordsB = tokenizeContent(b, ignoreWords);
  const setA = new Set(wordsA);
  const setB = new Set(wordsB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter += 1;
  }
  const tokenJaccard = inter / (setA.size + setB.size - inter);

  // Also compute 3-gram Jaccard to catch copied sentence templates even with swapped nouns
  const makeNgrams = (arr) => {
    const out = new Set();
    for (let i = 0; i <= arr.length - 3; i += 1) {
      out.add(`${arr[i]} ${arr[i + 1]} ${arr[i + 2]}`);
    }
    return out;
  };
  const ngA = makeNgrams(wordsA);
  const ngB = makeNgrams(wordsB);
  let ngJaccard = 0;
  if (ngA.size > 0 && ngB.size > 0) {
    let ngInter = 0;
    for (const g of ngA) {
      if (ngB.has(g)) ngInter += 1;
    }
    ngJaccard = ngInter / (ngA.size + ngB.size - ngInter);
  }

  return Math.max(tokenJaccard, ngJaccard);
}

/**
 * Detects duplicate or near-duplicate pairs inside a section above the strict threshold (default 0.35 = 35%).
 */
export function detectSectionDuplicates(items = [], extractor, { threshold = 0.35, brandName = '' } = {}) {
  const ignoreWords = new Set(
    String(brandName || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );
  const texts = (items || []).map((item) => String(extractor(item) || '').trim());
  let maxSimilarity = 0;
  const collisions = [];
  const offendingIndices = new Set();

  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) {
      if (!texts[i] || !texts[j]) continue;
      const sim = texts[i].toLowerCase() === texts[j].toLowerCase()
        ? 1
        : computeTextSimilarity(texts[i], texts[j], ignoreWords);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim > threshold) {
        offendingIndices.add(j);
        collisions.push({ i, j, similarity: Number(sim.toFixed(3)) });
      }
    }
  }

  return {
    total: texts.length,
    maxSimilarity: Number(maxSimilarity.toFixed(3)),
    collisions,
    offendingIndices: [...offendingIndices]
  };
}

/**
 * Check 1: Hard Deliverable Count Assertion (`assertMinimumCounts`) for STARTER & PRO tiers.
 */
export function assertMinimumCounts(pack = {}, tierInput = 'STARTER') {
  const tier = String(tierInput || pack?.tier || 'STARTER').toUpperCase() === 'PRO' ? 'PRO' : 'STARTER';
  const req = TIER_MINIMUMS[tier];
  const v = pack?.v22 || {};

  const counts = {
    brandAudit: Boolean(pack?.brandAudit?.executiveSummary || pack?.painPointBrief?.brand_observation),
    reels: (v.reelsScripts || []).length,
    captions: (v.captions || []).length,
    carousels: (v.carousels || []).length,
    paid_ads: (v.paidAds || []).length,
    dm_scripts: (v.dmPlaybook || []).length,
    product_descriptions: (v.croCopy?.productDescriptions || []).length,
    faqs: (v.croCopy?.faqs || []).length,
    flash_sale_days: (v.flashSaleAndFlows?.flashSaleDays || []).length,
    automated_flows: (v.flashSaleAndFlows?.emailWaFlows || []).length,
    competitor_teardown: (v.competitorAndCalendar?.competitorTeardown || []).length,
    website_cro_audit: Boolean(pack?.websiteCroAudit?.heroAudit || v.croCopy?.websiteCroAudit?.heroAudit),
    offer_psychology_blueprint: Boolean(
      pack?.offerPsychologyBlueprint?.priceAnchoring
      || (v.competitorAndCalendar?.offerPsychology || []).length >= 3
    ),
    calendar_days: (v.competitorAndCalendar?.postingCalendar30Day || []).length,
    ugc_review_templates: Boolean(
      pack?.ugcReviewTemplates?.creatorBrief
      && (pack?.ugcReviewTemplates?.filmingHooks || []).length >= 5
    ),
    hashtag_clusters: Boolean(
      pack?.hashtagClusters?.small?.length
      && pack?.hashtagClusters?.medium?.length
      && pack?.hashtagClusters?.broad?.length
    )
  };

  const deficits = [];
  if (req.brandAudit && !counts.brandAudit) {
    deficits.push({ section: 'brandAudit', required: 1, actual: 0 });
  }
  if (counts.reels < req.reels) {
    deficits.push({ section: 'reels', required: req.reels, actual: counts.reels });
  }
  if (counts.captions < req.captions) {
    deficits.push({ section: 'captions', required: req.captions, actual: counts.captions });
  }
  if (counts.carousels < req.carousels) {
    deficits.push({ section: 'carousels', required: req.carousels, actual: counts.carousels });
  }
  if (counts.paid_ads < req.paid_ads) {
    deficits.push({ section: 'paid_ads', required: req.paid_ads, actual: counts.paid_ads });
  }
  if (counts.dm_scripts < req.dm_scripts) {
    deficits.push({ section: 'dm_scripts', required: req.dm_scripts, actual: counts.dm_scripts });
  }
  if (counts.product_descriptions < req.product_descriptions) {
    deficits.push({ section: 'product_descriptions', required: req.product_descriptions, actual: counts.product_descriptions });
  }
  if (req.flash_sale_days > 0 && counts.flash_sale_days !== req.flash_sale_days) {
    deficits.push({ section: 'flash_sale_days', required: req.flash_sale_days, actual: counts.flash_sale_days, exactMatch: true });
  }
  if (req.hashtag_clusters && !counts.hashtag_clusters) {
    deficits.push({ section: 'hashtag_clusters', required: 1, actual: 0 });
  }

  if (tier === 'PRO') {
    if (counts.competitor_teardown < 1) {
      deficits.push({ section: 'competitor_teardown', required: 1, actual: counts.competitor_teardown });
    }
    if (!counts.website_cro_audit) {
      deficits.push({ section: 'website_cro_audit', required: 1, actual: 0 });
    }
    if (counts.faqs < req.faqs) {
      deficits.push({ section: 'faqs', required: req.faqs, actual: counts.faqs });
    }
    if (counts.automated_flows < req.automated_flows) {
      deficits.push({ section: 'automated_flows', required: req.automated_flows, actual: counts.automated_flows });
    }
    if (!counts.offer_psychology_blueprint) {
      deficits.push({ section: 'offer_psychology_blueprint', required: 1, actual: 0 });
    }
    if (counts.calendar_days !== req.calendar_days) {
      deficits.push({ section: 'calendar_days', required: req.calendar_days, actual: counts.calendar_days, exactMatch: true });
    }
    if (!counts.ugc_review_templates) {
      deficits.push({ section: 'ugc_review_templates', required: 1, actual: 0 });
    }
  }

  return {
    ok: deficits.length === 0,
    tier,
    counts,
    deficits
  };
}

/**
 * Synchronous sanitizer & quality audit (used by preview PDFs, legacy routes, and inside validateAndHealPack).
 */
export function validateAndSanitizeDeliverablePack(pkg, brandProfile = null, { similarityThreshold = 0.35, autoHealSync = true } = {}) {
  if (!pkg || typeof pkg !== 'object') return pkg;
  const issuesFixed = [];
  const profile = brandProfile || pkg.brandProfile || {
    brand_name: pkg.clientName || 'Signature Brand',
    niche: pkg.niche || 'Direct-to-Consumer Goods',
    target_audience: pkg.targetAudience || 'Quality-conscious online shoppers',
    brand_tone: pkg.tone || 'Warm, persuasive, clear',
    currency: pkg.currency || 'USD',
    products: []
  };

  const clusters = buildSegmentedHashtagClusters(profile, Math.max(36, pkg.counts?.hashtags || 36));
  pkg.hashtagClusters = clusters;
  const cleanTagsBank = clusters.flat;
  const pickFallbackTags = (idx) => {
    const chunk = [];
    for (let j = 0; j < 6; j += 1) {
      chunk.push(cleanTagsBank[(idx * 3 + j) % cleanTagsBank.length]);
    }
    return chunk;
  };

  const sanitizeField = (val, label = '') => {
    const before = String(val ?? '');
    const after = cleanDeliverableText(before);
    if (before && after !== before && detectTextLeaks(before).length > 0) {
      issuesFixed.push(`Scrubbed leak/artifact in ${label || 'copy'}`);
    }
    return after;
  };

  pkg.clientName = smartTruncate(cleanDeliverableText(profile.brand_name || pkg.clientName || 'Signature Brand'), 50);
  pkg.niche = smartTruncate(cleanDeliverableText(profile.niche || pkg.niche || 'Direct-to-Consumer Goods'), 70);
  pkg.targetAudience = smartTruncate(cleanDeliverableText(profile.target_audience || pkg.targetAudience || 'Quality-conscious shoppers'), 115);
  pkg.brandProfile = profile;

  const v = pkg.v22 || {};

  // Clean Brand Audit
  if (pkg.brandAudit && typeof pkg.brandAudit === 'object') {
    if (pkg.brandAudit.executiveSummary) pkg.brandAudit.executiveSummary = sanitizeField(pkg.brandAudit.executiveSummary, 'brandAudit.summary');
    if (Array.isArray(pkg.brandAudit.revenueLeaks)) {
      pkg.brandAudit.revenueLeaks = pkg.brandAudit.revenueLeaks.map((x, i) => sanitizeField(x, `brandAudit.leak[${i}]`));
    }
    if (Array.isArray(pkg.brandAudit.quickWins24h)) {
      pkg.brandAudit.quickWins24h = pkg.brandAudit.quickWins24h.map((x, i) => sanitizeField(x, `brandAudit.win[${i}]`));
    }
  }

  // 1. Reels
  if (Array.isArray(v.reelsScripts)) {
    v.reelsScripts.forEach((r, idx) => {
      r.angle = sanitizeField(r.angle, `reel[${idx}].angle`);
      r.usageTip = sanitizeField(r.usageTip, `reel[${idx}].tip`);
      r.hook0to3s = sanitizeField(r.hook0to3s, `reel[${idx}].hook`);
      r.visualCue = sanitizeField(r.visualCue, `reel[${idx}].visual`);
      r.spokenScriptAndOverlay = sanitizeField(r.spokenScriptAndOverlay, `reel[${idx}].script`);
      r.cta = sanitizeField(r.cta, `reel[${idx}].cta`);
    });
  }

  // 2. Captions
  if (Array.isArray(v.captions)) {
    v.captions.forEach((c, idx) => {
      c.angle = sanitizeField(c.angle, `caption[${idx}].angle`);
      c.usageTip = sanitizeField(c.usageTip, `caption[${idx}].tip`);
      c.copy = sanitizeField(c.copy, `caption[${idx}].copy`);
      c.cta = sanitizeField(c.cta, `caption[${idx}].cta`);
      c.hashtags = sanitizeHashtagString(c.hashtags, pickFallbackTags(idx));
    });
  }

  // 3. Carousels
  if (Array.isArray(v.carousels)) {
    v.carousels.forEach((car, idx) => {
      car.title = sanitizeField(car.title, `carousel[${idx}].title`);
      car.usageTip = sanitizeField(car.usageTip, `carousel[${idx}].tip`);
      car.slides = (car.slides || []).map((s, si) => sanitizeField(s, `carousel[${idx}].slide[${si}]`));
      car.caption = sanitizeField(car.caption, `carousel[${idx}].caption`);
      car.hashtags = sanitizeHashtagString(car.hashtags, pickFallbackTags(idx + 4));
    });
  }

  // 4. Paid Ads (strict framework deduplication!)
  if (Array.isArray(v.paidAds)) {
    v.paidAds.forEach((ad, idx) => {
      const fw = String(ad.framework || 'PAS').replace(/[^A-Za-z0-9/\s-]/g, '').trim() || 'PAS';
      ad.framework = fw;
      const cleanStage = sanitizeField(ad.funnelStage, `ad[${idx}].stage`)
        .replace(new RegExp(`\\s*\\(\\s*${fw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\)`, 'gi'), '')
        .trim();
      ad.funnelStage = cleanStage || 'Direct Response Campaign';
      ad.usageTip = sanitizeField(ad.usageTip, `ad[${idx}].tip`);
      ad.headline = sanitizeField(ad.headline, `ad[${idx}].headline`);
      ad.creativeOverlay = sanitizeField(ad.creativeOverlay, `ad[${idx}].overlay`);
      ad.primaryText = sanitizeField(ad.primaryText, `ad[${idx}].primaryText`);
      ad.cta = sanitizeField(ad.cta, `ad[${idx}].cta`);
      if (ad.hashtags) ad.hashtags = sanitizeHashtagString(ad.hashtags, pickFallbackTags(idx + 7));
    });
  }

  // 5. DM Playbook
  if (Array.isArray(v.dmPlaybook)) {
    v.dmPlaybook.forEach((dm, idx) => {
      dm.objective = sanitizeField(dm.objective, `dm[${idx}].objective`);
      dm.usageTip = sanitizeField(dm.usageTip, `dm[${idx}].tip`);
      dm.customerSays = sanitizeField(dm.customerSays, `dm[${idx}].says`);
      dm.exactReply = sanitizeField(dm.exactReply, `dm[${idx}].reply`);
      if (dm.followUpNudge) dm.followUpNudge = sanitizeField(dm.followUpNudge, `dm[${idx}].nudge`);
    });
  }

  // 6. CRO Copy + FAQs + Website CRO Audit
  if (v.croCopy) {
    if (v.croCopy.igBioRewrite) v.croCopy.igBioRewrite = sanitizeField(v.croCopy.igBioRewrite, 'cro.igBio');
    if (v.croCopy.landingHero) {
      v.croCopy.landingHero.headline = sanitizeField(v.croCopy.landingHero.headline, 'cro.hero.headline');
      v.croCopy.landingHero.subheadline = sanitizeField(v.croCopy.landingHero.subheadline, 'cro.hero.sub');
      v.croCopy.landingHero.ctaButton = sanitizeField(v.croCopy.landingHero.ctaButton, 'cro.hero.cta');
      v.croCopy.landingHero.trustStrip = sanitizeField(v.croCopy.landingHero.trustStrip, 'cro.hero.trust');
    }
    if (Array.isArray(v.croCopy.productDescriptions)) {
      v.croCopy.productDescriptions.forEach((d, idx) => {
        d.title = sanitizeField(d.title, `cro.prod[${idx}].title`);
        d.usageTip = sanitizeField(d.usageTip, `cro.prod[${idx}].tip`);
        d.copy = sanitizeField(d.copy, `cro.prod[${idx}].copy`);
        d.trustBlock = sanitizeField(d.trustBlock, `cro.prod[${idx}].trust`);
      });
    }
    if (Array.isArray(v.croCopy.faqs)) {
      v.croCopy.faqs.forEach((f, idx) => {
        f.q = sanitizeField(f.q, `faq[${idx}].q`);
        f.a = sanitizeField(f.a, `faq[${idx}].a`);
      });
    }
  }
  if (pkg.websiteCroAudit && typeof pkg.websiteCroAudit === 'object') {
    for (const key of Object.keys(pkg.websiteCroAudit)) {
      if (typeof pkg.websiteCroAudit[key] === 'string') {
        pkg.websiteCroAudit[key] = sanitizeField(pkg.websiteCroAudit[key], `websiteCroAudit.${key}`);
      }
    }
  }

  // 7. Flash Sale & Automated Flows
  if (v.flashSaleAndFlows) {
    (v.flashSaleAndFlows.flashSaleDays || []).forEach((day, idx) => {
      day.theme = sanitizeField(day.theme, `flash[${idx}].theme`);
      day.usageTip = sanitizeField(day.usageTip, `flash[${idx}].tip`);
      day.storySequence = sanitizeField(day.storySequence, `flash[${idx}].story`);
      day.broadcastCopy = sanitizeField(day.broadcastCopy, `flash[${idx}].broadcast`);
    });
    (v.flashSaleAndFlows.emailWaFlows || []).forEach((fl, idx) => {
      fl.sequenceType = sanitizeField(fl.sequenceType, `flow[${idx}].type`);
      fl.subject = sanitizeField(fl.subject, `flow[${idx}].subject`);
      fl.copy = sanitizeField(fl.copy, `flow[${idx}].copy`);
    });
  }

  // 8. Competitor, Offer Blueprint, Calendar & UGC Templates
  if (v.competitorAndCalendar) {
    (v.competitorAndCalendar.competitorTeardown || []).forEach((ct, idx) => {
      ct.competitor = sanitizeField(ct.competitor, `comp[${idx}].name`);
      ct.weakness = sanitizeField(ct.weakness, `comp[${idx}].weakness`);
      ct.winningAngle = sanitizeField(ct.winningAngle, `comp[${idx}].edge`);
      if (ct.positioning) ct.positioning = sanitizeField(ct.positioning, `comp[${idx}].pos`);
      if (ct.offerGap) ct.offerGap = sanitizeField(ct.offerGap, `comp[${idx}].gap`);
    });
    if (Array.isArray(v.competitorAndCalendar.offerPsychology)) {
      v.competitorAndCalendar.offerPsychology = v.competitorAndCalendar.offerPsychology.map((o, idx) => sanitizeField(o, `offer[${idx}]`));
    }
    (v.competitorAndCalendar.reviewAndUgcScripts || []).forEach((u, idx) => {
      u.objective = sanitizeField(u.objective, `ugc[${idx}].obj`);
      u.copy = sanitizeField(u.copy, `ugc[${idx}].copy`);
    });
  }

  if (pkg.offerPsychologyBlueprint && typeof pkg.offerPsychologyBlueprint === 'object') {
    for (const k of Object.keys(pkg.offerPsychologyBlueprint)) {
      if (typeof pkg.offerPsychologyBlueprint[k] === 'string') {
        pkg.offerPsychologyBlueprint[k] = sanitizeField(pkg.offerPsychologyBlueprint[k], `offerBlueprint.${k}`);
      }
    }
  }
  if (pkg.ugcReviewTemplates && typeof pkg.ugcReviewTemplates === 'object') {
    if (pkg.ugcReviewTemplates.creatorBrief) pkg.ugcReviewTemplates.creatorBrief = sanitizeField(pkg.ugcReviewTemplates.creatorBrief, 'ugc.brief');
    if (Array.isArray(pkg.ugcReviewTemplates.filmingHooks)) {
      pkg.ugcReviewTemplates.filmingHooks = pkg.ugcReviewTemplates.filmingHooks.map((h, i) => sanitizeField(h, `ugc.hook[${i}]`));
    }
    if (Array.isArray(pkg.ugcReviewTemplates.reviewAsks)) {
      pkg.ugcReviewTemplates.reviewAsks = pkg.ugcReviewTemplates.reviewAsks.map((a, i) => sanitizeField(a, `ugc.ask[${i}]`));
    }
    if (Array.isArray(pkg.ugcReviewTemplates.videoTestimonialPrompts)) {
      pkg.ugcReviewTemplates.videoTestimonialPrompts = pkg.ugcReviewTemplates.videoTestimonialPrompts.map((p, i) => sanitizeField(p, `ugc.prompt[${i}]`));
    }
  }

  // 9. Custom Add-ons
  if (Array.isArray(v.customAddonsSections)) {
    v.customAddonsSections.forEach((sec) => {
      (sec.items || []).forEach((item, idx) => {
        item.angle = sanitizeField(item.angle, `addon[${idx}].angle`);
        item.copy = sanitizeField(item.copy, `addon[${idx}].copy`);
        if (item.hashtags) item.hashtags = sanitizeHashtagString(item.hashtags, pickFallbackTags(idx + 2));
      });
    });
  }

  // Legacy deliverables parity
  if (pkg.deliverables) {
    pkg.deliverables.hashtags = cleanTagsBank.slice(0, pkg.counts?.hashtags || cleanTagsBank.length);
    if (Array.isArray(pkg.deliverables.descriptions)) {
      pkg.deliverables.descriptions = pkg.deliverables.descriptions.map((d) => cleanDeliverableText(d));
    }
    if (Array.isArray(pkg.deliverables.captionsAndHooks)) {
      pkg.deliverables.captionsAndHooks = pkg.deliverables.captionsAndHooks.map((c) => cleanDeliverableText(c));
    }
    if (Array.isArray(pkg.deliverables.salesScripts)) {
      pkg.deliverables.salesScripts = pkg.deliverables.salesScripts.map((s) => cleanDeliverableText(s));
    }
  }

  // Run Section-by-Section Anti-Duplication & Leak Audit
  const sectionSpecs = [
    ['reels', v.reelsScripts || [], (r) => `${r.hook0to3s} ${r.spokenScriptAndOverlay}`],
    ['captions', v.captions || [], (c) => c.copy],
    ['carousels', v.carousels || [], (c) => (c.slides || []).join(' ')],
    ['paid_ads', v.paidAds || [], (a) => a.primaryText],
    ['dm_scripts', v.dmPlaybook || [], (d) => d.exactReply],
    ['product_descriptions', v.croCopy?.productDescriptions || [], (d) => d.copy],
    ['faqs', v.croCopy?.faqs || [], (f) => `${f.q} ${f.a}`],
    ['flash_sale_days', v.flashSaleAndFlows?.flashSaleDays || [], (d) => `${d.storySequence} ${d.broadcastCopy}`],
    ['automated_flows', v.flashSaleAndFlows?.emailWaFlows || [], (f) => `${f.subject} ${f.copy}`]
  ];

  // Optional synchronous lexical diversification for synchronous callers (e.g. buildFallbackServicePackage)
  if (autoHealSync) {
    const prodsList = Array.isArray(profile.products) && profile.products.length > 0
      ? profile.products
      : [{ name: profile.brand_name || 'Signature Piece' }];
    const reelRewrites = [
      (p) => ({ h: `"Check stitch tension and weight before buying ${p.name}."`, s: `"Inspect seams under daylight — genuine build defines ${p.name}."` }),
      (p) => ({ h: `"Morning drawer reach made calm featuring ${p.name}."`, s: `"Hectic weekdays run smoother relying on dependable ${p.name}."` }),
      (p) => ({ h: `"Zoom onto raw surface finish behind ${p.name}."`, s: `"Window light exposes shortcuts immediately; density shines across ${p.name}."` }),
      (p) => ({ h: `"Doubting boutique stores vanished after testing ${p.name}."`, s: `"Seven days of real handling built total confidence around ${p.name}."` }),
      (p) => ({ h: `"Ninety-day math favors resilient ${p.name} over flimsy bargains."`, s: `"Replacing weak substitutes twice drains far more cash than ${p.name}."` }),
      (p) => ({ h: `"Inside our packing bench inspecting outgoing ${p.name}."`, s: `"Manual checks, cushioned corners, and live courier scans guard ${p.name}."` }),
      (p) => ({ h: `"Showroom logos inflate prices without elevating ${p.name}."`, s: `"Skip mall rent markups and put value directly into ${p.name}."` }),
      (p) => ({ h: `"Muted visual proof: judge contours on ${p.name}."`, s: `"Crisp edges and balanced palm weight speak silently for ${p.name}."` }),
      (p) => ({ h: `"Ditch forgettable envelopes and gift ${p.name} proudly."`, s: `"Memorable celebration presents earn daily gratitude starting with ${p.name}."` }),
      (p) => ({ h: `"Compact carry-on staple for weekend flights: ${p.name}."`, s: `"Travel-proof protection and immediate utility wherever schedules lead with ${p.name}."` })
    ];
    const croRewrites = [
      (p) => `Workshop story: shaped deliberately with balanced ergonomics so ${p.name} handles demanding daily routines effortlessly.`,
      (p) => `Skip department-store distributor markups and direct every rupee into tactile finishing inside ${p.name}.`,
      (p) => `Ready-to-gift presentation: arrive prepared for birthdays or milestones carrying ${p.name} inside protective wrap.`,
      (p) => `Daylight texture audit: zero airbrushing — natural sunlight validates every seam and contour on ${p.name}.`,
      (p) => `Cost-per-use advantage: replacing flimsy lookalikes twice costs far more than selecting durable ${p.name} once.`,
      (p) => `Compact travel staple: tuck ${p.name} cleanly inside weekend carry-ons for seamless utility anywhere.`,
      (p) => `Bench-verified parcel: hands-on inspection and cushioned transit cartons safeguard each outgoing ${p.name}.`,
      (p) => `Intentional clutter reset: retire mismatched drawer filler and anchor calm minimalism around ${p.name}.`,
      (p) => `Low-effort longevity habit: two brief monthly wipe-downs preserve pristine character on ${p.name} across seasons.`,
      (p) => `Repeat-patron favorite: returning households cite consistent ninety-day reliability choosing ${p.name} over supermarkets.`,
      (p) => `Same-day courier cutoff: finalize checkout ahead of evening dispatch scans to queue ${p.name} express.`,
      (p) => `Festive host standout: elevate dinner tables and seasonal celebrations effortlessly centering around ${p.name}.`
    ];
    const capRewrites = [
      (p) => `Quiet craft outlasts loud hype — inspect ${p.name} up close.`,
      (p) => `Natural window glow confirms genuine material density on ${p.name}.`,
      (p) => `Buy once logic: resilient ${p.name} ends constant replacements.`,
      (p) => `Weekend carry checklist begins tucking compact ${p.name} inside.`,
      (p) => `Skip forgettable gift envelopes and present ${p.name} cleanly.`,
      (p) => `Hand-inspected small batches safeguard every departing ${p.name} parcel.`,
      (p) => `Zero showroom markups — every dollar funds better raw texture inside ${p.name}.`,
      (p) => `Morning counters stay clutter-free when anchored around ${p.name}.`,
      (p) => `Two-minute monthly upkeep keeps ${p.name} looking newly unboxed for seasons.`,
      (p) => `Returning patrons reorder ${p.name} once cheap lookalikes disappoint fast.`,
      (p) => `Before evening courier scans close, reserve your batch of ${p.name}.`,
      (p) => `Honest daylight photography shows raw grain across ${p.name} without filters.`,
      (p) => `Host dinner tables effortlessly with tactile character from ${p.name}.`,
      (p) => `Built to survive heavy weekday rotation — meet dependable ${p.name}.`,
      (p) => `Ninety-day ownership math makes durable ${p.name} the obvious choice.`,
      (p) => `Cushioned transit cartons protect each freshly packed ${p.name} doorstep order.`
    ];
    const carouselRewrites = [
      (p) => [
        `Slide 1: Spot real density before ordering ${p.name}.`,
        `Slide 2: Thin mass-market substitutes warp within weeks.`,
        `Slide 3: Raw daylight check verifies finish across ${p.name}.`,
        `Slide 4: Balanced ergonomics support daily routines cleanly.`,
        `Slide 5: Tap storefront link to claim today's batch.`
      ],
      (p) => [
        `Slide 1: Ninety-day cost ledger comparing bargains against ${p.name}.`,
        `Slide 2: Cheap lookalikes force repeated replacements quickly.`,
        `Slide 3: Small-batch testing protects longevity inside ${p.name}.`,
        `Slide 4: Returning patrons cite zero regret after month three.`,
        `Slide 5: Lock express dispatch before midnight cutoffs.`
      ],
      (p) => [
        `Slide 1: Thoughtful milestone gifting starts with ${p.name}.`,
        `Slide 2: Ditch predictable envelopes nobody remembers tomorrow.`,
        `Slide 3: Protective ribbon-ready wrap elevates ${p.name} unboxing.`,
        `Slide 4: Loved by hosts, travelers, and design-minded households.`,
        `Slide 5: Add a custom note at checkout right now.`
      ],
      (p) => [
        `Slide 1: Behind our packing bench preparing ${p.name}.`,
        `Slide 2: Manual seam and surface verification catches every flaw.`,
        `Slide 3: Cushioned corners guard transit safety for ${p.name}.`,
        `Slide 4: Live courier tracking arrives straight to your inbox.`,
        `Slide 5: Comment SEND for instant catalog sizing.`
      ],
      (p) => [
        `Slide 1: Calm minimalist shelf reset starring ${p.name}.`,
        `Slide 2: Retire mismatched drawer clutter draining weekday focus.`,
        `Slide 3: Quiet tactile character makes ${p.name} effortless daily.`,
        `Slide 4: Simple two-minute care keeps surfaces pristine longer.`,
        `Slide 5: Save this checklist before refreshing your space.`
      ]
    ];
    const sectionCursors = { reels: 0, captions: 0, carousels: 0, product_descriptions: 0, paid_ads: 0, dm_scripts: 0 };
    for (let pass = 0; pass < 3; pass += 1) {
      let healedAny = false;
      for (const [key, arr, extractor] of sectionSpecs) {
        if (arr.length < 2) continue;
        const res = detectSectionDuplicates(arr, extractor, { threshold: similarityThreshold, brandName: profile.brand_name });
        if (res.offendingIndices.length === 0) continue;
        healedAny = true;
        for (const idx of res.offendingIndices) {
          const cur = sectionCursors[key] ?? 0;
          sectionCursors[key] = cur + 1;
          const p = prodsList[(cur + idx) % prodsList.length];
          const item = arr[idx];
          if (key === 'reels') {
            const rw = reelRewrites[cur % reelRewrites.length](p);
            item.hook0to3s = rw.h;
            item.spokenScriptAndOverlay = rw.s;
          } else if (key === 'captions') {
            item.copy = capRewrites[cur % capRewrites.length](p);
          } else if (key === 'carousels') {
            item.slides = carouselRewrites[cur % carouselRewrites.length](p);
          } else if (key === 'product_descriptions') {
            item.copy = croRewrites[cur % croRewrites.length](p);
          } else if (key === 'paid_ads') {
            item.primaryText = croRewrites[cur % croRewrites.length](p);
          } else if (key === 'dm_scripts') {
            item.exactReply = `Glad to help right away — ${capRewrites[cur % capRewrites.length](p)}`;
          }
          issuesFixed.push(`Diversified ${key}[${idx}]`);
        }
      }
      if (!healedAny) break;
    }
  }

  const sectionSimilarity = {};
  let totalItems = 0;
  let totalDuplicateItems = 0;
  let maxPairwiseSimilarity = 0;

  for (const [key, arr, extractor] of sectionSpecs) {
    if (!arr.length) continue;
    const res = detectSectionDuplicates(arr, extractor, { threshold: similarityThreshold, brandName: profile.brand_name });
    sectionSimilarity[key] = {
      count: res.total,
      maxSimilarity: res.maxSimilarity,
      offendingCount: res.offendingIndices.length
    };
    totalItems += res.total;
    totalDuplicateItems += res.offendingIndices.length;
    if (res.maxSimilarity > maxPairwiseSimilarity) maxPairwiseSimilarity = res.maxSimilarity;
  }

  const remainingLeaks = scanPackForLeaks(pkg);
  const uniquenessPct = totalItems > 0 ? Math.round(((totalItems - totalDuplicateItems) / totalItems) * 100) : 100;

  pkg.qualityAudit = {
    passed: totalDuplicateItems === 0 && remainingLeaks.length === 0,
    tier: pkg.tier || (pkg.mode === 'preview' ? 'PREVIEW' : 'STARTER'),
    uniquenessPct,
    maxPairwiseSimilarity: Number(maxPairwiseSimilarity.toFixed(3)),
    similarityThreshold,
    totalItemsAudited: totalItems,
    duplicateItemsDetected: totalDuplicateItems,
    leaksRemaining: remainingLeaks.length,
    leaks: remainingLeaks.slice(0, 10),
    sectionSimilarity,
    realProductsReferenced: (profile.products || []).length,
    issuesFixedCount: issuesFixed.length,
    issuesFixed: issuesFixed.slice(0, 12),
    auditedAt: new Date().toISOString()
  };

  return pkg;
}

/**
 * MANDATORY PRE-DELIVERY QA & AUTO-HEAL GATE (`validateAndHealPack`):
 * Enforces ALL 4 checks before marking any async job complete or rendering PDF/Web View:
 *   1. Hard Deliverable Count Assertion (`assertMinimumCounts`) + targeted top-up calls
 *   2. Zero Garbage / Leak Scanner (`scanPackForLeaks`) + auto-scrub/regeneration
 *   3. Clean Hashtag Enforcer (`<= 22 chars`, Small/Medium/Broad clusters)
 *   4. Anti-Duplication Detector (`<= 35%` similarity across EVERY section, max 2 auto-heal passes)
 */
export async function validateAndHealPack({
  pack,
  tier = 'STARTER',
  brandProfile = null,
  topUpFn = null,
  regenerateItemFn = null,
  maxHealPasses = 2,
  similarityThreshold = 0.35
}) {
  const resolvedTier = String(tier || pack?.tier || 'STARTER').toUpperCase() === 'PRO' ? 'PRO' : 'STARTER';
  pack.tier = resolvedTier;
  let healPassesRun = 0;

  // Step 1: Hard Minimum Count Enforcement + Targeted Top-Up
  let countCheck = assertMinimumCounts(pack, resolvedTier);
  if (!countCheck.ok && typeof topUpFn === 'function') {
    for (const deficit of countCheck.deficits) {
      const missingCount = Math.max(1, deficit.required - deficit.actual);
      await topUpFn({
        section: deficit.section,
        missingCount,
        required: deficit.required,
        actual: deficit.actual,
        pack,
        brandProfile
      });
    }
    countCheck = assertMinimumCounts(pack, resolvedTier);
  }

  // Step 2 & 3: Sanitize leaks + Clean Hashtags + Audit Similarity (async healer runs next!)
  validateAndSanitizeDeliverablePack(pack, brandProfile, { similarityThreshold, autoHealSync: false });

  // Step 4: Anti-Duplication Auto-Heal Passes (max 2 passes for any pair > 35% similarity)
  const sectionAccessors = [
    { key: 'reels', get: () => pack.v22?.reelsScripts || [], extract: (r) => `${r.hook0to3s} ${r.spokenScriptAndOverlay}` },
    { key: 'captions', get: () => pack.v22?.captions || [], extract: (c) => c.copy },
    { key: 'carousels', get: () => pack.v22?.carousels || [], extract: (c) => (c.slides || []).join(' ') },
    { key: 'paid_ads', get: () => pack.v22?.paidAds || [], extract: (a) => a.primaryText },
    { key: 'dm_scripts', get: () => pack.v22?.dmPlaybook || [], extract: (d) => d.exactReply },
    { key: 'product_descriptions', get: () => pack.v22?.croCopy?.productDescriptions || [], extract: (d) => d.copy },
    { key: 'faqs', get: () => pack.v22?.croCopy?.faqs || [], extract: (f) => `${f.q} ${f.a}` },
    { key: 'flash_sale_days', get: () => pack.v22?.flashSaleAndFlows?.flashSaleDays || [], extract: (d) => `${d.storySequence} ${d.broadcastCopy}` },
    { key: 'automated_flows', get: () => pack.v22?.flashSaleAndFlows?.emailWaFlows || [], extract: (f) => `${f.subject} ${f.copy}` }
  ];

  for (let pass = 1; pass <= maxHealPasses; pass += 1) {
    if (typeof regenerateItemFn !== 'function') break;
    let regeneratedAny = false;
    for (const sec of sectionAccessors) {
      const arr = sec.get();
      if (arr.length < 2) continue;
      const dupAudit = detectSectionDuplicates(arr, sec.extract, {
        threshold: similarityThreshold,
        brandName: brandProfile?.brand_name || pack.clientName
      });
      if (dupAudit.offendingIndices.length === 0) continue;
      regeneratedAny = true;
      for (const idx of dupAudit.offendingIndices) {
        const collision = dupAudit.collisions.find((c) => c.j === idx);
        const replacement = await regenerateItemFn({
          section: sec.key,
          index: idx,
          pass,
          item: arr[idx],
          collidingWith: collision ? arr[collision.i] : null,
          pack,
          brandProfile
        });
        if (replacement) arr[idx] = replacement;
      }
    }
    if (!regeneratedAny) break;
    healPassesRun = pass;
    validateAndSanitizeDeliverablePack(pack, brandProfile, { similarityThreshold, autoHealSync: false });
  }

  // Final authoritative count + leak + similarity assertion
  const finalCounts = assertMinimumCounts(pack, resolvedTier);
  validateAndSanitizeDeliverablePack(pack, brandProfile, { similarityThreshold, autoHealSync: false });

  pack.qualityAudit = {
    ...pack.qualityAudit,
    tier: resolvedTier,
    countsVerified: finalCounts.ok,
    deficits: finalCounts.deficits,
    verifiedCounts: finalCounts.counts,
    healPassesRun,
    passed: finalCounts.ok
      && pack.qualityAudit.leaksRemaining === 0
      && pack.qualityAudit.duplicateItemsDetected === 0
      && pack.qualityAudit.maxPairwiseSimilarity <= similarityThreshold
  };

  return pack;
}
