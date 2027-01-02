import express from 'express';
import { getIntegrationStatus } from '../config/env.js';
import {
  getClientIp,
  isValidEmail,
  normalizeHandle,
  safeNumber,
  timingSafeEqualStr
} from '../lib/security.js';
import {
  buildInstantSample,
  buildOutreachPitch,
  ensureLeadPainPointBrief,
  findPlanOrFocus,
  generateCoachReply
} from '../services/aiCoach.js';
import {
  autoHealEmailSystem,
  collectPendingRealRecipients,
  deliverEmailWithRelayFailover,
  dispatchEmailBatch,
  dispatchFollowUpEmails,
  normalizeInboxStatuses,
  RECOMMENDED_MAX_DAILY_CAP,
  resetDailyInboxCaps,
  runAutoPilotCycle
} from '../services/emailRotation.js';
import {
  broadcastCollectiveDirective,
  calculateScaleMetrics,
  discoverWebsiteContactEmails,
  runExecutionAgent,
  runParallelHunt
} from '../services/agentsEngine.js';
import { diagnoseLeadPainPoints, runLiveLeadHunt } from '../services/leadHunter.js';
import { isValidCheckoutPaymentUrl } from '../services/cashfreeService.js';
import {
  buildClientPortalUrl,
  ensureClientPortalFields,
  initiateAdvancePayment,
  triggerAdvancePaidDemoFlow,
  triggerFinalPaidHandoverFlow
} from '../services/dealPipeline.js';
import {
  computeCrmKpis,
  exportCrmToCsv,
  recordDealWon,
  syncPlanChangesToCrm
} from '../services/crmService.js';
import {
  promoteReelWithAds,
  queueReelPost,
  setReelsApproval
} from '../services/reelsGuard.js';
import {
  buildTwoPagePreviewPack,
  formatDeliveryPackAsMarkdown,
  runServiceFulfillmentAgent
} from '../services/fulfillmentAgent.js';
import {
  resolveActiveMarketWindow,
  resolvePaymentConfigForMarket
} from '../services/marketScheduler.js';
import {
  generateLuxuryVectorPdfBuffer,
  renderLuxuryCopyViewHtml
} from '../services/pdfGenerator.js';
import {
  processCashfreeWebhook,
  processInstagramCommentWebhook,
  processNewLeadWebhook,
  processWhatsAppWebhook
} from './webhooks.js';

import { clearDemoData, DEFAULT_LAYOUT_WIDGETS, loadDemoData } from '../data/defaults.js';
import { getAllCircuitBreakerStatuses } from '../lib/circuitBreaker.js';
import {
  clearSessionCookie,
  hashPasswordArgon2id,
  requireRole,
  ROLES,
  setSessionCookie,
  signSessionToken,
  verifyPasswordArgon2id
} from '../services/authRbac.js';
import {
  createBackupSnapshot,
  getBackupPayloadById,
  listBackupSummaries,
  pingSupabase
} from '../services/supabaseBackup.js';
import { runMasterAgentCommand } from '../services/masterAgent.js';
import { buildTwoPageSampleFromPack } from '../services/packGenerator.js';
import {
  getJobById,
  listJobs,
  previewStorefrontAndCompetitors,
  startPackGenerationJob
} from '../services/jobRunner.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractSampleContentFromPack,
  findOutreachLogById,
  generateOutreachSamplePdf,
  queryOutreachInspector,
  recordOutreachLog
} from '../services/outreachInspector.js';
import { resolveEntityDetail } from '../services/entityDetails.js';

function paginateArray(items = [], { page = 1, limit = 25 } = {}) {
  const arr = Array.isArray(items) ? items : [];
  const safeLimit = safeNumber(limit, 25, { min: 1, max: 100 });
  const total = arr.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = safeNumber(page, 1, { min: 1, max: totalPages });
  const start = (safePage - 1) * safeLimit;
  return {
    items: arr.slice(start, start + safeLimit),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
      hasMore: safePage < totalPages
    }
  };
}

function buildFullPayload(state, env) {
  const inFocus = findPlanOrFocus(state.plans, null, 'INR');
  const glFocus = findPlanOrFocus(state.plans, null, 'USD');
  const avgInboxCap = state.inboxes.length > 0
    ? Math.round(state.inboxes.reduce((sum, i) => sum + safeNumber(i.dailyCap, 15, { min: 1 }), 0) / state.inboxes.length)
    : 35;

  const marketWindow = resolveActiveMarketWindow({ marketMode: state.settings?.marketMode || 'AUTO_TIMEZONE' });
  const inPay = resolvePaymentConfigForMarket({ settings: state.settings, env, currency: 'INR' });
  const glPay = resolvePaymentConfigForMarket({ settings: state.settings, env, currency: 'USD' });
  const hotLeadsCount = (state.leads || []).filter((l) => l.isHotLead).length;

  return {
    state,
    crmKpis: computeCrmKpis(state),
    marketWindow,
    hotLeadsCount,
    paymentWarnings: {
      inr: inPay.warning || '',
      usd: glPay.warning || ''
    },
    scaleMetrics: calculateScaleMetrics({
      targetClientsPerDay: state.settings.dailyClientGoal,
      conversionRatePct: state.settings.conversionRatePct,
      dailyCapPerInbox: Math.max(avgInboxCap, 35),
      focusPlanInrPrice: inFocus?.price || 999,
      focusPlanUsdPrice: glFocus?.price || 99
    }),
    integrations: getIntegrationStatus(env),
    backups: listBackupSummaries(state),
    circuitBreakers: getAllCircuitBreakerStatuses()
  };
}

export function createApiRouter({ store, env, cache = null, fetchFn = globalThis.fetch }) {
  const router = express.Router();

  // Express 4 async-safety guard: catches any thrown/rejected promise in ALL routes cleanly as JSON (zero process crashes)
  for (const method of ['get', 'post', 'put', 'delete', 'patch']) {
    const orig = router[method].bind(router);
    router[method] = (pathArg, ...handlers) => orig(
      pathArg,
      ...handlers.map((fn) => (typeof fn === 'function' && fn.length < 4
        ? (req, res, next) => {
            try {
              return Promise.resolve(fn(req, res, next)).catch(next);
            } catch (syncErr) {
              return next(syncErr);
            }
          }
        : fn))
    );
  }

  // =========================================================================
  // HEALTH CHECK (200 OK with Redis, Supabase, Schema & Circuit Breaker Checks)
  // =========================================================================
  router.get('/health', async (_req, res) => {
    const schemaCheck = typeof store.validateSchema === 'function' ? store.validateSchema() : { ok: true, recovered: false };
    const state = store.getState();
    const marketWindow = resolveActiveMarketWindow({ marketMode: state.settings?.marketMode || 'AUTO_TIMEZONE' });
    const [redisCheck, supabaseCheck] = await Promise.all([
      cache ? cache.ping() : Promise.resolve({ configured: false, ok: true, mode: 'memory_fallback', latencyMs: 0 }),
      pingSupabase({ env, fetchFn })
    ]);
    res.status(200).json({
      ok: true,
      app: 'Content Studio — Hybrid OS',
      version: '3.0',
      env: env.NODE_ENV,
      appMode: state.settings?.appMode || 'demo',
      marketWindow,
      hotLeadsCount: (state.leads || []).filter((l) => l.isHotLead).length,
      uptimeSeconds: Math.round(process.uptime()),
      directiveId: state.strategyDirective?.id,
      inboxCount: state.inboxes.length,
      pendingRealEmails: collectPendingRealRecipients(state, 500).length,
      checks: {
        redis: redisCheck,
        supabase: supabaseCheck,
        stateSchema: schemaCheck,
        circuitBreakers: getAllCircuitBreakerStatuses()
      },
      autoPilot: {
        enabled: Boolean(state.autoPilot?.enabled),
        autoHuntEnabled: state.autoPilot?.autoHuntEnabled !== false,
        autoFollowUpEnabled: state.autoPilot?.autoFollowUpEnabled !== false,
        autoReplyEnabled: state.autoPilot?.autoReplyEnabled !== false,
        intervalMinutes: state.autoPilot?.intervalMinutes || 15,
        batchSizePerRun: state.autoPilot?.batchSizePerRun || 3,
        totalAutoSent: state.autoPilot?.totalAutoSent || 0,
        totalFollowUpsSent: state.autoPilot?.totalFollowUpsSent || 0,
        totalAutoHunted: state.autoPilot?.totalAutoHunted || 0,
        lastRunAt: state.autoPilot?.lastRunAt || null,
        lastRunSummary: state.autoPilot?.lastRunSummary || ''
      },
      reelsLocked: !state.reelsGrowth.approved,
      integrations: getIntegrationStatus(env)
    });
  });

  // =========================================================================
  // ARGON2ID AUTHENTICATION & RBAC SESSION ENDPOINTS
  // =========================================================================
  router.get('/auth/me', (req, res) => {
    res.json({
      ok: true,
      auth: req.auth || { authenticated: false, role: ROLES.CLIENT_PORTAL, passwordLockEnabled: false }
    });
  });

  router.post('/auth/login', async (req, res) => {
    const username = String(req.body?.username || env.ADMIN_USERNAME || 'admin').trim();
    const password = String(req.body?.password || '');
    const storedHash = String(env.ADMIN_PASSWORD_HASH || '').trim();
    if (!storedHash) {
      return res.status(400).json({
        ok: false,
        error: 'ADMIN_PASSWORD_HASH is not configured on the server yet. Generate an Argon2id hash via POST /api/auth/hash-password.'
      });
    }
    const valid = username === (env.ADMIN_USERNAME || 'admin') && await verifyPasswordArgon2id(storedHash, password);
    if (!valid) {
      return res.status(401).json({ ok: false, code: 'INVALID_CREDENTIALS', error: 'Invalid username or password.' });
    }
    const token = signSessionToken({ username, role: ROLES.ADMIN }, env);
    setSessionCookie(res, token, env);
    return res.json({ ok: true, token, role: ROLES.ADMIN, username });
  });

  router.post('/auth/logout', (_req, res) => {
    clearSessionCookie(res, env);
    res.json({ ok: true });
  });

  router.post('/auth/hash-password', requireRole(ROLES.ADMIN), async (req, res) => {
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
    }
    const hash = await hashPasswordArgon2id(password);
    return res.json({ ok: true, algorithm: 'argon2id', hash });
  });

  // =========================================================================
  // REDIS-CACHED FAST READ ENDPOINTS (30–300s TTL · Auto-Invalidated on Writes)
  // =========================================================================
  router.get('/state/summary', async (_req, res) => {
    const cacheKey = 'cs:cache:state:summary';
    if (cache) {
      const hit = await cache.getJson(cacheKey);
      if (hit) {
        res.setHeader('X-Cache', 'HIT');
        return res.json(hit);
      }
    }
    const state = store.getState();
    const payload = {
      ok: true,
      updatedAt: state.updatedAt,
      appMode: state.settings?.appMode || 'demo',
      activeCurrency: state.settings?.activeCurrency || 'INR',
      crmKpis: computeCrmKpis(state),
      counts: {
        leads: (state.leads || []).length,
        crmClients: (state.crmClients || []).length,
        inboxes: (state.inboxes || []).length,
        outboxPending: (state.emailOutboxQueue || []).filter((x) => x.status === 'Pending').length,
        webhooks: (state.webhookEvents || []).length
      },
      directiveId: state.strategyDirective?.id || 'DIR-001',
      cachedAt: new Date().toISOString()
    };
    if (cache) await cache.setJson(cacheKey, payload, 45);
    res.setHeader('X-Cache', 'MISS');
    return res.json(payload);
  });

  router.get('/analytics', async (_req, res) => {
    const cacheKey = 'cs:cache:analytics:snapshot';
    if (cache) {
      const hit = await cache.getJson(cacheKey);
      if (hit) {
        res.setHeader('X-Cache', 'HIT');
        return res.json(hit);
      }
    }
    const state = store.getState();
    const payload = {
      ok: true,
      crmKpis: computeCrmKpis(state),
      analyticsSeries: state.analyticsSeries || [],
      strategyDirective: state.strategyDirective || null,
      cachedAt: new Date().toISOString()
    };
    if (cache) await cache.setJson(cacheKey, payload, 60);
    res.setHeader('X-Cache', 'MISS');
    return res.json(payload);
  });

  // =========================================================================
  // PAGINATED COLLECTION ENDPOINTS (?page=&limit=&q= · Default 25/page)
  // =========================================================================
  router.get('/leads', (req, res) => {
    const q = String(req.query?.q || '').trim().toLowerCase();
    const status = String(req.query?.status || 'All').trim();
    const market = String(req.query?.market || 'ALL').trim().toUpperCase();
    let list = [...(store.getState().leads || [])];
    if (status && status !== 'All') {
      list = status === 'Hot' ? list.filter((l) => l.isHotLead) : list.filter((l) => l.status === status);
    }
    if (market === 'IN' || market === 'INR') list = list.filter((l) => l.currency === 'INR' || l.market === 'IN');
    if (market === 'GLOBAL' || market === 'USD') list = list.filter((l) => l.currency === 'USD');
    if (q) {
      list = list.filter((l) => `${l.name} ${l.handle} ${l.niche} ${l.email} ${l.channel}`.toLowerCase().includes(q));
    }
    return res.json({ ok: true, ...paginateArray(list, { page: req.query?.page, limit: req.query?.limit || 25 }) });
  });

  router.get('/crm', (req, res) => {
    const q = String(req.query?.q || '').trim().toLowerCase();
    const market = String(req.query?.market || 'ALL').trim().toUpperCase();
    let list = [...(store.getState().crmClients || [])];
    if (market === 'IN' || market === 'INR') list = list.filter((c) => c.currency === 'INR');
    if (market === 'GLOBAL' || market === 'USD') list = list.filter((c) => c.currency === 'USD');
    if (q) {
      list = list.filter((c) => `${c.name} ${c.handle} ${c.planName} ${c.clientEmail || ''}`.toLowerCase().includes(q));
    }
    return res.json({ ok: true, ...paginateArray(list, { page: req.query?.page, limit: req.query?.limit || 25 }) });
  });

  router.get('/email/outbox', (req, res) => {
    const q = String(req.query?.q || '').trim().toLowerCase();
    let list = [...(store.getState().emailOutboxQueue || [])];
    if (q) {
      list = list.filter((r) => `${r.email} ${r.name} ${r.niche} ${r.status}`.toLowerCase().includes(q));
    }
    return res.json({ ok: true, ...paginateArray(list, { page: req.query?.page, limit: req.query?.limit || 25 }) });
  });

  router.get('/webhooks/logs', (req, res) => {
    const list = [...(store.getState().webhookEvents || [])];
    return res.json({ ok: true, ...paginateArray(list, { page: req.query?.page, limit: req.query?.limit || 25 }) });
  });

  // =========================================================================
  // AUTOMATIC & 1-CLICK BACKUPS (7-Day Supabase Retention + Local Download)
  // =========================================================================
  router.get('/backups', requireRole(ROLES.ADMIN, ROLES.OPERATOR), (_req, res) => {
    res.json({ ok: true, backups: listBackupSummaries(store.getState()) });
  });

  router.post('/backups/run', requireRole(ROLES.ADMIN), async (_req, res) => {
    const result = await createBackupSnapshot({ store, env, trigger: 'manual', fetchFn });
    res.json({ ...result, backups: listBackupSummaries(store.getState()) });
  });

  router.get('/backups/:id/download', requireRole(ROLES.ADMIN), (req, res) => {
    const found = getBackupPayloadById(store.getState(), req.params.id);
    if (!found) return res.status(404).json({ ok: false, error: 'Backup snapshot not found.' });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="content-studio-backup-${found.id}.json"`);
    return res.send(JSON.stringify(found.payload, null, 2));
  });

  // Full state hydration
  router.get('/state', (_req, res) => {
    for (const c of store.getState().crmClients || []) ensureClientPortalFields(c);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/state/reset', requireRole(ROLES.ADMIN), (_req, res) => {
    const state = store.reset();
    res.json({ ok: true, ...buildFullPayload(state, env) });
  });

  // Safely inject sample/demo records (isDemo: true) WITHOUT overwriting genuine records
  router.post('/state/load-demo', requireRole(ROLES.ADMIN, ROLES.OPERATOR), (_req, res) => {
    const state = store.update((s) => loadDemoData(s, env));
    res.json({ ok: true, loaded: true, ...buildFullPayload(state, env) });
  });

  // Clear all demo/sample data cleanly while preserving user's settings, plans, and genuine (isDemo: false) records
  router.post('/state/clear-demo', requireRole(ROLES.ADMIN), (req, res) => {
    const wipeAllLeadsAndClients = Boolean(req.body?.wipeAll);
    const state = store.update((s) => clearDemoData(s, { wipeAllLeadsAndClients }));
    res.json({ ok: true, cleared: true, ...buildFullPayload(state, env) });
  });

  // Persist custom drag-and-drop dashboard layout, widget visibility, density & accent intensity
  router.put('/layout', (req, res) => {
    const body = req.body || {};
    const state = store.update((s) => {
      if (body.reset === true) {
        s.layoutConfig = {
          density: 'spacious',
          accentIntensity: 'normal',
          widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w }))
        };
        return s;
      }
      if (!s.layoutConfig) {
        s.layoutConfig = { density: 'spacious', accentIntensity: 'normal', widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w })) };
      }
      if (['compact', 'spacious'].includes(body.density)) {
        s.layoutConfig.density = body.density;
      }
      if (['normal', 'vibrant', 'minimal'].includes(body.accentIntensity)) {
        s.layoutConfig.accentIntensity = body.accentIntensity;
      }
      if (Array.isArray(body.widgets) && body.widgets.length > 0) {
        const knownMap = new Map(DEFAULT_LAYOUT_WIDGETS.map((w) => [w.id, w]));
        const nextWidgets = [];
        const seen = new Set();
        for (const item of body.widgets) {
          if (item && knownMap.has(item.id) && !seen.has(item.id)) {
            seen.add(item.id);
            nextWidgets.push({
              id: item.id,
              title: knownMap.get(item.id).title,
              visible: item.visible !== false
            });
          }
        }
        for (const def of DEFAULT_LAYOUT_WIDGETS) {
          if (!seen.has(def.id)) nextWidgets.push({ ...def });
        }
        s.layoutConfig.widgets = nextWidgets;
      }
      return s;
    });
    res.json({ ok: true, layoutConfig: state.layoutConfig, ...buildFullPayload(state, env) });
  });

  // Floating Master AI Co-Pilot & Control Agent (Text + Voice -> Diagnostics, Q&A & Live State/UI Actions)
  router.post('/agent/command', async (req, res) => {
    const command = String(req.body?.command || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
    const sessionApiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveApiKey = sessionApiKey || env.GEMINI_API_KEY;
    const state = store.getState();

    const result = await runMasterAgentCommand({
      command,
      state,
      env,
      history,
      apiKey: effectiveApiKey,
      model: env.GEMINI_MODEL,
      timeoutMs: env.GEMINI_TIMEOUT_MS,
      fetchFn
    });

    if (!result.ok) return res.status(result.status || 400).json(result);
    store.update(() => {});
    res.json({ ...result, ok: true, agent: result, ...buildFullPayload(store.getState(), env) });
  });

  // Runtime-only API credentials updater (kept strictly in process memory, NEVER written to disk or returned in plaintext)
  router.post('/integrations/runtime', requireRole(ROLES.ADMIN), (req, res) => {
    const body = req.body || {};
    const allowedKeys = [
      'GEMINI_API_KEY',
      'SERPER_API_KEY',
      'TAVILY_API_KEY',
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN',
      'SUPABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'APP_BASE_URL',
      'GAS_EMAIL_RELAY_URL',
      'GAS_EMAIL_RELAY_SECRET',
      'BREVO_API_KEY',
      'RESEND_API_KEY',
      'SMTP_HOST',
      'SMTP_USER',
      'SMTP_PASS',
      'CASHFREE_APP_ID',
      'CASHFREE_SECRET_KEY',
      'CASHFREE_ENV',
      'CASHFREE_API_VERSION',
      'CASHFREE_PAYMENT_LINK_BASE',
      'STRIPE_PAYMENT_LINK_URL',
      'WISE_PAYMENT_LINK_URL',
      'META_VERIFY_TOKEN',
      'META_APP_SECRET',
      'META_IG_ACCESS_TOKEN',
      'META_WA_ACCESS_TOKEN',
      'META_WA_PHONE_NUMBER_ID'
    ];
    const clearSet = new Set(Array.isArray(body.clearKeys) ? body.clearKeys : []);
    let updatedCount = 0;
    for (const key of allowedKeys) {
      if (clearSet.has(key)) {
        env[key] = '';
        updatedCount += 1;
        continue;
      }
      if (typeof body[key] === 'string') {
        const cleanVal = body[key].trim();
        if (key === 'CASHFREE_PAYMENT_LINK_BASE' && cleanVal.length > 0 && !isValidCheckoutPaymentUrl(cleanVal)) {
          return res.status(400).json({
            ok: false,
            error: 'Invalid Cashfree Fallback Link: do NOT paste merchant.cashfree.com or /webhook/cashfree here. Leave blank for automatic Cashfree API links, or paste a customer payment form URL (https://payments.cashfree.com/forms/...).'
          });
        }
        if (cleanVal.length > 0) {
          if (key === 'CASHFREE_ENV') {
            env[key] = cleanVal.toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
          } else {
            env[key] = key === 'UPSTASH_REDIS_REST_URL' || key === 'SUPABASE_URL' || key === 'APP_BASE_URL'
              ? cleanVal.replace(/\/+$/, '')
              : cleanVal;
          }
          updatedCount += 1;
        }
      }
    }
    if (body.SMTP_PORT !== undefined) {
      env.SMTP_PORT = safeNumber(body.SMTP_PORT, env.SMTP_PORT || 465, { min: 1, max: 65535 });
    }
    const emailKeysTouched = [
      'GAS_EMAIL_RELAY_URL',
      'GAS_EMAIL_RELAY_SECRET',
      'BREVO_API_KEY',
      'RESEND_API_KEY',
      'SMTP_HOST',
      'SMTP_USER',
      'SMTP_PASS'
    ].some((k) => typeof body[k] === 'string' && body[k].trim().length > 0);

    if (emailKeysTouched) {
      store.update((s) => {
        autoHealEmailSystem(s);
        for (const ib of (s.inboxes || [])) {
          ib.lastError = '';
        }
      });
    }

    res.json({
      ok: true,
      updatedCount,
      autoHealed: emailKeysTouched,
      integrations: getIntegrationStatus(env),
      ...buildFullPayload(store.getState(), env)
    });
  });

  // Update agency settings, Dual-Market Scheduler & Global Mode (Live vs Try/Demo)
  router.put('/settings', requireRole(ROLES.ADMIN), (req, res) => {
    const body = req.body || {};
    if (typeof body.cashfreeLinkBase === 'string' && body.cashfreeLinkBase.trim().length > 0 && !isValidCheckoutPaymentUrl(body.cashfreeLinkBase)) {
      return res.status(400).json({
        ok: false,
        error: 'Invalid Cashfree Fallback Link: do NOT paste merchant.cashfree.com or /webhook/cashfree here. Leave blank for automatic Cashfree API links, or paste a customer payment form URL (https://payments.cashfree.com/forms/...).'
      });
    }
    const state = store.update((s) => {
      if (typeof body.agencyName === 'string' && body.agencyName.trim()) {
        s.settings.agencyName = body.agencyName.trim().slice(0, 80);
      }
      if (typeof body.upiId === 'string' && body.upiId.trim()) {
        s.settings.upiId = body.upiId.trim().slice(0, 80);
      }
      if (typeof body.cashfreeLinkBase === 'string') {
        s.settings.cashfreeLinkBase = body.cashfreeLinkBase.trim().slice(0, 240);
      }
      if (['SANDBOX', 'PRODUCTION'].includes(String(body.cashfreeEnv || '').toUpperCase())) {
        s.settings.cashfreeEnv = String(body.cashfreeEnv).toUpperCase();
        env.CASHFREE_ENV = s.settings.cashfreeEnv;
      }
      if (typeof body.stripeLinkBase === 'string') {
        s.settings.stripeLinkBase = body.stripeLinkBase.trim().slice(0, 240);
      }
      if (typeof body.wiseLinkBase === 'string') {
        s.settings.wiseLinkBase = body.wiseLinkBase.trim().slice(0, 240);
      }
      if (['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'].includes(String(body.marketMode || '').toUpperCase())) {
        s.settings.marketMode = String(body.marketMode).toUpperCase();
        if (s.settings.marketMode === 'GLOBAL_USD') s.settings.activeCurrency = 'USD';
        if (s.settings.marketMode === 'INDIA_UPI') s.settings.activeCurrency = 'INR';
      }
      if (['INR', 'USD'].includes(body.activeCurrency)) {
        s.settings.activeCurrency = body.activeCurrency;
      }
      if (['demo', 'live'].includes(body.appMode)) {
        s.settings.appMode = body.appMode;
      }
      if (body.fxUsdToInr !== undefined) {
        s.settings.fxUsdToInr = safeNumber(body.fxUsdToInr, s.settings.fxUsdToInr, { min: 1, max: 500 });
      }
      if (body.dailyClientGoal !== undefined) {
        s.settings.dailyClientGoal = safeNumber(body.dailyClientGoal, 20, { min: 1, max: 500 });
      }
      if (body.weeklySprintGoal !== undefined) {
        s.settings.weeklySprintGoal = safeNumber(body.weeklySprintGoal, 10, { min: 1, max: 200 });
      }
      if (body.conversionRatePct !== undefined) {
        s.settings.conversionRatePct = safeNumber(body.conversionRatePct, 2.5, { min: 0.1, max: 100 });
      }
      if (['hinglish', 'english_us', 'english_uk'].includes(body.defaultLanguage)) {
        s.settings.defaultLanguage = body.defaultLanguage;
      }
      if (body.defaultEmailCap !== undefined) {
        s.settings.defaultEmailCap = safeNumber(body.defaultEmailCap, 15, { min: 1, max: 100 });
      }
      if (body.warmupRampEnabled !== undefined) {
        s.settings.warmupRampEnabled = Boolean(body.warmupRampEnabled);
      }
      if (body.enforceUkSpelling !== undefined) {
        s.settings.enforceUkSpelling = Boolean(body.enforceUkSpelling);
      }
      return s;
    });
    res.json({ ok: true, ...buildFullPayload(state, env) });
  });

  // =========================================================================
  // DYNAMIC PRICING MANAGER (INR + USD)
  // =========================================================================
  router.post('/plans', (req, res) => {
    const body = req.body || {};
    const currency = body.currency === 'USD' ? 'USD' : 'INR';
    const name = String(body.name || '').trim();
    const price = safeNumber(body.price, -1);
    const deliverables = String(body.deliverables || '').trim();

    if (!name || price <= 0 || !deliverables) {
      return res.status(400).json({ ok: false, error: 'Plan name, positive price (> 0), and deliverables are required.' });
    }

    const plan = store.update((s) => {
      const makeFocus = Boolean(body.isFocus);
      if (makeFocus) {
        for (const p of s.plans) {
          if (p.currency === currency) p.isFocus = false;
        }
      }
      const created = {
        id: `plan-${currency.toLowerCase()}-${Date.now()}`,
        currency,
        name: name.slice(0, 60),
        price: Math.round(price * 100) / 100,
        assetCount: safeNumber(body.assetCount, 20, { min: 1, max: 5000 }),
        deliverables: deliverables.slice(0, 220),
        bonus: String(body.bonus || 'FREE Hashtags + CTA Sheet').trim().slice(0, 140),
        deliveryHours: safeNumber(body.deliveryHours, 48, { min: 6, max: 720 }),
        edgeNote: String(body.edgeNote || '+10% extra copy vs competitors').trim().slice(0, 140),
        isFocus: makeFocus,
        isRetainer: Boolean(body.isRetainer)
      };
      s.plans.push(created);
      if (makeFocus) {
        broadcastCollectiveDirective(s, { focusMarket: currency === 'INR' ? 'IN' : 'ALL' });
      }
      return created;
    });

    res.status(201).json({ ok: true, plan, ...buildFullPayload(store.getState(), env) });
  });

  router.put('/plans/:id', (req, res) => {
    const body = req.body || {};
    const result = store.update((s) => {
      const plan = s.plans.find((p) => p.id === req.params.id);
      if (!plan) return { ok: false, status: 404, error: 'Plan not found.' };

      if (body.price !== undefined) {
        const nextPrice = safeNumber(body.price, -1);
        if (nextPrice <= 0) {
          return { ok: false, status: 400, error: 'Price must be a valid positive number (> 0).' };
        }
        plan.price = Math.round(nextPrice * 100) / 100;
      }
      if (typeof body.name === 'string' && body.name.trim()) plan.name = body.name.trim().slice(0, 60);
      if (typeof body.deliverables === 'string' && body.deliverables.trim()) {
        plan.deliverables = body.deliverables.trim().slice(0, 220);
      }
      if (typeof body.bonus === 'string') plan.bonus = body.bonus.trim().slice(0, 140);
      if (typeof body.edgeNote === 'string') plan.edgeNote = body.edgeNote.trim().slice(0, 140);
      if (body.assetCount !== undefined) plan.assetCount = safeNumber(body.assetCount, plan.assetCount, { min: 1, max: 5000 });
      if (body.deliveryHours !== undefined) plan.deliveryHours = safeNumber(body.deliveryHours, 48, { min: 6, max: 720 });
      if (body.isRetainer !== undefined) plan.isRetainer = Boolean(body.isRetainer);

      if (body.isFocus === true) {
        for (const p of s.plans) {
          if (p.currency === plan.currency) p.isFocus = p.id === plan.id;
        }
      }

      syncPlanChangesToCrm(s, plan);
      return { ok: true, plan };
    });

    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, plan: result.plan, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/plans/:id/focus', (req, res) => {
    const result = store.update((s) => {
      const target = s.plans.find((p) => p.id === req.params.id);
      if (!target) return { ok: false, status: 404, error: 'Plan not found.' };
      for (const p of s.plans) {
        if (p.currency === target.currency) {
          p.isFocus = p.id === target.id;
        }
      }
      broadcastCollectiveDirective(s, { focusMarket: target.currency === 'INR' ? 'IN' : 'ALL' });
      return { ok: true, plan: target };
    });

    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, plan: result.plan, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/plans/:id', (req, res) => {
    const result = store.update((s) => {
      const idx = s.plans.findIndex((p) => p.id === req.params.id);
      if (idx === -1) return { ok: false, status: 404, error: 'Plan not found.' };
      const target = s.plans[idx];
      const sameCurrency = s.plans.filter((p) => p.currency === target.currency);
      if (sameCurrency.length <= 1) {
        return { ok: false, status: 400, error: `At least one ${target.currency} plan must remain.` };
      }
      s.plans.splice(idx, 1);
      if (target.isFocus) {
        const replacement = s.plans.find((p) => p.currency === target.currency);
        if (replacement) replacement.isFocus = true;
      }
      return { ok: true };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  // =========================================================================
  // MANUAL OUTREACH QUEUE & AI NEGOTIATION COACH
  // =========================================================================
  router.post('/leads', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const handle = String(body.handle || '').trim();
    const email = String(body.email || '').trim();

    if (!name || !handle) {
      return res.status(400).json({ ok: false, error: 'Client name and handle/phone/ID are required.' });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: 'Invalid email address format.' });
    }

    const result = store.update((s) => {
      const norm = normalizeHandle(handle);
      const existing = s.leads.find((l) => normalizeHandle(l.handle) === norm);
      if (existing) {
        return { ok: false, status: 409, error: `Lead with handle "${handle}" already exists in queue.` };
      }
      const market = ['IN', 'US', 'UK', 'UAE', 'EU'].includes(String(body.market || '').toUpperCase())
        ? String(body.market).toUpperCase()
        : 'IN';
      const currency = body.currency === 'USD' || (body.currency !== 'INR' && market !== 'IN') ? 'USD' : 'INR';
      const plan = findPlanOrFocus(s.plans, body.planId, currency);
      const nowIso = new Date().toISOString();

      const lead = {
        id: `lead-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: name.slice(0, 80),
        niche: String(body.niche || 'D2C Brand').trim().slice(0, 80),
        channel: String(body.channel || 'Instagram Cold DM').trim(),
        handle: handle.slice(0, 120),
        email,
        market,
        currency,
        language: body.language || (market === 'IN' ? 'hinglish' : market === 'UK' ? 'english_uk' : 'english_us'),
        britishEnglish: Boolean(body.britishEnglish || market === 'UK' || body.language === 'english_uk'),
        planId: plan.id,
        status: 'Pending',
        stage: 1,
        isHotLead: Boolean(body.isHotLead),
        hotLeadReason: String(body.hotLeadReason || '').slice(0, 100),
        customAddons: Array.isArray(body.customAddons) ? body.customAddons : [],
        painPointBrief: null,
        lastClientReply: '',
        lastAiReply: '',
        isDemo: false,
        isSample: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      lead.painPointBrief = ensureLeadPainPointBrief(lead);
      s.leads.unshift(lead);
      return { ok: true, lead };
    });

    if (!result.ok) return res.status(result.status).json(result);
    res.status(201).json({ ok: true, lead: result.lead, ...buildFullPayload(store.getState(), env) });
  });

  // 2-Page Custom Brand Preview PDF for any Manual/Hunted Lead (1-click download/attach)
  router.get('/leads/:id/preview.pdf', async (req, res) => {
    const state = store.getState();
    const lead = state.leads.find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found.' });
    try {
      const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
      const previewPack = buildTwoPagePreviewPack({ lead, plan, directive: state.strategyDirective });
      const pdfBuf = await generateLuxuryVectorPdfBuffer({ pkg: previewPack, mode: 'preview', settings: state.settings });
      const safeFile = String(lead.name || 'lead').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lead';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${safeFile}-2page-preview.pdf"`);
      return res.status(200).send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to generate lead preview PDF.' });
    }
  });

  // On-demand Revenue-Leak Pain-Point Diagnosis for any lead
  router.post('/leads/:id/diagnose', async (req, res) => {
    const state = store.getState();
    const lead = state.leads.find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found.' });
    const sessionApiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveEnv = sessionApiKey ? { ...env, GEMINI_API_KEY: sessionApiKey } : env;
    const brief = await diagnoseLeadPainPoints({
      name: lead.name,
      niche: lead.niche,
      website: lead.website || '',
      description: lead.businessSummary || '',
      market: lead.market || 'IN',
      hasInstagram: lead.channel?.includes('Instagram'),
      hasWhatsapp: lead.channel?.includes('WhatsApp'),
      env: effectiveEnv,
      fetchFn
    });
    store.update((s) => {
      const target = s.leads.find((l) => l.id === lead.id);
      if (target) {
        target.painPointBrief = brief;
        target.updatedAt = new Date().toISOString();
      }
    });
    res.json({ ok: true, painPointBrief: brief, ...buildFullPayload(store.getState(), env) });
  });

  // Pin / Unpin HOT_LEAD manually (Human Takeover acknowledgement)
  router.post('/leads/:id/hot-toggle', (req, res) => {
    const result = store.update((s) => {
      const lead = s.leads.find((l) => l.id === req.params.id);
      if (!lead) return { ok: false, status: 404, error: 'Lead not found.' };
      lead.isHotLead = req.body?.isHotLead !== undefined ? Boolean(req.body.isHotLead) : !lead.isHotLead;
      if (lead.isHotLead) {
        lead.hotLeadReason = String(req.body?.reason || lead.hotLeadReason || 'Pinned for Takeover').slice(0, 100);
        lead.hotLeadAt = new Date().toISOString();
        const idx = s.leads.indexOf(lead);
        if (idx > 0) {
          s.leads.splice(idx, 1);
          s.leads.unshift(lead);
        }
      }
      lead.updatedAt = new Date().toISOString();
      return { ok: true, lead };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, lead: result.lead, ...buildFullPayload(store.getState(), env) });
  });

  router.put('/leads/:id', (req, res) => {
    const body = req.body || {};
    const result = store.update((s) => {
      const lead = s.leads.find((l) => l.id === req.params.id);
      if (!lead) return { ok: false, status: 404, error: 'Lead not found.' };

      if (body.planId) {
        const plan = s.plans.find((p) => p.id === body.planId);
        if (plan) {
          lead.planId = plan.id;
          lead.currency = plan.currency;
        }
      }
      const prevStatus = lead.status;
      if (['Pending', 'Sent', 'Negotiating', 'Closed Won'].includes(body.status)) {
        lead.status = body.status;
      }
      if (body.stage !== undefined) {
        lead.stage = safeNumber(body.stage, lead.stage, { min: 1, max: 5 });
      }
      if (typeof body.language === 'string') {
        lead.language = body.language;
        lead.britishEnglish = body.language === 'english_uk' || lead.market === 'UK';
      }
      if (typeof body.lastClientReply === 'string') lead.lastClientReply = body.lastClientReply;
      if (typeof body.lastAiReply === 'string') lead.lastAiReply = body.lastAiReply;
      lead.updatedAt = new Date().toISOString();

      if (prevStatus !== 'Sent' && lead.status === 'Sent') {
        const plan = findPlanOrFocus(s.plans, lead.planId, lead.currency);
        const pitchText = buildOutreachPitch({ lead, plan, variantIndex: 0 });
        recordOutreachLog(s, {
          sentAt: lead.updatedAt,
          leadId: lead.id,
          brandName: lead.name,
          recipientEmail: lead.email || '',
          handle: lead.handle,
          niche: lead.niche,
          market: lead.market,
          channel: 'Manual DM',
          sentFromInbox: lead.channel || 'Manual DM Queue',
          status: 'SENT',
          emailSubject: `${lead.channel || 'Manual DM'} Outreach — ${lead.name} (${plan?.name || 'Starter'})`,
          emailBody: pitchText,
          sampleType: lead.painPointBrief ? 'Pain-Point Audit + Copy' : 'Inline Free Sample Hook',
          painPointBrief: lead.painPointBrief || null,
          sampleContent: extractSampleContentFromPack(null, pitchText),
          isDemo: Boolean(lead.isDemo || lead.isSample)
        });
      }
      return { ok: true, lead };
    });

    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, lead: result.lead, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/leads/:id', (req, res) => {
    const result = store.update((s) => {
      const idx = s.leads.findIndex((l) => l.id === req.params.id);
      if (idx === -1) return { ok: false, status: 404, error: 'Lead not found.' };
      s.leads.splice(idx, 1);
      return { ok: true };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  // Live Gemini API + Automatic Zero-Cost Negotiation Engine Fallback (with Custom Add-On Upsell & Hot-Lead Pinning!)
  router.post('/ai/coach', async (req, res) => {
    const body = req.body || {};
    const state = store.getState();
    const existingLead = body.leadId ? state.leads.find((l) => l.id === body.leadId) : null;

    const leadContext = {
      ...(existingLead || {}),
      ...(body.lead || {}),
      planId: body.planId || existingLead?.planId || body.lead?.planId,
      language: body.language || existingLead?.language || state.settings.defaultLanguage,
      britishEnglish: Boolean(
        body.britishEnglish ??
        existingLead?.britishEnglish ??
        ((body.language || existingLead?.language) === 'english_uk')
      )
    };

    const sessionApiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveApiKey = sessionApiKey || env.GEMINI_API_KEY;

    const coachResult = await generateCoachReply({
      lead: leadContext,
      clientReply: body.clientReply || '',
      plans: state.plans,
      settings: state.settings,
      env,
      directive: state.strategyDirective,
      apiKey: effectiveApiKey,
      model: env.GEMINI_MODEL,
      timeoutMs: env.GEMINI_TIMEOUT_MS,
      fetchFn
    });

    if (existingLead) {
      store.update((s) => {
        const l = s.leads.find((item) => item.id === existingLead.id);
        if (l) {
          const nowIso = new Date().toISOString();
          l.lastClientReply = String(body.clientReply || '');
          l.lastAiReply = coachResult.reply;
          l.stage = coachResult.stage;
          if (l.status === 'Pending' || l.status === 'Sent') {
            l.status = 'Negotiating';
          }
          // Persist Custom Add-Ons & Upgrade Quote automatically for PDF fulfillment!
          if (Array.isArray(coachResult.customAddons) && coachResult.customAddons.length > 0) {
            const map = new Map((l.customAddons || []).map((a) => [a.key, a]));
            for (const a of coachResult.customAddons) map.set(a.key, a);
            l.customAddons = [...map.values()];
            if (coachResult.suggestedUpgradePrice) {
              l.customUpgradePrice = coachResult.suggestedUpgradePrice;
            }
            const linkedCrm = s.crmClients.find((c) => normalizeHandle(c.handle) === normalizeHandle(l.handle));
            if (linkedCrm) {
              linkedCrm.customAddons = [...l.customAddons];
              if (coachResult.suggestedUpgradePrice) linkedCrm.price = coachResult.suggestedUpgradePrice;
            }
          }
          // Pin HOT_LEAD to top on positive reply / price inquiry / add-on request
          if (coachResult.isHotLead) {
            l.isHotLead = true;
            l.hotLeadReason = coachResult.hotLeadReason || 'Active Reply';
            l.hotLeadAt = nowIso;
            const idx = s.leads.indexOf(l);
            if (idx > 0) {
              s.leads.splice(idx, 1);
              s.leads.unshift(l);
            }
          } else if (coachResult.intent === 'not_interested') {
            l.isHotLead = false;
          }
          l.updatedAt = nowIso;
        }
        const closerAgent = s.executionAgents.find((a) => a.id === 'exec-closer');
        if (closerAgent) {
          closerAgent.runsToday += 1;
          closerAgent.syncedDirectiveId = s.strategyDirective.id;
          closerAgent.lastRunAt = new Date().toISOString();
        }
      });
    }

    res.json({ ok: true, coach: coachResult, ...buildFullPayload(store.getState(), env) });
  });

  // Instant Free Sample Generator
  router.post('/ai/sample', (req, res) => {
    const body = req.body || {};
    const state = store.getState();
    const lead = body.leadId ? state.leads.find((l) => l.id === body.leadId) : (body.lead || {});
    const plan = findPlanOrFocus(state.plans, body.planId || lead?.planId, lead?.currency || state.settings.activeCurrency);
    const sample = buildInstantSample({ lead, plan });
    const pitch = buildOutreachPitch({ lead, plan, directive: state.strategyDirective, variantIndex: safeNumber(body.variantIndex, 0) });
    res.json({ ok: true, sample, pitch });
  });

  // =========================================================================
  // MULTI-INBOX ROTATION & MANDATORY AI AUTO-FAILOVER
  // =========================================================================
  router.post('/email/inboxes', (req, res) => {
    const body = req.body || {};
    const email = String(body.email || '').trim();
    const dailyCap = safeNumber(body.dailyCap, 15, { min: 1, max: 100 });

    if (!isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid sender email address.' });
    }

    const result = store.update((s) => {
      if (s.inboxes.some((i) => i.email.toLowerCase() === email.toLowerCase())) {
        return { ok: false, status: 409, error: `Inbox ${email} already exists.` };
      }
      const nextNum = s.inboxes.length + 1;
      const inbox = {
        id: `inbox-${Date.now()}`,
        label: String(body.label || `Inbox #${nextNum}`).trim(),
        email,
        provider: String(body.provider || 'Gmail Apps Script (HTTPS 443)').trim(),
        transport: String(body.transport || 'https_gas_relay'),
        dailyCap,
        sentToday: 0,
        health: 99,
        consecutiveFailures: 0,
        status: 'STANDBY QUEUE',
        cooldownUntil: null,
        lastError: ''
      };
      s.inboxes.push(inbox);
      normalizeInboxStatuses(s.inboxes);
      return {
        ok: true,
        inbox,
        warning: dailyCap > RECOMMENDED_MAX_DAILY_CAP
          ? `Warning: Daily cap ${dailyCap} exceeds the safe cold-email ceiling (${RECOMMENDED_MAX_DAILY_CAP}/day).`
          : ''
      };
    });

    if (!result.ok) return res.status(result.status).json(result);
    res.status(201).json({ ok: true, inbox: result.inbox, warning: result.warning, ...buildFullPayload(store.getState(), env) });
  });

  router.put('/email/inboxes/:id', (req, res) => {
    const body = req.body || {};
    const result = store.update((s) => {
      const inbox = s.inboxes.find((i) => i.id === req.params.id);
      if (!inbox) return { ok: false, status: 404, error: 'Inbox not found.' };
      if (body.email !== undefined) {
        const nextEmail = String(body.email || '').trim();
        if (!isValidEmail(nextEmail)) {
          return { ok: false, status: 400, error: 'Please enter a valid sender email address.' };
        }
        inbox.email = nextEmail;
      }
      if (body.dailyCap !== undefined) {
        inbox.dailyCap = safeNumber(body.dailyCap, inbox.dailyCap, { min: 1, max: 100 });
      }
      if (typeof body.provider === 'string' && body.provider.trim()) {
        inbox.provider = body.provider.trim();
      }
      normalizeInboxStatuses(s.inboxes);
      return {
        ok: true,
        inbox,
        warning: inbox.dailyCap > RECOMMENDED_MAX_DAILY_CAP
          ? `Warning: Cap ${inbox.dailyCap}/day is above the safe cold-email limit (${RECOMMENDED_MAX_DAILY_CAP}/day).`
          : ''
      };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, inbox: result.inbox, warning: result.warning, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/email/inboxes/:id', (req, res) => {
    const result = store.update((s) => {
      if (s.inboxes.length <= 1) {
        return { ok: false, status: 400, error: 'At least one sending inbox must remain.' };
      }
      const idx = s.inboxes.findIndex((i) => i.id === req.params.id);
      if (idx === -1) return { ok: false, status: 404, error: 'Inbox not found.' };
      s.inboxes.splice(idx, 1);
      normalizeInboxStatuses(s.inboxes);
      return { ok: true };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  // Bulk-replace demo emails with user's own real email list (one per line or array)
  router.post('/email/inboxes/replace-all', (req, res) => {
    const body = req.body || {};
    const rawList = Array.isArray(body.emails)
      ? body.emails
      : String(body.emailsText || '').split(/[\n,;]+/);
    const cleanEmails = [...new Set(rawList.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
    if (cleanEmails.length === 0) {
      return res.status(400).json({ ok: false, error: 'Please enter at least 1 valid email address.' });
    }
    const invalid = cleanEmails.filter((e) => !isValidEmail(e));
    if (invalid.length > 0) {
      return res.status(400).json({ ok: false, error: `Invalid email address: ${invalid[0]}` });
    }
    const dailyCap = safeNumber(body.dailyCap, 15, { min: 1, max: 100 });
    const provider = String(body.provider || 'Gmail Apps Script (HTTPS 443)').trim();

    store.update((s) => {
      s.inboxes = cleanEmails.map((email, idx) => ({
        id: `inbox-user-${Date.now()}-${idx + 1}`,
        label: `Inbox #${idx + 1}`,
        email,
        provider,
        transport: provider.includes('Brevo') ? 'brevo_api' : provider.includes('Resend') ? 'resend_api' : provider.includes('SMTP') ? 'smtp_ipv4' : 'https_gas_relay',
        dailyCap,
        sentToday: 0,
        health: 100,
        consecutiveFailures: 0,
        status: idx === 0 ? 'SENDING NOW' : 'STANDBY QUEUE',
        cooldownUntil: null,
        lastError: ''
      }));
      normalizeInboxStatuses(s.inboxes);
      s.emailFailoverLog.unshift({
        at: new Date().toISOString(),
        event: 'USER_INBOXES_SAVED',
        fromInbox: 'Demo Inboxes',
        toInbox: `Inbox #1 (${cleanEmails[0]})`,
        detail: `Replaced demo emails with ${cleanEmails.length} real sending inbox(es).`
      });
    });

    res.json({
      ok: true,
      warning: dailyCap > RECOMMENDED_MAX_DAILY_CAP
        ? `Warning: Cap ${dailyCap}/day exceeds safe cold-email ceiling (${RECOMMENDED_MAX_DAILY_CAP}/day).`
        : '',
      ...buildFullPayload(store.getState(), env)
    });
  });

  router.post('/email/send-batch', async (req, res) => {
    const body = req.body || {};
    const state = store.getState();
    // STRICT MODE GUARDRAIL: TRY/DEMO MODE always simulates; LIVE MODE sends real emails to real queued recipients!
    const isLiveAllowed = state.settings?.appMode === 'live' && body.simulate !== true && !body.simulateFailureOnFirstInbox;
    const report = await dispatchEmailBatch({
      state,
      batchSize: safeNumber(body.batchSize, 5, { min: 1, max: 60 }),
      recipients: Array.isArray(body.recipients) ? body.recipients : [],
      env,
      simulate: !isLiveAllowed,
      simulateFailureOnFirstInbox: Boolean(body.simulateFailureOnFirstInbox),
      fetchFn
    });
    store.update(() => {});
    if (isLiveAllowed && report.ok === false) {
      return res.status(400).json({
        ok: false,
        code: report.code || 'LIVE_SEND_FAILED',
        error: report.error || 'Live email send failed.',
        modeUsed: 'live',
        report,
        ...buildFullPayload(store.getState(), env)
      });
    }
    res.json({ ok: true, modeUsed: isLiveAllowed ? 'live' : 'demo_simulation', report, ...buildFullPayload(store.getState(), env) });
  });

  // 1-Click Live Test Email Diagnostic (Verifies GAS Relay / Brevo / Resend / SMTP right to user's own inbox)
  router.post('/email/send-test', async (req, res) => {
    const body = req.body || {};
    const toEmail = String(body.toEmail || '').trim().toLowerCase();
    if (!isValidEmail(toEmail)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid recipient email address for the test email.' });
    }
    const state = store.getState();
    normalizeInboxStatuses(state.inboxes);
    const chosenInbox = (body.inboxId && state.inboxes.find((i) => i.id === body.inboxId))
      || state.inboxes.find((i) => i.status === 'SENDING NOW')
      || state.inboxes[0];
    if (!chosenInbox) {
      return res.status(400).json({ ok: false, error: 'No sending inbox configured.' });
    }

    const testSubject = `[Live Test ✓] ${state.settings.agencyName || 'Content Studio'} — Email Relay Connected`;
    const testBody = `Namaste!\n\nThis is a real live test email from ${state.settings.agencyName || 'Content Studio'} — Hybrid OS.\nSender Inbox: ${chosenInbox.label} (${chosenInbox.email})\nMode: ${state.settings.appMode}\nTime (UTC): ${new Date().toISOString()}\n\nYour email relay is live and ready for Auto-Pilot outreach!`;

    const delivery = await deliverEmailWithRelayFailover({
      fromEmail: chosenInbox.email,
      fromName: state.settings.agencyName || 'Content Studio',
      toEmail,
      subject: testSubject,
      body: testBody,
      preferredTransport: chosenInbox.transport || '',
      env,
      simulate: false,
      allowSelfTest: true,
      fetchFn
    });

    store.update((s) => {
      const nowIso = new Date().toISOString();
      s.emailFailoverLog.unshift({
        at: nowIso,
        event: delivery.ok ? 'LIVE_TEST_SENT' : 'LIVE_TEST_FAILED',
        fromInbox: chosenInbox.label,
        toInbox: toEmail,
        detail: delivery.ok
          ? `LIVE TEST delivered to ${toEmail} from ${chosenInbox.email} via ${delivery.transport} (${delivery.messageId}).`
          : `LIVE TEST failed from ${chosenInbox.email} to ${toEmail}: ${delivery.error}`
      });
      s.emailFailoverLog = s.emailFailoverLog.slice(0, 60);
      recordOutreachLog(s, {
        sentAt: nowIso,
        brandName: 'Relay Live Test',
        recipientEmail: toEmail,
        niche: 'Diagnostic Test',
        market: s.settings.activeCurrency === 'USD' ? 'US' : 'IN',
        sentFromInbox: chosenInbox.email,
        status: delivery.ok ? 'SENT' : 'FAILED',
        emailSubject: testSubject,
        emailBody: testBody,
        sampleType: 'None',
        transport: delivery.transport,
        messageId: delivery.messageId,
        errorDetail: delivery.ok ? '' : (delivery.error || ''),
        isDemo: false
      });
    });

    if (!delivery.ok) {
      return res.status(502).json({
        ok: false,
        error: delivery.error || 'Email relay delivery failed.',
        fromEmail: chosenInbox.email,
        delivery,
        ...buildFullPayload(store.getState(), env)
      });
    }
    res.json({
      ok: true,
      fromEmail: chosenInbox.email,
      toEmail,
      delivery,
      ...buildFullPayload(store.getState(), env)
    });
  });

  // Bulk-Queue Real Prospect Email Recipients for Live Batch & Auto-Pilot
  router.post('/email/recipients', (req, res) => {
    const body = req.body || {};
    const rawLines = Array.isArray(body.recipients)
      ? body.recipients
      : String(body.emailsText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

    if (rawLines.length === 0) {
      return res.status(400).json({ ok: false, error: 'Paste at least 1 real prospect email (1 per line, or "Brand, email@brand.com, Niche, IN").' });
    }

    const defaultNiche = String(body.niche || 'D2C Brand').trim().slice(0, 80);
    const defaultMarket = ['IN', 'US', 'UK', 'UAE', 'EU'].includes(String(body.market || '').toUpperCase())
      ? String(body.market).toUpperCase()
      : 'IN';

    const result = store.update((s) => {
      if (!Array.isArray(s.emailOutboxQueue)) s.emailOutboxQueue = [];
      const existing = new Set(s.emailOutboxQueue.map((x) => String(x.email || '').toLowerCase().trim()));
      let added = 0;
      let skipped = 0;
      const nowIso = new Date().toISOString();

      for (const entry of rawLines) {
        let name = '';
        let email = '';
        let niche = defaultNiche;
        let market = defaultMarket;

        if (typeof entry === 'object' && entry) {
          email = String(entry.email || '').trim().toLowerCase();
          name = String(entry.name || '').trim();
          niche = String(entry.niche || defaultNiche).trim();
          market = String(entry.market || defaultMarket).toUpperCase();
        } else {
          const parts = String(entry).split(/[,\t|]+/).map((p) => p.trim()).filter(Boolean);
          const foundEmail = parts.find((p) => isValidEmail(p));
          if (foundEmail) {
            email = foundEmail.toLowerCase();
            const rest = parts.filter((p) => p !== foundEmail);
            name = rest[0] || '';
            if (rest[1]) niche = rest[1];
            if (rest[2] && ['IN', 'US', 'UK', 'UAE', 'EU'].includes(rest[2].toUpperCase())) {
              market = rest[2].toUpperCase();
            }
          }
        }

        if (!isValidEmail(email) || existing.has(email)) {
          skipped += 1;
          continue;
        }
        existing.add(email);
        const derivedName = name || email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        s.emailOutboxQueue.unshift({
          id: `outbox-${Date.now()}-${added + 1}`,
          name: derivedName.slice(0, 80),
          email,
          niche: niche.slice(0, 80),
          market: ['IN', 'US', 'UK', 'UAE', 'EU'].includes(market) ? market : defaultMarket,
          status: 'Pending',
          sentAt: null,
          sentFrom: '',
          transport: '',
          messageId: '',
          lastError: '',
          isDemo: false,
          createdAt: nowIso
        });
        added += 1;
      }
      return { added, skipped };
    });

    if (result.added === 0) {
      return res.status(400).json({ ok: false, error: 'No new valid prospect emails found (duplicates or invalid email format).' });
    }
    res.status(201).json({ ok: true, ...result, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/email/recipients/:id', (req, res) => {
    store.update((s) => {
      s.emailOutboxQueue = (s.emailOutboxQueue || []).filter((r) => r.id !== req.params.id);
    });
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/email/recipients', (req, res) => {
    const mode = String(req.query.scope || 'sent');
    store.update((s) => {
      s.emailOutboxQueue = mode === 'all'
        ? []
        : (s.emailOutboxQueue || []).filter((r) => r.status === 'Pending');
    });
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  // Auto-Pilot Scheduler Settings (ON/OFF, Auto-Hunt, Auto-FollowUp, Auto-Reply, Interval, Batch Size)
  router.put('/email/autopilot', (req, res) => {
    const body = req.body || {};
    const state = store.update((s) => {
      if (!s.autoPilot) {
        s.autoPilot = {
          enabled: false,
          autoHuntEnabled: true,
          autoFollowUpEnabled: true,
          autoReplyEnabled: true,
          intervalMinutes: 15,
          batchSizePerRun: 3,
          lastRunAt: null,
          lastHuntAt: null,
          lastCapResetDate: new Date().toISOString().slice(0, 10),
          lastRunSummary: '',
          totalAutoSent: 0,
          totalFollowUpsSent: 0,
          totalAutoHunted: 0
        };
      }
      if (typeof body.enabled === 'boolean') s.autoPilot.enabled = body.enabled;
      if (typeof body.autoHuntEnabled === 'boolean') s.autoPilot.autoHuntEnabled = body.autoHuntEnabled;
      if (typeof body.autoFollowUpEnabled === 'boolean') s.autoPilot.autoFollowUpEnabled = body.autoFollowUpEnabled;
      if (typeof body.autoReplyEnabled === 'boolean') s.autoPilot.autoReplyEnabled = body.autoReplyEnabled;
      if (body.intervalMinutes !== undefined) {
        s.autoPilot.intervalMinutes = safeNumber(body.intervalMinutes, s.autoPilot.intervalMinutes || 15, { min: 5, max: 180 });
      }
      if (body.batchSizePerRun !== undefined) {
        s.autoPilot.batchSizePerRun = safeNumber(body.batchSizePerRun, s.autoPilot.batchSizePerRun || 3, { min: 1, max: 15 });
      }
      s.autoPilot.lastRunSummary = s.autoPilot.enabled
        ? `Auto-Pilot ARMED (${s.autoPilot.batchSizePerRun} emails every ${s.autoPilot.intervalMinutes} min · Auto-Hunt: ${s.autoPilot.autoHuntEnabled !== false ? 'ON' : 'OFF'} · Follow-Ups: ${s.autoPilot.autoFollowUpEnabled !== false ? 'ON' : 'OFF'}).`
        : 'Auto-Pilot paused by user.';
      return s;
    });
    res.json({ ok: true, autoPilot: state.autoPilot, ...buildFullPayload(state, env) });
  });

  // Manual 1-click Day 2 / Day 4 / Day 7 Follow-Ups dispatch
  router.post('/email/followups/run', async (req, res) => {
    const state = store.getState();
    const isLive = state.settings?.appMode === 'live' && req.body?.simulate !== true;
    const result = await dispatchFollowUpEmails({
      state,
      maxCount: safeNumber(req.body?.maxCount, 5, { min: 1, max: 15 }),
      env,
      simulate: !isLive,
      fetchFn
    });
    store.update(() => {});
    res.json({ ok: true, followUps: result, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/email/reset-caps', (_req, res) => {
    store.update((s) => resetDailyInboxCaps(s));
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/email/auto-heal', (_req, res) => {
    const result = store.update((s) => autoHealEmailSystem(s));
    res.json({ ok: true, heal: result, ...buildFullPayload(store.getState(), env) });
  });

  // =========================================================================
  // 2-LAYER COLLECTIVE STRATEGY & INDEPENDENT EXECUTION AGENTS + LIVE HUNTS
  // =========================================================================
  router.post('/agents/broadcast', (req, res) => {
    const body = req.body || {};
    const directive = store.update((s) => broadcastCollectiveDirective(s, body));
    res.json({ ok: true, directive, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/agents/:id/run', (req, res) => {
    const agent = store.update((s) => runExecutionAgent(s, req.params.id));
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found.' });
    res.json({ ok: true, agent, ...buildFullPayload(store.getState(), env) });
  });

  router.put('/agents/:id/toggle', (req, res) => {
    const agent = store.update((s) => {
      const a = s.executionAgents.find((item) => item.id === req.params.id);
      if (!a) return null;
      a.status = a.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
      return a;
    });
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found.' });
    res.json({ ok: true, agent, ...buildFullPayload(store.getState(), env) });
  });

  // REAL Live Internet Business Lead Hunt + Automatic Dual Channel Router (Auto Cold Email Queue + Manual DM Queue)
  router.post('/hunts/live-discover', async (req, res) => {
    const body = req.body || {};
    const state = store.getState();
    const sessionGeminiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveEnv = sessionGeminiKey ? { ...env, GEMINI_API_KEY: sessionGeminiKey } : env;

    const liveResult = await runLiveLeadHunt({
      state,
      huntId: body.huntId || 'ALL',
      country: body.country || '',
      niche: body.niche || '',
      customQuery: body.customQuery || '',
      maxLeads: safeNumber(body.maxLeads, 6, { min: 1, max: 15 }),
      env: effectiveEnv,
      fetchFn
    });
    store.update(() => {});
    res.json({
      ok: true,
      mode: 'live_internet_discovery',
      liveHunt: liveResult,
      ...buildFullPayload(store.getState(), env)
    });
  });

  // Smart Hunt Launcher: LIVE MODE runs REAL internet business discovery; TRY/DEMO MODE runs safe sandbox simulation
  router.post('/hunts/launch', async (req, res) => {
    const huntId = req.body?.huntId || 'ALL';
    const state = store.getState();
    if (state.settings?.appMode === 'live' && req.body?.simulate !== true) {
      const sessionGeminiKey = String(req.get('x-gemini-key') || '').trim();
      const effectiveEnv = sessionGeminiKey ? { ...env, GEMINI_API_KEY: sessionGeminiKey } : env;
      const liveResult = await runLiveLeadHunt({
        state,
        huntId,
        country: req.body?.country || '',
        niche: req.body?.niche || '',
        customQuery: req.body?.customQuery || '',
        maxLeads: safeNumber(req.body?.maxLeads, 6, { min: 1, max: 15 }),
        env: effectiveEnv,
        fetchFn
      });
      store.update(() => {});
      return res.json({
        ok: true,
        mode: 'live_internet_discovery',
        liveHunt: liveResult,
        huntResult: {
          addedLeads: liveResult.addedManualLeads || [],
          addedEmailOutbox: liveResult.addedEmailOutbox || [],
          hunts: state.parallelHunts
        },
        ...buildFullPayload(store.getState(), env)
      });
    }

    const result = store.update((s) => runParallelHunt(s, huntId, { isDemo: true }));
    res.json({ ok: true, mode: 'demo_simulation', huntResult: result, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/hunts', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const niche = String(body.niche || '').trim();
    if (!name || !niche) {
      return res.status(400).json({ ok: false, error: 'Hunt name and target niche are required.' });
    }
    const country = ['IN', 'US', 'UK', 'UAE', 'EU'].includes(String(body.country || '').toUpperCase())
      ? String(body.country).toUpperCase()
      : 'IN';
    const currency = country === 'IN' ? 'INR' : 'USD';
    const hunt = store.update((s) => {
      const plan = findPlanOrFocus(s.plans, body.targetPlanId, currency);
      const created = {
        id: `hunt-${Date.now()}`,
        name: name.slice(0, 70),
        country,
        currency,
        language: country === 'IN' ? 'hinglish' : country === 'UK' ? 'english_uk' : 'english_us',
        britishEnglish: country === 'UK',
        niche: niche.slice(0, 100),
        targetPlanId: plan.id,
        channelMix: String(body.channelMix || 'Multi-Inbox Cold Email + Manual Cold DM'),
        status: 'RUNNING',
        leadsFound: 0,
        dailyTarget: safeNumber(body.dailyTarget, 40, { min: 5, max: 500 })
      };
      s.parallelHunts.push(created);
      return created;
    });
    res.status(201).json({ ok: true, hunt, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/hunts/extract-email', async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!url) return res.status(400).json({ ok: false, error: 'Website URL is required.' });
    try {
      const found = await discoverWebsiteContactEmails(url, { fetchFn });
      res.json({ ok: true, ...found });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // =========================================================================
  // CRM, PAYMENT LEDGER, CASHFREE LINKS, DEMO PREVIEW & FULL HANDOVER
  // =========================================================================
  router.post('/crm/deal-won', (req, res) => {
    const result = store.update((s) => recordDealWon(s, req.body || {}));
    if (!result.ok) return res.status(result.status || 400).json(result);
    res.json({ ok: true, ...result, ...buildFullPayload(store.getState(), env) });
  });

  // 1-Click from Lead -> CRM + Real 50% Advance Cashfree Payment Link + Client Portal Brief Link (24h+ Idempotency Guard)
  router.post('/leads/:id/send-advance', async (req, res) => {
    const idemKey = String(req.get('idempotency-key') || req.get('x-idempotency-key') || req.body?.idempotencyKey || req.body?.idempotency_key || '').trim();
    if (cache && idemKey) {
      const lock = await cache.checkOrLockIdempotency('cashfree_advance_lead', idemKey, 86400);
      if (lock.duplicate && lock.cachedResponse) {
        return res.status(200).json({ ...lock.cachedResponse, idempotentReplay: true, idempotencyKey: idemKey });
      }
    }
    const state = store.getState();
    const lead = state.leads.find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found.' });
    const result = await initiateAdvancePayment({
      state,
      leadId: lead.id,
      clientEmail: req.body?.clientEmail || lead.email || '',
      sendEmail: req.body?.sendEmail !== false,
      env,
      fetchFn
    });
    if (!result.ok) return res.status(result.status || 400).json(result);
    store.update(() => {});
    const out = {
      ok: true,
      client: result.client,
      portalUrl: result.portalUrl,
      paymentLink: result.paymentLink,
      emailDelivery: result.emailDelivery,
      ...(idemKey ? { idempotencyKey: idemKey } : {}),
      ...buildFullPayload(store.getState(), env)
    };
    if (cache && idemKey) await cache.completeIdempotency('cashfree_advance_lead', idemKey, out, 86400);
    res.json(out);
  });

  // 1-Click CRM: Generate 50% Advance Cashfree Link + Brief Portal (24h+ Idempotency Guard)
  router.post('/crm/:id/advance-link', async (req, res) => {
    const idemKey = String(req.get('idempotency-key') || req.get('x-idempotency-key') || req.body?.idempotencyKey || req.body?.idempotency_key || '').trim();
    if (cache && idemKey) {
      const lock = await cache.checkOrLockIdempotency('cashfree_advance_crm', idemKey, 86400);
      if (lock.duplicate && lock.cachedResponse) {
        return res.status(200).json({ ...lock.cachedResponse, idempotentReplay: true, idempotencyKey: idemKey });
      }
    }
    const state = store.getState();
    const result = await initiateAdvancePayment({
      state,
      clientId: req.params.id,
      clientEmail: req.body?.clientEmail || '',
      sendEmail: req.body?.sendEmail !== false,
      env,
      fetchFn
    });
    if (!result.ok) return res.status(result.status || 400).json(result);
    store.update(() => {});
    const out = {
      ok: true,
      client: result.client,
      portalUrl: result.portalUrl,
      paymentLink: result.paymentLink,
      emailDelivery: result.emailDelivery,
      ...(idemKey ? { idempotencyKey: idemKey } : {}),
      ...buildFullPayload(store.getState(), env)
    };
    if (cache && idemKey) await cache.completeIdempotency('cashfree_advance_crm', idemKey, out, 86400);
    res.json(out);
  });

  // 1-Click CRM: Advance Paid -> Auto-Build Deliverables (Agent #7) + Create 50% Final Link + Send Demo Preview!
  router.post('/crm/:id/send-demo', async (req, res) => {
    const state = store.getState();
    const client = state.crmClients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ ok: false, error: 'CRM client not found.' });
    if (typeof req.body?.clientBrief === 'string' && req.body.clientBrief.trim()) {
      client.clientBrief = req.body.clientBrief.trim().slice(0, 2000);
    }
    if (typeof req.body?.clientEmail === 'string' && isValidEmail(req.body.clientEmail.trim())) {
      client.clientEmail = req.body.clientEmail.trim().toLowerCase();
    }
    const sessionGeminiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveEnv = sessionGeminiKey ? { ...env, GEMINI_API_KEY: sessionGeminiKey } : env;

    const result = await triggerAdvancePaidDemoFlow({
      state,
      client,
      forceRegenerate: Boolean(req.body?.forceRegenerate),
      sendNotification: req.body?.sendEmail !== false,
      env: effectiveEnv,
      fetchFn
    });
    store.update(() => {});
    res.json({
      ok: true,
      client: result.client,
      portalUrl: result.portalUrl,
      finalPaymentLink: result.finalPaymentLink,
      emailDelivery: result.emailDelivery,
      ...buildFullPayload(store.getState(), env)
    });
  });

  // 1-Click CRM: Final 50% Paid -> Unlock 100% Full Handover Portal + Email Download & 5-Star Review Link!
  router.post('/crm/:id/final-handover', async (req, res) => {
    const state = store.getState();
    const client = state.crmClients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ ok: false, error: 'CRM client not found.' });
    if (typeof req.body?.clientEmail === 'string' && isValidEmail(req.body.clientEmail.trim())) {
      client.clientEmail = req.body.clientEmail.trim().toLowerCase();
    }
    const result = await triggerFinalPaidHandoverFlow({
      state,
      client,
      sendNotification: req.body?.sendEmail !== false,
      env,
      fetchFn
    });
    store.update(() => {});
    res.json({
      ok: true,
      client: result.client,
      portalUrl: result.portalUrl,
      downloadUrl: result.downloadUrl,
      emailDelivery: result.emailDelivery,
      ...buildFullPayload(store.getState(), env)
    });
  });

  router.put('/crm/:id', (req, res) => {
    const body = req.body || {};
    const result = store.update((s) => {
      const client = s.crmClients.find((c) => c.id === req.params.id);
      if (!client) return { ok: false, status: 404, error: 'CRM client not found.' };
      ensureClientPortalFields(client);
      if (body.progress !== undefined) {
        client.progress = safeNumber(body.progress, client.progress, { min: 0, max: 100 });
      }
      if (body.advancePaid !== undefined) client.advancePaid = Boolean(body.advancePaid);
      if (body.finalPaid !== undefined) client.finalPaid = Boolean(body.finalPaid);
      if (typeof body.clientBrief === 'string') client.clientBrief = body.clientBrief.trim().slice(0, 2000);
      if (typeof body.clientEmail === 'string' && isValidEmail(body.clientEmail.trim())) {
        client.clientEmail = body.clientEmail.trim().toLowerCase();
      }
      if (body.planId) {
        const plan = s.plans.find((p) => p.id === body.planId);
        if (plan) {
          client.planId = plan.id;
          client.planName = plan.name;
          client.price = plan.price;
          client.currency = plan.currency;
          client.deliverables = `${plan.deliverables} + ${plan.bonus}`;
        }
      }
      if (client.finalPaid) client.fulfillmentStage = 'delivered_full';
      else if (client.advancePaid && client.deliveryPackage) client.fulfillmentStage = 'demo_sent';
      else if (client.advancePaid) client.fulfillmentStage = 'advance_paid';
      else client.fulfillmentStage = 'awaiting_advance';
      client.updatedAt = new Date().toISOString();
      return { ok: true, client, portalUrl: buildClientPortalUrl(client, env) };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, client: result.client, portalUrl: result.portalUrl, ...buildFullPayload(store.getState(), env) });
  });

  // Dedicated 7. Service Fulfillment AI Agent: builds complete V2.2 Full-Funnel Suite + Custom Add-Ons
  router.post('/agents/fulfill', async (req, res) => {
    const body = req.body || {};
    const state = store.getState();
    const crmClient = body.clientId ? state.crmClients.find((c) => c.id === body.clientId) : null;
    const sessionApiKey = String(req.get('x-gemini-key') || '').trim();
    const effectiveApiKey = sessionApiKey || env.GEMINI_API_KEY;
    const mergedAddons = Array.isArray(body.customAddons)
      ? body.customAddons
      : (Array.isArray(crmClient?.customAddons) ? crmClient.customAddons : []);

    const result = await runServiceFulfillmentAgent({
      client: crmClient,
      clientName: body.clientName || crmClient?.name,
      niche: body.niche || crmClient?.niche || 'D2C Brand',
      clientBrief: body.clientBrief || crmClient?.clientBrief,
      targetAudience: body.targetAudience || '',
      tone: body.tone || 'Premium & Conversion-Focused',
      planId: body.planId || crmClient?.planId,
      plans: state.plans,
      currency: body.currency || crmClient?.currency || state.settings.activeCurrency,
      directive: state.strategyDirective,
      language: body.language || (crmClient?.market === 'UK' ? 'english_uk' : crmClient?.currency === 'USD' ? 'english_us' : 'hinglish'),
      britishEnglish: Boolean(body.britishEnglish || crmClient?.market === 'UK' || body.language === 'english_uk'),
      customAddons: mergedAddons,
      apiKey: effectiveApiKey,
      model: env.GEMINI_MODEL,
      timeoutMs: Math.max(env.GEMINI_TIMEOUT_MS, 15000),
      fetchFn
    });

    if (!result.ok) return res.status(result.status || 400).json(result);

    store.update((s) => {
      if (crmClient) {
        const target = s.crmClients.find((c) => c.id === crmClient.id);
        if (target) {
          ensureClientPortalFields(target);
          target.clientBrief = String(body.clientBrief || target.clientBrief || '').trim().slice(0, 2000);
          if (mergedAddons.length > 0) target.customAddons = mergedAddons;
          target.deliveryPackage = result.package;
          target.progress = Math.max(safeNumber(target.progress, 0), 85);
          if (target.advancePaid && !target.finalPaid) target.fulfillmentStage = 'demo_sent';
          target.updatedAt = new Date().toISOString();
        }
      }
      const agent = s.executionAgents.find((a) => a.id === 'exec-fulfillment');
      if (agent) {
        agent.runsToday = safeNumber(agent.runsToday, 0, { min: 0 }) + 1;
        agent.syncedDirectiveId = s.strategyDirective.id;
        agent.lastRunAt = new Date().toISOString();
        agent.outputSummary = `[${s.strategyDirective.id}] Built V2.2 Pack (${result.package.counts.reelsScripts} reels, ${result.package.counts.paidAds} ads, ${result.package.counts.dmScripts} DM scripts, ${result.package.counts.croDescriptions} CRO desc${result.package.counts.customAddonsCount ? ` + ${result.package.counts.customAddonsCount} add-ons` : ''}) for ${result.package.clientName}.`;
      }
    });

    res.json({
      ok: true,
      package: result.package,
      markdown: result.markdown,
      ...buildFullPayload(store.getState(), env)
    });
  });

  router.get('/crm/:id/delivery.txt', (req, res) => {
    const client = store.getState().crmClients.find((c) => c.id === req.params.id);
    if (!client || !client.deliveryPackage) {
      return res.status(404).json({ ok: false, error: 'No generated delivery package found for this client yet.' });
    }
    const md = formatDeliveryPackAsMarkdown(client.deliveryPackage);
    const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}-content-studio-delivery.md"`);
    res.send(md);
  });

  // 2-Page Custom Brand Preview PDF for any CRM Client
  router.get('/crm/:id/preview.pdf', async (req, res) => {
    const state = store.getState();
    const client = state.crmClients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ ok: false, error: 'CRM client not found.' });
    try {
      const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
      const previewPack = buildTwoPagePreviewPack({ lead: client, plan, directive: state.strategyDirective });
      const pdfBuf = await generateLuxuryVectorPdfBuffer({ pkg: previewPack, client, mode: 'preview', settings: state.settings });
      const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${safeFile}-2page-preview.pdf"`);
      return res.status(200).send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to render CRM preview PDF.' });
    }
  });

  // Full Luxury Copy-Paste-Friendly Vector PDF for any CRM Client (auto-builds if not yet generated)
  router.get('/crm/:id/pack.pdf', async (req, res) => {
    const state = store.getState();
    const client = state.crmClients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ ok: false, error: 'CRM client not found.' });
    try {
      if (!client.deliveryPackage) {
        const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
        const fulfilled = await runServiceFulfillmentAgent({
          client,
          clientName: client.name,
          niche: client.niche || 'D2C Brand',
          clientBrief: client.clientBrief || `${client.name} (${client.niche || 'D2C Brand'}) — ${plan.name}`,
          planId: plan.id,
          plans: state.plans,
          currency: client.currency,
          directive: state.strategyDirective,
          language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish',
          britishEnglish: client.market === 'UK',
          customAddons: client.customAddons || [],
          apiKey: ''
        });
        if (fulfilled.ok && fulfilled.package) {
          client.deliveryPackage = fulfilled.package;
          store.update(() => {});
        }
      }
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: client.deliveryPackage,
        client,
        mode: 'full',
        settings: state.settings
      });
      const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}-sales-booster-pack.pdf"`);
      return res.status(200).send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to generate Luxury PDF.' });
    }
  });

  // Companion 1-Click Copy Web View (Full Unlocked Agency/Client Copy View)
  router.get('/crm/:id/copy-view', async (req, res) => {
    const state = store.getState();
    const client = state.crmClients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).send('<h1>Client not found</h1>');
    if (!client.deliveryPackage) {
      const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
      const fulfilled = await runServiceFulfillmentAgent({
        client,
        clientName: client.name,
        niche: client.niche || 'D2C Brand',
        clientBrief: client.clientBrief || `${client.name} (${client.niche || 'D2C Brand'}) — ${plan.name}`,
        planId: plan.id,
        plans: state.plans,
        currency: client.currency,
        directive: state.strategyDirective,
        language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish',
        britishEnglish: client.market === 'UK',
        customAddons: client.customAddons || [],
        apiKey: ''
      });
      if (fulfilled.ok && fulfilled.package) {
        client.deliveryPackage = fulfilled.package;
        store.update(() => {});
      }
    }
    const html = renderLuxuryCopyViewHtml({
      pkg: client.deliveryPackage,
      client,
      pdfUrl: `/api/crm/${encodeURIComponent(client.id)}/pack.pdf`,
      isUnlocked: true,
      settings: state.settings
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  });

  router.delete('/crm/:id', (req, res) => {
    const result = store.update((s) => {
      const idx = s.crmClients.findIndex((c) => c.id === req.params.id);
      if (idx === -1) return { ok: false, status: 404, error: 'CRM client not found.' };
      s.crmClients.splice(idx, 1);
      return { ok: true };
    });
    if (!result.ok) return res.status(result.status).json(result);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  router.get('/crm/export.csv', (_req, res) => {
    const csv = exportCrmToCsv(store.getState().crmClients);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="content-studio-crm-ledger.csv"');
    res.send(csv);
  });

  // =========================================================================
  // STANDBY GROWTH MODULE: AI REELS, AUTO-POSTING & PAID ADS
  // =========================================================================
  router.post('/reels/approve', requireRole(ROLES.ADMIN), (req, res) => {
    const result = store.update((s) => setReelsApproval(s, req.body || {}));
    if (!result.ok) return res.status(result.status || 400).json(result);
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/reels/queue', (req, res) => {
    const result = store.update((s) => queueReelPost(s, req.body || {}));
    if (!result.ok) return res.status(result.status || 400).json(result);
    res.json({ ok: true, queued: result, ...buildFullPayload(store.getState(), env) });
  });

  router.post('/reels/promote', (req, res) => {
    const result = store.update((s) => promoteReelWithAds(s, req.body || {}));
    if (!result.ok) return res.status(result.status || 400).json(result);
    res.json({ ok: true, promoted: result, ...buildFullPayload(store.getState(), env) });
  });

  // =========================================================================
  // RATINGS & SOCIAL PROOF MANAGER
  // =========================================================================
  router.post('/reviews', (req, res) => {
    const body = req.body || {};
    const clientName = String(body.clientName || '').trim();
    const quote = String(body.quote || '').trim();
    if (!clientName || !quote) {
      return res.status(400).json({ ok: false, error: 'Client name and testimonial quote are required.' });
    }
    const review = store.update((s) => {
      const created = {
        id: `rev-${Date.now()}`,
        clientName: clientName.slice(0, 80),
        market: ['IN', 'US', 'UK', 'UAE', 'EU'].includes(String(body.market || '').toUpperCase())
          ? String(body.market).toUpperCase()
          : 'IN',
        rating: safeNumber(body.rating, 5, { min: 1, max: 5 }),
        quote: quote.slice(0, 260),
        isDemo: false,
        isSample: false, // Real user-added review!
        createdAt: new Date().toISOString()
      };
      s.reviews.unshift(created);
      return created;
    });
    res.status(201).json({ ok: true, review, ...buildFullPayload(store.getState(), env) });
  });

  router.delete('/reviews/:id', (req, res) => {
    store.update((s) => {
      s.reviews = s.reviews.filter((r) => r.id !== req.params.id);
    });
    res.json({ ok: true, ...buildFullPayload(store.getState(), env) });
  });

  // =========================================================================
  // SAFE IN-APP WEBHOOK SIMULATORS (Blocked in LIVE MODE; Try/Demo Mode ONLY)
  // =========================================================================
  router.post('/webhooks/simulate/:kind', (req, res) => {
    if (store.getState().settings?.appMode === 'live') {
      return res.status(403).json({
        ok: false,
        code: 'SIMULATION_BLOCKED_IN_LIVE_MODE',
        error: 'Demo webhook simulations are strictly disabled in LIVE MODE. Switch to TRY / DEMO MODE to test simulators.'
      });
    }
    const { kind } = req.params;
    const ip = getClientIp(req);
    const result = store.update((s) => {
      switch (kind) {
        case 'new-lead':
          return processNewLeadWebhook(s, req.body, { ip, isDemo: true });
        case 'cashfree':
          return processCashfreeWebhook(s, req.body, { ip, isDemo: true });
        case 'instagram':
          return processInstagramCommentWebhook(s, req.body, { ip, isDemo: true });
        case 'whatsapp':
          return processWhatsAppWebhook(s, req.body, { ip, isDemo: true });
        default:
          return { ok: false, status: 400, error: `Unknown webhook simulator: ${kind}` };
      }
    });
    if (!result.ok) return res.status(result.status || 400).json(result);
    res.json({ ok: true, simulation: result, ...buildFullPayload(store.getState(), env) });
  });

  // =========================================================================
  // CRON AUTO-HEAL, DAILY CAP RESET & FULL AUTO-PILOT CYCLE (GET + POST)
  // =========================================================================
  async function handleCronTick(req, res) {
    if (env.CRON_SECRET) {
      const provided = req.get('x-cron-secret')
        || (req.get('authorization') || '').replace(/^Bearer\s+/i, '')
        || String(req.query?.secret || '');
      if (!timingSafeEqualStr(provided, env.CRON_SECRET)) {
        return res.status(401).json({ ok: false, error: 'Unauthorized cron request.' });
      }
    }
    const resetCaps = Boolean(req.body?.resetDailyCaps || req.query?.resetDailyCaps === 'true');
    const forceRun = Boolean(req.body?.forceRun || req.query?.forceRun === 'true');
    const forceHunt = Boolean(req.body?.forceHunt || req.query?.forceHunt === 'true');
    const state = store.getState();
    const cycle = await runAutoPilotCycle({
      state,
      env,
      fetchFn,
      forceResetCaps: resetCaps,
      bypassInterval: forceRun,
      forceHunt
    });
    store.update(() => {});
    res.json({
      ok: true,
      heal: cycle.heal,
      resetCaps: cycle.capsReset,
      autoPilot: {
        skipped: cycle.skipped,
        reason: cycle.reason || 'DISPATCHED',
        sentCount: cycle.sentCount || 0,
        followUpsSent: cycle.followUpsSent || 0,
        huntedCount: cycle.huntedCount || 0,
        summary: state.autoPilot?.lastRunSummary || ''
      }
    });
  }

  // In-app dashboard trigger for Run Full Cycle (never blocked by external CRON_SECRET)
  router.post('/email/autopilot/run', async (req, res) => {
    const resetCaps = Boolean(req.body?.resetDailyCaps);
    const forceRun = req.body?.forceRun !== false;
    const forceHunt = req.body?.forceHunt !== false;
    const state = store.getState();
    const cycle = await runAutoPilotCycle({
      state,
      env,
      fetchFn,
      forceResetCaps: resetCaps,
      bypassInterval: forceRun,
      forceHunt
    });
    store.update(() => {});
    res.json({
      ok: true,
      heal: cycle.heal,
      resetCaps: cycle.capsReset,
      autoPilot: {
        skipped: cycle.skipped,
        reason: cycle.reason || 'DISPATCHED',
        sentCount: cycle.sentCount || 0,
        followUpsSent: cycle.followUpsSent || 0,
        huntedCount: cycle.huntedCount || 0,
        summary: state.autoPilot?.lastRunSummary || ''
      },
      ...buildFullPayload(store.getState(), env)
    });
  });

  router.post('/cron/tick', handleCronTick);
  router.get('/cron/tick', handleCronTick);

  // =========================================================================
  // V4 LOCKED-TIER ASYNC PACK GENERATION & BACKGROUND QUEUE JOBS (ZERO HTTP TIMEOUTS!)
  // =========================================================================
  router.post('/jobs/scrape-preview', async (req, res, next) => {
    try {
      const state = store.getState();
      const body = req.body || {};
      const website = String(body.website || '').trim();
      const scrapeCacheKey = website ? `cs:cache:scrape:${website.toLowerCase()}` : '';
      if (cache && scrapeCacheKey && !body.bypassCache) {
        const cached = await cache.getJson(scrapeCacheKey);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          return res.json({ ...cached, cached: true });
        }
      }
      const result = await previewStorefrontAndCompetitors({
        website,
        competitorUrls: body.competitorUrls || [],
        rawBrandName: String(body.brandName || body.clientName || '').trim(),
        niche: String(body.niche || '').trim(),
        clientBrief: String(body.clientBrief || '').trim(),
        currency: String(body.currency || (String(body.marketMode || '').toUpperCase() === 'INDIA' ? 'INR' : 'USD')),
        market: String(body.market || (String(body.marketMode || '').toUpperCase() === 'INDIA' ? 'IN' : 'US')),
        manualCompetitorNotes: String(body.manualCompetitorNotes || '').trim(),
        env: {
          ...env,
          GEMINI_API_KEY: String(body.apiKey || state.settings?.geminiApiKey || env?.GEMINI_API_KEY || '').trim()
        },
        fetchFn
      });
      if (cache && scrapeCacheKey && result?.ok) {
        await cache.setJson(scrapeCacheKey, result, 300);
      }
      res.setHeader('X-Cache', 'MISS');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Async background batch email queue job (returns 202 immediately; poll /api/jobs/:jobId/status)
  router.post('/jobs/email-batch', (req, res) => {
    const body = req.body || {};
    const jobId = `job_email_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();
    const jobRecord = {
      id: jobId,
      tier: 'EMAIL_BATCH',
      market_mode: String(store.getState().settings?.marketMode || 'AUTO_TIMEZONE'),
      language_style: 'multi',
      status: 'queued',
      progress_percent: 10,
      current_step: 'Queued for background multi-inbox dispatch',
      share_token: jobId,
      created_at: nowIso,
      updated_at: nowIso
    };
    store.update((s) => {
      if (!Array.isArray(s.generationJobs)) s.generationJobs = [];
      s.generationJobs.unshift(jobRecord);
      s.generationJobs = s.generationJobs.slice(0, 40);
    });

    setImmediate(async () => {
      try {
        store.update((s) => {
          const j = (s.generationJobs || []).find((x) => x.id === jobId);
          if (j) {
            j.status = 'processing';
            j.progress_percent = 45;
            j.current_step = 'Dispatching batch across rotating inboxes';
            j.updated_at = new Date().toISOString();
          }
        });
        const state = store.getState();
        const isLive = state.settings?.appMode === 'live' && body.simulate !== true;
        const report = await dispatchEmailBatch({
          state,
          env,
          batchSize: safeNumber(body.batchSize, 5, { min: 1, max: 30 }),
          simulate: !isLive,
          fetchFn
        });
        store.update((s) => {
          const j = (s.generationJobs || []).find((x) => x.id === jobId);
          if (j) {
            j.status = 'completed';
            j.progress_percent = 100;
            j.current_step = `Dispatched ${report.sentCount || 0} email(s) (${report.failoverCount || 0} failover)`;
            j.qa_report_json = report;
            j.updated_at = new Date().toISOString();
          }
        });
      } catch (err) {
        store.update((s) => {
          const j = (s.generationJobs || []).find((x) => x.id === jobId);
          if (j) {
            j.status = 'failed';
            j.error_log = err?.message || 'Background email batch failed';
            j.updated_at = new Date().toISOString();
          }
        });
      }
    });

    return res.status(202).json({
      ok: true,
      jobId,
      job: { id: jobId, status: 'queued', progressPercent: 10 },
      statusUrl: `/api/jobs/${encodeURIComponent(jobId)}/status`
    });
  });

  router.post('/jobs/start', async (req, res, next) => {
    try {
      const body = req.body || {};
      const started = await startPackGenerationJob({
        store,
        env,
        payload: body,
        fetchFn,
        runSyncForTest: Boolean(body.runSyncForTest)
      });
      const statusCode = body.runSyncForTest ? 200 : 202;
      res.status(statusCode).json({
        ok: true,
        job: started.job,
        statusUrl: `/api/jobs/${encodeURIComponent(started.job.id)}/status`,
        portalUrl: started.job.portalUrl,
        pdfUrl: started.job.pdfUrl,
        samplePdfUrl: started.job.samplePdfUrl
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/jobs', (_req, res) => {
    res.json({ ok: true, jobs: listJobs(store, 30) });
  });

  router.get('/jobs/:jobId/status', (req, res) => {
    const job = getJobById(store, req.params.jobId);
    if (!job) return res.status(404).json({ ok: false, error: 'Generation job not found.' });
    const pack = job.pack_content_json || null;
    res.json({
      ok: true,
      job: {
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
        brandProfile: job.brand_profile_json || null,
        errorLog: job.error_log || null,
        createdAt: job.created_at,
        updatedAt: job.updated_at
      }
    });
  });

  router.get('/jobs/:jobId/pdf', async (req, res, next) => {
    try {
      const job = getJobById(store, req.params.jobId);
      if (!job || job.status !== 'completed' || !job.pack_content_json) {
        return res.status(404).json({ ok: false, error: 'Completed job PDF not ready yet.' });
      }
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: job.pack_content_json,
        mode: 'full',
        settings: store.getState().settings
      });
      const slug = String(job.pack_content_json.clientName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brand';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-${String(job.tier || 'starter').toLowerCase()}-pack.pdf"`);
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  router.get('/jobs/:jobId/sample.pdf', async (req, res, next) => {
    try {
      const job = getJobById(store, req.params.jobId);
      if (!job || job.status !== 'completed' || !job.pack_content_json) {
        return res.status(404).json({ ok: false, error: 'Completed job sample PDF not ready yet.' });
      }
      const samplePkg = job.sample_pack_json || buildTwoPageSampleFromPack(job.pack_content_json);
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: samplePkg,
        mode: 'sample',
        settings: store.getState().settings
      });
      const slug = String(job.pack_content_json.clientName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brand';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-2page-sample.pdf"`);
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  // ==========================================================================
  // SENT EMAILS & SAMPLES INSPECTOR API (Part 3B)
  // ==========================================================================
  router.get('/outreach-inspector', (req, res) => {
    const state = store.getState();
    const result = queryOutreachInspector(state, {
      search: req.query.search || req.query.q || '',
      market: req.query.market || 'ALL',
      status: req.query.status || 'ALL',
      channel: req.query.channel || 'ALL',
      withSample: req.query.withSample || '',
      page: req.query.page || 1,
      limit: req.query.limit || 20,
      hideDemo: req.query.hideDemo || ''
    });
    res.json({ ok: true, ...result });
  });

  router.get('/outreach-inspector/:id', (req, res) => {
    const record = findOutreachLogById(store.getState(), req.params.id);
    if (!record) {
      return res.status(404).json({ ok: false, error: 'Outreach record not found.' });
    }
    res.json({ ok: true, record });
  });

  router.get('/outreach-inspector/:id/sample.pdf', async (req, res, next) => {
    try {
      const state = store.getState();
      const record = findOutreachLogById(state, req.params.id);
      if (!record) {
        return res.status(404).json({ ok: false, error: 'Outreach record not found.' });
      }
      const { buffer, filename } = await generateOutreachSamplePdf(state, record);
      const isDownload = String(req.query.download || '') === '1' || String(req.query.download || '').toLowerCase() === 'true';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // ==========================================================================
  // UNIVERSAL ENTITY DETAILS API (In-Place Liquid-Glass Pop-Up Modals)
  // ==========================================================================
  router.get('/details/:entityType/:id', (req, res) => {
    const state = store.getState();
    const entityType = String(req.params.entityType || '').trim().toLowerCase();
    const id = String(req.params.id || '').trim();
    const detail = resolveEntityDetail(state, env, entityType, id);
    if (!detail) {
      return res.status(404).json({ ok: false, error: `Record not found for ${entityType}:${id}.` });
    }
    return res.json({ ok: true, entityType, detail });
  });

  // Safe client-uploaded reference file download (Admin view — path-traversal protected)
  router.get('/crm/:id/attachments/:attId', (req, res) => {
    const state = store.getState();
    const client = (state.crmClients || []).find((c) => c.id === req.params.id);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'CRM client not found.' });
    }
    const att = (client.attachments || []).find((a) => a.id === req.params.attId);
    if (!att || !att.relativePath) {
      return res.status(404).json({ ok: false, error: 'Attachment not found.' });
    }
    const uploadsRoot = path.resolve(process.cwd(), 'data', 'uploads');
    const resolved = path.resolve(uploadsRoot, att.relativePath);
    if (!resolved.startsWith(uploadsRoot + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ ok: false, error: 'Attachment file unavailable on disk.' });
    }
    const isDownload = String(req.query.download || '') === '1' || String(req.query.download || '').toLowerCase() === 'true';
    const safeName = String(att.originalName || 'attachment').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', att.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="${safeName}"`);
    return fs.createReadStream(resolved).pipe(res);
  });

  return router;
}

