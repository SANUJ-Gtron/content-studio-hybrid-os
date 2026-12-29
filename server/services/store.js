import fs from 'node:fs';
import path from 'node:path';
import { createInitialState } from '../data/defaults.js';

/**
 * Atomic JSON state store with automatic directory creation, corrupted-file recovery,
 * and clean in-memory mode for unit tests or read-only serverless environments.
 */
export class StateStore {
  constructor({ filePath = null, env = {}, inMemory = false } = {}) {
    this.filePath = inMemory ? null : filePath;
    this.env = env;
    this.state = this._load();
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
    this._persist(fresh);
    return fresh;
  }

  _hydrateMissingKeys(existing) {
    const defaults = createInitialState(this.env);
    return {
      ...defaults,
      ...existing,
      settings: { ...defaults.settings, ...(existing.settings || {}) },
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
      crmClients: Array.isArray(existing.crmClients) ? existing.crmClients : defaults.crmClients,
      reviews: Array.isArray(existing.reviews) ? existing.reviews : defaults.reviews,
      executionAgents: Array.isArray(existing.executionAgents) && existing.executionAgents.length > 0
        ? existing.executionAgents
        : defaults.executionAgents,
      parallelHunts: Array.isArray(existing.parallelHunts) && existing.parallelHunts.length > 0
        ? existing.parallelHunts
        : defaults.parallelHunts
    };
  }

  _persist(nextState) {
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
