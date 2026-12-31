import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../server/data/defaults.js';
import {
  buildSanitizedBrandProfile,
  isJunkOrDirectoryUrl,
  sanitizeBrandName,
  scrapeStorefrontIntelligence,
  smartTruncate
} from '../server/services/brandScraper.js';
import {
  buildCleanHashtags,
  cleanDeliverableText,
  validateAndSanitizeDeliverablePack
} from '../server/services/qualityValidator.js';
import {
  buildFallbackServicePackage,
  buildTwoPagePreviewPack,
  runServiceFulfillmentAgent
} from '../server/services/fulfillmentAgent.js';
import {
  generateLuxuryVectorPdfBuffer,
  renderLuxuryCopyViewHtml
} from '../server/services/pdfGenerator.js';
import { runLiveLeadHunt } from '../server/services/leadHunter.js';
import { loadEnv } from '../server/config/env.js';
import { StateStore } from '../server/services/store.js';

test('V3-Q1: Hard URL & Junk Filter blocks customer-service directories & scrapes real Shopify products into clean BrandProfile', async () => {
  // 1. Rejects directories, helpdesks, support subdomains & customer-service aggregator titles
  assert.equal(isJunkOrDirectoryUrl('https://www.pissedconsumer.com/acme/RT-F.html', 'Acme Customer Service').junk, true);
  assert.equal(isJunkOrDirectoryUrl('https://gethuman.com/phone-number/acme', 'Acme Phone Number').junk, true);
  assert.equal(isJunkOrDirectoryUrl('https://support.acmebrand.com/hc/en-us', 'Help Center').junk, true);
  assert.equal(isJunkOrDirectoryUrl('https://acmebrand.com/customer-service', 'Contact').junk, true);
  assert.equal(isJunkOrDirectoryUrl('https://directory.examplebrand.co/', 'Acme Customer Service: Phone, Email, Contacts').junk, true);
  assert.equal(isJunkOrDirectoryUrl('https://lumina-candles.com/', 'Lumina Botanicals — Hand-Poured Soy Candles').junk, false);

  // 2. Brand Name Sanitizer strips SEO fluff, phone/email & keeps clean 1-4 words
  assert.equal(sanitizeBrandName('Coral Perfumes - Buy Perfume Online UAE | Official Store'), 'Coral Perfumes');
  assert.equal(sanitizeBrandName('Aura Skin Customer Service: Phone, Email, Contacts 1-800-555-0199'), 'Aura Skin');
  assert.equal(sanitizeBrandName('Contact Us', { hostname: 'www.velvet-oud.ae', ogSiteName: 'Velvet Oud' }), 'Velvet Oud');

  // 3. Word-boundary smartTruncate NEVER chops words in half
  const trunc = smartTruncate('Cold-processed botanical rosemary haircare oil crafted for working women', 34);
  assert.ok(trunc.length <= 34);
  assert.ok(!trunc.endsWith('bo') && !trunc.endsWith('rosem'), `Must not chop mid-word: "${trunc}"`);

  // 4. Real Storefront Scraper pulls Homepage + Shopify /products.json
  const mockFetch = async (url) => {
    if (url === 'https://lumina-candles.com/') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => `
          <html><head>
            <title>Lumina Botanicals | Official Online Store</title>
            <meta property="og:site_name" content="Lumina Botanicals" />
            <meta name="description" content="Small-batch hand-poured 100% soy wax candles with clean cotton wicks." />
          </head><body><h1>Clean Burning Luxury Soy Candles</h1></body></html>
        `
      };
    }
    if (url === 'https://lumina-candles.com/products.json?limit=8') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({
          products: [
            {
              title: 'Amber Cedarwood Soy Candle',
              product_type: 'Soy Candle',
              body_html: '<p>Hand-poured 100% natural soy wax with cedarwood and warm amber essential oils. 55-hour clean burn.</p>',
              variants: [{ price: '38.00' }],
              tags: ['soy wax', 'amber', 'non-toxic']
            },
            {
              title: 'Eucalyptus Spa Reed Diffuser',
              product_type: 'Reed Diffuser',
              body_html: '<p>Alcohol-free botanical reed diffuser delivering steady spa aroma for 90 days.</p>',
              variants: [{ price: '44.00' }],
              tags: ['eucalyptus', 'home fragrance']
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, headers: new Headers(), text: async () => '' };
  };

  const scraped = await scrapeStorefrontIntelligence('https://lumina-candles.com/pages/contact', {
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    currencyHint: 'USD'
  });
  assert.equal(scraped.ok, true);
  assert.equal(scraped.isShopify, true);
  assert.equal(scraped.products.length, 2);
  assert.equal(scraped.products[0].name, 'Amber Cedarwood Soy Candle');
  assert.equal(scraped.products[0].price, '$38');

  const profile = await buildSanitizedBrandProfile({
    rawBrandName: 'Lumina Botanicals — Buy Soy Candles Online USA',
    website: 'https://lumina-candles.com',
    scrapedStorefront: scraped,
    fallbackNiche: 'Shopify Home Goods, Fitness & Beauty',
    market: 'US',
    currency: 'USD'
  });
  assert.equal(profile.brand_name, 'Lumina Botanicals');
  assert.ok(!/Shopify Home Goods/i.test(profile.niche), `Niche must be specific, got: ${profile.niche}`);
  assert.ok(/candle|fragrance/i.test(profile.niche), `Expected candle niche, got: ${profile.niche}`);
  assert.ok(!/^support$/i.test(profile.target_audience));
  assert.equal(profile.products[0].name, 'Amber Cedarwood Soy Candle');
  assert.ok(profile.real_revenue_leaks.length >= 2);
});

test('V3-Q2: Zero-repetition full pack & clean hashtags even when fed dirty/junk brief inputs', async () => {
  const state = createInitialState();
  const glPlan = state.plans.find((p) => p.id === 'gl-growth');
  const inPlan = state.plans.find((p) => p.id === 'in-pro');

  // Deliberately feed toxic scraped garbage to prove sanitizer eliminates every trace!
  const dirtyProfile = await buildSanitizedBrandProfile({
    rawBrandName: 'VedaRoot Customer Service: Phone, Email, Contacts',
    clientBrief: 'Ayurvedic Rosemary Hair Oil for hair fall control. Call 1-800-555-0199 or email support@vedaroot.in. Support.',
    fallbackNiche: 'Shopify Home Goods, Fitness & Beauty',
    market: 'IN',
    currency: 'INR'
  });

  const inPkg = buildFallbackServicePackage({
    clientName: 'VedaRoot Customer Service: Phone, Email, Contacts',
    niche: 'Shopify Home Goods, Fitness & Beauty',
    clientBrief: 'Ayurvedic Rosemary Hair Oil for hair fall control. Call +91 98765 43210 or email support@vedaroot.in.',
    targetAudience: 'Support',
    plan: inPlan,
    language: 'hinglish',
    brandProfile: dirtyProfile
  });

  assert.equal(inPkg.clientName, 'VedaRoot');
  assert.ok(!/Customer Service|Phone|Email|98765|support@/i.test(inPkg.clientName));
  assert.ok(!/Shopify Home Goods/i.test(inPkg.niche));
  assert.ok(!/^Support$/i.test(inPkg.targetAudience));
  assert.equal(inPkg.qualityAudit.passed, true, `Expected 0 duplicates, got: ${JSON.stringify(inPkg.qualityAudit)}`);
  assert.equal(inPkg.qualityAudit.uniquenessPct, 100);

  // Verify ZERO phone/email/support garbage in hashtags
  const tags = buildCleanHashtags(dirtyProfile, 30);
  assert.equal(tags.length, 30);
  for (const tag of tags) {
    assert.match(tag, /^#[A-Za-z][A-Za-z0-9]{2,26}$/, `Invalid hashtag format: ${tag}`);
    assert.ok(!/support|customerservice|800555|98765|vedarootin/i.test(tag), `Junk leaked into hashtag: ${tag}`);
  }

  // Verify Global $99 pack has 15 unique Reels, 15 unique Captions, 5 unique Carousels, 5 unique Ads, 10 unique DMs, 5 unique CROs, 7 unique Flash Sale days
  const glPkg = buildFallbackServicePackage({
    clientName: 'Lumina Botanicals',
    niche: 'Hand-Poured Luxury Soy Candles',
    clientBrief: 'Amber Cedarwood Soy Candle ($38) and Eucalyptus Spa Reed Diffuser ($44) — clean burning 100% soy wax.',
    plan: glPlan,
    language: 'english_us',
    brandProfile: {
      brand_name: 'Lumina Botanicals',
      niche: 'Hand-Poured Luxury Soy Candles',
      target_audience: 'Design-conscious homebodies (26-44) seeking clean non-toxic home fragrance',
      brand_tone: 'Warm, sensory, refined',
      currency: 'USD',
      products: [
        { name: 'Amber Cedarwood Soy Candle', price: '$38', key_ingredients_or_features: '100% natural soy wax, cotton wick, 55h burn', pain_point_solved: 'paraffin soot and weak scent throw', usp: 'clean room-filling botanical scent' },
        { name: 'Eucalyptus Spa Reed Diffuser', price: '$44', key_ingredients_or_features: 'alcohol-free essential oil blend, 90-day diffusion', pain_point_solved: 'synthetic plug-ins that cause headaches', usp: 'effortless flame-free spa freshness' },
        { name: 'Signature Duo Gift Box', price: '$74', key_ingredients_or_features: 'candle + diffuser gift set in linen box', pain_point_solved: 'generic last-minute gifts', usp: 'ready-to-gift luxury unboxing' }
      ],
      real_revenue_leaks: ['Weak 0-3s hooks on product reels', 'Unscripted DM price replies']
    }
  });

  assert.equal(glPkg.v22.reelsScripts.length, 15);
  assert.equal(new Set(glPkg.v22.reelsScripts.map((r) => r.hook0to3s)).size, 15, 'All 15 Reel hooks MUST be unique');
  assert.equal(new Set(glPkg.v22.captions.map((c) => c.copy)).size, 15, 'All 15 Captions MUST be unique');
  assert.equal(new Set(glPkg.v22.carousels.map((c) => c.slides.join('|'))).size, 5, 'All 5 Carousels MUST be unique');
  assert.equal(new Set(glPkg.v22.paidAds.map((a) => a.primaryText)).size, 5, 'All 5 Paid Ads MUST be unique');
  assert.equal(new Set(glPkg.v22.dmPlaybook.map((d) => d.exactReply)).size, 10, 'All 10 DM Scripts MUST be unique');
  assert.equal(new Set(glPkg.v22.croCopy.productDescriptions.map((d) => d.copy)).size, 5, 'All 5 CRO Descriptions MUST be unique');
  assert.equal(new Set(glPkg.v22.flashSaleAndFlows.flashSaleDays.map((d) => d.storySequence)).size, 7, 'All 7 Flash Sale Days MUST be unique');
  assert.equal(glPkg.qualityAudit.passed, true);
  assert.equal(glPkg.qualityAudit.uniquenessPct, 100);
  // Real product names must appear throughout the generated pack!
  assert.ok(glPkg.v22.reelsScripts.some((r) => r.hook0to3s.includes('Amber Cedarwood Soy Candle')));
  assert.ok(glPkg.v22.reelsScripts.some((r) => r.hook0to3s.includes('Eucalyptus Spa Reed Diffuser')));
});

test('V3-Q3: Zero LaTeX / duplicated framework / phone leakage in PDF & 1-Click Copy HTML + live 3-chunk Gemini fulfillment', async () => {
  // 1. Direct sanitizer proof against raw LaTeX `$(PAS)\bullet PAS$` and duplicated `(PAS) • PAS`
  assert.equal(cleanDeliverableText('Cold Prospecting $(PAS)\\bullet PAS$'), 'Cold Prospecting PAS');
  assert.equal(cleanDeliverableText('Cold Prospecting (PAS) • PAS'), 'Cold Prospecting — PAS Framework');
  assert.ok(!cleanDeliverableText('Call 1-800-555-0199 or email support@brand.com for help').includes('800-555-0199'));
  assert.ok(!cleanDeliverableText('Call 1-800-555-0199 or email support@brand.com for help').includes('support@brand.com'));

  // 2. Parallel 3-chunk live Gemini mock + PDF generation
  const state = createInitialState();
  const mockGeminiFetch = async (_url, opts) => {
    const bodyText = JSON.parse(opts.body).contents[0].parts[0].text;
    let payload = {};
    if (bodyText.includes('Video & Social Copywriter')) {
      payload = {
        reels: [{ angle: 'Cedarwood Soot Test', hook0to3s: 'Why your candle leaves black soot on your wall — watch Amber Cedarwood Soy Candle.', visualCue: 'Close-up white wall test', spokenScriptAndOverlay: '100% soy wax clean burn for 55 hours.', cta: 'Comment LINK for Amber Cedarwood.' }],
        captions: [{ angle: 'Clean Burn Truth', copy: 'No more headaches from synthetic paraffin wax. Amber Cedarwood Soy Candle burns clean for 55 hours.', cta: 'Tap bio link.' }],
        carousels: [{ title: 'Paraffin vs Soy Wax', slides: ['Slide 1: Check your wax', 'Slide 2: Paraffin soot', 'Slide 3: 100% Soy clean burn', 'Slide 4: 55-hour throw', 'Slide 5: Tap bio'], caption: 'Save this candle wax guide.' }]
      };
    } else if (bodyText.includes('Paid Media & Shopify CRO')) {
      payload = {
        paidAds: [{ funnelStage: 'Cold Prospecting (PAS)', framework: 'PAS', headline: 'Clean 55-Hour Soy Candles', creativeOverlay: 'ZERO SOOT | 100% SOY', primaryText: 'Tired of synthetic candles? Switch to Amber Cedarwood Soy Candle ($38).', cta: 'Shop Now' }],
        igBioRewrite: 'Lumina Botanicals | Luxury Soy Candles\n55-Hour Clean Botanical Burn | Zero Paraffin Soot\nFast Tracked Shipping\nShop Amber Cedarwood Below',
        descriptions: [{ title: 'Amber Cedarwood Soy Candle ($38)', copy: 'Hand-poured 100% natural soy wax blended with warm cedarwood oil for 55 hours of clean room-filling scent.' }]
      };
    } else if (bodyText.includes('DM Sales-Closing')) {
      payload = {
        dmPlaybook: [{ objective: 'Price Question', customerSays: 'How much is the cedarwood candle?', exactReply: 'Amber Cedarwood Soy Candle is $38 with a 55-hour clean soy burn — want the direct checkout link?', followUpNudge: 'Happy to share our $74 candle + diffuser gift duo too!' }],
        flashSaleDays: [{ theme: 'Day 1 — VIP Candle Drop Teaser', storySequence: 'Story 1: Tease Amber Cedarwood\nStory 2: Poll for early access', broadcastCopy: 'Early VIP access to Amber Cedarwood Soy Candle opens tomorrow — reply VIP!' }]
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] })
    };
  };

  const res = await runServiceFulfillmentAgent({
    clientName: 'Lumina Botanicals',
    niche: 'Hand-Poured Luxury Soy Candles',
    clientBrief: 'Amber Cedarwood Soy Candle ($38) and Eucalyptus Spa Reed Diffuser ($44).',
    planId: 'gl-growth',
    plans: state.plans,
    currency: 'USD',
    language: 'english_us',
    apiKey: 'mock-gemini-key',
    fetchFn: mockGeminiFetch
  });

  assert.equal(res.ok, true);
  assert.equal(res.package.source, 'live_gemini_fulfillment_agent');
  assert.equal(res.package.qualityAudit.passed, true);
  assert.equal(res.package.v22.paidAds[0].funnelStage, 'Cold Prospecting', 'Must deduplicate (PAS) from funnelStage');

  // Render full vector PDF & 1-click Copy HTML
  const pdfBuf = await generateLuxuryVectorPdfBuffer({ pkg: res.package, mode: 'full', settings: state.settings });
  assert.ok(Buffer.isBuffer(pdfBuf) && pdfBuf.length > 5000);
  assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

  const html = renderLuxuryCopyViewHtml({ pkg: res.package, isUnlocked: true, settings: state.settings });
  assert.ok(html.includes('Lumina Botanicals'));
  assert.ok(html.includes('Amber Cedarwood Soy Candle'));
  assert.ok(!html.includes('$(PAS)'), 'Must never leak LaTeX syntax');
  assert.ok(!html.includes('\\bullet'), 'Must never leak LaTeX bullet');
  assert.ok(!html.includes('(PAS) • PAS'), 'Must never duplicate framework');

  // Verify 2-page Preview Pack also strips junk and passes qualityAudit
  const previewPkg = buildTwoPagePreviewPack({
    lead: {
      name: 'Velvet Oud Customer Service: Phone, Email, Contacts',
      niche: 'Shopify Home Goods, Fitness & Beauty',
      businessSummary: 'Luxury Oud Al Qasr perfume ($68). Phone: 1-800-555-9999 support@velvetoud.ae',
      market: 'UAE',
      currency: 'USD'
    },
    plan: state.plans.find((p) => p.id === 'gl-growth')
  });
  assert.equal(previewPkg.clientName, 'Velvet Oud');
  assert.ok(/oud|perfume|fragrance/i.test(previewPkg.niche));
  assert.equal(previewPkg.qualityAudit.passed, true);
  const previewPdf = await generateLuxuryVectorPdfBuffer({ pkg: previewPkg, mode: 'preview', settings: state.settings });
  assert.ok(previewPdf.length > 3000);
});

test('V3-Q4: Live Lead Hunter skips customer-service directories and stores sanitized BrandProfile with real Shopify products', async () => {
  const mockFetch = async (url) => {
    if (url.includes('google.serper.dev/search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          organic: [
            {
              title: 'MegaStore Customer Service: Phone, Email, Contacts',
              link: 'https://www.pissedconsumer.com/megastore/RT-F.html',
              snippet: 'Call 1-800-555-0199 or email support@megastore.com for complaints.'
            },
            {
              title: 'Solara Linen — Organic Linen Bedding | Official Store',
              link: 'https://solaralinen.com/',
              snippet: 'Breathable organic linen bedding. Contact hello@solaralinen.com'
            }
          ]
        })
      };
    }
    if (url === 'https://solaralinen.com/') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => '<html><head><meta property="og:site_name" content="Solara Linen"><meta name="description" content="Stonewashed organic flax linen duvet covers and sheet sets."></head><body>Email hello@solaralinen.com · https://instagram.com/solaralinen</body></html>'
      };
    }
    if (url === 'https://solaralinen.com/products.json?limit=8') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({
          products: [
            { title: 'Stonewashed Flax Duvet Set', product_type: 'Linen Bedding', body_html: '<p>Breathable European flax linen that softens every wash.</p>', variants: [{ price: '210.00' }], tags: ['linen', 'duvet'] }
          ]
        })
      };
    }
    return { ok: false, status: 404, headers: new Headers(), text: async () => '' };
  };

  const env = loadEnv({ NODE_ENV: 'test', SERPER_API_KEY: 'test-key', START_CLEAN: 'true' });
  const store = new StateStore({ env, inMemory: true });
  const state = store.getState();

  const res = await runLiveLeadHunt({
    state,
    country: 'US',
    niche: 'Shopify Home Goods, Fitness & Beauty',
    maxLeads: 5,
    env,
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  });

  assert.equal(res.ok, true);
  assert.ok(!state.emailOutboxQueue.some((e) => /pissedconsumer|megastore/i.test(e.name + e.email)), 'Must NEVER ingest customer-service directory leads');
  const solara = state.emailOutboxQueue.find((e) => e.email === 'hello@solaralinen.com');
  assert.ok(solara, 'Must discover real Solara Linen storefront');
  assert.equal(solara.name, 'Solara Linen');
  assert.ok(solara.brandProfile?.products?.[0]?.name === 'Stonewashed Flax Duvet Set', 'Must persist real scraped Shopify product on outbox entry');
  assert.ok(!/Shopify Home Goods/i.test(solara.niche), `Niche must be specific, got: ${solara.niche}`);
});
