import crypto from 'node:crypto';
import { safeNumber } from '../lib/security.js';
import {
  buildSanitizedBrandProfile,
  checkBrandProfileNeedsManualReview,
  scrapeCompetitorIntelligence,
  validateAndNormalizeBrandProfile
} from './brandScraper.js';
import { deliverEmailWithRelayFailover } from './emailRotation.js';
import { buildTwoPageSampleFromPack, generateLockedTierPack } from './packGenerator.js';
import { TIER_MINIMUMS } from './qualityValidator.js';

const MAX_STORED_JOBS = 60;

function generateShareToken() {
  return `cs_${crypto.randomBytes(12).toString('hex')}`;
}

function normalizeTier(tier = 'STARTER') {
  const upper = String(tier || 'STARTER').trim().toUpperCase();
  return upper === 'PRO' ? 'PRO' : 'STARTER';
}

function normalizeMarket(marketMode = 'GLOBAL', currency = '') {
  const upper = String(marketMode || '').trim().toUpperCase();
  if (upper === 'INDIA' || upper === 'IN') return 'INDIA';
  if (upper === 'GLOBAL' || upper === 'US' || upper === 'UK' || upper === 'UAE') return 'GLOBAL';
  return String(currency || '').toUpperCase() === 'INR' ? 'INDIA' : 'GLOBAL';
}

function normalizeLanguageStyle(languageStyle = '', marketMode = 'GLOBAL') {
  const raw = String(languageStyle || '').trim().toLowerCase();
  if (raw === 'hinglish' || raw === 'hindi') return 'hinglish';
  if (raw === 'english_uk' || raw === 'uk') return 'english_uk';
  if (raw === 'english_in' || raw === 'indian_english') return 'english_in';
  if (raw === 'english_us' || raw === 'english' || raw === 'us') return 'english_us';
  return marketMode === 'INDIA' ? 'hinglish' : 'english_us';
}

/**
 * Optional Supabase PostgreSQL mirror (`generation_jobs` table from `migrations/001_generation_jobs.sql`).
 * Completely non-blocking & fail-safe when `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are not configured.
 */
async function syncJobToSupabase(job, env = {}, fetchFn = globalThis.fetch) {
  const baseUrl = String(env?.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!baseUrl || !serviceKey || typeof fetchFn !== 'function') return { synced: false };

  const row = {
    id: job.id,
    client_id: job.client_id || null,
    tier: job.tier,
    market_mode: job.market_mode,
    language_style: job.language_style,
    status: job.status,
    progress_percent: job.progress_percent,
    current_step: job.current_step,
    brand_profile_json: job.brand_profile_json || null,
    competitor_json: job.competitor_json || null,
    pack_content_json: job.pack_content_json || null,
    qa_report_json: job.qa_report_json || null,
    pdf_url: job.pdf_url || null,
    sample_pdf_url: job.sample_pdf_url || null,
    share_token: job.share_token,
    notify_email: job.notify_email || null,
    error_log: job.error_log || null
  };

  try {
    const res = await fetchFn(`${baseUrl}/rest/v1/generation_jobs?on_conflict=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify(row)
    });
    return { synced: res.ok, status: res.status };
  } catch (err) {
    return { synced: false, error: err?.message || 'Supabase mirror unavailable' };
  }
}

/**
 * Step 1 Pre-Generation Preview:
 * Scrapes storefront + 1–2 competitor URLs, sanitizes BrandProfile, and runs the strict
 * `checkBrandProfileNeedsManualReview` gate so the operator can inspect/edit fields before launching a job!
 */
export async function previewStorefrontAndCompetitors({
  website = '',
  competitorUrls = [],
  rawBrandName = '',
  niche = '',
  clientBrief = '',
  currency = 'USD',
  market = 'US',
  manualCompetitorNotes = '',
  env = {},
  fetchFn = globalThis.fetch,
  lookupFn
}) {
  const brandProfile = await buildSanitizedBrandProfile({
    rawBrandName,
    website,
    clientBrief,
    fallbackNiche: niche,
    market,
    currency,
    env,
    fetchFn,
    lookupFn
  });

  const reviewCheck = checkBrandProfileNeedsManualReview({
    rawBrandName: rawBrandName || brandProfile.brand_name,
    website,
    profile: brandProfile
  });

  const cleanCompUrls = (Array.isArray(competitorUrls) ? competitorUrls : String(competitorUrls || '').split(/[\n,]+/))
    .map((u) => String(u || '').trim())
    .filter(Boolean)
    .slice(0, 2);

  const competitorIntelligence = await scrapeCompetitorIntelligence(cleanCompUrls, {
    fetchFn,
    lookupFn,
    currencyHint: brandProfile.currency || currency,
    manualNotes: manualCompetitorNotes
  });

  return {
    ok: true,
    brandProfile,
    needsManualReview: reviewCheck.needsManualReview,
    reviewReasons: reviewCheck.reasons,
    competitorIntelligence,
    skuCountFound: brandProfile.products?.length || 0,
    tierTargets: {
      STARTER: TIER_MINIMUMS.STARTER,
      PRO: TIER_MINIMUMS.PRO
    }
  };
}

function sanitizeJobSummary(job) {
  if (!job) return null;
  const pack = job.pack_content_json || null;
  return {
    id: job.id,
    clientId: job.client_id || null,
    tier: job.tier,
    marketMode: job.market_mode,
    languageStyle: job.language_style,
    status: job.status,
    progressPercent: job.progress_percent,
    currentStep: job.current_step,
    brandName: job.brand_profile_json?.brand_name || pack?.clientName || job.raw_brand_name || '',
    niche: job.brand_profile_json?.niche || pack?.niche || '',
    shareToken: job.share_token,
    portalUrl: `/pack/${job.share_token}`,
    pdfUrl: job.pdf_url || `/pack/${job.share_token}/pdf`,
    samplePdfUrl: job.sample_pdf_url || `/pack/${job.share_token}/sample.pdf`,
    counts: pack?.counts || null,
    qaReport: job.qa_report_json || null,
    needsManualReview: Boolean(job.needs_manual_review),
    reviewReasons: job.review_reasons || [],
    notifyEmail: job.notify_email || '',
    errorLog: job.error_log || null,
    createdAt: job.created_at,
    updatedAt: job.updated_at
  };
}

export function getJobById(store, jobId) {
  const jobs = store?.getState()?.generationJobs || [];
  return jobs.find((j) => j.id === jobId) || null;
}

export function getJobByShareToken(store, shareToken) {
  const clean = String(shareToken || '').trim();
  if (!clean) return null;
  const jobs = store?.getState()?.generationJobs || [];
  return jobs.find((j) => j.share_token === clean) || null;
}

export function listJobs(store, limit = 30) {
  const jobs = store?.getState()?.generationJobs || [];
  return jobs.slice(0, safeNumber(limit, 30, { min: 1, max: 100 })).map(sanitizeJobSummary);
}

/**
 * Core asynchronous worker that executes a queued generation job cleanly without blocking HTTP requests.
 */
async function executeGenerationJob({
  store,
  env,
  jobId,
  payload,
  fetchFn = globalThis.fetch,
  lookupFn
}) {
  let lastSavedPct = -1;
  let lastSavedStatus = '';

  const persistJobPatch = async (patch, { forceSync = false } = {}) => {
    const now = new Date().toISOString();
    let updatedJob = null;
    store.update((draft) => {
      if (!Array.isArray(draft.generationJobs)) draft.generationJobs = [];
      const target = draft.generationJobs.find((j) => j.id === jobId);
      if (!target) return;
      Object.assign(target, patch, { updated_at: now });
      updatedJob = target;
    });
    if (updatedJob && forceSync) {
      await syncJobToSupabase(updatedJob, env, fetchFn);
    }
    return updatedJob;
  };

  try {
    const state = store.getState();
    const settings = state.settings || {};
    const tier = normalizeTier(payload.tier);
    const marketMode = normalizeMarket(payload.marketMode, payload.currency);
    const languageStyle = normalizeLanguageStyle(payload.languageStyle || payload.language, marketMode);
    const currency = marketMode === 'INDIA' ? 'INR' : 'USD';
    const website = String(payload.website || '').trim();
    const rawBrandName = String(payload.brandName || payload.clientName || '').trim();
    const clientBrief = String(payload.clientBrief || '').trim();
    const apiKey = String(payload.apiKey || settings.geminiApiKey || env?.GEMINI_API_KEY || '').trim();
    const model = String(payload.model || settings.geminiModel || env?.GEMINI_MODEL || 'gemini-2.5-flash').trim();

    await persistJobPatch({
      status: 'scraping',
      progress_percent: 6,
      current_step: 'Validating & sanitizing brand storefront catalog...'
    }, { forceSync: true });

    // Step 1: Resolve or scrape strict BrandProfile
    let brandProfile = null;
    if (payload.brandProfile && typeof payload.brandProfile === 'object') {
      brandProfile = validateAndNormalizeBrandProfile(payload.brandProfile, {
        rawBrandName: payload.brandProfile.brand_name || rawBrandName,
        fallbackNiche: payload.brandProfile.niche || payload.niche || '',
        clientBrief,
        currency,
        market: marketMode === 'INDIA' ? 'IN' : 'US'
      });
    } else {
      brandProfile = await buildSanitizedBrandProfile({
        rawBrandName,
        website,
        clientBrief,
        fallbackNiche: payload.niche || '',
        market: marketMode === 'INDIA' ? 'IN' : 'US',
        currency,
        env: { ...env, GEMINI_API_KEY: apiKey, GEMINI_MODEL: model },
        fetchFn,
        lookupFn
      });
    }

    // Strict Junk / Directory Abort Guard unless operator explicitly confirmed manual override!
    const reviewCheck = checkBrandProfileNeedsManualReview({
      rawBrandName: rawBrandName || brandProfile.brand_name,
      website,
      profile: brandProfile
    });

    if (reviewCheck.needsManualReview && !payload.approvedBrandProfile) {
      await persistJobPatch({
        status: 'needs_manual_review',
        progress_percent: 12,
        current_step: 'Paused: Brand profile failed junk/directory safety filter — operator review required.',
        brand_profile_json: brandProfile,
        needs_manual_review: true,
        review_reasons: reviewCheck.reasons,
        error_log: reviewCheck.reasons.join(' | ')
      }, { forceSync: true });
      return getJobById(store, jobId);
    }

    // Step 2: Competitor Spy Teardown (1–2 real competitor URLs OR transparent Niche Benchmark)
    await persistJobPatch({
      status: 'scraping',
      progress_percent: 15,
      current_step: tier === 'PRO'
        ? 'Running Competitor Spy intelligence scan...'
        : 'Locking sanitized BrandProfile & product matrix...',
      brand_profile_json: brandProfile
    });

    const compUrls = (Array.isArray(payload.competitorUrls) ? payload.competitorUrls : String(payload.competitorUrls || '').split(/[\n,]+/))
      .map((u) => String(u || '').trim())
      .filter(Boolean)
      .slice(0, 2);

    const competitorData = payload.competitorData || await scrapeCompetitorIntelligence(compUrls, {
      fetchFn,
      lookupFn,
      currencyHint: currency,
      manualNotes: String(payload.manualCompetitorNotes || '').trim()
    });

    await persistJobPatch({
      status: 'generating',
      progress_percent: 20,
      current_step: `Launching micro-batched ${tier} pack generation...`,
      competitor_json: competitorData
    });

    // Step 3: Micro-Batched Generation + Pre-Delivery QA & Auto-Heal Gate (`<= 35%` similarity, exact minimums)
    const plans = state.plans || [];
    const matchingPlan = plans.find((p) => p.tier === tier && p.currency === currency)
      || plans.find((p) => p.id === payload.planId)
      || {
        id: `${currency.toLowerCase()}-${tier.toLowerCase()}`,
        tier,
        currency,
        name: tier === 'PRO'
          ? (currency === 'INR' ? 'PRO AI Sales-Booster OS (₹1,499)' : 'PRO AI Revenue & Growth OS ($199)')
          : (currency === 'INR' ? 'STARTER AI Sales-Booster Pack (₹999)' : 'STARTER AI Sales Accelerator ($99)'),
        price: tier === 'PRO' ? (currency === 'INR' ? 1499 : 199) : (currency === 'INR' ? 999 : 99)
      };

    const activeDirective = (state.strategyBriefs || [])[0] || null;
    const pack = await generateLockedTierPack({
      brandProfile,
      competitorData,
      tier,
      marketMode,
      languageStyle,
      plan: matchingPlan,
      directive: activeDirective,
      customAddons: Array.isArray(payload.customAddons) ? payload.customAddons : [],
      apiKey: payload.forceZeroKey ? '' : apiKey,
      model,
      timeoutMs: safeNumber(payload.timeoutMs, 24000, { min: 3000, max: 60000 }),
      enforceStrictLlm: Boolean(payload.enforceStrictLlm),
      fetchFn,
      onProgress: (pct, stepLabel) => {
        const mappedPct = Math.min(94, Math.max(20, Math.round(20 + pct * 0.74)));
        const nextStatus = pct >= 94 ? 'validating' : 'generating';
        if (mappedPct - lastSavedPct >= 6 || nextStatus !== lastSavedStatus) {
          lastSavedPct = mappedPct;
          lastSavedStatus = nextStatus;
          persistJobPatch({
            status: nextStatus,
            progress_percent: mappedPct,
            current_step: stepLabel
          }).catch(() => {});
        }
      }
    });

    // Build 2-Page Free Sample Teaser metadata right alongside full pack
    const samplePack = buildTwoPageSampleFromPack(pack);
    const currentJob = getJobById(store, jobId);
    const shareToken = currentJob?.share_token || generateShareToken();
    const pdfUrl = `/pack/${shareToken}/pdf`;
    const samplePdfUrl = `/pack/${shareToken}/sample.pdf`;

    // Step 4: Persist completed pack, QA report & attach to CRM client (if linked)
    const completedJob = await persistJobPatch({
      status: 'completed',
      progress_percent: 100,
      current_step: `Ready! ${tier} pack verified (${pack.qualityAudit.totalItemsAudited} assets, ${Math.round(pack.qualityAudit.maxPairwiseSimilarity * 100)}% max similarity, 0 leaks).`,
      brand_profile_json: brandProfile,
      competitor_json: competitorData,
      pack_content_json: pack,
      sample_pack_json: samplePack,
      qa_report_json: pack.qualityAudit,
      pdf_url: pdfUrl,
      sample_pdf_url: samplePdfUrl,
      error_log: null
    }, { forceSync: true });

    if (payload.clientId) {
      store.update((draft) => {
        const crm = (draft.crmClients || []).find((c) => c.id === payload.clientId);
        if (crm) {
          crm.brandProfile = brandProfile;
          crm.fulfillmentPack = pack;
          crm.packShareToken = shareToken;
          crm.packJobId = jobId;
          crm.deliverablesSummary = `${tier} Pack Ready (${pack.counts.reelsScripts} Reels, ${pack.counts.captions} Captions, ${pack.counts.paidAds} Ads, ${pack.counts.croDescriptions} CRO, ${pack.counts.dmScripts} DMs)`;
          if (crm.serviceStatus === 'Brief Pending' || crm.serviceStatus === 'Generating') {
            crm.serviceStatus = 'Ready for Demo';
          }
        }
      });
    }

    // Step 5: Optional Completion Email Notification (strictly in LIVE mode when notifyEmail provided)
    const notifyEmail = String(payload.notifyEmail || '').trim();
    const isLive = Boolean(state.appMode === 'live');
    if (notifyEmail && isLive && payload.sendCompletionEmail !== false) {
      const publicOrigin = String(env?.PUBLIC_BASE_URL || settings.publicBaseUrl || '').trim().replace(/\/+$/, '');
      const portalFullUrl = `${publicOrigin}/pack/${shareToken}`;
      const pdfFullUrl = `${publicOrigin}${pdfUrl}`;
      const fromInbox = (state.emailInboxes || []).find((i) => i.status === 'Active')?.email || env?.SMTP_USER || 'hello@contentstudio.ai';

      await deliverEmailWithRelayFailover({
        fromEmail: fromInbox,
        fromName: settings.agencyName || 'Content Studio',
        toEmail: notifyEmail,
        subject: `Your ${brandProfile.brand_name} ${tier} AI Sales-Booster Pack is Ready`,
        body: [
          `Hi there,`,
          ``,
          `Your custom ${tier} AI Sales-Booster Pack for ${brandProfile.brand_name} has passed our automated Quality Assurance Gate (0 leaks, 100% locked deliverable counts).`,
          ``,
          `Open your 1-Click Copy Client Portal: ${portalFullUrl}`,
          `Download Luxury Copy-Paste PDF: ${pdfFullUrl}`,
          ``,
          `— ${settings.agencyName || 'Content Studio'}`
        ].join('\n'),
        env,
        simulate: false,
        fetchFn
      }).catch(() => {});
    }

    return completedJob;
  } catch (err) {
    const failedJob = await persistJobPatch({
      status: 'failed',
      current_step: `Generation halted: ${err?.message || 'Unexpected error'}`,
      error_log: err?.message || String(err)
    }, { forceSync: true });
    return failedJob;
  }
}

/**
 * Starts a non-blocking async pack generation job and immediately returns the `generation_jobs` descriptor
 * so HTTP callers receive `202 Accepted` in milliseconds (zero Render/Vercel timeout risk!).
 */
export async function startPackGenerationJob({
  store,
  env = {},
  payload = {},
  fetchFn = globalThis.fetch,
  lookupFn,
  runSyncForTest = false
}) {
  const tier = normalizeTier(payload.tier);
  const marketMode = normalizeMarket(payload.marketMode, payload.currency);
  const languageStyle = normalizeLanguageStyle(payload.languageStyle || payload.language, marketMode);
  const id = crypto.randomUUID();
  const shareToken = generateShareToken();
  const now = new Date().toISOString();

  const initialJob = {
    id,
    client_id: payload.clientId || null,
    raw_brand_name: String(payload.brandName || payload.clientName || payload.brandProfile?.brand_name || '').trim(),
    website: String(payload.website || '').trim(),
    tier,
    market_mode: marketMode,
    language_style: languageStyle,
    status: 'queued',
    progress_percent: 2,
    current_step: 'Queued for async background generation...',
    brand_profile_json: payload.brandProfile || null,
    competitor_json: payload.competitorData || null,
    pack_content_json: null,
    sample_pack_json: null,
    qa_report_json: null,
    pdf_url: `/pack/${shareToken}/pdf`,
    sample_pdf_url: `/pack/${shareToken}/sample.pdf`,
    share_token: shareToken,
    notify_email: String(payload.notifyEmail || '').trim() || null,
    needs_manual_review: false,
    review_reasons: [],
    error_log: null,
    created_at: now,
    updated_at: now
  };

  store.update((draft) => {
    if (!Array.isArray(draft.generationJobs)) draft.generationJobs = [];
    draft.generationJobs.unshift(initialJob);
    if (draft.generationJobs.length > MAX_STORED_JOBS) {
      draft.generationJobs.length = MAX_STORED_JOBS;
    }
  });

  syncJobToSupabase(initialJob, env, fetchFn).catch(() => {});

  if (runSyncForTest) {
    const done = await executeGenerationJob({ store, env, jobId: id, payload, fetchFn, lookupFn });
    return {
      ok: done?.status === 'completed',
      job: sanitizeJobSummary(done),
      rawJob: done
    };
  }

  setImmediate(() => {
    executeGenerationJob({ store, env, jobId: id, payload, fetchFn, lookupFn }).catch((err) => {
      console.error(`[JobRunner] Unhandled job error (${id}):`, err?.message || err);
    });
  });

  return {
    ok: true,
    job: sanitizeJobSummary(initialJob),
    rawJob: initialJob
  };
}
