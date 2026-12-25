import assert from "node:assert/strict";
import test from "node:test";

process.env.DATABASE_URL ??= "postgresql://user@localhost:5432/csn_test";
process.env.CSN_DATA_MODE = "live";

test("shared rate limiting locks a bucket before reading and does not fail open", async () => {
  const { db } = await import("./db");
  const { consumeRateLimit } = await import("./rate-limit");
  const original = db.$transaction;
  const events: string[] = [];
  const tx = {
    $queryRaw: async () => { events.push("lock"); },
    rateLimitBucket: {
      findUnique: async () => { events.push("read"); return null; },
      create: async () => { events.push("create"); },
    },
  };
  db.$transaction = ((fn: (tx: unknown) => Promise<unknown>) => fn(tx)) as typeof db.$transaction;
  const options = { maxAttempts: 2, windowMs: 60_000, blockMs: 30_000 };
  try {
    assert.equal((await consumeRateLimit("login-test", "test-key", options)).allowed, true);
    assert.deepEqual(events, ["lock", "read", "create"]);
    db.$transaction = (async () => { throw new Error("database unavailable"); }) as typeof db.$transaction;
    assert.deepEqual(await consumeRateLimit("login-test", "test-key", options), { allowed: false, retryAfterMs: 60_000 });
  } finally { db.$transaction = original; }
});
