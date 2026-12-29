import { computeContentHash, safeDivide, safeNumber } from '../lib/security.js';

/**
 * Computes organic Comment-to-DM conversion percentage safely (zero NaN / divide-by-zero).
 */
export function computeCommentToDmPct(reel) {
  const comments = safeNumber(reel?.comments, 0, { min: 0 });
  const dms = safeNumber(reel?.dmsTriggered, 0, { min: 0 });
  if (comments <= 0) return 0;
  return Number((safeDivide(dms * 100, comments, 0)).toFixed(1));
}

/**
 * Approves or re-locks the AI Reels & Ads growth module.
 * Enforces positive monthly budget before unlocking.
 */
export function setReelsApproval(state, { approved, monthlyBudgetInr, igCooldownDays } = {}) {
  const rg = state.reelsGrowth;
  if (monthlyBudgetInr !== undefined) {
    const budget = safeNumber(monthlyBudgetInr, -1);
    if (budget < 1000) {
      return { ok: false, status: 400, error: 'Monthly budget must be at least ₹1,000 before approving AI Reels & Ads.' };
    }
    rg.monthlyBudgetInr = Math.round(budget);
  }
  if (igCooldownDays !== undefined) {
    rg.igCooldownDays = safeNumber(igCooldownDays, 21, { min: 14, max: 30 });
  }

  rg.approved = Boolean(approved);
  rg.approvedAt = rg.approved ? new Date().toISOString() : null;

  rg.activityLog.unshift({
    at: new Date().toISOString(),
    level: rg.approved ? 'success' : 'warning',
    message: rg.approved
      ? `AI Reels & Ads APPROVED & STARTED with ₹${rg.monthlyBudgetInr.toLocaleString('en-IN')}/mo budget (IG recycle cooldown: ${rg.igCooldownDays}d, YT Shorts: 100% unique only).`
      : 'AI Reels & Ads LOCKED back to STANDBY. Zero AI video or ad spend allowed.'
  });
  rg.activityLog = rg.activityLog.slice(0, 40);

  return { ok: true, reelsGrowth: rg };
}

/**
 * Queues/posts a reel to YouTube Shorts or Instagram Reels enforcing strict platform rules:
 * - Hard blocked if `reelsGrowth.approved === false`
 * - YouTube Shorts: 100% Non-Repeating Unique AI Reels ONLY (videoId + contentHash dedup)
 * - Instagram Reels: Smart Repeat allowed ONLY after configurable cooldown (14-30 days)
 */
export function queueReelPost(state, { platform, videoId, title, nowMs = Date.now() } = {}) {
  const rg = state.reelsGrowth;
  if (!rg.approved) {
    return {
      ok: false,
      status: 403,
      code: 'MODULE_LOCKED',
      error: 'AI Reels & Ads is LOCKED (Standby). Enter a monthly budget and click Approve & Start before posting or generating AI reels.'
    };
  }

  const cleanPlatform = String(platform || '').toLowerCase();
  const catalogEntry = rg.reelsCatalog.find((r) => r.videoId === videoId);
  const resolvedId = String(videoId || catalogEntry?.videoId || '').trim();
  const resolvedTitle = String(title || catalogEntry?.title || '').trim();

  if (!resolvedId || !resolvedTitle) {
    return { ok: false, status: 400, code: 'INVALID_REEL', error: 'Both videoId and title are required.' };
  }

  const contentHash = catalogEntry?.contentHash || computeContentHash([resolvedId, resolvedTitle]);

  if (cleanPlatform === 'youtube' || cleanPlatform === 'youtube_shorts') {
    const duplicate = rg.youtubePostedRegistry.find(
      (item) => item.videoId.toLowerCase() === resolvedId.toLowerCase() || item.contentHash === contentHash
    );
    if (duplicate) {
      rg.activityLog.unshift({
        at: new Date(nowMs).toISOString(),
        level: 'error',
        message: `BLOCKED YouTube Short duplicate: ${resolvedId} (hash ${contentHash}) was already posted on ${duplicate.postedAt.slice(0, 10)}. YouTube Shorts requires 100% unique AI reels.`
      });
      rg.activityLog = rg.activityLog.slice(0, 40);
      return {
        ok: false,
        status: 409,
        code: 'YOUTUBE_DUPLICATE_BLOCKED',
        error: `YouTube Shorts policy guard: "${resolvedId}" (hash ${contentHash}) has already been posted. Only 100% unique non-repeating reels are allowed on YouTube Shorts.`
      };
    }

    const postedAt = new Date(nowMs).toISOString();
    rg.youtubePostedRegistry.unshift({ videoId: resolvedId, contentHash, title: resolvedTitle, postedAt });
    if (catalogEntry) {
      catalogEntry.ytPosted = true;
    } else {
      rg.reelsCatalog.unshift({
        videoId: resolvedId,
        contentHash,
        title: resolvedTitle,
        triggerKeyword: 'SAMPLE',
        views: 0,
        comments: 0,
        dmsTriggered: 0,
        promoted: false,
        lastIgPostedAt: null,
        ytPosted: true
      });
    }

    rg.activityLog.unshift({
      at: postedAt,
      level: 'success',
      message: `Posted unique YouTube Short ${resolvedId} (hash ${contentHash}): "${resolvedTitle}".`
    });
    rg.activityLog = rg.activityLog.slice(0, 40);
    return { ok: true, platform: 'youtube_shorts', videoId: resolvedId, contentHash, reelsGrowth: rg };
  }

  if (cleanPlatform === 'instagram' || cleanPlatform === 'instagram_reels') {
    const cooldownDays = safeNumber(rg.igCooldownDays, 21, { min: 14, max: 30 });
    const previousPosts = rg.instagramPostHistory
      .filter((item) => item.videoId.toLowerCase() === resolvedId.toLowerCase())
      .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());

    if (previousPosts.length > 0) {
      const lastMs = new Date(previousPosts[0].postedAt).getTime();
      const daysSince = (nowMs - lastMs) / (86400 * 1000);
      if (daysSince < cooldownDays) {
        const remaining = Math.ceil(cooldownDays - daysSince);
        rg.activityLog.unshift({
          at: new Date(nowMs).toISOString(),
          level: 'warning',
          message: `BLOCKED Instagram repeat for ${resolvedId}: posted ${Math.floor(daysSince)}d ago (cooldown ${cooldownDays}d, ${remaining}d left).`
        });
        rg.activityLog = rg.activityLog.slice(0, 40);
        return {
          ok: false,
          status: 409,
          code: 'IG_COOLDOWN_ACTIVE',
          error: `Instagram smart-repeat cooldown active for ${resolvedId}: ${remaining} day(s) remaining before safe recycling (cooldown set to ${cooldownDays} days).`
        };
      }
    }

    const postedAt = new Date(nowMs).toISOString();
    const isRecycle = previousPosts.length > 0;
    rg.instagramPostHistory.unshift({ videoId: resolvedId, title: resolvedTitle, postedAt, isRecycle });
    if (catalogEntry) {
      catalogEntry.lastIgPostedAt = postedAt;
    }

    rg.activityLog.unshift({
      at: postedAt,
      level: 'success',
      message: isRecycle
        ? `Smart-recycled top Instagram Reel ${resolvedId} after cooldown (${cooldownDays}d passed).`
        : `Posted new Instagram Reel ${resolvedId}: "${resolvedTitle}".`
    });
    rg.activityLog = rg.activityLog.slice(0, 40);
    return { ok: true, platform: 'instagram_reels', videoId: resolvedId, isRecycle, reelsGrowth: rg };
  }

  return { ok: false, status: 400, code: 'UNKNOWN_PLATFORM', error: 'Platform must be youtube_shorts or instagram_reels.' };
}

/**
 * Promotes an organic reel with Paid Ads ONLY if:
 * 1. `reelsGrowth.approved === true`
 * 2. Organic Comment-to-DM conversion is >= 10% (`minAdConversionPct`)
 */
export function promoteReelWithAds(state, { videoId } = {}) {
  const rg = state.reelsGrowth;
  if (!rg.approved) {
    return {
      ok: false,
      status: 403,
      code: 'MODULE_LOCKED',
      error: 'Paid Ads are strictly LOCKED while AI Reels & Ads is in Standby. Approve budget first.'
    };
  }

  const reel = rg.reelsCatalog.find((r) => r.videoId === videoId);
  if (!reel) {
    return { ok: false, status: 404, code: 'REEL_NOT_FOUND', error: `Reel ${videoId} not found.` };
  }

  const convPct = computeCommentToDmPct(reel);
  const threshold = safeNumber(rg.minAdConversionPct, 10, { min: 1, max: 100 });

  if (convPct < threshold) {
    rg.activityLog.unshift({
      at: new Date().toISOString(),
      level: 'warning',
      message: `BLOCKED Paid Ad boost on ${reel.videoId}: Comment-to-DM is ${convPct}% (must be >= ${threshold}%).`
    });
    rg.activityLog = rg.activityLog.slice(0, 40);
    return {
      ok: false,
      status: 422,
      code: 'CONVERSION_BELOW_THRESHOLD',
      error: `Paid Ads rule blocked ${reel.videoId}: organic Comment-to-DM is ${convPct}%, below the mandatory ${threshold}% threshold.`
    };
  }

  reel.promoted = true;
  rg.activityLog.unshift({
    at: new Date().toISOString(),
    level: 'success',
    message: `Promoted winning reel ${reel.videoId} (${convPct}% Comment-to-DM >= ${threshold}%) within ₹${rg.monthlyBudgetInr.toLocaleString('en-IN')}/mo budget.`
  });
  rg.activityLog = rg.activityLog.slice(0, 40);

  return { ok: true, reel, conversionPct: convPct, reelsGrowth: rg };
}
