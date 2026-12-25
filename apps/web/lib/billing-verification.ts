import type Stripe from "stripe";

export function isVerifiedFloorplannerCheckout(session: Pick<Stripe.Checkout.Session,
  "mode" | "status" | "payment_status" | "metadata" | "subscription">) {
  return session.mode === "subscription" && session.status === "complete" &&
    (session.payment_status === "paid" || session.payment_status === "no_payment_required") &&
    session.metadata?.csnProduct === "floorplanner" && Boolean(session.subscription);
}
