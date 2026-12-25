import assert from "node:assert/strict";
import test from "node:test";

process.env.DATABASE_URL ??= "postgresql://user@localhost:5432/csn_test";

test("concurrent duplicate webhook delivery applies one entitlement and one receipt", async () => {
  const { db } = await import("./db");
  const { processBillingWebhook } = await import("./billing-webhook");
  const original = db.$transaction;
  let applied = 0;
  let receipt: unknown = null;
  let locked = false;
  let queue = Promise.resolve();
  // Model the serialization supplied by PostgreSQL's transaction advisory lock.
  const tx = {
    $queryRaw: async () => { locked = true; },
    billingWebhookEvent: {
      findUnique: async () => { assert.equal(locked, true); return receipt; },
      create: async (input: unknown) => { receipt = input; },
    },
  };
  db.$transaction = ((fn: (tx: unknown) => Promise<unknown>) => {
    const result = queue.then(() => fn(tx));
    queue = result.then(() => { locked = false; }, () => { locked = false; });
    return result;
  }) as typeof db.$transaction;
  try {
    const synchronize = async () => { applied += 1; return "user-test"; };
    const results = await Promise.all(Array.from({ length: 8 }, () => processBillingWebhook({ id: "evt-test", type: "invoice.paid" }, synchronize)));
    assert.equal(applied, 1);
    assert.equal(results.filter((result) => result.duplicate).length, 7);
    assert.ok(receipt);
  } finally { db.$transaction = original; }
});

test("failed webhook synchronization leaves no successful receipt and can be retried", async () => {
  const { db } = await import("./db");
  const { processBillingWebhook } = await import("./billing-webhook");
  const original = db.$transaction;
  let receipts = 0;
  const tx = { $queryRaw: async () => {}, billingWebhookEvent: { findUnique: async () => null, create: async () => { receipts += 1; } } };
  db.$transaction = ((fn: (tx: unknown) => Promise<unknown>) => fn(tx)) as typeof db.$transaction;
  try {
    await assert.rejects(processBillingWebhook({ id: "evt-failed", type: "invoice.paid" }, async () => { throw new Error("Stripe temporarily unavailable"); }));
    assert.equal(receipts, 0);
    await processBillingWebhook({ id: "evt-failed", type: "invoice.paid" }, async () => "user-test");
    assert.equal(receipts, 1);
  } finally { db.$transaction = original; }
});
