const SYSTEM_FAILURE_OUTCOMES = new Set(['TIMEOUT', 'UNREACHABLE', 'SERVER_ERROR', 'BAD_RESPONSE']);

class CircuitBreaker {
  constructor(name, { failureThreshold = 3, cooldownMs = 15000 } = {}) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.reset();
  }

  reset() {
    this.state = 'CLOSED';
    this.failures = 0;
    this.openedAt = null;
    this.lastError = null;
  }

  canRequest() {
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN') {
      const elapsed = Date.now() - this.openedAt;
      if (elapsed >= this.cooldownMs) {
        this.state = 'HALF_OPEN';
        console.log(`[circuit:${this.name}] OPEN -> HALF_OPEN (thử kết nối lại sau ${this.cooldownMs}ms)`);
        return true;
      }
      return false;
    }
    return true;
  }

  retryAfterMs() {
    if (this.state !== 'OPEN' || !this.openedAt) return 0;
    return Math.max(this.cooldownMs - (Date.now() - this.openedAt), 0);
  }

  recordOutcome(outcome, errorMessage = null) {
    if (!SYSTEM_FAILURE_OUTCOMES.has(outcome)) {
      if (this.state !== 'CLOSED' || this.failures > 0) {
        console.log(`[circuit:${this.name}] ${this.state} -> CLOSED (dịch vụ phản hồi bình thường)`);
      }
      this.reset();
      return;
    }

    this.failures += 1;
    this.lastError = errorMessage || outcome;
    if (this.state === 'HALF_OPEN' || this.failures >= this.failureThreshold) {
      const prev = this.state;
      this.state = 'OPEN';
      this.openedAt = Date.now();
      if (prev !== 'OPEN') {
        console.log(`[circuit:${this.name}] ${prev} -> OPEN (${this.failures}/${this.failureThreshold} lỗi liên tiếp: ${this.lastError})`);
      }
    }
  }

  snapshot() {
    if (this.state === 'OPEN' && this.retryAfterMs() === 0) {
      this.state = 'HALF_OPEN';
    }
    return {
      state: this.state,
      failures: this.failures,
      failure_threshold: this.failureThreshold,
      cooldown_ms: this.cooldownMs,
      retry_after_ms: this.retryAfterMs(),
      last_error: this.lastError,
    };
  }
}

class FallbackCache {
  constructor({ ttlMs = 10 * 60 * 1000 } = {}) {
    this.ttlMs = ttlMs;
    this.store = new Map();
  }

  set(key, data) {
    const now = Date.now();
    this.store.set(key, {
      data,
      cached_at: new Date(now).toISOString(),
      expiresAt: now + this.ttlMs,
    });
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return { data: entry.data, cached_at: entry.cached_at };
  }

  delete(key) {
    this.store.delete(key);
  }

  deleteByPrefix(prefix) {
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
  }

  clear() {
    this.store.clear();
  }

  stats() {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (now > v.expiresAt) this.store.delete(k);
    }
    return { entries: this.store.size, ttl_seconds: Math.round(this.ttlMs / 1000) };
  }
}

module.exports = { CircuitBreaker, FallbackCache, SYSTEM_FAILURE_OUTCOMES };
