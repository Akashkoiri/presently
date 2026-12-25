import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;
const globalForRateLimit = globalThis as typeof globalThis & {
  __presentlyRateLimitBuckets?: Map<string, Bucket>;
  __presentlyUpstashRedis?: Redis | null;
  __presentlyUpstashLimiters?: Map<string, Ratelimit>;
};

function getUpstashCredentials(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim();
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim();

  if (!url || !token) return null;
  return { url, token };
}

export function isUpstashRateLimitEnabled(): boolean {
  return getUpstashCredentials() !== null;
}

function getUpstashRedis(): Redis | null {
  const creds = getUpstashCredentials();
  if (!creds) return null;
  if (!globalForRateLimit.__presentlyUpstashRedis) {
    globalForRateLimit.__presentlyUpstashRedis = new Redis({
      url: creds.url,
      token: creds.token,
    });
  }
  return globalForRateLimit.__presentlyUpstashRedis;
}

function getUpstashLimiter(limit: number, windowMs: number): Ratelimit | null {
  const redis = getUpstashRedis();
  if (!redis) return null;

  if (!globalForRateLimit.__presentlyUpstashLimiters) {
    globalForRateLimit.__presentlyUpstashLimiters = new Map();
  }
  const cacheKey = `${limit}:${windowMs}`;
  let limiter = globalForRateLimit.__presentlyUpstashLimiters.get(cacheKey);
  if (!limiter) {
    const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
      prefix: "presently:rl",
      analytics: false,
    });
    globalForRateLimit.__presentlyUpstashLimiters.set(cacheKey, limiter);
  }
  return limiter;
}

function getBuckets(): Map<string, Bucket> {
  if (!globalForRateLimit.__presentlyRateLimitBuckets) {
    globalForRateLimit.__presentlyRateLimitBuckets = new Map<string, Bucket>();
  }
  return globalForRateLimit.__presentlyRateLimitBuckets;
}

function pruneExpired(buckets: Map<string, Bucket>, now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
  // If still oversized (e.g. flood of distinct keys), drop oldest entries.
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

/**
 * In-memory fixed-window rate limiter (used directly in unit tests and as a
 * fallback when Upstash Redis is not configured).
 */
export function checkRateLimit(
  key: string,
  options: { limit: number; windowMs: number; now?: number }
): RateLimitResult {
  const now = options.now ?? Date.now();
  const buckets = getBuckets();
  pruneExpired(buckets, now);

  const existing = buckets.get(key);
  let bucket: Bucket;

  if (!existing || existing.resetAt <= now) {
    bucket = { count: 1, resetAt: now + options.windowMs };
    buckets.set(key, bucket);
  } else {
    bucket = { count: existing.count + 1, resetAt: existing.resetAt };
    buckets.set(key, bucket);
  }

  const allowed = bucket.count <= options.limit;
  const remaining = Math.max(0, options.limit - bucket.count);
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((bucket.resetAt - now) / 1000)
  );

  return {
    allowed,
    limit: options.limit,
    remaining,
    resetAt: bucket.resetAt,
    retryAfterSeconds,
  };
}

/**
 * Distributed rate limiter backed by Upstash Redis when
 * UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set.
 * Falls back gracefully to the in-memory limiter if unconfigured or unavailable.
 */
export async function checkRateLimitAsync(
  key: string,
  options: { limit: number; windowMs: number }
): Promise<RateLimitResult> {
  const limiter = getUpstashLimiter(options.limit, options.windowMs);
  if (!limiter) {
    return checkRateLimit(key, options);
  }

  try {
    const res = await limiter.limit(key);
    const now = Date.now();
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((res.reset - now) / 1000)
    );
    return {
      allowed: res.success,
      limit: res.limit,
      remaining: res.remaining,
      resetAt: res.reset,
      retryAfterSeconds,
    };
  } catch (err) {
    console.warn(
      "[rate-limit] Upstash Redis unavailable, falling back to in-memory limiter:",
      err instanceof Error ? err.message : err
    );
    return checkRateLimit(key, options);
  }
}

export function resetRateLimitStore(): void {
  getBuckets().clear();
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function rateLimitExceededResponse(result: RateLimitResult): Response {
  return Response.json(
    {
      error: "Too many requests. Please wait a moment and try again.",
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
      },
    }
  );
}
