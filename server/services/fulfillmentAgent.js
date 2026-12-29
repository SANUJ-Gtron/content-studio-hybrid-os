import { safeNumber } from '../lib/security.js';
import { cleanHumanCopy, enforceBritishEnglish, findPlanOrFocus } from './aiCoach.js';

/**
 * Parses exact asset counts from a dynamic plan's deliverables & bonus strings
 * so editing a plan in Plans Manager automatically scales fulfillment output.
 */
export function parsePlanDeliverableCounts(plan = {}) {
  const deliv = String(plan.deliverables || '');
  const bonus = String(plan.bonus || '');

  const extract = (regex, fallback) => {
    const m = deliv.match(regex) || bonus.match(regex);
    return m ? safeNumber(m[1], fallback, { min: 1, max: 60 }) : fallback;
  };

  const descriptions = extract(/(\d+)\s*(?:seo\s*)?(?:desc|description|asset)/i, 12);
  const captions = extract(/(\d+)\s*(?:viral\s*)?(?:caption|hook)/i, 10);
  const scripts = extract(/(\d+)\s*(?:wa|whatsapp|dm)\s*(?:script|repl)/i, 10);
  const hashtags = extract(/(\d+)\s*hashtag/i, 30);
  const hasCtaSheet = /cta|funnel|audit|voice/i.test(`${deliv} ${bonus}`);

  return { descriptions, captions, scripts, hashtags, hasCtaSheet };
}

function extractBriefHighlights(briefText = '', niche = 'D2C Brand') {
  const cleaned = String(briefText || '').replace(/\s+/g, ' ').trim();
  const sentences = cleaned
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const primaryOffer = sentences[0] || `Signature ${niche} collection crafted for daily buyers`;
  const secondaryBenefit = sentences[1] || 'Fast dispatch, dependable quality, and easy ordering';
  const audienceHint = sentences[2] || 'quality-conscious shoppers looking for instant value';

  const rawKeywords = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'that', 'this', 'from', 'your', 'have', 'want', 'need', 'their', 'about', 'brand', 'store', 'client', 'make', 'more', 'very', 'good', 'best', 'will', 'they', 'into', 'also', 'here', 'only'].includes(w));

  const uniqueKeywords = [...new Set(rawKeywords)].slice(0, 12);
  return { cleaned, primaryOffer, secondaryBenefit, audienceHint, uniqueKeywords };
}

function buildHashtags(brandName, niche, keywords, count) {
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const baseTags = [
    slug(brandName),
    ...String(niche || '').split(/[\s,&/]+/).map(slug),
    ...keywords.map(slug),
    'shopnow', 'trendingnow', 'smallbusiness', 'd2cbrand', 'bestseller', 'newarrival',
    'handpicked', 'dailyessentials', 'styleupgrade', 'limitedstock', 'customerfavorite',
    'directtoyou', 'qualityfirst', 'viralreels', 'musthave', 'giftideas', 'modernliving',
    'premiumcraft', 'fastdelivery', 'ordernow', 'smartshopping', 'authenticcraft',
    'trending2026', 'exclusivedrop', 'realresults', 'instashop', 'shoponline', 'brandstory',
    'everydayluxury', 'curatedstyle', 'toprated', 'valuepack', 'creatorschoice', 'reelsindia',
    'boutiquefinds', 'shoplocal', 'onlineshopping', 'glowup', 'freshdrop', 'signaturecollection',
    'handcrafted', 'artisanmade', 'trustedbrand', 'weekenddrop', 'wardrobeessentials',
    'homeupgrades', 'cleanbeauty', 'skincareroutine', 'giftguide', 'luxuryfeel'
  ].filter((t) => t && t.length >= 3);

  const unique = [];
  const seen = new Set();
  for (const tag of baseTags) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    unique.push(`#${tag}`);
    if (unique.length >= count) break;
  }
  let idx = 1;
  while (unique.length < count) {
    unique.push(`#${slug(brandName) || 'studio'}pick${idx}`);
    idx += 1;
  }
  return unique;
}

/**
 * Zero-cost deterministic Service Fulfillment AI Engine.
 * Builds exact plan-matched Product Descriptions, Viral Hooks/Captions,
 * WhatsApp/DM Sales Scripts, Hashtags, and CTA Sheet from the customer's description.
 */
export function buildFallbackServicePackage({
  clientName = 'Client Brand',
  niche = 'D2C Store',
  clientBrief = '',
  targetAudience = '',
  tone = 'Premium & Conversion-Focused',
  plan = {},
  directive = null,
  language = 'hinglish',
  britishEnglish = false
}) {
  const counts = parsePlanDeliverableCounts(plan);
  const hl = extractBriefHighlights(clientBrief, niche);
  const audience = String(targetAudience || '').trim() || hl.audienceHint;
  const isUk = Boolean(britishEnglish || language === 'english_uk');
  const isHinglish = language === 'hinglish' && !isUk;
  const formatText = (t) => (isUk ? enforceBritishEnglish(t) : t);

  const descAnglesIn = [
    (n) => `${clientName} Edition #${n}: ${hl.primaryOffer}. Specially ${audience} ke liye design kiya gaya — ${hl.secondaryBenefit}. Aaj hi order karein aur difference khud feel karein.`,
    (n) => `Bestseller #${n} by ${clientName}: Har detail mein clean quality aur everyday comfort. ${hl.primaryOffer}. Limited batch available — abhi apna pack lock karein.`,
    (n) => `Why buyers love ${clientName} (#${n}): Zero compromise finish, fast dispatch, aur ${hl.secondaryBenefit}. ${niche} upgrade karne ka sabse smart option.`,
    (n) => `${clientName} Signature Pick #${n}: ${hl.primaryOffer} — ${tone} feel jo pehli nazar mein stand out kare. Easy checkout & quick delivery across India.`
  ];

  const descAnglesEn = [
    (n) => `${clientName} Spotlight #${n}: ${hl.primaryOffer}. Built for ${audience} who expect standout detail and ${hl.secondaryBenefit}. Order today for fast dispatch.`,
    (n) => `${clientName} Bestseller #${n}: Upgrade your ${niche} routine without overpaying. ${hl.primaryOffer} with clean finish and reliable support. Tap to shop now.`,
    (n) => `Meet ${clientName} Item #${n}: Crafted to optimize everyday comfort and color-true quality. ${hl.secondaryBenefit}. Limited stock ready to ship.`,
    (n) => `${clientName} Core Collection #${n}: Tailored specifically for ${audience}. ${hl.primaryOffer}. Add to cart today and see why repeat buyers recommend us.`
  ];

  const hookTemplatesIn = [
    (n) => `Hook #${n}: "90% log ${niche} kharidte waqt ye 1 galti karte hain — ${clientName} ne iska clean solution nikala." Caption: ${hl.primaryOffer}. Comment 'PRICE' details ke liye!`,
    (n) => `Hook #${n}: "Agar aapka purana ${niche} 2 week mein dull ho jata hai, toh ye dekhiye…" Caption: ${hl.secondaryBenefit}. DM 'ORDER' abhi!`,
    (n) => `Hook #${n}: "3 seconds mein samajh aa jayega ${clientName} itna fast sell-out kyun hota hai." Caption: ${hl.primaryOffer}. Link in bio / WhatsApp par ping karein.`
  ];

  const hookTemplatesEn = [
    (n) => `Hook #${n}: "Stop scrolling if your current ${niche} still disappoints after week one." Caption: ${hl.primaryOffer}. Comment 'LINK' for instant checkout.`,
    (n) => `Hook #${n}: "Here is the 3-second test every ${niche} buyer should run before ordering." Caption: ${hl.secondaryBenefit}. Tap bio or DM 'INFO' to reserve yours.`,
    (n) => `Hook #${n}: "We rebuilt our ${niche} catalog from scratch for ${audience} — look at the difference." Caption: ${hl.primaryOffer}. Shop now before this drop sells out.`
  ];

  const scriptTemplatesIn = [
    (n) => `Script #${n} (First Inquiry): "Hi! ${clientName} mein aapka swagat hai. ${hl.primaryOffer} abhi ready stock mein hai. Kya main aapko top 2 options aur price share karun?"`,
    (n) => `Script #${n} (Price Check): "Bilkul! Is pack mein aapko ${hl.secondaryBenefit} milta hai — zero hidden charges. COD aur UPI dono open hain. Kaunsa variant reserve karun?"`,
    (n) => `Script #${n} (Gentle Follow-Up): "Hi! Bas quick reminder — aapka favourite ${clientName} piece low stock mein hai. Agar aaj confirm karein toh priority dispatch mil jayega."`,
    (n) => `Script #${n} (Order Close): "Awesome! Order confirm karne ke liye apna Name, Address aur Pincode share kar dijiye. UPI link abhi bhej raha hoon — dispatch confirmation turant milega."`
  ];

  const scriptTemplatesEn = [
    (n) => `Script #${n} (Warm Welcome): "Hi there! Thanks for messaging ${clientName}. ${hl.primaryOffer} is in stock today — would you like our top 2 recommendations and direct checkout link?"`,
    (n) => `Script #${n} (Value Anchor): "Great question! Every ${clientName} order includes ${hl.secondaryBenefit}, designed specifically for ${audience}. Shall I reserve your preferred option?"`,
    (n) => `Script #${n} (24h Follow-Up): "Quick check-in from ${clientName} — stock on the item you asked about is moving fast. Happy to hold one for you today if you'd like the checkout link."`,
    (n) => `Script #${n} (Easy Checkout): "Wonderful — here is your direct checkout link. Once completed, we send tracking right away and prioritize fast dispatch!"`
  ];

  const descriptions = [];
  for (let i = 1; i <= counts.descriptions; i += 1) {
    const fn = (isHinglish ? descAnglesIn : descAnglesEn)[(i - 1) % 4];
    descriptions.push(cleanHumanCopy(formatText(fn(i)), { maxWords: 60, britishEnglish: isUk }));
  }

  const captionsAndHooks = [];
  for (let i = 1; i <= counts.captions; i += 1) {
    const fn = (isHinglish ? hookTemplatesIn : hookTemplatesEn)[(i - 1) % 3];
    captionsAndHooks.push(cleanHumanCopy(formatText(fn(i)), { maxWords: 55, britishEnglish: isUk }));
  }

  const salesScripts = [];
  for (let i = 1; i <= counts.scripts; i += 1) {
    const fn = (isHinglish ? scriptTemplatesIn : scriptTemplatesEn)[(i - 1) % 4];
    salesScripts.push(cleanHumanCopy(formatText(fn(i)), { maxWords: 55, britishEnglish: isUk }));
  }

  const hashtags = buildHashtags(clientName, niche, hl.uniqueKeywords, counts.hashtags);

  const ctaSheet = isHinglish
    ? [
        'Comment "PRICE" — instant DM mein catalogue + offer bhejenge.',
        'Comment "SAMPLE" — 1 product demo + real buyer proof paayein.',
        'Bio link tap karein ya WhatsApp par "ORDER" bhejein — 48h dispatch.',
        'Limited batch stock — apna variant aaj hi reserve karein.',
        'Save this post for later & share with someone who loves clean quality.'
      ]
    : [
        formatText('Comment "INFO" and we will DM you the catalog and current offer immediately.'),
        formatText('Tap the link in bio to reserve your color before this drop closes.'),
        formatText('Reply "READY" on WhatsApp/DM for priority dispatch within 48 hours.'),
        formatText('Save this post for your next upgrade and share it with a friend.'),
        formatText('Order today to lock in our direct-from-brand bundle pricing.')
      ];

  return {
    id: `pkg-${Date.now()}`,
    generatedAt: new Date().toISOString(),
    source: 'zero_cost_fulfillment_engine',
    agentName: '7. Service Fulfillment Agent',
    directiveId: directive?.id || 'DIR-001',
    clientName,
    niche,
    planId: plan.id || '',
    planName: plan.name || 'Growth Pack',
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    britishEnglishApplied: isUk,
    clientBrief: hl.cleaned || `${clientName} (${niche})`,
    targetAudience: audience,
    tone,
    counts: {
      descriptions: descriptions.length,
      captionsAndHooks: captionsAndHooks.length,
      salesScripts: salesScripts.length,
      hashtags: hashtags.length,
      ctaLines: ctaSheet.length
    },
    deliverables: {
      descriptions,
      captionsAndHooks,
      salesScripts,
      hashtags,
      ctaSheet
    }
  };
}

/**
 * Formats a complete generated service package into a clean Markdown/text client handoff document.
 */
export function formatDeliveryPackAsMarkdown(pkg) {
  if (!pkg) return '';
  const lines = [
    `# ${pkg.clientName} — Content Studio Delivery Package`,
    `Plan: ${pkg.planName} | Language: ${pkg.language} | Quality Directive: ${pkg.directiveId}`,
    `Generated By: ${pkg.agentName} (${pkg.source}) on ${pkg.generatedAt}`,
    '',
    `## Client Brief`,
    pkg.clientBrief || 'N/A',
    '',
    `## 1. Product Descriptions (${pkg.deliverables.descriptions.length})`,
    ...pkg.deliverables.descriptions.map((d, i) => `${i + 1}. ${d}`),
    '',
    `## 2. Viral Captions & 3-Second Hooks (${pkg.deliverables.captionsAndHooks.length})`,
    ...pkg.deliverables.captionsAndHooks.map((c, i) => `${i + 1}. ${c}`),
    '',
    `## 3. WhatsApp / DM Sales Scripts (${pkg.deliverables.salesScripts.length})`,
    ...pkg.deliverables.salesScripts.map((s, i) => `${i + 1}. ${s}`),
    '',
    `## 4. FREE Bonus: Niche Hashtag Bank (${pkg.deliverables.hashtags.length})`,
    pkg.deliverables.hashtags.join(' '),
    '',
    `## 5. FREE Bonus: High-Convert CTA Sheet`,
    ...pkg.deliverables.ctaSheet.map((c, i) => `- ${c}`),
    ''
  ];
  return lines.join('\n');
}

/**
 * Dedicated Service Fulfillment AI Agent:
 * Uses Live Gemini API (structured JSON output, strict timeout) when an API key is provided,
 * and seamlessly falls back to the Zero-Cost Fulfillment Engine so delivery NEVER fails or hangs.
 */
export async function runServiceFulfillmentAgent({
  client = null,
  clientName,
  niche,
  clientBrief,
  targetAudience = '',
  tone = 'Premium & Conversion-Focused',
  planId,
  plans = [],
  currency = 'INR',
  directive = null,
  language = 'hinglish',
  britishEnglish = false,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 15000,
  fetchFn = globalThis.fetch
}) {
  const resolvedName = String(clientName || client?.name || 'Client Brand').trim();
  const resolvedBrief = String(clientBrief || client?.clientBrief || '').trim();
  if (!resolvedBrief) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter the customer/client description or brief so the Fulfillment Agent can build their services.'
    };
  }

  const resolvedCurrency = client?.currency || currency || 'INR';
  const plan = findPlanOrFocus(plans, planId || client?.planId, resolvedCurrency);
  const resolvedUk = Boolean(britishEnglish || client?.market === 'UK' || language === 'english_uk');
  const resolvedLang = resolvedUk ? 'english_uk' : (language || (resolvedCurrency === 'INR' ? 'hinglish' : 'english_us'));

  const fallbackPkg = buildFallbackServicePackage({
    clientName: resolvedName,
    niche: niche || client?.niche || 'D2C Brand',
    clientBrief: resolvedBrief,
    targetAudience,
    tone,
    plan,
    directive,
    language: resolvedLang,
    britishEnglish: resolvedUk
  });

  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey || typeof fetchFn !== 'function') {
    return {
      ok: true,
      package: fallbackPkg,
      markdown: formatDeliveryPackAsMarkdown(fallbackPkg)
    };
  }

  const counts = parsePlanDeliverableCounts(plan);
  const prompt = [
    'You are the dedicated Service Fulfillment AI Agent for Content Studio.',
    `Prepare ready-to-deliver client services strictly based on the customer description below.`,
    `Client Name: ${resolvedName}`,
    `Niche: ${niche || client?.niche || 'D2C Brand'}`,
    `Customer Brief / Description: "${resolvedBrief.slice(0, 1500)}"`,
    targetAudience ? `Target Audience: ${targetAudience}` : '',
    `Brand Tone: ${tone}`,
    `Language: ${resolvedLang === 'hinglish' ? 'Natural Roman Hinglish' : resolvedUk ? 'Strict British English (colour, optimise, catalogue, organisation, analyse)' : 'Clear persuasive US/Global English'}`,
    `Plan: ${plan.name} (${plan.deliverables} + ${plan.bonus})`,
    directive?.qualitySpec ? `Quality Directive (${directive.id}): ${directive.qualitySpec}` : '',
    `Return ONLY valid JSON matching this exact structure (no markdown code fences):`,
    `{"descriptions":[${Math.min(counts.descriptions, 20)} concise strings],"captionsAndHooks":[${Math.min(counts.captions, 15)} concise strings],"salesScripts":[${Math.min(counts.scripts, 15)} concise strings],"hashtags":[${Math.min(counts.hashtags, 50)} hashtag strings starting with #],"ctaSheet":[5 high-converting CTA lines]}`
  ].filter(Boolean).join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 15000, { min: 2000, max: 45000 }));

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.5, responseMimeType: 'application/json' }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        ok: true,
        package: { ...fallbackPkg, fallbackReason: `Gemini HTTP ${response.status} — fulfilled via zero-cost engine` },
        markdown: formatDeliveryPackAsMarkdown(fallbackPkg)
      };
    }

    const data = await response.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    const parsed = JSON.parse(rawJson.replace(/^```json\s*|\s*```$/g, ''));

    if (!Array.isArray(parsed?.descriptions) || parsed.descriptions.length === 0) {
      throw new Error('Incomplete structured deliverables from Gemini');
    }

    const sanitizeArr = (arr, fallbackArr) => {
      if (!Array.isArray(arr) || arr.length === 0) return fallbackArr;
      return arr.map((item) => cleanHumanCopy(String(item || ''), { maxWords: 75, britishEnglish: resolvedUk })).filter(Boolean);
    };

    const descriptions = sanitizeArr(parsed.descriptions, fallbackPkg.deliverables.descriptions);
    const captionsAndHooks = sanitizeArr(parsed.captionsAndHooks, fallbackPkg.deliverables.captionsAndHooks);
    const salesScripts = sanitizeArr(parsed.salesScripts, fallbackPkg.deliverables.salesScripts);
    const hashtags = Array.isArray(parsed.hashtags) && parsed.hashtags.length > 0
      ? parsed.hashtags.map((h) => (String(h).startsWith('#') ? String(h).trim() : `#${String(h).trim()}`))
      : fallbackPkg.deliverables.hashtags;
    const ctaSheet = sanitizeArr(parsed.ctaSheet, fallbackPkg.deliverables.ctaSheet);

    const livePkg = {
      ...fallbackPkg,
      source: 'live_gemini_fulfillment_agent',
      counts: {
        descriptions: descriptions.length,
        captionsAndHooks: captionsAndHooks.length,
        salesScripts: salesScripts.length,
        hashtags: hashtags.length,
        ctaLines: ctaSheet.length
      },
      deliverables: { descriptions, captionsAndHooks, salesScripts, hashtags, ctaSheet }
    };

    return { ok: true, package: livePkg, markdown: formatDeliveryPackAsMarkdown(livePkg) };
  } catch (err) {
    const recovered = {
      ...fallbackPkg,
      fallbackReason: err?.name === 'AbortError'
        ? 'Gemini timed out — fulfilled via zero-cost engine'
        : 'Gemini JSON fallback — fulfilled via zero-cost engine'
    };
    return { ok: true, package: recovered, markdown: formatDeliveryPackAsMarkdown(recovered) };
  } finally {
    clearTimeout(timer);
  }
}
