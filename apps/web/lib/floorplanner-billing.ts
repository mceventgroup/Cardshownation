import "server-only";
import type Stripe from "stripe";
import type { Prisma } from "@csn/db";
import { isVerifiedFloorplannerCheckout } from "@/lib/billing-verification";
import { db } from "@/lib/db";
import { isFloorplannerSubscriptionActive } from "@/lib/floorplanner-access";
import {
  FLOORPLANNER_MONTHLY_PRICE_CENTS,
  FLOORPLANNER_YEARLY_PRICE_CENTS,
  getFloorplannerPriceId,
  getStripe,
  type FloorplannerBillingInterval,
} from "@/lib/stripe";

export { isFloorplannerSubscriptionActive } from "@/lib/floorplanner-access";

export async function getFloorplannerSubscription(userId: string) {
  return db.floorplannerSubscription.findUnique({
    where: { userId },
  });
}

export async function hasActiveFloorplannerSubscription(userId: string) {
  return isFloorplannerSubscriptionActive(await getFloorplannerSubscription(userId));
}

function readStripeId(value: string | { id: string } | null) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

function getSubscriptionPeriodEnd(subscription: Stripe.Subscription) {
  const periodEnds = subscription.items.data
    .map((item) => item.current_period_end)
    .filter((value): value is number => typeof value === "number");

  if (periodEnds.length === 0) return null;
  return new Date(Math.max(...periodEnds) * 1000);
}

function getSubscriptionPriceId(subscription: Stripe.Subscription) {
  return subscription.items.data[0]?.price.id ?? null;
}

export async function syncFloorplannerSubscription(
  subscriptionEvent: Stripe.Subscription,
  fallbackUserId?: string | null,
  store: Prisma.TransactionClient = db,
) {
  if (store === db) {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"stripe-floorplanner-billing"}, 0))::text`;
      return syncFloorplannerSubscription(subscriptionEvent, fallbackUserId, tx);
    }, { timeout: 30_000 });
  }
  // Webhooks may be delayed or arrive out of order. Reconcile Stripe's current
  // record instead of restoring access from an old active event snapshot.
  const subscription = await getStripe().subscriptions.retrieve(subscriptionEvent.id);
  const existing = await store.floorplannerSubscription.findUnique({
    where: { stripeSubscriptionId: subscription.id },
    select: { userId: true },
  });
  const userId =
    subscription.metadata.csnUserId?.trim() ||
    fallbackUserId?.trim() ||
    existing?.userId ||
    null;
  const stripeCustomerId = readStripeId(subscription.customer);
  const stripePriceId = getSubscriptionPriceId(subscription);
  const configuredPriceIds = new Set(
    [
      process.env.STRIPE_FLOORPLANNER_MONTHLY_PRICE_ID?.trim(),
      process.env.STRIPE_FLOORPLANNER_YEARLY_PRICE_ID?.trim(),
    ].filter((value): value is string => Boolean(value)),
  );
  const isFloorplannerSubscription =
    subscription.metadata.csnProduct === "floorplanner" ||
    Boolean(existing) ||
    (Boolean(stripePriceId) && configuredPriceIds.has(stripePriceId));

  if (!isFloorplannerSubscription || !userId || !stripeCustomerId || !stripePriceId) {
    return null;
  }

  const user = await store.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) {
    return null;
  }

  return store.floorplannerSubscription.upsert({
    where: { userId },
    create: {
      userId,
      stripeCustomerId,
      stripeSubscriptionId: subscription.id,
      stripePriceId,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      currentPeriodEnd: getSubscriptionPeriodEnd(subscription),
    },
    update: {
      stripeCustomerId,
      stripeSubscriptionId: subscription.id,
      stripePriceId,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      currentPeriodEnd: getSubscriptionPeriodEnd(subscription),
    },
  });
}

export async function syncFloorplannerCheckoutSession(
  checkoutSessionId: string,
  expectedUserId?: string,
  store: Prisma.TransactionClient = db,
) {
  const stripe = getStripe();
  const checkoutSession = await stripe.checkout.sessions.retrieve(checkoutSessionId, {
    expand: ["subscription"],
  });

  const checkoutUserId =
    checkoutSession.client_reference_id?.trim() ||
    checkoutSession.metadata?.csnUserId?.trim() ||
    null;
  if (expectedUserId && checkoutUserId !== expectedUserId) {
    throw new Error("This checkout session belongs to a different account.");
  }

  if (!isVerifiedFloorplannerCheckout(checkoutSession)) return null;

  const subscription = checkoutSession.subscription;
  if (!subscription || typeof subscription === "string") {
    return null;
  }

  return syncFloorplannerSubscription(subscription, checkoutUserId, store);
}

export async function validateConfiguredFloorplannerPrice(
  interval: FloorplannerBillingInterval,
) {
  const expectedAmount =
    interval === "year"
      ? FLOORPLANNER_YEARLY_PRICE_CENTS
      : FLOORPLANNER_MONTHLY_PRICE_CENTS;
  const price = await getStripe().prices.retrieve(getFloorplannerPriceId(interval));
  const isExpectedPrice =
    price.active &&
    price.currency.toLowerCase() === "usd" &&
    price.unit_amount === expectedAmount &&
    price.recurring?.interval === interval &&
    price.recurring.interval_count === 1;

  if (!isExpectedPrice) {
    throw new Error(
      `The configured Stripe price does not match the ${interval}ly Floor Planner plan.`,
    );
  }

  return price;
}
