import crypto from 'node:crypto';

/**
 * Unified Upstash Redis REST Cache + Idempotency Store + Distributed Rate-Limit Counter
 * with automatic local in-memory TTL fallback when Upstash Redis is not configured.
 *
 * - Keeps Express stateless across multiple Render instances when Upstash Redis is connected.
 * - Uses strict AbortController timeouts (2.5s) so a slow Redis hop never stalls user traffic.
 */
export class RedisCacheService {
  constructor({ env = {}, fetchFn = globalThis.fetch } = {}) {
    this.env = env;
    this.fetchFn = fetchFn;
    this.localStore = new Map(); // key -> { value, expiresAt }
    this.keyIndex = new Set(); // tracks cache keys for prefix invalidation
  }

  isRemoteConfigured() {
    return Boolean(
      this.env?.UPSTASH_REDIS_REST_URL &&
      this.env?.UPSTASH_REDIS_REST_TOKEN &&
      typeof this.fetchFn === 'function'
    );
  }

  _pruneLocal(key) {
    const entry = this.localStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.localStore.delete(key);
      this.keyIndex.delete(key);
      return null;
    }
    return entry.value;
  }

  async _upstashCommand(parts = [], timeoutMs = 2500) {
    if (!this.isRemoteConfigured()) return { ok: false, skipped: true };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.fetchFn(`${this.env.UPSTASH_REDIS_REST_URL}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.UPSTASH_REDIS_REST_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(parts),
        signal: controller.signal
      });
      if (!res.ok) return { ok: false, status: res.status };
      const json = await res.json().catch(() => null);
      return { ok: true, result: json?.result ?? null };
    } catch (err) {
      return { ok: false, error: err?.message || 'Redis request failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  async ping() {
    if (!this.isRemoteConfigured()) {
      return { configured: false, ok: true, mode: 'memory_fallback', latencyMs: 0 };
    }
    const start = Date.now();
    const res = await this._upstashCommand(['PING'], 2500);
    return {
      configured: true,
      ok: Boolean(res.ok && String(res.result || '').toUpperCase() === 'PONG'),
      mode: 'upstash_redis_rest',
      latencyMs: Date.now() - start,
      error: res.ok ? '' : (res.error || `HTTP ${res.status || 'ERR'}`)
    };
  }

  async getJson(key) {
    const localVal = this._pruneLocal(key);
    if (localVal !== null) return localVal;

    if (this.isRemoteConfigured()) {
      const res = await this._upstashCommand(['GET', key]);
      if (res.ok && typeof res.result === 'string' && res.result) {
        try {
          const parsed = JSON.parse(res.result);
          this.localStore.set(key, { value: parsed, expiresAt: Date.now() + 15000 });
          this.keyIndex.add(key);
          return parsed;
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  async setJson(key, value, ttlSeconds = 60) {
    const ttl = Math.max(5, Math.min(86400 * 7, Math.round(Number(ttlSeconds) || 60)));
    this.localStore.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
    this.keyIndex.add(key);

    if (this.isRemoteConfigured()) {
      await this._upstashCommand(['SET', key, JSON.stringify(value), 'EX', String(ttl)]);
    }
    return true;
  }

  async del(key) {
    this.localStore.delete(key);
    this.keyIndex.delete(key);
    if (this.isRemoteConfigured()) {
      await this._upstashCommand(['DEL', key]);
    }
  }

  async invalidatePrefix(prefix) {
    const matching = [];
    for (const k of this.keyIndex) {
      if (k.startsWith(prefix)) matching.push(k);
    }
    for (const k of matching) {
      this.localStore.delete(k);
      this.keyIndex.delete(k);
    }
    if (this.isRemoteConfigured() && matching.length > 0) {
      await this._upstashCommand(['DEL', ...matching]);
    }
    return matching.length;
  }

  /**
   * Idempotency Key Deduplication (24h+ TTL, atomic SET NX in Redis + memory fallback).
   * Prevents duplicate Cashfree orders/links or duplicate webhook CRM writes on retries.
   */
  _formatIdempotencyKey(namespace, rawKey) {
    const clean = String(rawKey || '').trim();
    if (!clean) return '';
    const digest = crypto.createHash('sha256').update(`${namespace}:${clean}`).digest('hex').slice(0, 32);
    return `idem:${namespace}:${digest}`;
  }

  async checkOrLockIdempotency(namespace, rawKey, ttlSeconds = 86400) {
    const fullKey = this._formatIdempotencyKey(namespace, rawKey);
    if (!fullKey) return { duplicate: false, key: '', cachedResponse: null };

    const existingLocal = this._pruneLocal(fullKey);
    if (existingLocal) {
      return {
        duplicate: true,
        key: fullKey,
        cachedResponse: existingLocal.response || null,
        lockedAt: existingLocal.at
      };
    }

    const ttl = Math.max(3600, Math.round(Number(ttlSeconds) || 86400));
    const lockRecord = { status: 'processing', at: new Date().toISOString(), response: null };

    if (this.isRemoteConfigured()) {
      const setRes = await this._upstashCommand(['SET', fullKey, JSON.stringify(lockRecord), 'EX', String(ttl), 'NX']);
      if (setRes.ok && setRes.result === null) {
        const existingRemote = await this.getJson(fullKey);
        return {
          duplicate: true,
          key: fullKey,
          cachedResponse: existingRemote?.response || null,
          lockedAt: existingRemote?.at || null
        };
      }
    }

    this.localStore.set(fullKey, { value: lockRecord, expiresAt: Date.now() + ttl * 1000 });
    this.keyIndex.add(fullKey);
    return { duplicate: false, key: fullKey, cachedResponse: null };
  }

  async completeIdempotency(namespace, rawKey, responsePayload, ttlSeconds = 86400) {
    const fullKey = this._formatIdempotencyKey(namespace, rawKey);
    if (!fullKey) return;
    const ttl = Math.max(3600, Math.round(Number(ttlSeconds) || 86400));
    const completed = {
      status: 'completed',
      at: new Date().toISOString(),
      response: responsePayload
    };
    await this.setJson(fullKey, completed, ttl);
  }

  /**
   * Distributed rate-limit counter incrementer for express-rate-limit custom store.
   */
  async incrementWindowCounter(bucketKey, windowMs) {
    const ttlSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    const fullKey = `rl:${bucketKey}`;

    if (this.isRemoteConfigured()) {
      const inc = await this._upstashCommand(['INCR', fullKey]);
      if (inc.ok && typeof inc.result === 'number') {
        if (inc.result === 1) {
          await this._upstashCommand(['EXPIRE', fullKey, String(ttlSeconds)]);
        }
        return { totalHits: inc.result, resetTime: new Date(Date.now() + windowMs) };
      }
    }

    const now = Date.now();
    const existing = this.localStore.get(fullKey);
    if (!existing || now > existing.expiresAt) {
      const expiresAt = now + windowMs;
      this.localStore.set(fullKey, { value: 1, expiresAt });
      return { totalHits: 1, resetTime: new Date(expiresAt) };
    }
    existing.value += 1;
    return { totalHits: existing.value, resetTime: new Date(existing.expiresAt) };
  }

  createRateLimitStore(prefix = 'api') {
    const self = this;
    return {
      localKeys: !this.isRemoteConfigured(),
      windowMs: 60000,
      init(options) {
        this.windowMs = options.windowMs || 60000;
      },
      async increment(key) {
        return self.incrementWindowCounter(`${prefix}:${key}`, this.windowMs);
      },
      async decrement(key) {
        const fullKey = `rl:${prefix}:${key}`;
        const existing = self.localStore.get(fullKey);
        if (existing && existing.value > 0) existing.value -= 1;
      },
      async resetKey(key) {
        await self.del(`rl:${prefix}:${key}`);
      }
    };
  }
}

export function createRedisCache({ env = {}, fetchFn = globalThis.fetch } = {}) {
  return new RedisCacheService({ env, fetchFn });
}
