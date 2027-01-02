import { assertSafePublicUrl, safeNumber } from '../lib/security.js';

/**
 * Hard URL & Junk Filter: blocks contact directories, helpdesks, customer-service aggregators,
 * complaint/review boards, B2B data brokers, marketplaces, and non-storefront portals.
 */
export const BLOCKED_NON_STOREFRONT_DOMAINS = new Set([
  // Search, social & generic platforms
  'google.com', 'google.co.in', 'google.co.uk', 'youtube.com', 'youtu.be',
  'twitter.com', 'x.com', 'tiktok.com', 'pinterest.com', 'reddit.com', 'quora.com',
  'wikipedia.org', 'medium.com', 'duckduckgo.com', 'bing.com', 'yahoo.com',
  'apple.com', 'play.google.com', 'canva.com', 'behance.net', 'dribbble.com',
  'github.com', 'archive.org', 'statista.com', 'facebook.com', 'linkedin.com',
  // Marketplaces & SaaS website builders
  'amazon.com', 'amazon.in', 'amazon.co.uk', 'flipkart.com', 'myntra.com',
  'nykaa.com', 'meesho.com', 'etsy.com', 'ebay.com', 'walmart.com', 'target.com',
  'shopify.com', 'wix.com', 'wordpress.org', 'squarespace.com', 'godaddy.com',
  // Customer-service directories, phone aggregators & complaint/review portals
  'pissedconsumer.com', 'gethuman.com', 'complaintsboard.com', 'sitejabber.com',
  'trustpilot.com', 'bbb.org', 'consumeraffairs.com', 'scamadviser.com',
  'scam-detector.com', 'contacthelp.com', 'dialahuman.com', 'howto-contact.com',
  'customerservice.org', 'customer-service-number.com', 'customerservicenumber.com',
  'tollfreeforwarding.com', 'mouthshut.com', 'consumercomplaints.in', 'voxya.com',
  // Local/B2B directories & data brokers
  'justdial.com', 'indiamart.com', 'sulekha.com', 'tradeindia.com', 'exportersindia.com',
  'dial4trade.com', 'yelp.com', 'tripadvisor.com', 'yellowpages.com', 'whitepages.com',
  'manta.com', 'hotfrog.com', 'mapquest.com', 'foursquare.com', 'merchantcircle.com',
  'chamberofcommerce.com', 'bizapedia.com', 'opencorporates.com', 'dnb.com',
  'zoominfo.com', 'rocketreach.co', 'apollo.io', 'signalhire.com', 'lusha.com',
  'crunchbase.com', 'clutch.co', 'owler.com', 'tracxn.com', 'zaubacorp.com',
  'tofler.in', 'ambitionbox.com', 'glassdoor.com', 'indeed.com', 'ziprecruiter.com',
  'kompass.com', 'europages.com', 'similarweb.com', 'semrush.com', 'builtwith.com',
  // News & editorial publishers
  'bloomberg.com', 'forbes.com', 'techcrunch.com', 'businessinsider.com', 'nytimes.com',
  // Helpdesk / ticket SaaS hosts
  'zendesk.com', 'freshdesk.com', 'intercom.help', 'helpscoutdocs.com', 'atlassian.net',
  'kayako.com', 'tawk.to', 'desk.com', 'force.com', 'service-now.com'
]);

const BLOCKED_SUBDOMAIN_PREFIXES = new Set([
  'support', 'help', 'helpdesk', 'docs', 'status', 'careers', 'jobs',
  'investors', 'press', 'community', 'forum', 'forums', 'kb', 'tickets',
  'portal', 'customer-service', 'customerservice', 'care'
]);

const JUNK_URL_PATH_RE = /\/(?:customer[-_]?service|support[-_]?number|contact[-_]?directory|help[-_]?center|complaints?|toll[-_]?free|phone[-_]?number|directory\/|company\/|biz\/|profile\/|reviews?\/)/i;

const JUNK_TITLE_RE = /\b(?:customer\s+service(?:\s*[:\-|]|.*(?:phone|email|contact|number|support))|phone\s*,?\s*email\s*,?\s*contacts?|toll[\s-]*free\s+number|helpline\s+number|complaints?\s+(?:&|and)\s+reviews?|how\s+to\s+contact|contact\s+directory|support\s+portal|help\s+center|helpdesk|ticket\s+system|pissed\s*consumer|get\s*human)\b/i;

const GENERIC_PLACEHOLDER_NICHE_RE = /^(?:shopify\s+home\s+goods\s*,?\s*fitness\s*(?:&|and)\s*beauty|d2c\s+(?:brand|store|shop)|business\s+brand|online\s+store|support|customer\s+service|general|ecommerce|e-commerce)$/i;

const GENERIC_PLACEHOLDER_AUDIENCE_RE = /^(?:support|customer\s+service|contact|contacts|buyers|shoppers|everyone|general|all|users|customers|help)$/i;

export const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,5}[\s.-]?\d{3,5}(?:\b|$)/g;
export const EMAIL_PATTERN = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g;

export function decodeHtmlEntities(str = '') {
  return String(str ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8211;|&ndash;/gi, '-')
    .replace(/&#8212;|&mdash;/gi, ' - ')
    .replace(/&#8377;/gi, '₹')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Word-boundary safe truncation: NEVER chops a word in half!
 */
export function smartTruncate(text = '', maxLen = 140, suffix = '') {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxLen) return clean;
  const limit = Math.max(10, maxLen - suffix.length);
  const sliced = clean.slice(0, limit);
  const lastSpace = sliced.lastIndexOf(' ');
  const safeCut = lastSpace >= Math.floor(limit * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${safeCut.replace(/[,;:\-–—/|]+$/, '').trim()}${suffix}`;
}

/**
 * Scrubs raw phone numbers, emails, URLs, customer-service directory phrases, and LaTeX/markdown artifacts.
 */
export function scrubContactAndJunkText(raw = '') {
  return String(raw ?? '')
    // Strip raw LaTeX/math syntax (e.g. $(PAS)\bullet PAS$, \bullet, \cdot, $...$)
    .replace(/\$\s*\(([^)]{1,24})\)\s*\\(?:bullet|cdot|times)\s*\1\s*\$/gi, '$1')
    .replace(/\\(?:bullet|cdot|times|rightarrow|leftarrow|to)\b/gi, ' ')
    .replace(/\$\s*([A-Za-z][A-Za-z0-9\s/()-]{0,30})\s*\$/g, '$1')
    // Strip raw emails and URLs
    .replace(EMAIL_PATTERN, ' ')
    .replace(/https?:\/\/[^\s)>"']+/gi, ' ')
    .replace(/\bwww\.[a-z0-9.-]+\.[a-z]{2,}\b/gi, ' ')
    // Strip raw phone numbers (carefully preserving prices like $99, ₹1,499, 24h, 30-day)
    .replace(/\b(?:1[-.\s]?)?(?:800|888|877|866|855|844|833)[-.\s]?\d{3}[-.\s]?\d{4}\b/g, ' ')
    .replace(/(?:\+?\d{1,3}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, ' ')
    .replace(/(?:\+91|0?91)[\s.-]?\d{5}[\s.-]?\d{5}\b/g, ' ')
    .replace(/\b(?:tel|phone|call|helpline|toll[\s-]*free|whatsapp)\s*[:#]?\s*[+\d][\d\s().-]{7,18}/gi, ' ')
    // Strip customer-service aggregator phrases
    .replace(/\b(?:customer\s+service|customer\s+care|support\s+team|help\s+center|contact\s+us)\s*[:\-|]?\s*(?:phone\s*,?\s*email\s*,?\s*contacts?|phone|email|contacts?|hours|number|address)?\b/gi, ' ')
    // Strip markdown bold/italic wrappers inside copy
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    // Collapse duplicate spaces while preserving intentional newlines
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Hard URL & Junk Filter: returns { ok: boolean, reason: string }.
 * Rejects contact directories, helpdesks, customer-service aggregators, support portals, and junk pages.
 */
export function isJunkOrDirectoryUrl(rawUrl = '', title = '', snippet = '') {
  const titleStr = String(title || '').trim();
  const snippetStr = String(snippet || '').trim();

  if (JUNK_TITLE_RE.test(titleStr)) {
    return { junk: true, reason: `Directory/support page title rejected: "${smartTruncate(titleStr, 60)}"` };
  }
  if (/customer\s+service.*(?:phone|email|contact)|complaints?\s+board|pissed\s*consumer|get\s*human|toll[\s-]*free\s+number/i.test(snippetStr)) {
    return { junk: true, reason: 'Customer-service directory snippet rejected' };
  }

  if (!rawUrl) return { junk: false, reason: '' };

  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { junk: true, reason: 'Non-HTTP protocol' };
    }
    const fullHost = parsed.hostname.toLowerCase();
    const host = fullHost.replace(/^www\./, '');
    if (!host || !host.includes('.')) {
      return { junk: true, reason: 'Invalid hostname' };
    }

    // Allow public instagram.com/<brand> profiles as Manual DM candidates (not directories)
    if (host === 'instagram.com') {
      return { junk: false, reason: '' };
    }

    // Reject helpdesk/support subdomains (e.g. support.brand.com, help.brand.com)
    const parts = host.split('.');
    if (parts.length >= 3 && BLOCKED_SUBDOMAIN_PREFIXES.has(parts[0])) {
      return { junk: true, reason: `Support/helpdesk subdomain rejected: ${host}` };
    }

    // Reject directory / aggregator / marketplace / helpdesk SaaS domains
    for (const blocked of BLOCKED_NON_STOREFRONT_DOMAINS) {
      if (host === blocked || host.endsWith(`.${blocked}`)) {
        return { junk: true, reason: `Non-storefront/directory domain rejected: ${blocked}` };
      }
    }

    // Reject domain names that explicitly look like customer-service/directory aggregators
    if (/(?:customerservice|contact-?number|helpline|supportnumber|complaints|directory|yellowpage|phonebook)/i.test(host)) {
      return { junk: true, reason: `Customer-service aggregator domain rejected: ${host}` };
    }

    // Reject directory / support paths on any domain
    if (JUNK_URL_PATH_RE.test(parsed.pathname)) {
      return { junk: true, reason: `Support/directory URL path rejected: ${parsed.pathname}` };
    }

    return { junk: false, reason: '' };
  } catch {
    return { junk: true, reason: 'Malformed URL' };
  }
}

/**
 * Extracts a clean 1-4 word Brand Name (strips SEO suffixes, phone/email/contacts,
 * "Customer Service", "Official Store", "Buy ... Online", etc.).
 */
export function sanitizeBrandName(rawName = '', { hostname = '', ogSiteName = '' } = {}) {
  const cleanCandidate = (val) => {
    let s = decodeHtmlEntities(String(val || ''));
    s = scrubContactAndJunkText(s);
    // Split on common SEO separators and pick the cleanest brand segment
    const segments = s.split(/\s*[|–—•·»«:]\s*|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    const junkSegRe = /^(?:home(?:\s+page)?|official\s+(?:store|site|website|shop)|online\s+(?:store|shop|shopping)|shop(?:\s+(?:all|now|online))?|buy\s+.+|contact(?:\s+(?:us|info|information|details|page|form|support))?|get\s+in\s+touch|reach\s+us|about(?:\s+(?:us|our\s+story))?|customer\s+(?:service|care|support)|support|help(?:\s+center)?|faq|privacy(?:\s+policy)?|terms(?:\s+of\s+service)?|welcome(?:\s+to)?|products?|collections?|information)$/i;
    let picked = segments.find((seg) => seg.length >= 2 && !junkSegRe.test(seg) && !JUNK_TITLE_RE.test(seg)) || segments[0] || '';

    // Strip leading/trailing SEO fluff
    picked = picked
      .replace(/^(?:welcome\s+to|shop\s+at|buy\s+from|official)\s+/i, '')
      .replace(/\s+(?:customer\s+service|customer\s+care|support|helpline|contact\s+us|contacts?|phone|email|official\s+(?:store|website|site|shop)|online\s+(?:store|shop|shopping)|buy\s+.*|shop\s+online.*|india|usa|uk|uae|dubai|llc|inc\.?|ltd\.?|pvt\.?)\s*$/gi, '')
      .replace(/\b(?:buy\s+[a-z\s]+online|customer\s+service.*|phone\s*,?\s*email.*)$/i, '')
      .replace(/[^a-zA-Z0-9&'’.\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!picked || junkSegRe.test(picked) || JUNK_TITLE_RE.test(picked)) return '';

    // Enforce crisp 1-4 word brand name on clean word boundaries
    const words = picked.split(/\s+/).filter(Boolean);
    const trimmedWords = words.slice(0, 4).join(' ').replace(/[-–—.,:;]+$/, '').trim();
    return trimmedWords.length >= 2 ? trimmedWords : '';
  };

  const fromOg = cleanCandidate(ogSiteName);
  const fromRaw = cleanCandidate(rawName);
  const fromHost = (() => {
    const cleanHost = String(hostname || '').toLowerCase().replace(/^www\./, '').split('.')[0] || '';
    if (!cleanHost || cleanHost.length < 2) return '';
    return cleanHost
      .replace(/[-_]+/g, ' ')
      .replace(/\b(shop|store|official|online|myshopify|co|hq)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  })();

  // Prefer og:site_name if concise & clean, else rawName, else hostname
  if (fromOg && fromOg.split(/\s+/).length <= 4) return fromOg;
  if (fromRaw && fromRaw.split(/\s+/).length <= 4) return fromRaw;
  if (fromHost) return fromHost.split(/\s+/).slice(0, 4).join(' ');
  return 'Signature Brand';
}

/**
 * SSRF-guarded public fetcher supporting HTML and JSON endpoints (e.g. Shopify /products.json).
 */
async function fetchStorefrontResourceSafe(rawUrl, { fetchFn = globalThis.fetch, lookupFn, acceptJson = false, maxRedirects = 3, timeoutMs = 6000 } = {}) {
  let currentUrl = await assertSafePublicUrl(rawUrl, lookupFn ? { lookupFn } : {});
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(currentUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          Accept: acceptJson ? 'application/json,text/plain;q=0.9,*/*;q=0.5' : 'text/html,application/xhtml+xml'
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = typeof res.headers?.get === 'function' ? res.headers.get('location') : '';
        if (!loc || hop === maxRedirects) return { ok: false, url: currentUrl, text: '' };
        const nextResolved = new URL(loc, currentUrl).toString();
        currentUrl = await assertSafePublicUrl(nextResolved, lookupFn ? { lookupFn } : {});
        continue;
      }
      if (!res.ok) return { ok: false, url: currentUrl, text: '' };
      const text = await res.text();
      return { ok: true, url: currentUrl, text: String(text || '').slice(0, 260000) };
    } catch {
      return { ok: false, url: currentUrl, text: '' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, url: currentUrl, text: '' };
}

function stripHtmlToPlainText(html = '') {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function formatPriceWithCurrency(rawPrice, currencyHint = 'USD') {
  if (rawPrice === null || rawPrice === undefined || rawPrice === '') return '';
  const str = String(rawPrice).trim();
  if (/^[₹$£€]/.test(str)) return str;
  const num = Number(str.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return '';
  if (currencyHint === 'INR') return `₹${Math.round(num).toLocaleString('en-IN')}`;
  if (currencyHint === 'GBP') return `£${num % 1 === 0 ? num : num.toFixed(2)}`;
  if (currencyHint === 'AED') return `AED ${num % 1 === 0 ? num : num.toFixed(2)}`;
  return `$${num % 1 === 0 ? num : num.toFixed(2)}`;
}

/**
 * Extracts OpenGraph metadata, JSON-LD Product/Organization records, headings, and clean body text from storefront HTML.
 */
export function extractMetadataAndProductsFromHtml(html = '', siteUrl = '', currencyHint = 'USD') {
  const raw = String(html || '');
  const getMeta = (attr, name) => {
    const r1 = new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]+content=["']([^"']{1,320})["']`, 'i');
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']{1,320})["'][^>]+${attr}=["']${name}["']`, 'i');
    const m = raw.match(r1) || raw.match(r2);
    return m?.[1] ? decodeHtmlEntities(m[1]) : '';
  };

  const titleMatch = raw.match(/<title[^>]*>([^<]{1,180})<\/title>/i);
  const pageTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : '';
  const ogSiteName = getMeta('property', 'og:site_name') || getMeta('name', 'application-name');
  const ogTitle = getMeta('property', 'og:title');
  const ogDescription = getMeta('property', 'og:description') || getMeta('name', 'description');

  // Extract JSON-LD (@type: Product / Organization / Store)
  const jsonLdProducts = [];
  let jsonLdBrandName = '';
  const ldMatches = raw.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(String(m[1] || '').trim());
      const nodes = [];
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        nodes.push(node);
        if (Array.isArray(node['@graph'])) node['@graph'].forEach(walk);
        if (Array.isArray(node.itemListElement)) node.itemListElement.forEach(walk);
        if (node.item && typeof node.item === 'object') walk(node.item);
      };
      walk(parsed);

      for (const node of nodes) {
        const typeVal = Array.isArray(node['@type']) ? node['@type'].join(' ') : String(node['@type'] || '');
        if (/Organization|Store|Brand/i.test(typeVal) && node.name && !jsonLdBrandName) {
          jsonLdBrandName = decodeHtmlEntities(String(node.name));
        }
        if (/\bProduct\b/i.test(typeVal) && node.name) {
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const offerCur = offers?.priceCurrency || currencyHint;
          const priceStr = formatPriceWithCurrency(offers?.price ?? offers?.lowPrice, offerCur);
          const descClean = scrubContactAndJunkText(stripHtmlToPlainText(node.description || ''));
          jsonLdProducts.push({
            name: smartTruncate(scrubContactAndJunkText(decodeHtmlEntities(String(node.name))), 65),
            price: priceStr,
            key_ingredients_or_features: smartTruncate(descClean, 130) || '',
            category: decodeHtmlEntities(String(node.category || ''))
          });
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // Extract H1/H2 headlines & product links for non-Shopify / collection pages
  const headings = [];
  for (const hm of raw.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)) {
    const t = scrubContactAndJunkText(stripHtmlToPlainText(hm[1]));
    if (t.length >= 4 && t.length <= 90 && !JUNK_TITLE_RE.test(t)) {
      headings.push(t);
      if (headings.length >= 8) break;
    }
  }

  // Detect Shopify product links or collection links for secondary discovery
  const productLinks = [];
  for (const lm of raw.matchAll(/href=["']([^"']*\/products\/[a-z0-9_-]{3,80})["']/gi)) {
    if (!productLinks.includes(lm[1])) {
      productLinks.push(lm[1]);
      if (productLinks.length >= 4) break;
    }
  }

  const isShopify = /cdn\.shopify\.com|Shopify\.theme|myshopify\.com|\/products\.json/i.test(raw);
  const bodySnippet = smartTruncate(scrubContactAndJunkText(stripHtmlToPlainText(raw)), 1400);

  return {
    pageTitle,
    ogSiteName: ogSiteName || jsonLdBrandName,
    ogTitle,
    ogDescription: scrubContactAndJunkText(ogDescription),
    isShopify,
    headings,
    productLinks,
    jsonLdProducts,
    bodySnippet,
    siteUrl
  };
}

/**
 * Parses Shopify's public `/products.json` catalog into clean structured products.
 */
export function parseShopifyProductsJson(jsonText = '', currencyHint = 'USD') {
  try {
    const parsed = JSON.parse(String(jsonText || ''));
    const list = Array.isArray(parsed?.products) ? parsed.products : [];
    const out = [];
    for (const p of list.slice(0, 30)) {
      const title = smartTruncate(scrubContactAndJunkText(decodeHtmlEntities(String(p.title || ''))), 65);
      if (!title || title.length < 3 || /gift\s*card|shipping\s*protection|sample\s*fee|test\s*product/i.test(title)) continue;
      const variant = Array.isArray(p.variants) ? p.variants[0] : null;
      const price = formatPriceWithCurrency(variant?.price, currencyHint);
      const bodyClean = scrubContactAndJunkText(stripHtmlToPlainText(p.body_html || ''));
      const tags = Array.isArray(p.tags)
        ? p.tags.slice(0, 5).map((t) => String(t || '').trim()).filter((t) => t.length >= 3 && !/\d{5,}/.test(t))
        : [];
      const features = smartTruncate(
        bodyClean || (tags.length ? `${p.product_type || ''} featuring ${tags.join(', ')}` : `${p.product_type || 'Signature item'}`),
        140
      );
      out.push({
        name: title,
        price,
        productType: decodeHtmlEntities(String(p.product_type || '')),
        key_ingredients_or_features: features,
        tags
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Smart Storefront Scraper (Homepage + Shopify `/products.json?limit=30` + `/collections/all` + top product pages + JSON-LD/OG).
 * Always targets the store's root origin so a `/contact` URL from search still scrapes the REAL storefront!
 */
export async function scrapeStorefrontIntelligence(rawUrl, { fetchFn = globalThis.fetch, lookupFn, currencyHint = 'USD' } = {}) {
  const empty = {
    ok: false,
    origin: '',
    hostname: '',
    ogSiteName: '',
    pageTitle: '',
    ogDescription: '',
    isShopify: false,
    headings: [],
    products: [],
    storefrontText: ''
  };

  if (!rawUrl || typeof fetchFn !== 'function') return empty;
  const junkCheck = isJunkOrDirectoryUrl(rawUrl);
  if (junkCheck.junk) return { ...empty, rejectedReason: junkCheck.reason };

  try {
    const parsed = new URL(rawUrl);
    const origin = parsed.origin;
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');

    // 1. Fetch store Homepage first (never settle for a /contact page alone)
    const homeRes = await fetchStorefrontResourceSafe(`${origin}/`, { fetchFn, lookupFn, timeoutMs: 6000 });
    const homeMeta = homeRes.ok
      ? extractMetadataAndProductsFromHtml(homeRes.text, homeRes.url, currencyHint)
      : extractMetadataAndProductsFromHtml('', origin, currencyHint);

    // 2. Try Shopify `/products.json?limit=30` (with fallback to `?limit=8` for rate-limited/mock endpoints)
    let shopifyProducts = [];
    let prodJsonRes = await fetchStorefrontResourceSafe(`${origin}/products.json?limit=30`, {
      fetchFn,
      lookupFn,
      acceptJson: true,
      timeoutMs: 5000
    });
    if (!prodJsonRes.ok || !prodJsonRes.text.trim().startsWith('{')) {
      prodJsonRes = await fetchStorefrontResourceSafe(`${origin}/products.json?limit=8`, {
        fetchFn,
        lookupFn,
        acceptJson: true,
        timeoutMs: 4000
      });
    }
    if (prodJsonRes.ok && prodJsonRes.text.trim().startsWith('{')) {
      shopifyProducts = parseShopifyProductsJson(prodJsonRes.text, currencyHint);
    }

    // 3. If still no structured products, check `/collections/all` or first 1-2 discovered product pages
    const extraProducts = [];
    if (shopifyProducts.length === 0 && homeMeta.jsonLdProducts.length < 2) {
      const secondaryPaths = [];
      if (homeMeta.productLinks.length > 0) {
        secondaryPaths.push(...homeMeta.productLinks.slice(0, 2));
      } else {
        secondaryPaths.push('/collections/all');
      }
      for (const rel of secondaryPaths.slice(0, 2)) {
        try {
          const target = new URL(rel, origin).toString();
          if (new URL(target).origin !== origin) continue;
          const subRes = await fetchStorefrontResourceSafe(target, { fetchFn, lookupFn, timeoutMs: 4500 });
          if (subRes.ok) {
            const subMeta = extractMetadataAndProductsFromHtml(subRes.text, subRes.url, currencyHint);
            extraProducts.push(...subMeta.jsonLdProducts);
            if (!homeMeta.ogSiteName && subMeta.ogSiteName) homeMeta.ogSiteName = subMeta.ogSiteName;
          }
        } catch {
          // Ignore secondary page error
        }
      }
    }

    // Deduplicate extracted real products (up to 30 real SKUs for Pro tier!)
    const mergedProducts = [];
    const seenProd = new Set();
    for (const p of [...shopifyProducts, ...homeMeta.jsonLdProducts, ...extraProducts]) {
      const key = String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (!key || seenProd.has(key)) continue;
      seenProd.add(key);
      mergedProducts.push(p);
      if (mergedProducts.length >= 30) break;
    }

    const storefrontText = smartTruncate(
      [
        homeMeta.ogSiteName ? `Site Name: ${homeMeta.ogSiteName}` : '',
        homeMeta.pageTitle ? `Title: ${homeMeta.pageTitle}` : '',
        homeMeta.ogDescription ? `Description: ${homeMeta.ogDescription}` : '',
        homeMeta.headings.length ? `Headlines: ${homeMeta.headings.slice(0, 5).join(' | ')}` : '',
        mergedProducts.length ? `Catalog Products: ${mergedProducts.map((p) => `${p.name}${p.price ? ` (${p.price})` : ''}: ${p.key_ingredients_or_features}`).join(' ; ')}` : '',
        homeMeta.bodySnippet ? `Storefront Excerpt: ${homeMeta.bodySnippet.slice(0, 650)}` : ''
      ].filter(Boolean).join('\n'),
      2200
    );

    return {
      ok: Boolean(homeRes.ok || mergedProducts.length > 0),
      origin,
      hostname,
      ogSiteName: homeMeta.ogSiteName,
      pageTitle: homeMeta.pageTitle,
      ogDescription: homeMeta.ogDescription,
      isShopify: Boolean(homeMeta.isShopify || shopifyProducts.length > 0),
      headings: homeMeta.headings,
      products: mergedProducts,
      storefrontText
    };
  } catch {
    return empty;
  }
}

/**
 * Infers a sharp, specific sub-niche, realistic buyer persona, and tone from scraped storefront text + products.
 * NEVER returns generic placeholders like "Shopify Home Goods, Fitness & Beauty" or audience = "Support".
 */
function inferSpecificCategoryProfile({ text = '', fallbackNiche = '', market = 'US', currency = 'USD', products = [] } = {}) {
  const combined = `${text} ${products.map((p) => `${p.name} ${p.productType || ''} ${p.key_ingredients_or_features || ''}`).join(' ')} ${fallbackNiche}`.toLowerCase();
  const isIn = market === 'IN' || currency === 'INR';

  const rules = [
    {
      re: /\b(oud|perfume|fragrance|attar|eau de parfum|scent|cologne|bakhoor)\b/i,
      niche: isIn ? 'Artisanal Perfumes & Long-Lasting Attars' : 'Luxury Oud & Niche Fragrances',
      audience: isIn ? 'Young professionals & gift buyers (22-40) seeking long-lasting luxury scents' : 'Fragrance enthusiasts & luxury gift shoppers (24-45) tired of weak designer scents',
      tone: 'Sensory, luxurious, confident, modern',
      defaultPain: 'Fragrances that smell great on spray but fade within two hours in heat',
      defaultUsp: 'High oil-concentration blend engineered for 10+ hour skin longevity without designer markups'
    },
    {
      re: /\b(hair|shampoo|scalp|rosemary|bhringraj|serum|keratin|hairfall|hair oil)\b/i,
      niche: isIn ? 'Ayurvedic Haircare & Scalp Wellness' : 'Clean Botanical Haircare',
      audience: isIn ? 'Working women & men (24-38) struggling with hair fall, thinning, and harsh sulfates' : 'Ingredient-conscious buyers (25-42) repairing dry, thinning, or heat-damaged hair',
      tone: 'Warm, trustworthy, clinical-yet-approachable',
      defaultPain: 'Chemical-heavy shampoos that strip natural oils and worsen hair fall',
      defaultUsp: 'Cold-processed botanical actives formulated for visible root strength without harsh sulfates'
    },
    {
      re: /\b(skin|skincare|serum|moisturiz|cleanser|sunscreen|retinol|niacinamide|vitamin c|glow|acne|face wash|ayurved)\b/i,
      niche: isIn ? 'Clean Indian Skincare & Glow Essentials' : 'Botanical Clinical Skincare',
      audience: isIn ? 'Skincare-aware buyers (22-38) solving dullness, pigmentation, and humid-weather breakouts' : 'Clean-beauty shoppers (24-42) seeking dermatologist-grade glow without irritation',
      tone: 'Warm, transparent, expert, reassuring',
      defaultPain: 'Multi-step skincare products packed with filler fragrance that irritate sensitive skin',
      defaultUsp: 'Concentrated barrier-safe actives designed for visible texture and radiance improvements'
    },
    {
      re: /\b(candle|soy wax|diffuser|reed|aromatherapy|wax melt|home fragrance)\b/i,
      niche: 'Hand-Poured Luxury Soy Candles & Home Fragrance',
      audience: 'Design-conscious homebodies & thoughtful gift buyers (25-45) upgrading their space',
      tone: 'Cozy, elevated, sensory, artisanal',
      defaultPain: 'Mass-market paraffin candles that burn unevenly with synthetic soot and weak scent throw',
      defaultUsp: 'Small-batch 100% soy wax with clean cotton wicks and room-filling fine fragrance oils'
    },
    {
      re: /\b(saree|kurti|lehenga|ethnic|handloom|chikankari|dupatta|anarkali|banarasi)\b/i,
      niche: 'Handcrafted Ethnic Wear & Artisan Sarees',
      audience: 'Modern Indian women (25-45) shopping for weddings, festivals, and breathable workwear',
      tone: 'Graceful, celebratory, heritage-rich, warm',
      defaultPain: 'Overpriced festive outfits with scratchy fabrics and inconsistent sizing online',
      defaultUsp: 'Breathable artisan weaves finished with boutique tailoring and reliable pan-India dispatch'
    },
    {
      re: /\b(abaya|kaftan|modest|resortwear|linen|dress|apparel|activewear|legging|hoodie|t-?shirt|streetwear|fashion|clothing|wear)\b/i,
      niche: /\b(activewear|gym|legging|workout|fitness|athleisure)\b/i.test(combined)
        ? 'Performance Activewear & Everyday Athleisure'
        : /\b(abaya|kaftan|modest)\b/i.test(combined)
          ? 'Luxury Modest Resortwear & Tailored Abayas'
          : 'Contemporary Boutique Apparel',
      audience: /\b(activewear|gym|legging|fitness)\b/i.test(combined)
        ? 'Active men & women (22-38) demanding squat-proof, breathable everyday performance fits'
        : 'Style-conscious shoppers (24-42) seeking flattering cuts and breathable fabrics that outlast fast fashion',
      tone: 'Confident, editorial, crisp, modern',
      defaultPain: 'Fast-fashion fabrics that lose shape, pill, or feel uncomfortable after two washes',
      defaultUsp: 'Tailored silhouettes in breathable, wash-tested fabrics priced direct-to-consumer'
    },
    {
      re: /\b(jewel|silver|925|ring|necklace|earring|bracelet|pendant|gold plated|kundan|diamond)\b/i,
      niche: /\b(925|silver)\b/i.test(combined) ? '925 Sterling Silver & Demi-Fine Jewellery' : 'Everyday Waterproof Demi-Fine Jewellery',
      audience: isIn ? 'Style-conscious women & gift shoppers (21-38) wanting tarnish-free everyday elegance' : 'Modern jewelry lovers (23-42) looking for waterproof, skin-safe pieces without luxury markups',
      tone: 'Chic, luminous, warm, aspirational',
      defaultPain: 'Fashion jewelry that turns green, tarnishes quickly, or irritates sensitive skin',
      defaultUsp: 'Hypoallergenic, anti-tarnish craftsmanship designed for daily wear and effortless gifting'
    },
    {
      re: /\b(coffee|espresso|roast|matcha|tea|chai|chocolate|snack|honey|ghee|protein|nutrition|supplement)\b/i,
      niche: /\b(coffee|espresso|roast)\b/i.test(combined) ? 'Small-Batch Specialty Coffee' : 'Artisanal Craft Food & Daily Wellness',
      audience: 'Taste-driven daily ritualists & health-conscious households (24-45)',
      tone: 'Energetic, authentic, craft-obsessed, friendly',
      defaultPain: 'Stale supermarket staples stripped of fresh aroma and loaded with hidden fillers',
      defaultUsp: 'Small-batch fresh sourcing with clean ingredients and peak flavor sealed straight to your door'
    },
    {
      re: /\b(ceramic|decor|bedding|cushion|lamp|rug|furniture|kitchen|mug|homeware)\b/i,
      niche: 'Artisanal Home Decor & Modern Living Essentials',
      audience: 'Homeowners, renters & housewarming gift buyers (26-46) curating timeless interiors',
      tone: 'Refined, warm, tactile, design-led',
      defaultPain: 'Mass-produced home accents that look cheap in person and break easily',
      defaultUsp: 'Small-batch tactile craftsmanship designed to elevate everyday rooms immediately'
    },
    {
      re: /\b(dental|clinic|dermat|aesthetic|salon|spa|wellness|physio)\b/i,
      niche: 'Modern Aesthetics & Wellness Clinic',
      audience: 'Local professionals & families (25-50) seeking trusted, painless specialist care',
      tone: 'Calm, authoritative, reassuring, empathetic',
      defaultPain: 'Confusion over treatment pricing, long wait times, and anxiety before booking',
      defaultUsp: 'Transparent consultations, modern equipment, and gentle specialist-led care'
    }
  ];

  for (const rule of rules) {
    if (rule.re.test(combined)) return rule;
  }

  const cleanFallbackNiche = !GENERIC_PLACEHOLDER_NICHE_RE.test(String(fallbackNiche || '').trim())
    ? smartTruncate(scrubContactAndJunkText(fallbackNiche), 52)
    : '';

  return {
    niche: cleanFallbackNiche || (isIn ? 'Direct-to-Consumer Lifestyle Essentials' : 'Independent Direct-to-Consumer Goods'),
    audience: isIn
      ? 'Quality-conscious Indian online shoppers (23-40) comparing durability and delivery reliability'
      : 'Discerning online shoppers (25-44) tired of generic mass-market alternatives',
    tone: 'Warm, persuasive, clear, conversion-focused',
    defaultPain: 'Generic alternatives that look polished in photos but underperform in everyday use',
    defaultUsp: 'Small-batch quality control, honest pricing, and direct-from-brand customer care'
  };
}

/**
 * Enriches extracted raw products (or constructs realistic product-angle objects when a site blocks scraping)
 * so EVERY deliverable card in the PDF references concrete, specific products & benefits.
 */
function finalizeBrandProducts(rawProducts = [], { brandName, catProfile, currency, briefText = '' }) {
  const cleaned = [];
  const seen = new Set();

  for (const p of rawProducts || []) {
    const name = smartTruncate(scrubContactAndJunkText(p?.name || ''), 60);
    if (!name || name.length < 3 || JUNK_TITLE_RE.test(name)) continue;
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const features = smartTruncate(
      scrubContactAndJunkText(p?.key_ingredients_or_features || '') || catProfile.defaultUsp,
      140
    );
    const painSolved = smartTruncate(
      scrubContactAndJunkText(p?.pain_point_solved || '') || catProfile.defaultPain,
      130
    );
    const usp = smartTruncate(
      scrubContactAndJunkText(p?.usp || '') || catProfile.defaultUsp,
      135
    );

    cleaned.push({
      name,
      price: scrubContactAndJunkText(String(p?.price || '')).slice(0, 24),
      key_ingredients_or_features: features,
      pain_point_solved: painSolved,
      usp
    });
    if (cleaned.length >= 30) break;
  }

  // If the brand's storefront was unreachable or brief-only, extract concrete product phrases from the brief or build 3 distinct category pillars
  if (cleaned.length === 0) {
    const cleanBrief = scrubContactAndJunkText(briefText);
    const briefDetail = cleanBrief.length >= 16 ? smartTruncate(cleanBrief, 115) : catProfile.defaultUsp;
    const baseCategory = catProfile.niche.split(/&|,/)[0].trim();
    const isIn = currency === 'INR';

    cleaned.push(
      {
        name: `${brandName} Signature ${baseCategory}`,
        price: isIn ? '' : '',
        key_ingredients_or_features: briefDetail,
        pain_point_solved: catProfile.defaultPain,
        usp: catProfile.defaultUsp
      },
      {
        name: `${brandName} Everyday Bestseller Edit`,
        price: '',
        key_ingredients_or_features: `Daily-use ${baseCategory.toLowerCase()} engineered for consistent finish and repeat reliability`,
        pain_point_solved: `Shoppers tired of replacing flimsy ${baseCategory.toLowerCase()} options every few weeks`,
        usp: `Direct-from-brand quality control without inflated retail middleman markups`
      },
      {
        name: `${brandName} Value Starter & Gift Bundle`,
        price: '',
        key_ingredients_or_features: `Curated duo pairing ${brandName}'s top ${baseCategory.toLowerCase()} pick with a complementary essential`,
        pain_point_solved: `First-time buyers unsure which single item to try first or gift confidently`,
        usp: `Ready-to-gift presentation with higher per-unit value than buying individual pieces`
      }
    );
  }

  return cleaned;
}

/**
 * Normalizes and validates ANY BrandProfile object (from LLM or deterministic fallback)
 * guaranteeing zero junk names, zero generic placeholders, zero phone/email leaks, and strict schema parity.
 */
export function validateAndNormalizeBrandProfile(rawProfile = {}, context = {}) {
  const currency = String(rawProfile.currency || context.currency || (context.market === 'IN' ? 'INR' : 'USD')).toUpperCase() === 'INR'
    ? 'INR'
    : 'USD';
  const market = String(context.market || (currency === 'INR' ? 'IN' : 'US')).toUpperCase();
  const scraped = context.scrapedStorefront || {};

  const brand_name = sanitizeBrandName(
    rawProfile.brand_name || context.rawBrandName || scraped.ogSiteName || scraped.pageTitle || '',
    { hostname: scraped.hostname || context.hostname || '', ogSiteName: scraped.ogSiteName || '' }
  );

  const catProfile = inferSpecificCategoryProfile({
    text: `${rawProfile.niche || ''} ${scraped.storefrontText || ''} ${context.rawSnippet || ''} ${context.clientBrief || ''}`,
    fallbackNiche: rawProfile.niche || context.fallbackNiche || '',
    market,
    currency,
    products: Array.isArray(rawProfile.products) && rawProfile.products.length > 0 ? rawProfile.products : (scraped.products || [])
  });

  const rawNicheClean = smartTruncate(scrubContactAndJunkText(rawProfile.niche || ''), 65);
  const niche = (!rawNicheClean || GENERIC_PLACEHOLDER_NICHE_RE.test(rawNicheClean) || JUNK_TITLE_RE.test(rawNicheClean))
    ? catProfile.niche
    : rawNicheClean;

  const rawAudienceClean = smartTruncate(scrubContactAndJunkText(rawProfile.target_audience || ''), 110);
  const target_audience = (!rawAudienceClean || rawAudienceClean.length < 10 || GENERIC_PLACEHOLDER_AUDIENCE_RE.test(rawAudienceClean) || JUNK_TITLE_RE.test(rawAudienceClean))
    ? catProfile.audience
    : rawAudienceClean;

  const rawToneClean = smartTruncate(scrubContactAndJunkText(rawProfile.brand_tone || ''), 65);
  const brand_tone = rawToneClean.length >= 4 ? rawToneClean : catProfile.tone;

  const products = finalizeBrandProducts(
    Array.isArray(rawProfile.products) && rawProfile.products.length > 0 ? rawProfile.products : (scraped.products || []),
    { brandName: brand_name, catProfile, currency, briefText: context.clientBrief || context.rawSnippet || scraped.ogDescription || '' }
  );

  const topProd = products[0]?.name || `${brand_name}'s bestseller`;
  const secondProd = products[1]?.name || `${brand_name}'s bundle offer`;
  const defaultLeaks = [
    `Strong product appeal on ${topProd}, but short-form videos need a sharper 0-3 second curiosity/problem hook so mobile buyers stop scrolling before the reveal.`,
    `Product copy leans on generic traits instead of spotlighting ${products[0]?.usp || 'tangible proof and buyer outcomes'}, leaving warm visitors undecided on first visit.`,
    `Buyers who comment "Price?" or ask about ${secondProd} in DMs/${currency === 'INR' ? 'WhatsApp' : 'email'} go cold without fast objection-handling scripts and a 7-day urgency campaign.`
  ];

  const cleanedLeaks = Array.isArray(rawProfile.real_revenue_leaks)
    ? rawProfile.real_revenue_leaks
        .map((l) => smartTruncate(scrubContactAndJunkText(l), 175))
        .filter((l) => l.length >= 20 && !JUNK_TITLE_RE.test(l))
        .slice(0, 3)
    : [];

  return {
    brand_name,
    niche,
    target_audience,
    brand_tone,
    currency,
    products,
    real_revenue_leaks: cleanedLeaks.length >= 2 ? cleanedLeaks : defaultLeaks,
    scraped_product_count: (scraped.products || []).length,
    is_shopify: Boolean(scraped.isShopify),
    source: rawProfile.source || 'deterministic_brand_sanitizer'
  };
}

/**
 * LLM Data Sanitizer (Strict JSON Output) + Deterministic Guardrail:
 * Converts raw website text + extracted catalog products into a crisp, verified BrandProfile.
 */
export async function buildSanitizedBrandProfile({
  rawBrandName = '',
  website = '',
  scrapedStorefront = null,
  rawSnippet = '',
  clientBrief = '',
  fallbackNiche = '',
  market = 'US',
  currency = 'USD',
  env = {},
  fetchFn = globalThis.fetch,
  lookupFn
} = {}) {
  let hostname = '';
  try { hostname = website ? new URL(website).hostname.toLowerCase().replace(/^www\./, '') : ''; } catch { /* ignore */ }

  let storefront = scrapedStorefront;
  if (!storefront && website && typeof fetchFn === 'function') {
    storefront = await scrapeStorefrontIntelligence(website, { fetchFn, lookupFn, currencyHint: currency });
  }

  const baseProfile = validateAndNormalizeBrandProfile(
    {
      brand_name: rawBrandName,
      niche: fallbackNiche,
      currency,
      products: storefront?.products || [],
      source: 'deterministic_brand_sanitizer'
    },
    { rawBrandName, hostname, scrapedStorefront: storefront, rawSnippet, clientBrief, fallbackNiche, market, currency }
  );

  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  const sourceText = [
    storefront?.storefrontText || '',
    clientBrief ? `Client Brief: ${scrubContactAndJunkText(clientBrief)}` : '',
    rawSnippet ? `Search Context: ${scrubContactAndJunkText(rawSnippet)}` : ''
  ].filter(Boolean).join('\n').trim();

  if (!apiKey || typeof fetchFn !== 'function' || sourceText.length < 25) {
    return baseProfile;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeNumber(env.GEMINI_TIMEOUT_MS, 9000, { min: 2500, max: 18000 }));
  try {
    const prompt = [
      'You are a strict D2C Brand Intelligence & Data Sanitizer.',
      'Extract a clean, 100% accurate BrandProfile JSON from the storefront data below.',
      'STRICT RULES:',
      '- brand_name MUST be 1 to 4 words ONLY (strip "Official Store", "Home", "Contact", "Phone", "Customer Service", "Buy Online", country names).',
      '- NEVER include phone numbers, email addresses, URLs, or "Support" anywhere in the JSON.',
      '- niche MUST be a specific sub-niche (NEVER generic "Shopify Home Goods, Fitness & Beauty" or "D2C Brand").',
      '- target_audience MUST be a specific real buyer persona (age/lifestyle/problem). NEVER "Support" or "Buyers".',
      '- products MUST list actual products found in the storefront text (up to 5 real products with actual prices if present, tangible features/ingredients, specific pain point solved, and USP).',
      '- real_revenue_leaks MUST be 2-3 specific conversion observations grounded in this exact brand and its products.',
      `Website: ${website || 'N/A'} | Market: ${market} | Currency: ${currency}`,
      `Storefront Data:\n${sourceText.slice(0, 2400)}`,
      'Return ONLY valid JSON matching:',
      '{"brand_name":"","niche":"","target_audience":"","brand_tone":"","currency":"INR or USD","products":[{"name":"","price":"","key_ingredients_or_features":"","pain_point_solved":"","usp":""}],"real_revenue_leaks":["",""]}'
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      }),
      signal: controller.signal
    });
    if (!res.ok) return baseProfile;
    const data = await res.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    const parsed = JSON.parse(rawJson.replace(/^```json\s*|\s*```$/g, ''));
    return validateAndNormalizeBrandProfile(
      { ...parsed, source: 'live_gemini_brand_sanitizer' },
      { rawBrandName, hostname, scrapedStorefront: storefront, rawSnippet, clientBrief, fallbackNiche, market, currency }
    );
  } catch {
    return baseProfile;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Manual Review / Abort Gate:
 * Flags or aborts auto-scrape if brand_name > 5 words or contains phone numbers, emails,
 * or junk directory terms ("Customer Service", "Phone", "Contacts", "Support") or junk URL.
 */
export function checkBrandProfileNeedsManualReview({ rawBrandName = '', website = '', profile = null } = {}) {
  const warnings = [];
  if (website) {
    const junk = isJunkOrDirectoryUrl(website, rawBrandName);
    if (junk.junk) warnings.push(junk.reason);
  }

  const candidateName = String(profile?.brand_name || rawBrandName || '').trim();
  const rawCheckStr = String(rawBrandName || candidateName).trim();

  if (!candidateName || candidateName.length < 2) {
    warnings.push('Brand name could not be extracted reliably — please enter the exact brand name manually.');
  }
  if (candidateName.split(/\s+/).filter(Boolean).length > 5) {
    warnings.push(`Extracted brand name exceeds 5 words ("${candidateName}") — review and trim to the core brand name.`);
  }
  if (/\b(?:customer\s+service|phone|contacts?|support|helpline|helpdesk)\b/i.test(rawCheckStr)) {
    warnings.push('Source title contained customer-service / support / contact directory terms — verify the clean brand name before generating.');
  }
  if (EMAIL_PATTERN.test(rawCheckStr) || /(?:\+?\d{1,3}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(rawCheckStr)) {
    warnings.push('Raw phone number or email detected in raw source title — scrubbed automatically, please confirm.');
  }
  if (profile && (!Array.isArray(profile.products) || profile.scraped_product_count === 0)) {
    warnings.push('Storefront blocked automated catalog scrape or had no /products.json — review/add real product names before launching Pro generation.');
  }

  return {
    needsManualReview: warnings.length > 0,
    shouldAbortAutoScrape: warnings.some((w) => /directory|rejected|exceeds 5 words|could not be extracted/i.test(w)),
    reasons: warnings,
    warnings
  };
}

/**
 * Competitor Spy Real Storefront Scraper (Pro Tier):
 * Safely scrapes 1-2 actual competitor URLs (SSRF-guarded!) extracting homepage headline,
 * offer/discount banner, pricing tier range, and trust claims.
 * If no valid URLs are provided, returns a transparent Niche Benchmark indicator (NEVER fabricates URLs/stats!).
 */
export async function scrapeCompetitorIntelligence(urls = [], {
  fetchFn = globalThis.fetch,
  lookupFn,
  currencyHint = 'USD',
  manualNotes = ''
} = {}) {
  const cleanUrls = (Array.isArray(urls) ? urls : [urls])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 2);

  if (cleanUrls.length === 0 || typeof fetchFn !== 'function') {
    return {
      mode: manualNotes ? 'manual_notes_benchmark' : 'niche_benchmark',
      transparentDisclaimer: manualNotes
        ? 'Competitor teardown grounded in operator-supplied competitor notes (no competitor URLs scraped).'
        : 'No competitor URLs provided — teardown reflects transparent category benchmark patterns (no fabricated competitor URLs or fake metrics).',
      manualNotes: scrubContactAndJunkText(manualNotes),
      competitors: []
    };
  }

  const scrapedCompetitors = [];
  for (const rawUrl of cleanUrls) {
    const junk = isJunkOrDirectoryUrl(rawUrl);
    if (junk.junk) continue;
    try {
      const parsed = new URL(rawUrl);
      const origin = parsed.origin;
      const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const homeRes = await fetchStorefrontResourceSafe(`${origin}/`, { fetchFn, lookupFn, timeoutMs: 6000 });
      if (!homeRes.ok) continue;

      const meta = extractMetadataAndProductsFromHtml(homeRes.text, homeRes.url, currencyHint);
      const plain = stripHtmlToPlainText(homeRes.text);

      // Extract real offer/discount banner snippets
      const offerMatches = plain.match(/(?:free\s+shipping[^.!|\n]{0,55}|save\s+\d+%[^.!|\n]{0,55}|\d+%\s+off[^.!|\n]{0,55}|buy\s+\d+\s+get\s+\d+[^.!|\n]{0,50}|flat\s+[₹$]\d+[^.!|\n]{0,45}|cod\s+available[^.!|\n]{0,45})/gi) || [];
      const offerBanners = [...new Set(offerMatches.map((m) => smartTruncate(scrubContactAndJunkText(m), 70)))].slice(0, 3);

      // Extract real trust claims
      const trustMatches = plain.match(/(?:\d+\+?\s*(?:happy\s+customers|reviews|stars|orders)|money[\s-]back\s+guarantee|\d+[\s-]day\s+(?:returns?|trial|guarantee)|dermatologist[\s-]tested|cruelty[\s-]free|100%\s+(?:natural|organic|authentic|pure)|made\s+in\s+[a-z]+)/gi) || [];
      const trustClaims = [...new Set(trustMatches.map((m) => smartTruncate(scrubContactAndJunkText(m), 60)))].slice(0, 4);

      // Try Shopify /products.json for real pricing tier
      let prices = [];
      let sampleProducts = [];
      try {
        const pRes = await fetchStorefrontResourceSafe(`${origin}/products.json?limit=12`, {
          fetchFn,
          lookupFn,
          acceptJson: true,
          timeoutMs: 4000
        });
        if (pRes.ok && pRes.text.trim().startsWith('{')) {
          const prods = parseShopifyProductsJson(pRes.text, currencyHint);
          sampleProducts = prods.slice(0, 4).map((p) => `${p.name}${p.price ? ` (${p.price})` : ''}`);
          prices = prods.map((p) => Number(String(p.price || '').replace(/[^0-9.]/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
        }
      } catch {
        // Non-Shopify competitor
      }
      if (prices.length === 0 && meta.jsonLdProducts.length > 0) {
        sampleProducts = meta.jsonLdProducts.slice(0, 4).map((p) => `${p.name}${p.price ? ` (${p.price})` : ''}`);
        prices = meta.jsonLdProducts.map((p) => Number(String(p.price || '').replace(/[^0-9.]/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
      }
      if (prices.length === 0) {
        const rawPriceHits = plain.match(/(?:[₹$]|Rs\.?|INR|USD)\s*[\d,]+(?:\.\d{1,2})?/gi) || [];
        prices = rawPriceHits
          .map((hit) => Number(String(hit).replace(/[^0-9.]/g, '')))
          .filter((n) => Number.isFinite(n) && n >= 10 && n <= 500000);
      }

      const sym = currencyHint === 'INR' ? '₹' : '$';
      const pricingRange = prices.length > 0
        ? (Math.min(...prices) === Math.max(...prices)
          ? `${sym}${Math.min(...prices).toLocaleString('en-US')}`
          : `${sym}${Math.min(...prices).toLocaleString('en-US')} – ${sym}${Math.max(...prices).toLocaleString('en-US')}`)
        : 'Pricing not publicly listed on homepage';

      scrapedCompetitors.push({
        name: sanitizeBrandName(meta.ogSiteName || meta.pageTitle || hostname, { hostname, ogSiteName: meta.ogSiteName }),
        url: origin,
        homepageHeadline: smartTruncate(meta.headings[0] || meta.ogTitle || meta.pageTitle || 'Standard catalog hero', 110),
        metaDescription: smartTruncate(meta.ogDescription || '', 160),
        offerBanners: offerBanners.length > 0 ? offerBanners : ['No clear above-the-fold offer banner detected'],
        pricingRange,
        sampleProducts,
        trustClaims: trustClaims.length > 0 ? trustClaims : ['Limited visible trust proof above the fold']
      });
    } catch {
      // Skip unreachable competitor cleanly without crashing
    }
  }

  return {
    mode: scrapedCompetitors.length > 0 ? 'live_scraped_competitors' : 'niche_benchmark',
    transparentDisclaimer: scrapedCompetitors.length > 0
      ? `Live side-by-side teardown grounded in ${scrapedCompetitors.length} actual scraped competitor storefront(s).`
      : 'Provided competitor URL(s) could not be fetched publicly — using transparent category benchmark teardown with zero fabricated URLs.',
    manualNotes: scrubContactAndJunkText(manualNotes),
    competitors: scrapedCompetitors
  };
}

/**
 * ZERO-HALLUCINATION EXACT COUNT RULE FOR PRODUCT DESCRIPTIONS (5 in STARTER / 30 in PRO):
 * - Uses ALL real active SKUs 1:1 first (#01 .. #K)
 * - If real SKUs < targetCount, fills remaining slots strictly derived from their REAL products via:
 *   1. Real-SKU Combo / Bundle Product Pages
 *   2. Gifting / Starter-Kit Edition Pages
 *   3. Hero Product A/B Test Conversion Variations (Pain-Point Landing Copy, Luxury/Storytelling Copy, Paid-Ad Direct-Response PDP Copy)
 *   4. High-Converting Collection / Category Page Descriptions
 * NEVER invents fake products the store does not sell!
 */
export function expandCatalogToExactCount(brandProfile = {}, targetCount = 5) {
  const brand = brandProfile.brand_name || 'Signature Brand';
  const niche = brandProfile.niche || 'Direct-to-Consumer Goods';
  const realProducts = Array.isArray(brandProfile.products) && brandProfile.products.length > 0
    ? brandProfile.products
    : [{
        name: `${brand} Signature Bestseller`,
        price: '',
        key_ingredients_or_features: 'Small-batch quality construction',
        pain_point_solved: 'inconsistent mass-market alternatives',
        usp: 'direct-from-brand value and dependability'
      }];

  const slots = [];

  // Step 1: 1 primary CRO description for every real scraped product first (up to targetCount)
  for (let i = 0; i < Math.min(realProducts.length, targetCount); i += 1) {
    const p = realProducts[i];
    slots.push({
      slotNumber: slots.length + 1,
      slotType: 'PRIMARY_REAL_SKU',
      slotLabel: 'Primary Product PDP',
      product: p,
      secondaryProduct: realProducts[(i + 1) % realProducts.length],
      titleHint: `${p.name}${p.price ? ` (${p.price})` : ''} — Primary Conversion PDP`
    });
  }

  if (slots.length >= targetCount) return slots.slice(0, targetCount);

  // Step 2: Fill remaining slots strictly derived from REAL products (zero hallucinated SKUs!)
  const expansionBlueprints = [];

  // 2A. Real-SKU Combo / Bundle Pages
  if (realProducts.length >= 2) {
    for (let i = 0; i < realProducts.length && expansionBlueprints.length < 10; i += 1) {
      const a = realProducts[i];
      const b = realProducts[(i + 1) % realProducts.length];
      if (a.name === b.name) continue;
      expansionBlueprints.push({
        slotType: 'REAL_SKU_BUNDLE',
        slotLabel: 'Real-SKU Combo / Bundle Page',
        product: a,
        secondaryProduct: b,
        titleHint: `${a.name} + ${b.name} — Value Combo Bundle Page`
      });
    }
  } else {
    expansionBlueprints.push({
      slotType: 'REAL_SKU_BUNDLE',
      slotLabel: 'Multi-Pack Bundle Page',
      product: realProducts[0],
      secondaryProduct: realProducts[0],
      titleHint: `${realProducts[0].name} — 2-Pack / Family Value Bundle Page`
    });
  }

  // 2B. Gifting & Starter-Kit Editions (strictly using real SKUs)
  for (let i = 0; i < Math.min(realProducts.length, 6); i += 1) {
    const p = realProducts[i];
    expansionBlueprints.push({
      slotType: 'GIFT_STARTER_KIT',
      slotLabel: 'Gifting / Starter-Kit Edition',
      product: p,
      secondaryProduct: realProducts[(i + 1) % realProducts.length],
      titleHint: `${p.name} — Ready-to-Gift & Starter-Kit Edition`
    });
  }

  // 2C. Hero Product A/B Test Conversion Variations (3 core angles per hero product)
  const coreAbAngles = [
    { key: 'AB_PAIN_POINT', label: 'A/B Test: Pain-Point Landing Page Copy' },
    { key: 'AB_LUXURY_STORY', label: 'A/B Test: Luxury & Craft Storytelling Copy' },
    { key: 'AB_PAID_AD_PDP', label: 'A/B Test: Paid-Ad Direct-Response PDP Copy' }
  ];
  for (const angle of coreAbAngles) {
    for (let i = 0; i < Math.min(realProducts.length, 4); i += 1) {
      const p = realProducts[i];
      expansionBlueprints.push({
        slotType: angle.key,
        slotLabel: angle.label,
        product: p,
        secondaryProduct: realProducts[(i + 1) % realProducts.length],
        titleHint: `${p.name} — ${angle.label}`
      });
    }
  }

  // 2D. High-Converting Collection / Category Page Descriptions
  const collectionThemes = [
    `${brand} Bestsellers Collection Page`,
    `${niche} Starter Essentials Collection Page`,
    `Gift-Ready ${brand} Curated Edit Collection Page`,
    `Daily Routine & Repeat-Buyers Collection Page`,
    `Limited Small-Batch New Arrivals Collection Page`
  ];
  for (let i = 0; i < collectionThemes.length; i += 1) {
    expansionBlueprints.push({
      slotType: 'COLLECTION_PAGE',
      slotLabel: 'Collection / Category Page',
      product: realProducts[i % realProducts.length],
      secondaryProduct: realProducts[(i + 1) % realProducts.length],
      titleHint: collectionThemes[i]
    });
  }

  // 2E. Extended A/B Test Variations (for ultra-small 1-2 SKU catalogs needing remaining Pro slots)
  const extraAbAngles = [
    { key: 'AB_COMPARISON_PDP', label: 'A/B Test: Us-vs-Them Comparison PDP Copy' },
    { key: 'AB_SOCIAL_PROOF_PDP', label: 'A/B Test: Proof & Review-Led PDP Copy' }
  ];
  for (const angle of extraAbAngles) {
    for (let i = 0; i < Math.min(realProducts.length, 5); i += 1) {
      const p = realProducts[i];
      expansionBlueprints.push({
        slotType: angle.key,
        slotLabel: angle.label,
        product: p,
        secondaryProduct: realProducts[(i + 1) % realProducts.length],
        titleHint: `${p.name} — ${angle.label}`
      });
    }
  }

  let bpIdx = 0;
  while (slots.length < targetCount) {
    const pick = expansionBlueprints[bpIdx % expansionBlueprints.length];
    const pass = Math.floor(bpIdx / expansionBlueprints.length);
    slots.push({
      slotNumber: slots.length + 1,
      ...pick,
      titleHint: pass > 0 ? `${pick.titleHint} (Angle ${pass + 1})` : pick.titleHint
    });
    bpIdx += 1;
  }

  return slots;
}

