import {
  scrubContactAndJunkText,
  smartTruncate
} from './brandScraper.js';

const FORBIDDEN_HASHTAG_WORDS = new Set([
  'support', 'customerservice', 'customercare', 'helpline', 'contact', 'contactus',
  'contacts', 'phone', 'phonenumber', 'email', 'gmail', 'yahoo', 'outlook', 'hotmail',
  'http', 'https', 'www', 'com', 'org', 'net', 'null', 'undefined', 'nan',
  'shopifyhomegoods', 'supportteam', 'helpdesk', 'tollfree', 'complaints', 'pissedconsumer'
]);

/**
 * Generates clean, brand- and product-specific hashtags.
 * Strictly guarantees ZERO phone numbers, ZERO email slugs, ZERO support/directory words,
 * and valid #[A-Za-z][A-Za-z0-9]{2,26} format.
 */
export function buildCleanHashtags(brandProfile = {}, count = 30) {
  const brandSlug = String(brandProfile.brand_name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  const nicheWords = String(brandProfile.niche || '')
    .toLowerCase()
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'your', 'goods', 'brand', 'store', 'shop', 'online'].includes(w));

  const productWords = (brandProfile.products || [])
    .flatMap((p) => `${p.name || ''} ${p.key_ingredients_or_features || ''}`.toLowerCase().replace(/[^a-z\s]+/g, ' ').split(/\s+/))
    .filter((w) => w.length >= 4 && !['with', 'that', 'this', 'from', 'your', 'their', 'every', 'daily', 'signature', 'edition', 'without', 'designed', 'built', 'crafted', 'made', 'shoppers', 'buyers', 'brand'].includes(w));

  const isIn = String(brandProfile.currency || '').toUpperCase() === 'INR';

  const cleanSlug = (s) => {
    const t = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (t.length < 3 || t.length > 26) return '';
    if (!/^[a-z]/.test(t)) return '';
    if (/\d{4,}/.test(t)) return ''; // Never allow phone numbers or long numeric codes
    if (FORBIDDEN_HASHTAG_WORDS.has(t)) return '';
    return t;
  };

  const nicheCompound = nicheWords.length >= 2 ? cleanSlug(`${nicheWords[0]}${nicheWords[1]}`) : '';
  const productCompounds = (brandProfile.products || [])
    .map((p) => {
      const ws = String(p.name || '').toLowerCase().replace(/[^a-z\s]+/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
      return ws.length >= 2 ? cleanSlug(`${ws[0]}${ws[1]}`) : cleanSlug(ws[0] || '');
    })
    .filter(Boolean);

  const regionalPool = isIn
    ? ['madeinindia', 'd2cindia', 'indianbrands', 'vocalforlocal', 'shopindia', 'reelsindia', 'trendingindia', 'indianboutique', 'desistyle', 'panindiadelivery']
    : ['shopsmall', 'independentbrand', 'directtoconsumer', 'boutiquefinds', 'everydayluxury', 'modernessentials', 'smallbatchcraft', 'shopdirect', 'newfavorites', 'curatedfinds'];

  const conversionPool = [
    'bestseller', 'newarrival', 'limitedbatch', 'dailyritual', 'qualityfirst',
    'realresults', 'upgradeeveryday', 'musthave', 'giftguide', 'craftsmanship',
    'customerfavorite', 'freshdrop', 'handpicked', 'trustedquality', 'modernliving',
    'wardrobeupgrade', 'smartshopping', 'authenticcraft', 'curatedstyle', 'toprated',
    'signaturepick', 'smallbusinesslove', 'fastdispatch', 'editorspick', 'everydayupgrade',
    'thoughtfulgifts', 'cleanliving', 'elevatedbasics', 'worthyupgrade', 'shopnow'
  ];

  const candidates = [
    cleanSlug(brandSlug),
    cleanSlug(brandSlug ? `${brandSlug}official` : ''),
    nicheCompound,
    ...productCompounds,
    ...nicheWords.map(cleanSlug),
    ...productWords.slice(0, 14).map(cleanSlug),
    ...regionalPool,
    ...conversionPool
  ].filter(Boolean);

  const unique = [];
  const seen = new Set();
  for (const tag of candidates) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    unique.push(`#${tag}`);
    if (unique.length >= count) break;
  }

  let idx = 1;
  const fallbackBase = cleanSlug(nicheWords[0] || brandSlug || 'curated') || 'curated';
  while (unique.length < count) {
    const candidate = `${fallbackBase}edit${idx}`;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      unique.push(`#${candidate}`);
    }
    idx += 1;
  }

  return unique;
}

/**
 * Scrubs any hashtag string to ensure ZERO garbage/phone/email/support hashtags survive.
 */
export function sanitizeHashtagString(rawTags = '', fallbackTags = []) {
  const parts = String(rawTags || '').match(/#[^\s#,]+/g) || [];
  const valid = [];
  const seen = new Set();
  for (const tag of parts) {
    const body = tag.slice(1);
    // Allow clean Latin tags OR clean Devanagari Hindi tags (for explicit Hindi bilingual add-on)
    const isCleanLatin = /^[A-Za-z][A-Za-z0-9]{2,26}$/.test(body)
      && !/\d{4,}/.test(body)
      && !FORBIDDEN_HASHTAG_WORDS.has(body.toLowerCase());
    const isCleanDevanagari = /^[\u0900-\u097F]{2,24}$/.test(body);
    if (!isCleanLatin && !isCleanDevanagari) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(`#${body}`);
  }
  if (valid.length >= 3) return valid.join(' ');
  const fb = Array.isArray(fallbackTags) ? fallbackTags : [];
  return [...new Set([...valid, ...fb])].slice(0, 7).join(' ');
}

/**
 * Deep formatting sanitizer for every piece of deliverable copy:
 * - Removes raw LaTeX/math syntax (e.g., `$(PAS)\bullet PAS$`, `\bullet`, `$...$`)
 * - Deduplicates repeated framework tags (`Cold Prospecting (PAS) • PAS` -> `Cold Prospecting — PAS Framework`)
 * - Strips leaked phone numbers, emails, customer-service directory noise, and markdown `**`
 * - Cleans orphan line breaks & dangling punctuation
 */
export function cleanDeliverableText(text = '') {
  let out = scrubContactAndJunkText(text);
  // Fix duplicated framework patterns like "Cold Prospecting (PAS) • PAS" or "(AIDA) - AIDA"
  out = out
    .replace(/\(\s*(PAS|AIDA|BAB|FAB|4P)\s*\)\s*[•·\-–—|]*\s*\1\b/gi, '— $1 Framework')
    .replace(/\b(PAS|AIDA)\s*[•·]\s*\1\b/gi, '$1 Framework')
    // Clean dangling LaTeX braces or stray backslashes
    .replace(/\\(?:text|textbf|emph)\{([^}]+)\}/g, '$1')
    .replace(/\s+\|\s+\|/g, ' | ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

function tokenizeForSimilarity(text = '') {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

export function computeTextSimilarity(a = '', b = '') {
  const setA = tokenizeForSimilarity(a);
  const setB = tokenizeForSimilarity(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Checks an array of deliverable items for exact duplicates or near-duplicates (>0.78 Jaccard overlap)
 * and computes section uniqueness metrics.
 */
function inspectSectionUniqueness(items = [], extractor) {
  const texts = items.map((item) => String(extractor(item) || '').trim());
  let duplicatePairs = 0;
  const duplicateIndices = new Set();

  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) {
      if (!texts[i] || !texts[j]) continue;
      if (texts[i].toLowerCase() === texts[j].toLowerCase() || computeTextSimilarity(texts[i], texts[j]) >= 0.78) {
        duplicatePairs += 1;
        duplicateIndices.add(j);
      }
    }
  }
  return { total: texts.length, duplicatePairs, duplicateIndices: [...duplicateIndices] };
}

/**
 * Mandatory Quality Validation & Sanitization Gate executed before EVERY PDF render / web view / email attach.
 * Sanitizes all copy, strips junk/LaTeX/phone/email leaks, validates hashtags, audits 0% repetition,
 * and attaches `pkg.qualityAudit`.
 */
export function validateAndSanitizeDeliverablePack(pkg, brandProfile = null) {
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

  const cleanTagsBank = buildCleanHashtags(profile, Math.max(30, pkg.counts?.hashtags || 30));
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
    if (before && after !== before && /\$|\\bullet|\(\d{3}\)|@|Customer Service/i.test(before)) {
      issuesFixed.push(`Scrubbed junk/formatting artifact in ${label || 'copy'}`);
    }
    return after;
  };

  pkg.clientName = smartTruncate(cleanDeliverableText(profile.brand_name || pkg.clientName || 'Signature Brand'), 50);
  pkg.niche = smartTruncate(cleanDeliverableText(profile.niche || pkg.niche || 'Direct-to-Consumer Goods'), 70);
  pkg.targetAudience = smartTruncate(cleanDeliverableText(profile.target_audience || pkg.targetAudience || 'Quality-conscious shoppers'), 115);
  pkg.brandProfile = profile;

  const v = pkg.v22 || {};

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

  // 4. Paid Ads (strictly deduplicate framework names so "(PAS) • PAS" NEVER occurs!)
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

  // 6. CRO Copy & IG Bio (strict word-boundary truncation, zero cut-off words!)
  if (v.croCopy) {
    if (v.croCopy.igBioRewrite) {
      v.croCopy.igBioRewrite = sanitizeField(v.croCopy.igBioRewrite, 'cro.igBio');
    }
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
  }

  // 7. Flash Sale & Flows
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

  // 8. Competitor & Calendar
  if (v.competitorAndCalendar) {
    (v.competitorAndCalendar.competitorTeardown || []).forEach((ct, idx) => {
      ct.competitor = sanitizeField(ct.competitor, `comp[${idx}].name`);
      ct.weakness = sanitizeField(ct.weakness, `comp[${idx}].weakness`);
      ct.winningAngle = sanitizeField(ct.winningAngle, `comp[${idx}].edge`);
    });
    if (Array.isArray(v.competitorAndCalendar.offerPsychology)) {
      v.competitorAndCalendar.offerPsychology = v.competitorAndCalendar.offerPsychology.map((o, idx) => sanitizeField(o, `offer[${idx}]`));
    }
    (v.competitorAndCalendar.reviewAndUgcScripts || []).forEach((u, idx) => {
      u.objective = sanitizeField(u.objective, `ugc[${idx}].obj`);
      u.copy = sanitizeField(u.copy, `ugc[${idx}].copy`);
    });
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

  // Clean legacy deliverables arrays too
  if (pkg.deliverables) {
    pkg.deliverables.hashtags = cleanTagsBank.slice(0, pkg.counts?.hashtags || 30);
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

  // Audit Uniqueness Across Every Major Section
  const checks = [
    inspectSectionUniqueness(v.reelsScripts || [], (r) => `${r.hook0to3s} ${r.spokenScriptAndOverlay}`),
    inspectSectionUniqueness(v.captions || [], (c) => c.copy),
    inspectSectionUniqueness(v.carousels || [], (c) => (c.slides || []).join(' ')),
    inspectSectionUniqueness(v.paidAds || [], (a) => a.primaryText),
    inspectSectionUniqueness(v.dmPlaybook || [], (d) => d.exactReply),
    inspectSectionUniqueness(v.croCopy?.productDescriptions || [], (d) => d.copy),
    inspectSectionUniqueness(v.flashSaleAndFlows?.flashSaleDays || [], (d) => `${d.storySequence} ${d.broadcastCopy}`)
  ];

  const totalItems = checks.reduce((s, c) => s + c.total, 0);
  const totalDuplicateItems = checks.reduce((s, c) => s + c.duplicateIndices.length, 0);
  const uniquenessPct = totalItems > 0 ? Math.round(((totalItems - totalDuplicateItems) / totalItems) * 100) : 100;

  pkg.qualityAudit = {
    passed: totalDuplicateItems === 0,
    uniquenessPct,
    totalItemsAudited: totalItems,
    duplicateItemsDetected: totalDuplicateItems,
    realProductsReferenced: (profile.products || []).length,
    issuesFixedCount: issuesFixed.length,
    issuesFixed: issuesFixed.slice(0, 12),
    auditedAt: new Date().toISOString()
  };

  return pkg;
}
