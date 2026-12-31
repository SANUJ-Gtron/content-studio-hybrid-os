import {
  assertSafePublicUrl,
  isAutomatedSender,
  isValidEmail,
  normalizeHandle,
  safeNumber
} from '../lib/security.js';
import {
  buildOutreachPitch,
  enforceBritishEnglish,
  findPlanOrFocus
} from './aiCoach.js';
import { broadcastCollectiveDirective, extractPublicEmailsFromHtml } from './agentsEngine.js';
import {
  BLOCKED_NON_STOREFRONT_DOMAINS,
  buildSanitizedBrandProfile,
  decodeHtmlEntities,
  extractMetadataAndProductsFromHtml,
  isJunkOrDirectoryUrl,
  parseShopifyProductsJson,
  sanitizeBrandName,
  scrubContactAndJunkText,
  smartTruncate
} from './brandScraper.js';

const SKIPPED_DOMAINS = BLOCKED_NON_STOREFRONT_DOMAINS;

const JUNK_EMAIL_DOMAINS = [
  'example.com', 'example.org', 'sentry.io', 'wixpress.com', 'shopify.com',
  'cloudflare.com', 'googleapis.com', 'w3.org', 'schema.org', 'duckduckgo.com',
  'gravatar.com', 'wordpress.org', 'squarespace.com', 'godaddy.com', 'domain.com',
  'yoursite.com', 'email.com', 'test.com', 'pissedconsumer.com', 'gethuman.com',
  'zendesk.com', 'freshdesk.com', 'intercom.io'
];

const IG_IGNORE_SEGMENTS = new Set([
  'p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'share',
  'sharer', 'about', 'legal', 'developer', 'direct', 'tags', 'directory', 'web'
]);

const MARKET_SEARCH_PRESETS = {
  IN: {
    gl: 'in',
    countryName: 'India',
    currency: 'INR',
    language: 'hinglish',
    defaultNiches: ['ayurvedic skincare', 'handloom saree', '925 silver jewellery', 'rosemary haircare', 'soy candles', 'clean beauty'],
    osmBboxes: [
      '19.01,72.81,19.16,72.92',
      '28.52,77.15,28.66,77.28',
      '12.91,77.57,13.02,77.67',
      '26.86,75.76,26.94,75.84'
    ]
  },
  US: {
    gl: 'us',
    countryName: 'USA',
    currency: 'USD',
    language: 'english_us',
    defaultNiches: ['natural skincare', 'luxury soy candles', 'demi-fine jewelry', 'specialty coffee roasters', 'minimalist activewear', 'ceramic homeware'],
    osmBboxes: [
      '40.71,-74.01,40.76,-73.97',
      '30.25,-97.76,30.30,-97.72'
    ]
  },
  UK: {
    gl: 'gb',
    countryName: 'UK',
    currency: 'USD',
    language: 'english_uk',
    defaultNiches: ['boutique linen clothing', 'artisan soy candles', 'british silver jewellery', 'organic skincare', 'luxury bedding'],
    osmBboxes: [
      '51.50,-0.16,51.53,-0.11',
      '53.47,-2.26,53.49,-2.22'
    ]
  },
  UAE: {
    gl: 'ae',
    countryName: 'UAE',
    currency: 'USD',
    language: 'english_global',
    defaultNiches: ['niche oud perfume', 'luxury abaya resortwear', 'dubai aesthetics clinic', 'boutique fine jewellery', 'clean skincare dubai'],
    osmBboxes: [
      '25.18,55.24,25.23,55.30'
    ]
  }
};

function isUsableBusinessUrl(rawUrl, title = '', snippet = '') {
  const junkCheck = isJunkOrDirectoryUrl(rawUrl, title, snippet);
  if (junkCheck.junk) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'instagram.com') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return Boolean(seg && seg.length >= 2 && !IG_IGNORE_SEGMENTS.has(seg.toLowerCase()));
    }
    if (host === 'facebook.com' || host === 'linkedin.com') return false;
    for (const blocked of SKIPPED_DOMAINS) {
      if (host === blocked || host.endsWith(`.${blocked}`)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isInstagramProfileUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, '') === 'instagram.com';
  } catch {
    return false;
  }
}

function extractIgHandleFromUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase().replace(/^www\./, '') !== 'instagram.com') return '';
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (!seg || IG_IGNORE_SEGMENTS.has(seg.toLowerCase())) return '';
    return `@${seg.replace(/^@+/, '')}`;
  } catch {
    return '';
  }
}

function cleanPublicBusinessEmails(emails = []) {
  return emails.filter((e) => {
    const lower = String(e || '').toLowerCase().trim();
    if (!isValidEmail(lower) || isAutomatedSender(lower)) return false;
    const domain = lower.split('@')[1] || '';
    if (JUNK_EMAIL_DOMAINS.some((j) => domain === j || domain.endsWith(`.${j}`))) return false;
    return true;
  });
}

/**
 * Splits a user's compound niche (e.g. "D2C Skincare & Ethnic Boutiques") into clean unquoted
 * storefront search queries that return REAL brand stores (excluding customer-service directories!).
 */
export function buildSmartSearchQueries({ market = 'IN', niche = '', customQuery = '', cursor = 0 } = {}) {
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  if (String(customQuery || '').trim()) {
    return [String(customQuery).trim()];
  }

  const rawParts = String(niche || '')
    .split(/[&,|/]+|\band\b/i)
    .map((p) => p.replace(/\b(d2c|shopify|brands?|stores?|shops?|boutiques?)\b/gi, '').trim())
    .filter((p) => p.length >= 3);

  const topics = rawParts.length > 0 ? rawParts : preset.defaultNiches;
  const pickTopic = (idx) => topics[Math.abs(cursor + idx) % topics.length];
  const t0 = pickTopic(0);
  const t1 = pickTopic(1);
  const tldHint = market === 'IN' ? '.in' : market === 'UK' ? '.co.uk' : market === 'UAE' ? '.ae' : '.com';
  const excludeJunk = '-pissedconsumer -gethuman -trustpilot -justdial -complaints -"customer service"';

  return [
    `${t0} online store ${preset.countryName} "add to cart" OR "collections" ${excludeJunk}`,
    `${t1} boutique ${preset.countryName} shop "products" ${excludeJunk}`,
    `site:${tldHint} ${t0} "collections" OR "shop now" -amazon -flipkart -myntra ${excludeJunk}`,
    `site:instagram.com ${t0} ${preset.countryName} "DM" OR "order" OR "shop"`
  ];
}

/**
 * Extracts public emails, WhatsApp/phone numbers, and @instagram handles directly from
 * search snippets + result URLs so Cloudflare-protected sites still yield genuine public contacts.
 */
export function parseContactsFromSnippet(text = '', link = '') {
  const raw = String(text || '');
  const emails = cleanPublicBusinessEmails(extractPublicEmailsFromHtml(raw, ''));
  let instagram = extractIgHandleFromUrl(link);
  if (!instagram) {
    // Strip emails first so @yahoo.com / @gmail.com / @brand.com are NEVER misread as Instagram handles!
    const withoutEmails = raw.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ');
    const igm = withoutEmails.match(/(?:instagram\.com\/|(?:^|[\s(|])@)([a-zA-Z0-9._]{3,30})/i);
    if (igm?.[1]) {
      const cleanHandle = igm[1].replace(/\.+$/, '');
      const looksLikeDomain = /\.(com|in|co|org|net|io|shop|store|uk|ae|us)$/i.test(cleanHandle);
      if (cleanHandle.length >= 3 && !looksLikeDomain && !IG_IGNORE_SEGMENTS.has(cleanHandle.toLowerCase())) {
        instagram = `@${cleanHandle}`;
      }
    }
  }
  if (instagram) {
    instagram = `@${instagram.replace(/^@+/, '').replace(/\.+$/, '')}`;
  }
  let whatsapp = '';
  const phoneMatch = raw.match(/(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+91[\s-]?\d{10}|\+44[\s-]?\d[\d\s-]{8,12}|\+971[\s-]?\d[\d\s-]{7,10}|\+1[\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{4})/);
  if (phoneMatch?.[0]) {
    whatsapp = phoneMatch[0].replace(/[^\d+]/g, '');
  }
  return { emails, instagram, whatsapp };
}

/**
 * Extracts public business contacts (email, Instagram, WhatsApp/phone, LinkedIn, Facebook, title & description)
 * strictly from the business's own public website HTML (never scraping social networks).
 */
export function parseBusinessContactsFromHtml(html = '', siteUrl = '') {
  let hostname = '';
  try { hostname = new URL(siteUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* ignore */ }

  const rawHtml = String(html || '');
  const emails = cleanPublicBusinessEmails(extractPublicEmailsFromHtml(rawHtml, hostname));

  const titleMatch = rawHtml.match(/<title[^>]*>([^<]{2,140})<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).split(/[|–—-]/)[0].trim().slice(0, 75) : '';

  const metaDescMatch = rawHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{8,280})["']/i)
    || rawHtml.match(/<meta[^>]+content=["']([^"']{8,280})["'][^>]+name=["']description["']/i)
    || rawHtml.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{8,280})["']/i);
  const description = metaDescMatch ? decodeHtmlEntities(metaDescMatch[1]).slice(0, 220) : '';

  let instagram = '';
  const igMatches = rawHtml.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{2,35})\/?/gi);
  for (const m of igMatches) {
    const candidate = String(m[1] || '').replace(/\/+$/, '');
    if (candidate && !IG_IGNORE_SEGMENTS.has(candidate.toLowerCase())) {
      instagram = `@${candidate}`;
      break;
    }
  }

  let whatsapp = '';
  const waMatch = rawHtml.match(/https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\?[^"']*phone=)\+?(\d{9,15})/i);
  if (waMatch?.[1]) {
    whatsapp = `+${waMatch[1]}`;
  } else {
    const telMatch = rawHtml.match(/href=["']tel:([+\d\s().-]{9,22})["']/i);
    if (telMatch?.[1]) {
      const digits = telMatch[1].replace(/[^\d+]/g, '');
      if (digits.replace(/\D/g, '').length >= 10) {
        whatsapp = digits.startsWith('+') ? digits : `+${digits}`;
      }
    }
  }

  let linkedin = '';
  const liMatch = rawHtml.match(/https?:\/\/(?:www\.)?linkedin\.com\/((?:company|in)\/[a-zA-Z0-9._%-]{2,60})/i);
  if (liMatch?.[1]) {
    linkedin = `linkedin.com/${liMatch[1].replace(/\/+$/, '')}`;
  }

  let facebook = '';
  const fbMatch = rawHtml.match(/https?:\/\/(?:www\.)?facebook\.com\/([a-zA-Z0-9._-]{3,50})/i);
  if (fbMatch?.[1] && !['sharer', 'share', 'sharer.php', 'tr', 'plugins', 'dialog', 'profile.php'].includes(fbMatch[1].toLowerCase())) {
    facebook = `fb.com/${fbMatch[1]}`;
  }

  return {
    hostname,
    title,
    description,
    emails,
    instagram,
    whatsapp,
    linkedin,
    facebook
  };
}

/**
 * SSRF-guarded HTTP fetcher that safely follows up to 3 public 301/302/307/308 redirects
 * (re-validating every redirect target through assertSafePublicUrl so www/https redirects never drop leads!).
 */
async function fetchPublicHtmlSafe(rawUrl, { fetchFn = globalThis.fetch, lookupFn, maxRedirects = 3 } = {}) {
  let currentUrl = await assertSafePublicUrl(rawUrl, lookupFn ? { lookupFn } : {});
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetchFn(currentUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml'
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = typeof res.headers?.get === 'function' ? res.headers.get('location') : '';
        if (!loc || hop === maxRedirects) return { url: currentUrl, html: '' };
        const nextResolved = new URL(loc, currentUrl).toString();
        currentUrl = await assertSafePublicUrl(nextResolved, lookupFn ? { lookupFn } : {});
        continue;
      }
      if (!res.ok) return { url: currentUrl, html: '' };
      const ct = typeof res.headers?.get === 'function' ? String(res.headers.get('content-type') || '') : '';
      if (ct && !/html|xml|text/i.test(ct)) return { url: currentUrl, html: '' };
      const body = await res.text();
      return { url: currentUrl, html: body.slice(0, 280000) };
    } catch {
      return { url: currentUrl, html: '' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { url: currentUrl, html: '' };
}

/**
 * SSRF-guarded storefront + contact inspector:
 * Scrapes Homepage (normalizing deep URLs back to origin), `/products.json` (Shopify stores),
 * JSON-LD / OpenGraph product metadata, `/collections/all`, plus `/pages/contact` / `/contact` for public contacts.
 */
export async function extractBusinessContactsFromUrl(rawUrl, { fetchFn = globalThis.fetch, lookupFn, currencyHint = 'USD' } = {}) {
  const { url: safeUrl, html: initialHtml } = await fetchPublicHtmlSafe(rawUrl, { fetchFn, lookupFn });
  const parsed = new URL(safeUrl);
  const contacts = parseBusinessContactsFromHtml(initialHtml, safeUrl);

  // If the search result landed on a subpage (e.g. /contact), also fetch root homepage for real storefront/product copy
  let homeHtml = initialHtml;
  let homeUrl = safeUrl;
  if (parsed.pathname && parsed.pathname !== '/' && parsed.pathname.length > 1) {
    try {
      const rootRes = await fetchPublicHtmlSafe(`${parsed.origin}/`, { fetchFn, lookupFn });
      if (rootRes.html) {
        homeHtml = rootRes.html;
        homeUrl = rootRes.url;
        const rootContacts = parseBusinessContactsFromHtml(rootRes.html, rootRes.url);
        contacts.emails = [...new Set([...contacts.emails, ...rootContacts.emails])];
        if (!contacts.instagram && rootContacts.instagram) contacts.instagram = rootContacts.instagram;
        if (!contacts.whatsapp && rootContacts.whatsapp) contacts.whatsapp = rootContacts.whatsapp;
        if (!contacts.linkedin && rootContacts.linkedin) contacts.linkedin = rootContacts.linkedin;
        if (!contacts.facebook && rootContacts.facebook) contacts.facebook = rootContacts.facebook;
        if (rootContacts.description) contacts.description = rootContacts.description;
      }
    } catch {
      // Keep initial page cleanly
    }
  }

  // Extract OpenGraph + JSON-LD + real storefront metadata from homepage
  const homeMeta = extractMetadataAndProductsFromHtml(homeHtml || initialHtml, homeUrl, currencyHint);

  // Attempt Shopify public `/products.json?limit=8` (zero-auth catalog JSON)
  let shopifyProducts = [];
  try {
    const prodJsonUrl = await assertSafePublicUrl(`${parsed.origin}/products.json?limit=8`, lookupFn ? { lookupFn } : {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    try {
      const pRes = await fetchFn(prodJsonUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          Accept: 'application/json'
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if (pRes.ok) {
        const jsonTxt = await pRes.text();
        if (jsonTxt.trim().startsWith('{')) {
          shopifyProducts = parseShopifyProductsJson(jsonTxt, currencyHint);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Non-Shopify or blocked endpoint — continue cleanly
  }

  // Fallback to `/collections/all` or top product page if still no structured products
  const extraProducts = [];
  if (shopifyProducts.length === 0 && homeMeta.jsonLdProducts.length === 0) {
    const prodTarget = homeMeta.productLinks[0] || '/collections/all';
    try {
      const resolvedProdUrl = new URL(prodTarget, parsed.origin);
      if (resolvedProdUrl.origin === parsed.origin) {
        const { url: pUrl, html: pHtml } = await fetchPublicHtmlSafe(resolvedProdUrl.toString(), { fetchFn, lookupFn });
        if (pHtml) {
          const pMeta = extractMetadataAndProductsFromHtml(pHtml, pUrl, currencyHint);
          extraProducts.push(...pMeta.jsonLdProducts);
          if (!homeMeta.ogSiteName && pMeta.ogSiteName) homeMeta.ogSiteName = pMeta.ogSiteName;
        }
      }
    } catch {
      // Ignore secondary product page failure
    }
  }

  // Deduplicate real products
  const scrapedProducts = [];
  const seenProd = new Set();
  for (const p of [...shopifyProducts, ...homeMeta.jsonLdProducts, ...extraProducts]) {
    const key = String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!key || seenProd.has(key)) continue;
    seenProd.add(key);
    scrapedProducts.push(p);
    if (scrapedProducts.length >= 6) break;
  }

  // Check contact/about pages only if still missing email/IG/WA
  if (contacts.emails.length === 0 || (!contacts.instagram && !contacts.whatsapp)) {
    const candidateLinks = [];
    if (homeHtml) {
      const contactMatch = homeHtml.match(/href=["']([^"']*(?:contact|about)[^"']*)["']/i);
      if (contactMatch?.[1]) candidateLinks.push(contactMatch[1]);
    }
    candidateLinks.push('/pages/contact', '/contact');

    const triedOrigins = new Set([safeUrl, homeUrl]);
    let secondaryFetches = 0;
    for (const rel of candidateLinks) {
      if (secondaryFetches >= 2) break;
      if (contacts.emails.length > 0 && (contacts.instagram || contacts.whatsapp)) break;
      try {
        const contactUrl = new URL(rel, parsed.origin);
        if (contactUrl.origin !== parsed.origin || triedOrigins.has(contactUrl.toString())) continue;
        triedOrigins.add(contactUrl.toString());
        secondaryFetches += 1;
        const { url: cUrl, html: contactHtml } = await fetchPublicHtmlSafe(contactUrl.toString(), { fetchFn, lookupFn });
        if (contactHtml) {
          const extra = parseBusinessContactsFromHtml(contactHtml, cUrl);
          contacts.emails = [...new Set([...contacts.emails, ...extra.emails])];
          if (!contacts.instagram && extra.instagram) contacts.instagram = extra.instagram;
          if (!contacts.whatsapp && extra.whatsapp) contacts.whatsapp = extra.whatsapp;
          if (!contacts.linkedin && extra.linkedin) contacts.linkedin = extra.linkedin;
          if (!contacts.facebook && extra.facebook) contacts.facebook = extra.facebook;
        }
      } catch {
        // Ignore blocked/broken secondary page
      }
    }
  }

  const storefrontText = smartTruncate(
    [
      homeMeta.ogSiteName ? `Site Name: ${homeMeta.ogSiteName}` : '',
      homeMeta.pageTitle ? `Title: ${homeMeta.pageTitle}` : '',
      homeMeta.ogDescription ? `Description: ${homeMeta.ogDescription}` : '',
      homeMeta.headings.length ? `Headlines: ${homeMeta.headings.slice(0, 5).join(' | ')}` : '',
      scrapedProducts.length
        ? `Catalog Products: ${scrapedProducts.map((p) => `${p.name}${p.price ? ` (${p.price})` : ''}: ${p.key_ingredients_or_features}`).join(' ; ')}`
        : '',
      homeMeta.bodySnippet ? `Storefront Excerpt: ${smartTruncate(homeMeta.bodySnippet, 650)}` : ''
    ].filter(Boolean).join('\n'),
    2200
  );

  return {
    url: homeUrl,
    ...contacts,
    storefront: {
      ok: Boolean(homeHtml || scrapedProducts.length > 0),
      origin: parsed.origin,
      hostname: contacts.hostname,
      ogSiteName: homeMeta.ogSiteName,
      pageTitle: homeMeta.pageTitle,
      ogDescription: homeMeta.ogDescription,
      isShopify: Boolean(homeMeta.isShopify || shopifyProducts.length > 0),
      headings: homeMeta.headings,
      products: scrapedProducts,
      storefrontText
    }
  };
}

/**
 * V3 MANDATORY PRE-PITCH REVENUE-LEAK DIAGNOSIS (Competitor Spy + Hunter):
 * Grounded in the brand's actual scraped products (`brandProfile`) — ZERO phone/email leakage or mid-word cuts!
 */
export async function diagnoseLeadPainPoints({
  name = 'Brand',
  niche = 'D2C Brand',
  website = '',
  description = '',
  snippet = '',
  market = 'IN',
  hasInstagram = false,
  hasWhatsapp = false,
  brandProfile = null,
  env = {},
  fetchFn = globalThis.fetch
} = {}) {
  const cleanName = sanitizeBrandName(brandProfile?.brand_name || name || 'Brand');
  const cleanNiche = smartTruncate(scrubContactAndJunkText(brandProfile?.niche || niche || 'D2C Store'), 65);
  const contextText = scrubContactAndJunkText(description || snippet || '');
  const isUk = String(market || '').toUpperCase() === 'UK';
  const isIn = String(market || '').toUpperCase() === 'IN';
  const topProduct = brandProfile?.products?.[0] || null;
  const secondProduct = brandProfile?.products?.[1] || null;

  const observationFallback = topProduct
    ? `Checked out ${cleanName}'s ${topProduct.name}${topProduct.price ? ` (${topProduct.price})` : ''} in ${cleanNiche} — standout product appeal with clear room to sharpen conversion hooks.`
    : contextText.length >= 18
      ? `Noticed ${cleanName}'s focus on "${smartTruncate(contextText.replace(/["]+/g, ''), 92)}" — strong positioning in ${cleanNiche}.`
      : `Checked out ${cleanName}'s ${cleanNiche} catalog${website ? ` (${website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]})` : ''} — clear product appeal with room to tighten conversion copy.`;

  const leaksFallback = Array.isArray(brandProfile?.real_revenue_leaks) && brandProfile.real_revenue_leaks.length >= 2
    ? brandProfile.real_revenue_leaks.slice(0, 3)
    : (isIn
        ? [
            `Strong ${cleanNiche} visuals, but without a 3-second scroll-stopper Reel hook on ${topProduct?.name || 'your hero SKU'} most Instagram viewers swipe past early.`,
            `Prospects comment "Price?" or ping on ${hasWhatsapp ? 'WhatsApp' : 'Instagram DM'} and go cold when replies lack instant trust-building + objection scripts.`,
            `No 5-to-7 day WhatsApp broadcast / flash-sale story push or retargeting ad copy to recover warm shoppers who did not buy on visit #1.`
          ]
        : [
            `Solid ${cleanNiche} aesthetics on ${topProduct?.name || 'your catalog'}, but weak 0-3 second hooks on Reels/Shorts cause early scroll drop-off.`,
            `Product copy leans on surface features instead of spotlighting ${topProduct?.usp || 'buyer proof and urgency'}, slowing add-to-cart rates.`,
            `Warm commenters asking about ${secondProduct?.name || 'pricing and delivery'} vanish in DMs without structured objection-handling replies.`
          ]);

  const tailoredAngleFallback = isIn
    ? `Turn ${cleanName}'s existing ${topProduct?.name || cleanNiche} photos/clips into 20 high-retention Hinglish/English Reel scripts, 10 Meta ad copies, and a 20-script WhatsApp/DM closing playbook delivered in 24 hours.`
    : `Unlock immediate conversions for ${cleanName} (${topProduct?.name || cleanNiche}) in 24 hours with 15 scroll-stopping Reel scripts, 5 direct-response paid ads, 10 DM closers, and a 7-day flash sale kit.`;

  const competitorInsightFallback = isIn
    ? `Top ${cleanNiche} brands in India are opening Reels with a 3-second "before/after mistake" hook + "Comment PRICE for instant catalog" trigger to pull 3x more DM leads.`
    : `Top-performing ${cleanNiche} brands are pairing a 3-second myth-buster hook with problem-agitate-solve retargeting ads and instant DM reply scripts to recover 30%+ warm inquiries.`;

  const fallbackBrief = {
    brand_observation: isUk ? enforceBritishEnglish(observationFallback) : observationFallback,
    revenue_leaks: leaksFallback.map((l) => (isUk ? enforceBritishEnglish(l) : l)),
    tailored_angle: isUk ? enforceBritishEnglish(tailoredAngleFallback) : tailoredAngleFallback,
    competitor_hook_insight: isUk ? enforceBritishEnglish(competitorInsightFallback) : competitorInsightFallback,
    diagnosed_at: new Date().toISOString(),
    source: brandProfile?.source === 'live_gemini_brand_sanitizer' ? 'brand_profile_cro_diagnoser' : 'deterministic_cro_diagnoser'
  };

  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  if (!apiKey || typeof fetchFn !== 'function' || (!contextText && !topProduct)) {
    return fallbackBrief;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeNumber(env.GEMINI_TIMEOUT_MS, 7000, { min: 2000, max: 15000 }));
  try {
    const productContext = (brandProfile?.products || [])
      .slice(0, 3)
      .map((p) => `${p.name}${p.price ? ` (${p.price})` : ''} — ${p.key_ingredients_or_features}`)
      .join(' | ');
    const prompt = [
      `You are the Competitor Spy & CRO Analyst for Content Studio.`,
      `Analyze this real brand and produce a sharp, honest, human revenue-leak diagnosis (NO fake revenue guarantees, NO phone numbers, NO emails, NO generic fluff):`,
      `Brand: ${cleanName} | Niche: ${cleanNiche} | Market: ${market} | Website: ${website || 'N/A'}`,
      productContext ? `Real Products Found: ${productContext}` : '',
      contextText ? `Observed public store summary: "${smartTruncate(contextText, 260)}"` : '',
      `Return ONLY valid JSON:`,
      `{"brand_observation":"1 genuine specific sentence referencing their actual product/catalog","revenue_leaks":["2 to 3 concrete conversion leaks costing daily orders right now"],"tailored_angle":"fastest 24h copy/script win we can unlock","competitor_hook_insight":"1 sharp 2-line hook pattern top brands in this niche use right now"}`
    ].filter(Boolean).join('\n');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
      }),
      signal: controller.signal
    });
    if (!res.ok) return fallbackBrief;
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''));
    if (!parsed?.brand_observation || !Array.isArray(parsed?.revenue_leaks) || parsed.revenue_leaks.length === 0) {
      return fallbackBrief;
    }
    const fmt = (t) => {
      const cleaned = scrubContactAndJunkText(t);
      return isUk ? enforceBritishEnglish(cleaned) : cleaned;
    };
    return {
      brand_observation: smartTruncate(fmt(parsed.brand_observation), 220),
      revenue_leaks: parsed.revenue_leaks.slice(0, 3).map((x) => smartTruncate(fmt(x), 180)).filter(Boolean),
      tailored_angle: smartTruncate(fmt(parsed.tailored_angle || fallbackBrief.tailored_angle), 200),
      competitor_hook_insight: smartTruncate(fmt(parsed.competitor_hook_insight || fallbackBrief.competitor_hook_insight), 200),
      diagnosed_at: new Date().toISOString(),
      source: 'live_gemini_cro_diagnoser'
    };
  } catch {
    return fallbackBrief;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Layer 1 Live Market Research: uses smart unquoted query generation + optional Gemini research
 * to generate fresh search queries & broadcast a new Strategy Directive.
 */
export async function runLiveMarketResearch({ state, country = 'IN', niche = '', customQuery = '', env = {}, fetchFn = globalThis.fetch }) {
  const market = ['IN', 'US', 'UK', 'UAE'].includes(String(country).toUpperCase()) ? String(country).toUpperCase() : 'IN';
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const cursor = safeNumber(state?.autoPilot?.huntCursor, 0, { min: 0 });
  const queries = buildSmartSearchQueries({ market, niche, customQuery, cursor });

  const directive = broadcastCollectiveDirective(state, {
    focusMarket: market,
    customMarketNeed: '',
    customFormat: ''
  });

  return { ok: true, market, source: 'smart_market_intel', queries, directive };
}

/**
 * Provider 1: Serper.dev Google Search API (2,500 FREE real Google searches).
 */
async function searchViaSerper({ query, gl = 'in', num = 15, apiKey, fetchFn }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetchFn('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl, num }),
      signal: controller.signal
    });
    if (!res.ok) {
      const errTxt = typeof res.text === 'function' ? (await res.text().catch(() => '')).slice(0, 120) : '';
      return { ok: false, error: `Serper HTTP ${res.status}${errTxt ? `: ${errTxt}` : ''}`, candidates: [] };
    }
    const data = await res.json();
    const organic = Array.isArray(data?.organic) ? data.organic : [];
    const candidates = organic
      .filter((item) => item?.link && isUsableBusinessUrl(item.link, item.title || '', item.snippet || ''))
      .map((item) => {
        const snippetContacts = parseContactsFromSnippet(`${item.title || ''} ${item.snippet || ''}`, item.link);
        const isIg = isInstagramProfileUrl(item.link);
        const cleanedTitle = sanitizeBrandName(String(item.title || '').replace(/\(@[^)]+\).*/i, ''));
        return {
          name: cleanedTitle || (snippetContacts.instagram ? snippetContacts.instagram.replace(/^@/, '') : 'Brand'),
          website: isIg ? '' : item.link,
          directEmail: snippetContacts.emails[0] || '',
          directInstagram: snippetContacts.instagram || '',
          directWhatsapp: snippetContacts.whatsapp || '',
          snippet: smartTruncate(scrubContactAndJunkText(item.snippet || ''), 220),
          source: 'live_hunter_serper'
        };
      });
    return { ok: true, rawCount: organic.length, candidates };
  } catch (err) {
    return { ok: false, error: err?.message || 'Serper request failed', candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider 2: Tavily Search API (1,000 FREE searches/month).
 */
async function searchViaTavily({ query, apiKey, fetchFn }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetchFn('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query, max_results: 12, search_depth: 'basic' }),
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: `Tavily HTTP ${res.status}`, candidates: [] };
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const candidates = results
      .filter((item) => item?.url && isUsableBusinessUrl(item.url, item.title || '', item.content || ''))
      .map((item) => {
        const snippetContacts = parseContactsFromSnippet(`${item.title || ''} ${item.content || ''}`, item.url);
        const isIg = isInstagramProfileUrl(item.url);
        return {
          name: sanitizeBrandName(item.title || '') || 'Brand',
          website: isIg ? '' : item.url,
          directEmail: snippetContacts.emails[0] || '',
          directInstagram: snippetContacts.instagram || '',
          directWhatsapp: snippetContacts.whatsapp || '',
          snippet: smartTruncate(scrubContactAndJunkText(item.content || ''), 220),
          source: 'live_hunter_tavily'
        };
      });
    return { ok: true, rawCount: results.length, candidates };
  } catch (err) {
    return { ok: false, error: err?.message || 'Tavily request failed', candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider 3 (ZERO-KEY FREE): OpenStreetMap Overpass API.
 */
async function searchViaOpenStreetMap({ market = 'IN', limit = 12, cursor = 0, fetchFn }) {
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const bbox = preset.osmBboxes[Math.abs(cursor) % preset.osmBboxes.length];
  const overpassQuery = [
    '[out:json][timeout:12];',
    '(',
    `  node["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion|shoes|craft|interior_decoration"]["name"]["website"](${bbox});`,
    `  node["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion|shoes|craft"]["name"]["email"](${bbox});`,
    `  node["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion"]["name"]["contact:instagram"](${bbox});`,
    `  node["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion"]["name"]["contact:email"](${bbox});`,
    `  node["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion"]["name"]["phone"](${bbox});`,
    `  way["shop"~"clothes|cosmetics|jewelry|boutique|beauty|perfumery|gift|fashion"]["name"]["website"](${bbox});`,
    ');',
    `out center ${Math.max(limit * 2, 20)};`
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetchFn('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'ContentStudioLeadResearch/2.2'
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: `OpenStreetMap Overpass HTTP ${res.status}`, candidates: [] };
    const data = await res.json();
    const candidates = [];
    for (const el of data?.elements || []) {
      const tags = el?.tags || {};
      const name = String(tags.name || '').trim();
      if (!name) continue;
      let website = String(tags.website || tags['contact:website'] || '').trim();
      if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
      const rawEmail = String(tags.email || tags['contact:email'] || '').trim().toLowerCase();
      const rawIg = String(tags['contact:instagram'] || tags.instagram || '').trim();
      const rawPhone = String(tags['contact:whatsapp'] || tags.whatsapp || tags['contact:phone'] || tags.phone || '').trim();
      if (!website && !rawEmail && !rawIg && !rawPhone) continue;

      let igHandle = '';
      if (rawIg) {
        const m = rawIg.match(/instagram\.com\/([a-zA-Z0-9._]+)/i);
        igHandle = m ? `@${m[1]}` : (rawIg.startsWith('@') ? rawIg : `@${rawIg.replace(/^@+/, '')}`);
      }

      candidates.push({
        name,
        niche: tags.shop ? `${tags.shop.replace(/_/g, ' ')} boutique` : 'Local D2C Brand',
        website: website && isUsableBusinessUrl(website) && !isInstagramProfileUrl(website) ? website : '',
        directEmail: isValidEmail(rawEmail) && !isAutomatedSender(rawEmail) ? rawEmail : '',
        directInstagram: igHandle,
        directWhatsapp: rawPhone,
        snippet: String(tags.description || `${name} (${tags.shop || 'store'}) in ${tags['addr:city'] || preset.countryName}`),
        source: 'live_hunter_osm'
      });
    }
    return { ok: true, candidates };
  } catch (err) {
    return { ok: false, error: err?.message || 'OpenStreetMap query failed', candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider 4 (ZERO-KEY FALLBACK): DuckDuckGo HTML organic search.
 */
async function searchViaDuckDuckGo({ query, fetchFn }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetchFn(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) ContentStudioResearch/2.2' },
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: `DuckDuckGo HTTP ${res.status}`, candidates: [] };
    const html = await res.text();
    const candidates = [];
    const linkMatches = html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi);
    for (const m of linkMatches) {
      let href = decodeHtmlEntities(m[1]);
      const uddg = href.match(/[?&]uddg=([^&]+)/);
      if (uddg?.[1]) {
        try { href = decodeURIComponent(uddg[1]); } catch { /* keep */ }
      }
      if (!isUsableBusinessUrl(href)) continue;
      const isIg = isInstagramProfileUrl(href);
      const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).split(/[|–—-]/)[0].trim();
      candidates.push({
        name: title || new URL(href).hostname,
        website: isIg ? '' : href,
        directInstagram: isIg ? extractIgHandleFromUrl(href) : '',
        snippet: '',
        source: 'live_hunter_ddg'
      });
      if (candidates.length >= 10) break;
    }
    return { ok: true, candidates };
  } catch (err) {
    return { ok: false, error: err?.message || 'DuckDuckGo search failed', candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * REAL End-to-End V2.2 Live Lead Hunter, Pre-Pitch Pain-Point Diagnoser & Dual Channel Router:
 * 1. Generates smart unquoted search queries (rotating per hunt so repeat clicks always find NEW brands!).
 * 2. Searches Serper Google -> Tavily -> OpenStreetMap -> DuckDuckGo (trying 2 queries if needed).
 * 3. Follows safe SSRF-checked redirects on brand websites + extracts snippet contacts & website emails/IG/WA.
 * 4. Runs Pre-Pitch Revenue-Leak Diagnosis (`pain_point_brief`) on every discovered business.
 * 5. Dual-routes: Public Emails -> Auto Cold Email Queue; IG/WA/LinkedIn/FB -> Manual DM Queue (0 duplicates!).
 */
export async function runLiveLeadHunt({
  state,
  huntId = 'ALL',
  country = '',
  niche = '',
  customQuery = '',
  maxLeads = 6,
  env = {},
  fetchFn = globalThis.fetch,
  lookupFn
}) {
  const cap = safeNumber(maxLeads, 6, { min: 1, max: 15 });
  const requestedCountry = ['IN', 'US', 'UK', 'UAE'].includes(String(country || '').toUpperCase())
    ? String(country).toUpperCase()
    : '';
  const chosenHunt = huntId && huntId !== 'ALL'
    ? (state.parallelHunts || []).find((h) => h.id === huntId)
    : (requestedCountry && (state.parallelHunts || []).find((h) => h.country === requestedCountry))
      || (state.parallelHunts || []).find((h) => h.status === 'RUNNING')
      || state.parallelHunts?.[0];

  const market = ['IN', 'US', 'UK', 'UAE'].includes(String(requestedCountry || chosenHunt?.country || 'IN').toUpperCase())
    ? String(requestedCountry || chosenHunt?.country || 'IN').toUpperCase()
    : 'IN';
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const targetNiche = String(niche || chosenHunt?.niche || 'D2C Brand').trim();
  const matchedPlanId = chosenHunt?.currency === preset.currency ? chosenHunt.targetPlanId : null;
  const plan = findPlanOrFocus(state.plans, matchedPlanId, preset.currency);
  const britishEnglish = market === 'UK' || Boolean(chosenHunt?.country === 'UK' && chosenHunt?.britishEnglish);

  if (state.autoPilot) {
    state.autoPilot.huntCursor = safeNumber(state.autoPilot.huntCursor, 0, { min: 0 }) + 1;
  }
  const cursor = safeNumber(state?.autoPilot?.huntCursor, 1, { min: 0 });

  // Step 1: Market research & smart unquoted search queries
  const research = await runLiveMarketResearch({ state, country: market, niche: targetNiche, customQuery, env, fetchFn });
  const queries = research.queries;
  const primaryQuery = queries[0];

  // Step 2: Gather real business candidates across queries & live providers
  let rawCandidates = [];
  const providersTried = [];
  const providerErrors = [];

  if (env?.SERPER_API_KEY) {
    providersTried.push('serper_google');
    for (let qi = 0; qi < Math.min(2, queries.length); qi += 1) {
      const r = await searchViaSerper({ query: queries[qi], gl: preset.gl, num: 15, apiKey: env.SERPER_API_KEY, fetchFn });
      if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
      else if (r.error) providerErrors.push(r.error);
      if (rawCandidates.length >= cap * 2) break;
    }
  }

  if (rawCandidates.length < cap && env?.TAVILY_API_KEY) {
    providersTried.push('tavily_search');
    const r = await searchViaTavily({ query: primaryQuery, apiKey: env.TAVILY_API_KEY, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  if (rawCandidates.length < cap) {
    providersTried.push('openstreetmap_overpass');
    const r = await searchViaOpenStreetMap({ market, limit: cap + 4, cursor, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  if (rawCandidates.length < cap) {
    providersTried.push('duckduckgo_html');
    const r = await searchViaDuckDuckGo({ query: primaryQuery, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  // Deduplicate candidate domains/handles
  const uniqueCandidates = [];
  const seenKeys = new Set();
  for (const c of rawCandidates) {
    let key = '';
    if (c.website) {
      try { key = new URL(c.website).hostname.toLowerCase().replace(/^www\./, ''); } catch { key = c.website; }
    } else {
      key = normalizeHandle(c.directInstagram || c.directEmail || c.directWhatsapp || c.name);
    }
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniqueCandidates.push(c);
    if (uniqueCandidates.length >= Math.max(cap * 2, 14)) break;
  }

  if (!Array.isArray(state.emailOutboxQueue)) state.emailOutboxQueue = [];
  if (!Array.isArray(state.leads)) state.leads = [];

  const existingEmails = new Set([
    ...state.emailOutboxQueue.map((x) => String(x.email || '').toLowerCase().trim()),
    ...state.leads.map((l) => String(l.email || '').toLowerCase().trim()).filter(Boolean)
  ]);
  const existingHandles = new Set(state.leads.map((l) => normalizeHandle(l.handle)));

  const addedEmailOutbox = [];
  const addedManualLeads = [];
  const discoveredBusinesses = [];
  let skippedDuplicates = 0;
  let skippedNoContact = 0;
  const nowIso = new Date().toISOString();

  // Step 3: Enrich storefronts (Homepage + /products.json + JSON-LD + contacts), build sanitized BrandProfile, diagnose revenue leaks, and dual-route!
  for (const cand of uniqueCandidates) {
    if (discoveredBusinesses.length >= cap) break;

    if (isJunkOrDirectoryUrl(cand.website || '', cand.name || '', cand.snippet || '').junk) {
      continue;
    }

    let siteContacts = {
      title: '',
      description: '',
      emails: [],
      instagram: '',
      whatsapp: '',
      linkedin: '',
      facebook: '',
      storefront: null
    };

    if (cand.website) {
      try {
        siteContacts = await extractBusinessContactsFromUrl(cand.website, {
          fetchFn,
          lookupFn,
          currencyHint: preset.currency
        });
      } catch {
        // Keep snippet/direct contacts cleanly if website fails or blocks bots
      }
    }

    // Re-verify post-fetch title/page is not a customer-service directory or helpdesk portal
    if (isJunkOrDirectoryUrl(siteContacts.url || cand.website || '', siteContacts.title || '', siteContacts.description || '').junk) {
      continue;
    }

    const emails = [...new Set([
      ...(cand.directEmail ? [cand.directEmail] : []),
      ...(siteContacts.emails || [])
    ])].filter((e) => isValidEmail(e) && !isAutomatedSender(e));

    const instagram = cand.directInstagram || siteContacts.instagram || '';
    const whatsapp = cand.directWhatsapp || siteContacts.whatsapp || '';
    const linkedin = siteContacts.linkedin || '';
    const facebook = siteContacts.facebook || '';

    if (emails.length === 0 && !instagram && !whatsapp && !linkedin && !facebook) {
      skippedNoContact += 1;
      continue;
    }

    const primaryEmail = emails[0] || '';
    let dmChannel = '';
    let dmHandle = '';
    if (instagram) {
      dmChannel = 'Instagram Cold DM';
      dmHandle = instagram;
    } else if (whatsapp) {
      dmChannel = 'Non-Opt-In WhatsApp';
      dmHandle = whatsapp;
    } else if (linkedin) {
      dmChannel = 'LinkedIn Cold DM';
      dmHandle = linkedin;
    } else if (facebook) {
      dmChannel = 'Facebook Page DM';
      dmHandle = facebook;
    }

    const isEmailNew = Boolean(primaryEmail && !existingEmails.has(primaryEmail));
    const isDmNew = Boolean(dmHandle && !existingHandles.has(normalizeHandle(dmHandle)));

    if (!isEmailNew && !isDmNew) {
      skippedDuplicates += 1;
      continue;
    }

    // Build strict sanitized BrandProfile (clean 1-4 word name, specific sub-niche, real buyer persona, actual products & revenue leaks)
    const brandProfile = await buildSanitizedBrandProfile({
      rawBrandName: cand.name || siteContacts.storefront?.ogSiteName || siteContacts.title || (instagram ? instagram.replace(/^@/, '') : ''),
      website: siteContacts.url || cand.website || '',
      scrapedStorefront: siteContacts.storefront || null,
      rawSnippet: cand.snippet || siteContacts.description || '',
      fallbackNiche: cand.niche || targetNiche,
      market,
      currency: preset.currency,
      env,
      fetchFn,
      lookupFn
    });

    const brandName = brandProfile.brand_name;
    const bizNiche = britishEnglish ? enforceBritishEnglish(brandProfile.niche) : brandProfile.niche;
    const bizNotes = smartTruncate(
      scrubContactAndJunkText(siteContacts.storefront?.ogDescription || siteContacts.description || cand.snippet || ''),
      220
    );

    // Mandatory Pre-Pitch Revenue-Leak Diagnosis (`pain_point_brief`) grounded in real scraped products
    const painPointBrief = await diagnoseLeadPainPoints({
      name: brandName,
      niche: bizNiche,
      website: siteContacts.url || cand.website || '',
      description: siteContacts.description || '',
      snippet: cand.snippet || '',
      market,
      hasInstagram: Boolean(instagram),
      hasWhatsapp: Boolean(whatsapp),
      brandProfile,
      env,
      fetchFn
    });

    const recordSummary = {
      name: brandName,
      niche: bizNiche,
      website: siteContacts.url || cand.website || '',
      email: primaryEmail,
      instagram,
      whatsapp,
      linkedin,
      facebook,
      brandProfile,
      painPointBrief,
      source: cand.source,
      routedTo: []
    };

    // ROUTE A: Valid Public Business Email -> Automated Cold Email Queue
    if (isEmailNew) {
      existingEmails.add(primaryEmail);
      const outboxEntry = {
        id: `outbox-hunt-${Date.now()}-${addedEmailOutbox.length + 1}`,
        name: brandName,
        email: primaryEmail,
        niche: bizNiche,
        market,
        website: siteContacts.url || cand.website || '',
        notes: bizNotes,
        brandProfile,
        brand_profile: brandProfile,
        painPointBrief,
        pain_point_brief: painPointBrief,
        source: cand.source,
        status: 'Pending',
        followUpStage: 0,
        lastFollowUpAt: null,
        replied: false,
        optedOut: false,
        closedWon: false,
        sentAt: null,
        sentFrom: '',
        transport: '',
        messageId: '',
        lastError: '',
        isDemo: false,
        createdAt: nowIso
      };
      state.emailOutboxQueue.unshift(outboxEntry);
      addedEmailOutbox.push(outboxEntry);
      recordSummary.routedTo.push('auto_cold_email');
    }

    // ROUTE B: Cold Social/WA Handle -> Manual Outreach Queue with BrandProfile, Pain-Point Diagnosis & 1-Click Copy!
    if (isDmNew) {
      existingHandles.add(normalizeHandle(dmHandle));
      const lead = {
        id: `lead-live-${Date.now()}-${addedManualLeads.length + 1}`,
        name: brandName,
        niche: bizNiche,
        channel: dmChannel,
        handle: dmHandle.slice(0, 120),
        email: primaryEmail,
        website: siteContacts.url || cand.website || '',
        businessSummary: bizNotes,
        brandProfile,
        brand_profile: brandProfile,
        painPointBrief,
        pain_point_brief: painPointBrief,
        source: cand.source,
        market,
        currency: preset.currency,
        language: preset.language,
        britishEnglish,
        planId: plan.id,
        status: 'Pending',
        stage: 1,
        isHotLead: false,
        hotLeadReason: '',
        customAddons: [],
        lastClientReply: '',
        lastAiReply: '',
        pitchPreview: '',
        directiveId: state.strategyDirective?.id || 'DIR-001',
        isDemo: false,
        isSample: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      lead.pitchPreview = buildOutreachPitch({
        lead,
        plan,
        directive: state.strategyDirective,
        variantIndex: addedManualLeads.length
      });
      state.leads.unshift(lead);
      addedManualLeads.push(lead);
      recordSummary.routedTo.push('manual_dm_queue');
    }

    discoveredBusinesses.push(recordSummary);
  }

  const totalDiscovered = discoveredBusinesses.length;
  if (chosenHunt && totalDiscovered > 0) {
    chosenHunt.leadsFound = safeNumber(chosenHunt.leadsFound, 0) + totalDiscovered;
  }

  const hunterAgent = (state.executionAgents || []).find((a) => a.id === 'exec-hunter');
  if (hunterAgent) {
    hunterAgent.runsToday = safeNumber(hunterAgent.runsToday, 0) + Math.max(1, totalDiscovered);
    hunterAgent.syncedDirectiveId = state.strategyDirective?.id || hunterAgent.syncedDirectiveId;
    hunterAgent.lastRunAt = nowIso;
    hunterAgent.outputSummary = totalDiscovered > 0
      ? `[${state.strategyDirective?.id}] Live Hunter diagnosed ${totalDiscovered} real ${market} business(es): ${addedEmailOutbox.length} Auto Cold Email + ${addedManualLeads.length} Manual DM Queue.`
      : `[${state.strategyDirective?.id}] Scanned ${uniqueCandidates.length} ${market} site(s) (${skippedDuplicates} duplicates, ${skippedNoContact} without public contact).`;
  }

  if (state.autoPilot) {
    state.autoPilot.lastHuntAt = nowIso;
    state.autoPilot.totalAutoHunted = safeNumber(state.autoPilot.totalAutoHunted, 0) + totalDiscovered;
  }

  // Honest, accurate diagnostic hint (NEVER asks to add Serper if SERPER_API_KEY is already configured!)
  let hint = '';
  if (totalDiscovered > 0) {
    hint = `Found & diagnosed ${totalDiscovered} real business(es): ${addedEmailOutbox.length} queued for Auto Cold Email + ${addedManualLeads.length} added to Manual DM Queue!`;
  } else if (env?.SERPER_API_KEY || env?.TAVILY_API_KEY) {
    const errPart = providerErrors.length > 0 ? ` Provider error: ${providerErrors.join('; ')}.` : '';
    hint = `Serper/Tavily is LIVE ✓ — scanned ${uniqueCandidates.length} candidate(s) for "${primaryQuery}" (${skippedDuplicates} already in queue, ${skippedNoContact} had no public email/IG/WA).${errPart} Try clicking Hunt again (auto-rotates niche) or enter a simpler niche like "jaipur jewellery" or "skincare Mumbai".`;
  } else {
    hint = `No new public business contacts returned from free directories on "${primaryQuery}". Add your FREE SERPER_API_KEY (2,500 Google searches free at serper.dev) in Render Environment for high-volume discovery.`;
  }

  return {
    ok: totalDiscovered > 0,
    market,
    query: primaryQuery,
    queriesTried: queries.slice(0, 2),
    researchSource: research.source,
    providersTried,
    providerErrors,
    scannedCandidates: uniqueCandidates.length,
    skippedDuplicates,
    skippedNoContact,
    totalDiscovered,
    addedEmailCount: addedEmailOutbox.length,
    addedManualCount: addedManualLeads.length,
    discoveredBusinesses,
    addedEmailOutbox,
    addedManualLeads,
    hint
  };
}
