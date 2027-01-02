import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import {
  buildSanitizedBrandProfile,
  checkBrandProfileNeedsManualReview,
  expandCatalogToExactCount,
  scrapeCompetitorIntelligence
} from '../server/services/brandScraper.js';
import {
  callGeminiStructuredWithRetry,
  generateLockedTierPack
} from '../server/services/packGenerator.js';
import { TIER_MINIMUMS } from '../server/services/qualityValidator.js';

function hasPoppler() {
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore' });
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function startTestServer({ fetchFn } = {}) {
  const app = createApp({
    inMemory: true,
    env: { NODE_ENV: 'test', GEMINI_API_KEY: '', UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '' },
    fetchFn
  });
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address();
  return {
    app,
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

async function pollJobUntilDone(baseUrl, jobId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(jobId)}/status`);
    assert.equal(res.status, 200);
    const json = await res.json();
    if (['completed', 'failed', 'needs_manual_review'].includes(json.job?.status)) {
      return json.job;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Job ${jobId} did not finish within ${timeoutMs}ms`);
}

test('V4.1 Smart Scraper, Junk/Directory Abort Guard & Real Competitor Intelligence', async () => {
  // 1. Directory / Helpdesk / Support title MUST trigger manual review abort!
  const junkCheck = checkBrandProfileNeedsManualReview({
    rawBrandName: 'Acme Apparel Customer Service: Phone, Email, Contacts 1-800-555-0199',
    website: 'https://pissedconsumer.com/acme-apparel/customer-service.html',
    profile: {
      brand_name: 'Acme Apparel Customer Service Phone Email Contacts',
      niche: 'Customer Service',
      target_audience: 'Support'
    }
  });
  assert.equal(junkCheck.needsManualReview, true);
  assert.ok(junkCheck.reasons.length >= 2, 'Must explain exact junk/directory triggers');

  // 2. Clean Shopify storefront scraping (/products.json?limit=30) + Competitor scraping
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('vedabotanics.in/products.json')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          products: [
            { title: 'Bhringraj Scalp Elixir', product_type: 'Hair Oil', body_html: '<p>Cold-pressed Bhringraj and Amla oil for stubborn seasonal hair shedding.</p>', variants: [{ price: '699' }] },
            { title: 'Hibiscus Silk Shampoo', product_type: 'Shampoo', body_html: '<p>Sulfate-free Hibiscus botanical cleanser for dry frizzy strands.</p>', variants: [{ price: '549' }] },
            { title: 'Neem Wooden Comb', product_type: 'Comb', body_html: '<p>Hand-carved wide-tooth neem wood detangler preventing static breakage.</p>', variants: [{ price: '349' }] },
            { title: 'Rosemary Hair Mist', product_type: 'Scalp Tonic', body_html: '<p>Steam-distilled Rosemary hydrosol refreshing oily scalps cleanly.</p>', variants: [{ price: '499' }] }
          ]
        })
      };
    }
    if (u.includes('vedabotanics.in')) {
      return {
        ok: true,
        status: 200,
        text: async () => '<html><head><title>Veda Botanics | Ayurvedic Haircare</title><meta property="og:site_name" content="Veda Botanics" /><meta name="description" content="Pure cold-pressed Ayurvedic haircare crafted for Indian working women." /></head><body><h1>Pure Ayurvedic Haircare</h1></body></html>'
      };
    }
    if (u.includes('rivalherbs.in')) {
      return {
        ok: true,
        status: 200,
        text: async () => '<html><head><title>Rival Herbs Official Store</title></head><body><h1>Ancient Herbal Hair Oils</h1><div>Free Shipping above ₹799</div><div>₹599 ₹999 ₹1299</div><p>100% Natural Dermatologist Tested</p></body></html>'
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  const profile = await buildSanitizedBrandProfile({
    rawBrandName: 'Veda Botanics',
    website: 'https://vedabotanics.in',
    currency: 'INR',
    market: 'IN',
    fetchFn: mockFetch,
    lookupFn: publicLookup
  });
  assert.equal(profile.brand_name, 'Veda Botanics');
  assert.equal(profile.products.length, 4);
  assert.equal(profile.products[0].name, 'Bhringraj Scalp Elixir');

  // Real competitor scrape extracts real headline, pricing range & offer banner
  const compIntel = await scrapeCompetitorIntelligence(['https://rivalherbs.in'], {
    fetchFn: mockFetch,
    lookupFn: publicLookup,
    currencyHint: 'INR'
  });
  assert.equal(compIntel.mode, 'live_scraped_competitors');
  assert.equal(compIntel.competitors.length, 1);
  assert.match(compIntel.competitors[0].homepageHeadline, /Ancient Herbal Hair Oils/i);
  assert.match(compIntel.competitors[0].pricingRange, /₹599/);

  // No competitor URLs -> transparent Niche Benchmark disclaimer (ZERO fabricated URLs!)
  const benchIntel = await scrapeCompetitorIntelligence([], { currencyHint: 'USD' });
  assert.equal(benchIntel.mode, 'niche_benchmark');
  assert.equal(benchIntel.competitors.length, 0);
  assert.match(benchIntel.transparentDisclaimer, /No competitor URLs provided/i);

  // Zero-Hallucination Exact Count Rule: 4 real SKUs -> EXACTLY 30 real-product-derived slots!
  const expanded30 = expandCatalogToExactCount(profile, 30);
  assert.equal(expanded30.length, 30);
  const realNames = new Set(profile.products.map((p) => p.name));
  for (const slot of expanded30) {
    assert.ok(realNames.has(slot.product.name), `Slot ${slot.index} must derive strictly from real catalog SKU`);
  }
  assert.ok(expanded30.some((s) => s.slotType === 'PRIMARY_REAL_SKU'));
  assert.ok(expanded30.some((s) => s.slotType === 'REAL_SKU_BUNDLE'));
  assert.ok(expanded30.some((s) => s.slotType === 'GIFT_STARTER_KIT'));
  assert.ok(expanded30.some((s) => /^AB_/.test(s.slotType)));
  assert.ok(expanded30.some((s) => s.slotType === 'COLLECTION_PAGE'));
});

test('V4.2 E2E STARTER (India Hinglish ₹999) — Async 202 Job, Exact Counts, <=35% Similarity, Luxury PDF, 2-Page Sample PDF & 1-Click Copy Portal', async () => {
  const { server, baseUrl, close } = await startTestServer();
  assert.ok(server);
  try {
    const startRes = await fetch(`${baseUrl}/api/jobs/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Veda Botanics',
        tier: 'STARTER',
        marketMode: 'INDIA',
        languageStyle: 'hinglish',
        clientBrief: 'Cold-pressed Bhringraj Scalp Elixir (₹699), Hibiscus Silk Shampoo (₹549), Neem Wooden Comb (₹349), Rosemary Hair Mist (₹499). Pan-India UPI & COD.',
        brandProfile: {
          brand_name: 'Veda Botanics',
          niche: 'Ayurvedic Haircare',
          target_audience: 'Working women 24-38 dealing with hair fall',
          brand_tone: 'Warm, trustworthy, rooted in pure ingredients',
          currency: 'INR',
          products: [
            { name: 'Bhringraj Scalp Elixir', price: '₹699', key_ingredients_or_features: 'Cold-pressed Bhringraj & Amla oil', pain_point_solved: 'Stubborn seasonal hair shedding', usp: 'Zero mineral oil cold-infusion' },
            { name: 'Hibiscus Silk Shampoo', price: '₹549', key_ingredients_or_features: 'Sulfate-free Hibiscus cleanser', pain_point_solved: 'Dry frizzy strands after washing', usp: 'Gentle botanical lather' },
            { name: 'Neem Wooden Comb', price: '₹349', key_ingredients_or_features: 'Hand-carved wide-tooth neem wood', pain_point_solved: 'Static breakage from plastic combs', usp: 'Distributes natural scalp oils' },
            { name: 'Rosemary Hair Mist', price: '₹499', key_ingredients_or_features: 'Steam-distilled Rosemary hydrosol', pain_point_solved: 'Greasy midday scalp odor', usp: 'Lightweight non-sticky tonic' }
          ],
          real_revenue_leaks: ['Slow 0-3s Reel openings', 'Price DMs left without structured closing replies']
        },
        approvedBrandProfile: true
      })
    });

    assert.equal(startRes.status, 202, 'Async job launch MUST immediately return 202 Accepted');
    const started = await startRes.json();
    assert.ok(started.job?.id);
    assert.ok(started.job?.shareToken);

    const completed = await pollJobUntilDone(baseUrl, started.job.id);
    assert.equal(completed.status, 'completed', `Job failed: ${completed.errorLog}`);
    assert.equal(completed.progressPercent, 100);

    // Exact Hard Minimum Counts for STARTER
    const c = completed.counts;
    assert.ok(c.reelsScripts >= TIER_MINIMUMS.STARTER.reels);
    assert.ok(c.captions >= TIER_MINIMUMS.STARTER.captions);
    assert.ok(c.carousels >= TIER_MINIMUMS.STARTER.carousels);
    assert.ok(c.paidAds >= TIER_MINIMUMS.STARTER.paid_ads);
    assert.ok(c.dmScripts >= TIER_MINIMUMS.STARTER.dm_scripts);
    assert.ok(c.croDescriptions >= TIER_MINIMUMS.STARTER.product_descriptions);
    assert.equal(c.flashSaleDays, TIER_MINIMUMS.STARTER.flash_sale_days);

    // QA Gate Strict Assertions
    const qa = completed.qaReport;
    assert.equal(qa.passed, true);
    assert.equal(qa.countsVerified, true);
    assert.deepEqual(qa.deficits, []);
    assert.equal(qa.leaksRemaining, 0);
    assert.equal(qa.duplicateItemsDetected, 0);
    assert.ok(qa.maxPairwiseSimilarity <= 0.35, `Expected maxPairwiseSimilarity <= 0.35, got ${qa.maxPairwiseSimilarity}`);

    // 1. Verify Live 1-Click Copy Web View Portal (`/pack/:shareToken`)
    const portalRes = await fetch(`${baseUrl}${completed.portalUrl}`);
    assert.equal(portalRes.status, 200);
    const portalHtml = await portalRes.text();
    assert.match(portalHtml, /Veda Botanics/);
    assert.match(portalHtml, /Bhringraj Scalp Elixir/);
    assert.match(portalHtml, /packSearchInput/);
    assert.match(portalHtml, /packProductFilter/);
    assert.match(portalHtml, /Mark as Used/);
    assert.match(portalHtml, /Download Luxury PDF/);
    assert.match(portalHtml, /2-Page Free Sample PDF/);
    assert.ok(!portalHtml.includes('$(PAS)'), 'No LaTeX leakage in HTML portal');

    // 2. Verify Full Luxury PDF Download (`/pack/:shareToken/pdf`)
    const pdfRes = await fetch(`${baseUrl}${completed.pdfUrl}`);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-type') || '', /application\/pdf/);
    const fullPdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(fullPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    // 3. Verify 2-Page Free Sample Teaser PDF (`/pack/:shareToken/sample.pdf`)
    const sampleRes = await fetch(`${baseUrl}${completed.samplePdfUrl}`);
    assert.equal(sampleRes.status, 200);
    const samplePdfBuf = Buffer.from(await sampleRes.arrayBuffer());
    assert.equal(samplePdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    if (hasPoppler()) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-v4-starter-'));
      try {
        const samplePath = path.join(tmpDir, 'sample.pdf');
        const fullPath = path.join(tmpDir, 'starter.pdf');
        fs.writeFileSync(samplePath, samplePdfBuf);
        fs.writeFileSync(fullPath, fullPdfBuf);

        const sampleInfo = execFileSync('pdfinfo', [samplePath], { encoding: 'utf8' });
        assert.match(sampleInfo, /Pages:\s+2\b/, `2-Page Free Sample PDF MUST be strictly 2 pages! Got:\n${sampleInfo}`);
        const sampleText = execFileSync('pdftotext', [samplePath, '-'], { encoding: 'utf8' });
        assert.match(sampleText, /SAMPLE REEL #01/i);
        assert.match(sampleText, /SAMPLE REEL #02/i);
        assert.match(sampleText, /SAMPLE AD #01/i);
        assert.match(sampleText, /SAMPLE DM #01/i);
        assert.match(sampleText, /UPGRADE TO FULL LOCKED-TIER PACK/i);

        const fullText = execFileSync('pdftotext', [fullPath, '-'], { encoding: 'utf8' });
        assert.match(fullText, /REEL #15/);
        assert.match(fullText, /CAPTION #15/);
        assert.match(fullText, /CAROUSEL #05/);
        assert.match(fullText, /DM SCRIPT #10/);
        assert.match(fullText, /SALE DAY 7/);
        assert.ok(!/\$\(PAS\)|\\bullet/i.test(fullText), 'Zero LaTeX leakage in PDF text');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  } finally {
    await close();
  }
});

test('V4.3 E2E PRO (Global $199 & India ₹1,499) — All 10 Hard-Locked Deliverables, 30-SKU Catalog Expansion, <=35% Similarity & Compressed Pro PDF', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const startRes = await fetch(`${baseUrl}/api/jobs/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Lumen Craft Studio',
        tier: 'PRO',
        marketMode: 'GLOBAL',
        languageStyle: 'english_us',
        brandProfile: {
          brand_name: 'Lumen Craft Studio',
          niche: 'Minimalist Soy Candles',
          target_audience: 'Design-conscious homeowners 26-44',
          brand_tone: 'Refined, editorial, transparent',
          currency: 'USD',
          products: [
            { name: 'Cedar & Fig Vessel', price: '$38', key_ingredients_or_features: '100% American soy wax with crackling cedar wick', pain_point_solved: 'Sooty synthetic candles causing headaches', usp: '55-hour clean burn in reusable ceramic' },
            { name: 'Smoked Vetiver Jar', price: '$42', key_ingredients_or_features: 'Small-batch botanical vetiver & bergamot oils', pain_point_solved: 'Weak scent throw fading after one burn', usp: 'Phthalate-free studio fragrance' },
            { name: 'Brass Wick Trimmer', price: '$24', key_ingredients_or_features: 'Matte brushed brass precision shear', pain_point_solved: 'Mushrooming charred wicks', usp: 'Extends candle burn life cleanly' },
            { name: 'Amber Linen Room Spray', price: '$29', key_ingredients_or_features: 'Fine-mist amber & white tea botanical blend', pain_point_solved: 'Stale apartment air before guests arrive', usp: 'Instant room refresh without aerosols' }
          ],
          real_revenue_leaks: ['Zero 3-second scent storytelling hooks', 'No abandoned cart or VIP bundle recovery flows']
        },
        approvedBrandProfile: true
      })
    });
    assert.equal(startRes.status, 202);
    const started = await startRes.json();
    const completed = await pollJobUntilDone(baseUrl, started.job.id, 20000);
    assert.equal(completed.status, 'completed', `Pro job failed: ${completed.errorLog}`);

    // Verify ALL 10 Hard Minimum PRO Deliverable Locks!
    const c = completed.counts;
    assert.ok(c.reelsScripts >= 30);
    assert.ok(c.captions >= 30);
    assert.ok(c.carousels >= 15);
    assert.ok(c.paidAds >= 20);
    assert.ok(c.croDescriptions >= 30);
    assert.ok(c.faqs >= 10);
    assert.ok(c.emailWaFlows >= 14);
    assert.ok(c.dmScripts >= 25);
    assert.equal(c.calendarDays, 30);

    // Verify QA Gate across all 181 audited PRO assets
    const qa = completed.qaReport;
    assert.equal(qa.passed, true);
    assert.equal(qa.countsVerified, true);
    assert.deepEqual(qa.deficits, []);
    assert.equal(qa.leaksRemaining, 0);
    assert.equal(qa.duplicateItemsDetected, 0);
    assert.ok(qa.maxPairwiseSimilarity <= 0.35, `Expected PRO maxPairwiseSimilarity <= 0.35, got ${qa.maxPairwiseSimilarity}`);
    assert.equal(qa.verifiedCounts.website_cro_audit, true);
    assert.equal(qa.verifiedCounts.offer_psychology_blueprint, true);
    assert.equal(qa.verifiedCounts.ugc_review_templates, true);
    assert.equal(qa.verifiedCounts.hashtag_clusters, true);

    // Verify Compressed PRO Luxury PDF streams cleanly & stays compact
    const pdfRes = await fetch(`${baseUrl}${completed.pdfUrl}`);
    assert.equal(pdfRes.status, 200);
    const proPdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(proPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(proPdfBuf.length > 20000, 'Pro PDF must contain full 30+ pages of assets');

    if (hasPoppler()) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-v4-pro-'));
      try {
        const proPath = path.join(tmpDir, 'pro.pdf');
        fs.writeFileSync(proPath, proPdfBuf);
        const text = execFileSync('pdftotext', [proPath, '-'], { encoding: 'utf8' });
        assert.match(text, /REEL #30/);
        assert.match(text, /CAPTION #30/);
        assert.match(text, /CAROUSEL #15/);
        assert.match(text, /AD #20/);
        assert.match(text, /DM SCRIPT #25/);
        assert.match(text, /CRO #30/);
        assert.match(text, /FLOW #14/);
        assert.match(text, /Day 30:/);
        assert.match(text, /WEBSITE CRO/);
        assert.match(text, /OFFER OS/);
        assert.match(text, /UGC BRIEF/);
        assert.match(text, /HASHTAGS/);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // Verify PRO Portal HTML renders all PRO sections cleanly
    const portalRes = await fetch(`${baseUrl}${completed.portalUrl}`);
    assert.equal(portalRes.status, 200);
    const html = await portalRes.text();
    assert.match(html, /REEL #30/);
    assert.match(html, /CRO #30/);
    assert.match(html, /FLOW #14/);
    assert.match(html, /WEBSITE CRO/);
    assert.match(html, /OFFER OS/);
    assert.match(html, /UGC BRIEF/);
  } finally {
    await close();
  }
});

test('V4.4 Micro-Batch LLM 3x Retry + Exponential Backoff & Strict Fail-Loud Error Handling', async () => {
  // 1. Retries transient 429 twice, succeeds cleanly on 3rd attempt
  let attempts = 0;
  const retryFetch = async () => {
    attempts += 1;
    if (attempts < 3) {
      return { ok: false, status: 429, text: async () => 'Rate limit exceeded' };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true, attempt: attempts }) }] } }] })
    };
  };
  const result = await callGeminiStructuredWithRetry({
    apiKey: 'test-key',
    prompt: 'Return ok',
    maxRetries: 3,
    fetchFn: retryFetch
  });
  assert.equal(attempts, 3);
  assert.equal(result.ok, true);

  // 2. Permanent 500 across 3 attempts MUST fail loud under enforceStrictLlm: true (NEVER silently return static boilerplate!)
  const alwaysFailFetch = async () => ({ ok: false, status: 500, text: async () => 'Upstream LLM outage' });
  await assert.rejects(
    () => generateLockedTierPack({
      tier: 'STARTER',
      marketMode: 'GLOBAL',
      languageStyle: 'english_us',
      apiKey: 'live-strict-key',
      enforceStrictLlm: true,
      fetchFn: alwaysFailFetch,
      brandProfile: {
        brand_name: 'Kora Goods',
        niche: 'Leather Goods',
        target_audience: 'Minimalist commuters',
        currency: 'USD',
        products: [{ name: 'Slim Folio Wallet', price: '$58', key_ingredients_or_features: 'Full-grain leather', pain_point_solved: 'Bulky pockets', usp: 'Hand-stitched edges' }]
      }
    }),
    /LLM batch failed after 3 retries/i
  );
});
