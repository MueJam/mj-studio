export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly retryAfterSec: number;
  readonly resetAtMs: number;
}

export interface IRateLimiter {
  consume(key: string): Promise<RateLimitDecision>;
}

export interface FixedWindowRateLimiterOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly maxBuckets?: number;
  readonly nowFn?: () => number;
}

interface RateBucket {
  windowStartMs: number;
  count: number;
}

const DEFAULT_MAX_BUCKETS = 10_000;
const MAX_KEY_LENGTH = 512;

export class FixedWindowRateLimiter implements IRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;
  private readonly nowFn: () => number;
  private readonly buckets = new Map<string, RateBucket>();

  constructor(options: FixedWindowRateLimiterOptions) {
    if (!Number.isInteger(options.limit) || options.limit <= 0) {
      throw new Error("Rate limit must be a positive integer.");
    }
    if (!Number.isInteger(options.windowMs) || options.windowMs <= 0) {
      throw new Error("Rate limit windowMs must be a positive integer.");
    }
    const maxBuckets = options.maxBuckets ?? DEFAULT_MAX_BUCKETS;
    if (!Number.isInteger(maxBuckets) || maxBuckets <= 0) {
      throw new Error("Rate limiter maxBuckets must be a positive integer.");
    }
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxBuckets = maxBuckets;
    this.nowFn = options.nowFn ?? Date.now;
  }

  async consume(key: string): Promise<RateLimitDecision> {
    const nowMs = this.nowFn();
    const bucketKey = key.slice(0, MAX_KEY_LENGTH);
    const windowStartMs = Math.floor(nowMs / this.windowMs) * this.windowMs;
    const resetAtMs = windowStartMs + this.windowMs;
    let bucket = this.buckets.get(bucketKey);
    if (bucket === undefined || bucket.windowStartMs !== windowStartMs) {
      this.ensureCapacity(nowMs, windowStartMs);
      bucket = { windowStartMs, count: 0 };
      this.buckets.set(bucketKey, bucket);
    }
    if (bucket.count >= this.limit) {
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1_000)),
        resetAtMs,
      };
    }
    bucket.count++;
    return {
      allowed: true,
      limit: this.limit,
      remaining: this.limit - bucket.count,
      retryAfterSec: 0,
      resetAtMs,
    };
  }

  size(): number {
    return this.buckets.size;
  }

  private ensureCapacity(nowMs: number, windowStartMs: number): void {
    if (this.buckets.size < this.maxBuckets) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.windowStartMs < windowStartMs || bucket.windowStartMs + this.windowMs <= nowMs) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldest = this.buckets.keys().next();
      if (oldest.done === true) break;
      this.buckets.delete(oldest.value);
    }
  }
}

export function createFixedWindowRateLimiter(
  options: FixedWindowRateLimiterOptions,
): FixedWindowRateLimiter {
  return new FixedWindowRateLimiter(options);
}
