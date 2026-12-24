export class RateLimiter {
  constructor({ windowMs, max }) {
    this.windowMs = windowMs;
    this.max = max;
    this.buckets = new Map();
    this.checks = 0;
  }

  check(key, now = Date.now()) {
    this.checks += 1;
    if (this.checks % 250 === 0) this.prune(now);

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, bucket);
    }

    if (bucket.count >= this.max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1, bucket.resetAt - now),
        resetAt: bucket.resetAt,
      };
    }

    bucket.count += 1;
    return {
      allowed: true,
      remaining: this.max - bucket.count,
      retryAfterMs: 0,
      resetAt: bucket.resetAt,
    };
  }

  prune(now = Date.now()) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  clear() {
    this.buckets.clear();
    this.checks = 0;
  }
}
