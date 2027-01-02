/**
 * Production Circuit Breaker + Strict Outbound Fetch Timeout Utility.
 *
 * - Opens for 60 seconds after 5 consecutive vendor failures.
 * - Transitions to HALF_OPEN after cooldown to safely probe vendor recovery.
 * - Enforces strict AbortController timeouts on every third-party HTTP call
 *   (10s Cashfree/Meta, 15s-25s Gemini, 12s Email Relay) so hung requests never stall Express.
 */

export const VENDOR_TIMEOUTS_MS = Object.freeze({
  cashfree: 10000,
  meta_graph: 10000,
  gemini: 20000,
  email_relay: 12000,
  serper: 10000,
  tavily: 10000,
  supabase: 8000,
  redis: 2500
});

export class CircuitBreaker {
  constructor(name, { failureThreshold = 5, openDurationMs = 60000 } = {}) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.openDurationMs = openDurationMs;
    this.state = 'CLOSED'; // CLOSED | OPEN | HALF_OPEN
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.lastError = '';
    this.lastSuccessAt = null;
    this.totalTrips = 0;
  }

  canExecute(nowMs = Date.now()) {
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN') {
      if (nowMs - this.openedAt >= this.openDurationMs) {
        this.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    // HALF_OPEN permits single probe
    return true;
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
    this.state = 'CLOSED';
    this.lastError = '';
    this.lastSuccessAt = new Date().toISOString();
  }

  recordFailure(reason = 'Upstream request failed', nowMs = Date.now()) {
    this.consecutiveFailures += 1;
    this.lastError = String(reason || 'Upstream failure').slice(0, 180);
    if (this.state === 'HALF_OPEN' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = nowMs;
      this.totalTrips += 1;
    }
  }

  reset() {
    this.state = 'CLOSED';
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.lastError = '';
  }

  getStatus(nowMs = Date.now()) {
    let effectiveState = this.state;
    let retryAfterSec = 0;
    if (this.state === 'OPEN') {
      const elapsed = nowMs - this.openedAt;
      if (elapsed >= this.openDurationMs) {
        effectiveState = 'HALF_OPEN';
      } else {
        retryAfterSec = Math.ceil((this.openDurationMs - elapsed) / 1000);
      }
    }
    return {
      vendor: this.name,
      state: effectiveState,
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      retryAfterSec,
      totalTrips: this.totalTrips,
      lastError: this.lastError,
      lastSuccessAt: this.lastSuccessAt
    };
  }

  async execute(fn, { fallback = null } = {}) {
    if (!this.canExecute()) {
      const status = this.getStatus();
      if (typeof fallback === 'function') {
        return fallback(new Error(`Circuit breaker OPEN for ${this.name} (retry in ${status.retryAfterSec}s)`), status);
      }
      const err = new Error(`Circuit breaker OPEN for ${this.name} (retry in ${status.retryAfterSec}s)`);
      err.code = 'CIRCUIT_OPEN';
      err.retryAfterSec = status.retryAfterSec;
      throw err;
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure(err?.message || 'Upstream call error');
      if (typeof fallback === 'function') {
        return fallback(err, this.getStatus());
      }
      throw err;
    }
  }
}

const breakerRegistry = new Map();

export function getCircuitBreaker(vendor, opts = {}) {
  const key = String(vendor || 'default').toLowerCase();
  if (!breakerRegistry.has(key)) {
    breakerRegistry.set(key, new CircuitBreaker(key, opts));
  }
  return breakerRegistry.get(key);
}

export function resetAllCircuitBreakers() {
  for (const breaker of breakerRegistry.values()) {
    breaker.reset();
  }
}

export function getAllCircuitBreakerStatuses() {
  const defaultVendors = ['gemini', 'cashfree', 'serper', 'tavily', 'email_relay', 'meta_graph'];
  for (const v of defaultVendors) getCircuitBreaker(v);
  const out = {};
  for (const [key, breaker] of breakerRegistry.entries()) {
    out[key] = breaker.getStatus();
  }
  return out;
}

/**
 * Wraps any outbound fetch call with a strict AbortController timeout and optional circuit breaker tracking.
 */
export async function fetchWithTimeout(fetchFn, url, options = {}, { timeoutMs = 10000, vendor = '' } = {}) {
  if (typeof fetchFn !== 'function') {
    throw new Error('Outbound fetch client unavailable');
  }
  const breaker = vendor ? getCircuitBreaker(vendor) : null;
  if (breaker && !breaker.canExecute()) {
    const st = breaker.getStatus();
    const err = new Error(`Circuit breaker OPEN for ${vendor} (retry in ${st.retryAfterSec}s)`);
    err.code = 'CIRCUIT_OPEN';
    err.retryAfterSec = st.retryAfterSec;
    throw err;
  }

  const resolvedTimeout = Math.max(1000, Math.min(30000, Number(timeoutMs) || VENDOR_TIMEOUTS_MS[vendor] || 10000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), resolvedTimeout);

  try {
    const res = await fetchFn(url, { ...options, signal: controller.signal });
    if (breaker) {
      if (res.status >= 500 || res.status === 429) {
        breaker.recordFailure(`HTTP ${res.status}`);
      } else {
        breaker.recordSuccess();
      }
    }
    return res;
  } catch (err) {
    if (breaker) {
      breaker.recordFailure(err?.name === 'AbortError' ? `Timeout after ${resolvedTimeout}ms` : (err?.message || 'Network error'));
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
