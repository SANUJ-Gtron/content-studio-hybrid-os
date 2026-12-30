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

const SKIPPED_DOMAINS = new Set([
  'google.com', 'google.co.in', 'google.co.uk', 'youtube.com', 'youtu.be',
  'facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com',
  'pinterest.com', 'reddit.com', 'quora.com', 'wikipedia.org', 'medium.com',
  'amazon.com', 'amazon.in', 'amazon.co.uk', 'flipkart.com', 'myntra.com', 'nykaa.com',
  'meesho.com', 'etsy.com', 'ebay.com', 'shopify.com', 'wix.com', 'wordpress.org',
  'justdial.com', 'indiamart.com', 'sulekha.com', 'yelp.com', 'tripadvisor.com',
  'trustpilot.com', 'crunchbase.com', 'bloomberg.com', 'forbes.com', 'techcrunch.com',
  'duckduckgo.com', 'bing.com', 'yahoo.com', 'apple.com', 'play.google.com',
  'canva.com', 'behance.net', 'dribbble.com', 'github.com', 'archive.org'
]);

const JUNK_EMAIL_DOMAINS = [
  'example.com', 'example.org', 'sentry.io', 'wixpress.com', 'shopify.com',
  'cloudflare.com', 'googleapis.com', 'w3.org', 'schema.org', 'duckduckgo.com',
  'gravatar.com', 'wordpress.org', 'squarespace.com', 'godaddy.com', 'domain.com'
];

const MARKET_SEARCH_PRESETS = {
  IN: {
    gl: 'in',
    countryName: 'India',
    currency: 'INR',
    language: 'hinglish',
    queries: [
      '"skincare" OR "ayurvedic" d2c brand India "shop" "contact"',
      '"ethnic wear" OR "saree" boutique India online store "contact"',
      '"silver jewellery" OR "handmade jewellery" India store "whatsapp" OR "instagram"',
      'site:.in "add to cart" skincare OR fashion OR candles "contact"'
    ],
    osmBboxes: [
      '19.01,72.81,19.16,72.92', // Mumbai commercial belt
      '28.52,77.15,28.66,77.28', // South/Central Delhi
      '12.91,77.57,13.02,77.67', // Bengaluru Indiranagar/Koramangala
      '26.86,75.76,26.94,75.84'  // Jaipur boutiques & jewellery
    ]
  },
  US: {
    gl: 'us',
    countryName: 'USA',
    currency: 'USD',
    language: 'english_us',
    queries: [
      '"small batch" candles OR skincare shop USA "contact us"',
      '"boutique" clothing OR jewelry online store USA "contact"',
      '"dtc" OR "shopify" home decor brand USA "hello@" OR "support@"'
    ],
    osmBboxes: [
      '40.71,-74.01,40.76,-73.97', // NYC SoHo/Manhattan
      '30.25,-97.76,30.30,-97.72'  // Austin boutiques
    ]
  },
  UK: {
    gl: 'gb',
    countryName: 'UK',
    currency: 'USD',
    language: 'english_uk',
    queries: [
      '"boutique" clothing OR jewellery UK online shop "contact"',
      '"natural skincare" OR "artisan candles" UK shop "hello@"',
      'site:.co.uk "boutique" OR "apothecary" "contact"'
    ],
    osmBboxes: [
      '51.50,-0.16,51.53,-0.11', // Central London Mayfair/Soho
      '53.47,-2.26,53.49,-2.22'  // Manchester Northern Quarter
    ]
  },
  UAE: {
    gl: 'ae',
    countryName: 'UAE',
    currency: 'USD',
    language: 'english_global',
    queries: [
      '"abaya" OR "luxury perfume" OR "oud" Dubai online store "contact"',
      '"aesthetics clinic" OR "skincare" Dubai "whatsapp" OR "instagram"',
      'site:.ae "boutique" OR "perfume" OR "jewellery" "contact"'
    ],
    osmBboxes: [
      '25.18,55.24,25.23,55.30' // Dubai Downtown/Jumeirah
    ]
  }
};

function isUsableBusinessUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.')) return false;
    for (const blocked of SKIPPED_DOMAINS) {
      if (host === blocked || host.endsWith(`.${blocked}`)) return false;
    }
    return true;
  } catch {
    return false;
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

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

  // Extract page title & meta description for genuinely tailored outreach pitches
  const titleMatch = rawHtml.match(/<title[^>]*>([^<]{2,140})<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).split(/[|–—-]/)[0].trim().slice(0, 75) : '';

  const metaDescMatch = rawHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{8,280})["']/i)
    || rawHtml.match(/<meta[^>]+content=["']([^"']{8,280})["'][^>]+name=["']description["']/i);
  const description = metaDescMatch ? decodeHtmlEntities(metaDescMatch[1]).slice(0, 220) : '';

  // Public Instagram handle linked from the business's own website footer/header
  let instagram = '';
  const igMatches = rawHtml.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{2,35})\/?/gi);
  const igIgnore = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'share', 'sharer', 'about', 'legal', 'developer', 'direct']);
  for (const m of igMatches) {
    const candidate = String(m[1] || '').replace(/\/+$/, '');
    if (candidate && !igIgnore.has(candidate.toLowerCase())) {
      instagram = `@${candidate}`;
      break;
    }
  }

  // Public WhatsApp / phone linked from the business's own website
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

  // Public LinkedIn company/profile linked from website
  let linkedin = '';
  const liMatch = rawHtml.match(/https?:\/\/(?:www\.)?linkedin\.com\/((?:company|in)\/[a-zA-Z0-9._%-]{2,60})/i);
  if (liMatch?.[1]) {
    linkedin = `linkedin.com/${liMatch[1].replace(/\/+$/, '')}`;
  }

  // Public Facebook page linked from website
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
 * SSRF-guarded website contact inspector (homepage + optional same-origin /contact page).
 */
export async function extractBusinessContactsFromUrl(rawUrl, { fetchFn = globalThis.fetch, lookupFn } = {}) {
  const safeUrl = await assertSafePublicUrl(rawUrl, lookupFn ? { lookupFn } : {});
  const parsed = new URL(safeUrl);

  const fetchHtml = async (targetUrl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetchFn(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ContentStudioLeadResearch/2.0)',
          Accept: 'text/html,application/xhtml+xml'
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if (!res.ok) return '';
      const ct = typeof res.headers?.get === 'function' ? String(res.headers.get('content-type') || '') : '';
      if (ct && !/html|xml|text/i.test(ct)) return '';
      const body = await res.text();
      return body.slice(0, 260000);
    } catch {
      return '';
    } finally {
      clearTimeout(timer);
    }
  };

  const homeHtml = await fetchHtml(safeUrl);
  const contacts = parseBusinessContactsFromHtml(homeHtml, safeUrl);

  if ((contacts.emails.length === 0 || (!contacts.instagram && !contacts.whatsapp)) && homeHtml) {
    const contactMatch = homeHtml.match(/href=["']([^"']*(?:contact|about)[^"']*)["']/i);
    if (contactMatch?.[1]) {
      try {
        const contactUrl = new URL(contactMatch[1], parsed.origin);
        if (contactUrl.origin === parsed.origin) {
          const safeContactUrl = await assertSafePublicUrl(contactUrl.toString(), lookupFn ? { lookupFn } : {});
          const contactHtml = await fetchHtml(safeContactUrl);
          if (contactHtml) {
            const extra = parseBusinessContactsFromHtml(contactHtml, safeContactUrl);
            contacts.emails = [...new Set([...contacts.emails, ...extra.emails])];
            if (!contacts.instagram && extra.instagram) contacts.instagram = extra.instagram;
            if (!contacts.whatsapp && extra.whatsapp) contacts.whatsapp = extra.whatsapp;
            if (!contacts.linkedin && extra.linkedin) contacts.linkedin = extra.linkedin;
            if (!contacts.facebook && extra.facebook) contacts.facebook = extra.facebook;
          }
        }
      } catch {
        // Skip invalid or blocked contact link
      }
    }
  }

  return { url: safeUrl, ...contacts };
}

/**
 * Layer 1 Live Market Research: uses Gemini (when configured) or real structured country/niche
 * intelligence to generate fresh search queries & broadcast a new Strategy Directive.
 */
export async function runLiveMarketResearch({ state, country = 'IN', niche = '', env = {}, fetchFn = globalThis.fetch }) {
  const market = ['IN', 'US', 'UK', 'UAE'].includes(String(country).toUpperCase()) ? String(country).toUpperCase() : 'IN';
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const cleanNiche = String(niche || '').trim();

  const defaultQueries = cleanNiche
    ? [
        `"${cleanNiche}" brand ${preset.countryName} online store "contact"`,
        `"${cleanNiche}" ${preset.countryName} "instagram" OR "whatsapp" shop`,
        ...preset.queries.slice(0, 2)
      ]
    : preset.queries;

  let researchSource = 'structured_market_intel';
  let queries = defaultQueries;
  let marketNeed = '';
  let trendingFormat = '';

  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  if (apiKey && typeof fetchFn === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeNumber(env.GEMINI_TIMEOUT_MS, 9000, { min: 2000, max: 20000 }));
    try {
      const prompt = [
        `You are the Global Market Analyst Agent for Content Studio (product descriptions, viral hooks, WhatsApp/DM sales scripts).`,
        `Target Country: ${preset.countryName} (${market}). Niche focus: ${cleanNiche || 'D2C Skincare, Ethnic Wear, Jewellery, Boutiques, Shopify Brands'}.`,
        `Return ONLY valid JSON: {"marketNeed":"1 concise sentence","trendingFormat":"1 concise sentence","searchQueries":["3 real Google queries that find independent small/medium brand websites with contact pages in this country"]}`
      ].join('\n');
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
      if (res.ok) {
        const data = await res.json();
        const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''));
        if (Array.isArray(parsed?.searchQueries) && parsed.searchQueries.length > 0) {
          queries = parsed.searchQueries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 4);
          marketNeed = String(parsed.marketNeed || '').trim();
          trendingFormat = String(parsed.trendingFormat || '').trim();
          researchSource = 'live_gemini_market_analyst';
        }
      }
    } catch {
      // Clean fallback to structured market queries
    } finally {
      clearTimeout(timer);
    }
  }

  const directive = broadcastCollectiveDirective(state, {
    focusMarket: market,
    customMarketNeed: marketNeed,
    customFormat: trendingFormat
  });

  return { ok: true, market, source: researchSource, queries, directive };
}

/**
 * Provider 1: Serper.dev Google Search API (2,500 FREE real Google searches on signup).
 */
async function searchViaSerper({ query, gl = 'in', num = 10, apiKey, fetchFn }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetchFn('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl, num }),
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: `Serper HTTP ${res.status}`, candidates: [] };
    const data = await res.json();
    const candidates = (data?.organic || [])
      .filter((item) => item?.link && isUsableBusinessUrl(item.link))
      .map((item) => ({
        name: String(item.title || '').split(/[|–—-]/)[0].trim(),
        website: item.link,
        snippet: String(item.snippet || '').trim(),
        source: 'live_hunter_serper'
      }));
    return { ok: true, candidates };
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
      body: JSON.stringify({ api_key: apiKey, query, max_results: 10, search_depth: 'basic' }),
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: `Tavily HTTP ${res.status}`, candidates: [] };
    const data = await res.json();
    const candidates = (data?.results || [])
      .filter((item) => item?.url && isUsableBusinessUrl(item.url))
      .map((item) => ({
        name: String(item.title || '').split(/[|–—-]/)[0].trim(),
        website: item.url,
        snippet: String(item.content || '').slice(0, 200).trim(),
        source: 'live_hunter_tavily'
      }));
    return { ok: true, candidates };
  } catch (err) {
    return { ok: false, error: err?.message || 'Tavily request failed', candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider 3 (ZERO-KEY FREE): OpenStreetMap Overpass API — real registered boutiques,
 * cosmetics, jewellery, fashion & clinic businesses that publish a website/email/IG/WA/phone!
 */
async function searchViaOpenStreetMap({ market = 'IN', limit = 12, fetchFn }) {
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const bbox = preset.osmBboxes[Math.floor(Date.now() / 60000) % preset.osmBboxes.length];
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
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    const res = await fetchFn('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'ContentStudioLeadResearch/2.0'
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
        website: website && isUsableBusinessUrl(website) ? website : '',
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
 * Provider 4 (ZERO-KEY FALLBACK): DuckDuckGo HTML organic search for brand websites.
 */
async function searchViaDuckDuckGo({ query, fetchFn }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetchFn(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) ContentStudioResearch/2.0' },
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
      const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).split(/[|–—-]/)[0].trim();
      candidates.push({ name: title || new URL(href).hostname, website: href, snippet: '', source: 'live_hunter_ddg' });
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
 * REAL End-to-End Live Lead Hunter & Policy-Compliant Dual Channel Router:
 * 1. Runs Live Market Research -> updates Strategy Directive.
 * 2. Searches live public sources (Serper -> Tavily -> OpenStreetMap Overpass -> DuckDuckGo).
 * 3. Inspects each real business website (SSRF-guarded) to extract real public emails + IG/WA/LinkedIn handles.
 * 4. Automatically routes:
 *    - Public Emails -> state.emailOutboxQueue (Auto Cold Email + Day 2/4/7 Follow-Ups!)
 *    - IG / WhatsApp / LinkedIn / FB Handles -> state.leads (Manual Outreach Queue with ready-to-copy pitch!)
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
  const chosenHunt = huntId && huntId !== 'ALL'
    ? (state.parallelHunts || []).find((h) => h.id === huntId)
    : (state.parallelHunts || []).find((h) => h.status === 'RUNNING') || state.parallelHunts?.[0];

  const market = ['IN', 'US', 'UK', 'UAE'].includes(String(country || chosenHunt?.country || 'IN').toUpperCase())
    ? String(country || chosenHunt?.country || 'IN').toUpperCase()
    : 'IN';
  const preset = MARKET_SEARCH_PRESETS[market] || MARKET_SEARCH_PRESETS.IN;
  const targetNiche = String(niche || chosenHunt?.niche || 'D2C Brand').trim();
  const plan = findPlanOrFocus(state.plans, chosenHunt?.targetPlanId, preset.currency);
  const britishEnglish = market === 'UK' || Boolean(chosenHunt?.britishEnglish);

  // Step 1: Market research & query generation
  const research = await runLiveMarketResearch({ state, country: market, niche: targetNiche, env, fetchFn });
  const primaryQuery = String(customQuery || '').trim() || research.queries[0];

  // Step 2: Gather real business candidates from live providers
  let rawCandidates = [];
  const providersTried = [];
  const providerErrors = [];

  if (env?.SERPER_API_KEY) {
    providersTried.push('serper_google');
    const r = await searchViaSerper({ query: primaryQuery, gl: preset.gl, num: 12, apiKey: env.SERPER_API_KEY, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  if (rawCandidates.length < cap && env?.TAVILY_API_KEY) {
    providersTried.push('tavily_search');
    const r = await searchViaTavily({ query: primaryQuery, apiKey: env.TAVILY_API_KEY, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  if (rawCandidates.length < cap) {
    providersTried.push('openstreetmap_overpass');
    const r = await searchViaOpenStreetMap({ market, limit: cap + 4, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  if (rawCandidates.length < cap) {
    providersTried.push('duckduckgo_html');
    const r = await searchViaDuckDuckGo({ query: primaryQuery, fetchFn });
    if (r.ok && r.candidates.length > 0) rawCandidates.push(...r.candidates);
    else if (r.error) providerErrors.push(r.error);
  }

  // Deduplicate candidate domains
  const uniqueCandidates = [];
  const seenDomains = new Set();
  for (const c of rawCandidates) {
    let key = '';
    if (c.website) {
      try { key = new URL(c.website).hostname.toLowerCase().replace(/^www\./, ''); } catch { key = c.website; }
    } else {
      key = normalizeHandle(c.directEmail || c.directInstagram || c.directWhatsapp || c.name);
    }
    if (!key || seenDomains.has(key)) continue;
    seenDomains.add(key);
    uniqueCandidates.push(c);
    if (uniqueCandidates.length >= cap + 4) break;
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
  const nowIso = new Date().toISOString();

  // Step 3: Enrich each candidate website (SSRF-guarded) & route automatically
  for (const cand of uniqueCandidates) {
    if (addedEmailOutbox.length + addedManualLeads.length >= cap * 2) break;

    let siteContacts = {
      title: '',
      description: '',
      emails: [],
      instagram: '',
      whatsapp: '',
      linkedin: '',
      facebook: ''
    };

    if (cand.website) {
      try {
        siteContacts = await extractBusinessContactsFromUrl(cand.website, { fetchFn, lookupFn });
      } catch {
        // Website unreachable or SSRF-blocked; keep any direct OSM contacts if present
      }
    }

    const emails = [...new Set([
      ...(cand.directEmail ? [cand.directEmail] : []),
      ...(siteContacts.emails || [])
    ])].filter((e) => isValidEmail(e) && !isAutomatedSender(e));

    const instagram = cand.directInstagram || siteContacts.instagram || '';
    const whatsapp = cand.directWhatsapp || siteContacts.whatsapp || '';
    const linkedin = siteContacts.linkedin || '';
    const facebook = siteContacts.facebook || '';

    // Skip businesses where ZERO public contact channels were found (never fabricate fake contacts!)
    if (emails.length === 0 && !instagram && !whatsapp && !linkedin && !facebook) {
      continue;
    }

    const brandName = (cand.name || siteContacts.title || siteContacts.hostname || 'Business Brand').trim().slice(0, 80);
    const bizNicheRaw = cand.niche || targetNiche;
    const bizNiche = (britishEnglish ? enforceBritishEnglish(bizNicheRaw) : bizNicheRaw).slice(0, 80);
    const bizNotes = (siteContacts.description || cand.snippet || '').slice(0, 220);

    const recordSummary = {
      name: brandName,
      niche: bizNiche,
      website: cand.website || '',
      email: emails[0] || '',
      instagram,
      whatsapp,
      linkedin,
      facebook,
      source: cand.source,
      routedTo: []
    };

    // ROUTE A: Valid Public Business Email -> Automated Cold Email Queue (Auto-Pilot + Day 2/4/7 Follow-Up)
    const primaryEmail = emails[0] || '';
    if (primaryEmail && !existingEmails.has(primaryEmail)) {
      existingEmails.add(primaryEmail);
      const outboxEntry = {
        id: `outbox-hunt-${Date.now()}-${addedEmailOutbox.length + 1}`,
        name: brandName,
        email: primaryEmail,
        niche: bizNiche,
        market,
        website: cand.website || '',
        notes: bizNotes,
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

    // ROUTE B: Cold Social/WA Handle (IG/WA/LinkedIn/FB) -> Manual Outreach Queue with 1-Click Copy ID & Pitch!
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

    if (dmHandle && !existingHandles.has(normalizeHandle(dmHandle))) {
      existingHandles.add(normalizeHandle(dmHandle));
      const lead = {
        id: `lead-live-${Date.now()}-${addedManualLeads.length + 1}`,
        name: brandName,
        niche: bizNiche,
        channel: dmChannel,
        handle: dmHandle.slice(0, 120),
        email: primaryEmail,
        website: cand.website || '',
        businessSummary: bizNotes,
        source: cand.source,
        market,
        currency: preset.currency,
        language: preset.language,
        britishEnglish,
        planId: plan.id,
        status: 'Pending',
        stage: 1,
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

    if (recordSummary.routedTo.length > 0) {
      discoveredBusinesses.push(recordSummary);
    }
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
      ? `[${state.strategyDirective?.id}] Live Hunter found ${totalDiscovered} real ${market} business(es): ${addedEmailOutbox.length} queued for Auto Cold Email + ${addedManualLeads.length} added to Manual DM Queue.`
      : `[${state.strategyDirective?.id}] Live Hunt scanned ${market} (${providersTried.join(', ')}) — add SERPER_API_KEY (2,500 free Google searches) for high-volume brand discovery.`;
  }

  if (state.autoPilot) {
    state.autoPilot.lastHuntAt = nowIso;
    state.autoPilot.totalAutoHunted = safeNumber(state.autoPilot.totalAutoHunted, 0) + totalDiscovered;
  }

  return {
    ok: totalDiscovered > 0,
    market,
    query: primaryQuery,
    researchSource: research.source,
    providersTried,
    providerErrors,
    totalDiscovered,
    addedEmailCount: addedEmailOutbox.length,
    addedManualCount: addedManualLeads.length,
    discoveredBusinesses,
    addedEmailOutbox,
    addedManualLeads,
    hint: totalDiscovered === 0
      ? 'No new public business contacts returned from free directories on this query. Add your FREE SERPER_API_KEY (2,500 Google searches free at serper.dev) in Settings/Render for instant high-volume real lead hunting!'
      : `Found ${totalDiscovered} real business(es): ${addedEmailOutbox.length} auto-queued for Cold Email + ${addedManualLeads.length} added to Manual DM Queue.`
  };
}
