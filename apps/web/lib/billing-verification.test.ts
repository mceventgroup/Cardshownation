import assert from "node:assert/strict";
import test from "node:test";
import { isVerifiedFloorplannerCheckout } from "./billing-verification";

test("floorplanner checkout requires Stripe confirmation of a completed subscription", () => {
  const completed = { mode: "subscription", status: "complete", payment_status: "paid", metadata: { csnProduct: "floorplanner" }, subscription: "sub_test" } as const;
  assert.equal(isVerifiedFloorplannerCheckout(completed), true);
  assert.equal(isVerifiedFloorplannerCheckout({ ...completed, payment_status: "no_payment_required" }), true);
  for (const override of [
    { status: "open" as const }, { status: "expired" as const }, { payment_status: "unpaid" as const },
    { mode: "payment" as const }, { metadata: { csnProduct: "other" } }, { subscription: null },
  ]) assert.equal(isVerifiedFloorplannerCheckout({ ...completed, ...override }), false);
});
