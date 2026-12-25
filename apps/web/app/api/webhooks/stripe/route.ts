import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import type { Prisma } from "@csn/db";
import {
  syncFloorplannerCheckoutSession,
  syncFloorplannerSubscription,
} from "@/lib/floorplanner-billing";
import { processBillingWebhook } from "@/lib/billing-webhook";
import { getStripe, getStripeWebhookSecret } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function processStripeEvent(event: Stripe.Event, tx: Prisma.TransactionClient) {
  let userId: string | null = null;

  if (event.type === "checkout.session.completed") {
    const checkoutSession = event.data.object;
    const record = await syncFloorplannerCheckoutSession(
      checkoutSession.id,
      checkoutSession.client_reference_id ?? undefined,
      tx,
    );
    userId = record?.userId ?? null;
  }

  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const record = await syncFloorplannerSubscription(event.data.object, undefined, tx);
    userId = record?.userId ?? null;
  }

  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const subscriptionReference = event.data.object.parent?.subscription_details?.subscription;
    const subscriptionId =
      typeof subscriptionReference === "string"
        ? subscriptionReference
        : subscriptionReference?.id;

    if (subscriptionId) {
      const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
      const record = await syncFloorplannerSubscription(subscription, undefined, tx);
      userId = record?.userId ?? null;
    }
  }

  return userId;
}

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    const payload = await request.text();
    event = getStripe().webhooks.constructEvent(
      payload,
      signature,
      getStripeWebhookSecret(),
    );
  } catch {
    return NextResponse.json({ error: "Invalid Stripe webhook." }, { status: 400 });
  }

  try {
    const result = await processBillingWebhook(event, (tx) => processStripeEvent(event, tx));
    return NextResponse.json(result);
  } catch (error) {
    console.error("[stripe webhook] processing failed", {
      eventId: event.id,
      eventType: event.type,
      code: error && typeof error === "object" && "code" in error ? String(error.code) : "unknown",
    });
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
