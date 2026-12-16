import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { isFixtureMode } from "@/lib/data-mode";

type RateLimitOptions = {
  blockMs: number;
  maxAttempts: number;
  windowMs: number;
};

type RateLimitBucket = {
  blockedUntil: number;
  timestamps: number[];
};

const globalForRateLimit = globalThis as typeof globalThis & {
  __csnRateLimitStore?: Map<string, RateLimitBucket>;
};

function getMemoryStore() {
  if (!globalForRateLimit.__csnRateLimitStore) {
    globalForRateLimit.__csnRateLimitStore = new Map();
  }

  return globalForRateLimit.__csnRateLimitStore;
}

function getBucketKey(scope: string, key: string) {
  return `${scope}:${key}`;
}

function consumeMemoryRateLimit(scope: string, key: string, options: RateLimitOptions) {
  const store = getMemoryStore();
  const bucketKey = getBucketKey(scope, key);
  const now = Date.now();
  const bucket = store.get(bucketKey) ?? {
    blockedUntil: 0,
    timestamps: [],
  };

  bucket.timestamps = bucket.timestamps.filter((timestamp) => now - timestamp < options.windowMs);

  if (bucket.blockedUntil > now) {
    store.set(bucketKey, bucket);
    return {
      allowed: false,
      retryAfterMs: bucket.blockedUntil - now,
    };
  }

  bucket.timestamps.push(now);

  if (bucket.timestamps.length > options.maxAttempts) {
    bucket.blockedUntil = now + options.blockMs;
    store.set(bucketKey, bucket);
    return {
      allowed: false,
      retryAfterMs: options.blockMs,
    };
  }

  store.set(bucketKey, bucket);
  return {
    allowed: true,
    retryAfterMs: 0,
  };
}

export async function consumeRateLimit(scope: string, key: string, options: RateLimitOptions) {
  if (isFixtureMode()) {
    return consumeMemoryRateLimit(scope, key, options);
  }

  try {
    return await db.$transaction(async (tx) => {
      const createdAt = new Date();
      // Lock the existing bucket or insert one before reading its current count.
      await tx.$executeRaw`
        INSERT INTO RateLimitBucket (id, scope, \`key\`, attemptCount, windowStart, createdAt, updatedAt)
        VALUES (${randomUUID()}, ${scope}, ${key}, 0, ${createdAt}, ${createdAt}, ${createdAt})
        ON DUPLICATE KEY UPDATE id = id
      `;
      const now = new Date();
      const existing = await tx.rateLimitBucket.findUniqueOrThrow({ where: { scope_key: { scope, key } } });

      if (existing.blockedUntil && existing.blockedUntil > now) {
        return {
          allowed: false,
          retryAfterMs: existing.blockedUntil.getTime() - now.getTime(),
        };
      }

      const windowExpiresAt = existing.windowStart.getTime() + options.windowMs;
      const windowReset = windowExpiresAt <= now.getTime();
      const nextAttemptCount = windowReset ? 1 : existing.attemptCount + 1;
      const blockedUntil = nextAttemptCount > options.maxAttempts ? new Date(now.getTime() + options.blockMs) : null;

      await tx.rateLimitBucket.update({
        where: { id: existing.id },
        data: {
          attemptCount: nextAttemptCount,
          windowStart: windowReset ? now : existing.windowStart,
          blockedUntil,
        },
      });

      if (blockedUntil) {
        return {
          allowed: false,
          retryAfterMs: options.blockMs,
        };
      }

      return {
        allowed: true,
        retryAfterMs: 0,
      };
    });
  } catch (error) {
    console.error("[rate-limit] database rate limit unavailable, falling back to memory store", {
      scope,
      error,
    });
    return consumeMemoryRateLimit(scope, key, options);
  }
}

export async function resetRateLimit(scope: string, key: string) {
  if (isFixtureMode()) {
    getMemoryStore().delete(getBucketKey(scope, key));
    return;
  }

  try {
    await db.rateLimitBucket.deleteMany({
      where: {
        scope,
        key,
      },
    });
  } catch (error) {
    console.error("[rate-limit] failed to reset database rate limit bucket", {
      scope,
      key,
      error,
    });
    getMemoryStore().delete(getBucketKey(scope, key));
  }
}
