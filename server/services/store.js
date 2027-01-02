import fs from 'node:fs';
import path from 'node:path';
import { createInitialState } from '../data/defaults.js';
import { sanitizeCheckoutPaymentUrl } from './cashfreeService.js';

const REMOTE_STATE_KEY = 'content_studio_hybrid_os_state_v3';

/**
 * Atomic JSON state store with automatic directory creation, corrupted-file recovery,
 * optional Upstash Redis REST cloud persistence (zero-cost Render Free survival across redeploys!),
 * and clean in-memory mode for unit tests or read-only serverless environments.
 */
export class StateStore {
  constructor({ filePath = null, env = {}, inMemory = false, fetchFn = globalThis.fetch } = {}) {
    this.filePath = inMemory ? null : filePath;
    this.env = env;
    this.inMemory = inMemory;
    this.fetchFn = fetchFn;
    this._remoteSyncTimer = null;
    this.remoteHydrated = false;
    this.state = this._load();
  }

  _hasRemoteCloud() {
    return Boolean(this.env?.UPSTASH_REDIS_REST_URL && this.env?.UPSTASH_REDIS_REST_TOKEN && typeof this.fetchFn === 'function');
  }

  async hydrateFromRemote() {
    if (!this._hasRemoteCloud()) return { ok: false, skipped: true };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await this.fetchFn(`${this.env.UPSTASH_REDIS_REST_URL}/get/${encodeURIComponent(REMOTE_STATE_KEY)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.env.UPSTASH_REDIS_REST_TOKEN}` },
        signal: controller.signal
      });
      if (!res.ok) return { ok: false, status: res.status };
      const data = await res.json().catch(() => null);
      if (data && typeof data.result === 'string' && data.result.trim()) {
        const parsed = JSON.parse(data.result);
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.plans)) {
          this.state = this._hydrateMissingKeys(parsed);
          this._persistLocal(this.state);
          this.remoteHydrated = true;
          return { ok: true, hydrated: true };
        }
      }
      this.remoteHydrated = true;
      return { ok: true, hydrated: false };
    } catch (err) {
      return { ok: false, error: err?.message || 'Remote hydrate failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  async syncToRemoteNow() {
    if (!this._hasRemoteCloud()) return { ok: false, skipped: true };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const payload = JSON.stringify(this.state);
      const res = await this.fetchFn(`${this.env.UPSTASH_REDIS_REST_URL}/set/${encodeURIComponent(REMOTE_STATE_KEY)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.UPSTASH_REDIS_REST_TOKEN}`,
          'Content-Type': 'text/plain; charset=utf-8'
        },
        body: payload,
        signal: controller.signal
      });
      return { ok: res.ok, status: res.status };
    } catch (err) {
      return { ok: false, error: err?.message || 'Remote sync failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  _scheduleRemoteSync() {
    if (!this._hasRemoteCloud()) return;
    if (this._remoteSyncTimer) clearTimeout(this._remoteSyncTimer);
    this._remoteSyncTimer = setTimeout(() => {
      this._remoteSyncTimer = null;
      this.syncToRemoteNow().catch(() => {});
    }, 250);
    this._remoteSyncTimer.unref?.();
  }

  _load() {
    if (!this.filePath) {
      return createInitialState(this.env);
    }
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && Array.isArray(parsed.plans)) {
            return this._hydrateMissingKeys(parsed);
          }
        }
      }
    } catch {
      // Corrupted state file: back it up and recover cleanly with defaults
      try {
        if (fs.existsSync(this.filePath)) {
          fs.copyFileSync(this.filePath, `${this.filePath}.corrupt.${Date.now()}`);
        }
      } catch {
        // Ignore backup error on read-only FS
      }
    }
    const fresh = createInitialState(this.env);
    this._persistLocal(fresh);
    return fresh;
  }

  _hydrateMissingKeys(existing) {
    const defaults = createInitialState(this.env);
    const mergedSettings = { ...defaults.settings, ...(existing.settings || {}) };
    // Auto-migrate legacy persisted state cleanly off deprecated or non-checkout payment URLs
    // (e.g. legacy gateways, merchant.cashfree.com dashboard URLs, or /webhook/cashfree URLs).
    if ('razorpayLinkBase' in mergedSettings) {
      delete mergedSettings.razorpayLinkBase;
    }
    mergedSettings.cashfreeLinkBase = sanitizeCheckoutPaymentUrl(
      mergedSettings.cashfreeLinkBase || this.env?.CASHFREE_PAYMENT_LINK_BASE || ''
    );
    if (!['SANDBOX', 'PRODUCTION'].includes(String(mergedSettings.cashfreeEnv || '').toUpperCase())) {
      mergedSettings.cashfreeEnv = defaults.settings.cashfreeEnv || 'SANDBOX';
    }
    const cleanClients = (Array.isArray(existing.crmClients) ? existing.crmClients : defaults.crmClients).map((c) => {
      if (!c || typeof c !== 'object') return c;
      const copy = { ...c };
      if (copy.advancePaymentUrl) copy.advancePaymentUrl = sanitizeCheckoutPaymentUrl(copy.advancePaymentUrl);
      if (copy.finalPaymentUrl) copy.finalPaymentUrl = sanitizeCheckoutPaymentUrl(copy.finalPaymentUrl);
      return copy;
    });
    return {
      ...defaults,
      ...existing,
      settings: mergedSettings,
      layoutConfig: existing.layoutConfig && Array.isArray(existing.layoutConfig.widgets)
        ? { ...defaults.layoutConfig, ...existing.layoutConfig }
        : defaults.layoutConfig,
      analyticsSeries: Array.isArray(existing.analyticsSeries) ? existing.analyticsSeries : defaults.analyticsSeries,
      emailOutboxQueue: Array.isArray(existing.emailOutboxQueue) ? existing.emailOutboxQueue : defaults.emailOutboxQueue,
      autoPilot: { ...defaults.autoPilot, ...(existing.autoPilot || {}) },
      reelsGrowth: { ...defaults.reelsGrowth, ...(existing.reelsGrowth || {}) },
      strategyDirective: { ...defaults.strategyDirective, ...(existing.strategyDirective || {}) },
      plans: Array.isArray(existing.plans) && existing.plans.length > 0 ? existing.plans : defaults.plans,
      leads: Array.isArray(existing.leads) ? existing.leads : defaults.leads,
      inboxes: Array.isArray(existing.inboxes) && existing.inboxes.length > 0 ? existing.inboxes : defaults.inboxes,
      crmClients: cleanClients,
      reviews: Array.isArray(existing.reviews) ? existing.reviews : defaults.reviews,
      executionAgents: Array.isArray(existing.executionAgents) && existing.executionAgents.length > 0
        ? existing.executionAgents
        : defaults.executionAgents,
      parallelHunts: Array.isArray(existing.parallelHunts) && existing.parallelHunts.length > 0
        ? existing.parallelHunts
        : defaults.parallelHunts,
      generationJobs: Array.isArray(existing.generationJobs) ? existing.generationJobs : [],
      outreachLogs: Array.isArray(existing.outreachLogs) ? existing.outreachLogs : (defaults.outreachLogs || []),
      backups: Array.isArray(existing.backups) ? existing.backups : []
    };
  }

  validateSchema() {
    const s = this.state;
    const ok = Boolean(
      s &&
      typeof s === 'object' &&
      s.settings &&
      Array.isArray(s.plans) &&
      s.plans.length > 0 &&
      Array.isArray(s.leads) &&
      Array.isArray(s.crmClients) &&
      Array.isArray(s.inboxes)
    );
    if (!ok) {
      this.state = this._hydrateMissingKeys(s || {});
      return { ok: true, recovered: true };
    }
    return { ok: true, recovered: false };
  }

  onWrite(listener) {
    if (!this._writeListeners) this._writeListeners = new Set();
    if (typeof listener === 'function') this._writeListeners.add(listener);
  }

  _notifyWriteListeners() {
    if (!this._writeListeners) return;
    for (const fn of this._writeListeners) {
      try { fn(this.state); } catch { /* never block store writes */ }
    }
  }

  _persistLocal(nextState) {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Never crash request on read-only filesystem; keep in-memory state intact
    }
  }

  _persist(nextState) {
    this._persistLocal(nextState);
    this._scheduleRemoteSync();
    this._notifyWriteListeners();
  }

  getState() {
    return this.state;
  }

  update(mutator) {
    const result = mutator(this.state);
    this.state.updatedAt = new Date().toISOString();
    this._persist(this.state);
    return result;
  }

  replaceState(nextPartial) {
    this.state = this._hydrateMissingKeys(nextPartial);
    this.state.updatedAt = new Date().toISOString();
    this._persist(this.state);
    return this.state;
  }

  reset() {
    this.state = createInitialState(this.env);
    this._persist(this.state);
    return this.state;
  }
}
