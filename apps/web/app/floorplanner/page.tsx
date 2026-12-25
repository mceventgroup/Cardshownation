import { publicPageMetadata } from "@/lib/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  openFloorplannerBillingPortal,
  startFloorplannerCheckout,
} from "@/app/floorplanner/actions";
import {
  getFloorplannerSubscription,
  isFloorplannerSubscriptionActive,
  syncFloorplannerCheckoutSession,
} from "@/lib/floorplanner-billing";
import {
  getFloorplannerCustomerSession,
  getFloorplannerWorkspaceSession,
} from "@/lib/floorplanner-workspace-auth";
import {
  FLOORPLANNER_MONTHLY_PRICE_LABEL,
  FLOORPLANNER_YEARLY_MONTHLY_EQUIVALENT_LABEL,
  FLOORPLANNER_YEARLY_PRICE_LABEL,
  FLOORPLANNER_YEARLY_SAVINGS_LABEL,
  getStripeConfigStatus,
} from "@/lib/stripe";
import {
  isPurchasingEnabled,
  PURCHASING_PAUSED_MESSAGE,
} from "@/lib/purchasing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = publicPageMetadata({
  title: "Floor Planner",
  description:
    "Build one professional card-show floor plan with cloud saves, vendor assignments, and exports.",
  alternates: { canonical: "/floorplanner" },
  openGraph: {
    title: "Card Show Floor Planner",
    description:
      "Build a professional card-show floor plan with cloud saves, vendor assignments, and exports.",
    url: "/floorplanner",
  },
}, "/floorplanner");

export default async function FloorplannerPage({
  searchParams,
}: {
  searchParams: Promise<{
    billing?: string;
    checkout?: string;
    session_id?: string;
  }>;
}) {
  const sp = await searchParams;
  const workspaceSession = await getFloorplannerWorkspaceSession();

  if (workspaceSession?.role === "ADMIN") {
    redirect("/admin/floorplanner");
  }
  if (workspaceSession?.role === "MODERATOR") {
    redirect("/moderator/floorplanner");
  }
  if (workspaceSession) {
    redirect("/floorplanner/workspace");
  }

  const customerSession = await getFloorplannerCustomerSession();

  if (
    customerSession &&
    sp.checkout === "success" &&
    typeof sp.session_id === "string" &&
    sp.session_id
  ) {
    let checkoutActivated = false;
    try {
      const subscription = await syncFloorplannerCheckoutSession(
        sp.session_id,
        customerSession.user.id,
      );
      checkoutActivated = isFloorplannerSubscriptionActive(subscription);
    } catch (error) {
      console.error("[floorplanner checkout] immediate sync failed", error);
    }
    if (checkoutActivated) {
      redirect("/floorplanner/workspace");
    }
  }

  const subscription = customerSession
    ? await getFloorplannerSubscription(customerSession.user.id)
    : null;
  const stripeReady = getStripeConfigStatus().ready;
  const purchasingEnabled = isPurchasingEnabled();
  const needsBillingRepair =
    subscription &&
    !["canceled", "incomplete_expired"].includes(subscription.status);

  return (
    <div className="bg-slate-950 text-white">
      <section className="container-wide py-16 sm:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
              Card Show Nation Floor Planner
            </p>
            <h1 className="mt-5 max-w-4xl text-4xl font-semibold tracking-tight sm:text-6xl">
              Plan your show once. Keep every table and vendor organized.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
              Build one active floor plan with cloud saving, table numbering, vendor
              assignments, printable layouts, and show-day check-in tools.
            </p>

            {sp.checkout === "cancelled" && (
              <p className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                Checkout was cancelled. You can check any existing charges in Stripe billing.
              </p>
            )}
            {sp.checkout === "success" && (
              <p className="mt-6 rounded-2xl border border-cyan-400/30 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-100">
                We haven’t confirmed an active subscription yet. Sign in to the account
                used at checkout and try again, or check your subscription in Stripe billing.
              </p>
            )}
            {sp.billing === "unavailable" && (
              <p className="mt-6 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-100">
                Billing is temporarily unavailable. Please try again shortly.
              </p>
            )}
            {sp.billing === "paused" && (
              <p className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                {PURCHASING_PAUSED_MESSAGE}
              </p>
            )}

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {customerSession ? (
                needsBillingRepair ? (
                  <form action={openFloorplannerBillingPortal}>
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center rounded-full bg-cyan-300 px-6 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-200 sm:w-auto"
                    >
                      Fix billing in Stripe
                    </button>
                  </form>
                ) : purchasingEnabled ? (
                  <form action={startFloorplannerCheckout} className="flex flex-col gap-3 sm:flex-row">
                    <button
                      type="submit"
                      name="billingInterval"
                      value="month"
                      disabled={!stripeReady}
                      className="inline-flex w-full items-center justify-center rounded-full bg-cyan-300 px-6 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      {stripeReady ? "Monthly · $19.99" : "Purchases temporarily unavailable"}
                    </button>
                    {stripeReady && (
                      <button
                        type="submit"
                        name="billingInterval"
                        value="year"
                        className="inline-flex w-full items-center justify-center rounded-full border border-cyan-300 px-6 py-3 text-sm font-semibold text-cyan-200 transition-colors hover:bg-cyan-300/10 sm:w-auto"
                      >
                        Yearly · Save 17%
                      </button>
                    )}
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center rounded-full bg-slate-700 px-6 py-3 text-sm font-semibold text-slate-300 sm:w-auto"
                  >
                    Purchases temporarily unavailable
                  </button>
                )
              ) : (
                <>
                  {purchasingEnabled ? (
                    <Link
                      href="/login?from=%2Ffloorplanner"
                      className="inline-flex items-center justify-center rounded-full bg-cyan-300 px-6 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-200"
                    >
                      Log in to subscribe
                    </Link>
                  ) : (
                    <span className="inline-flex items-center justify-center rounded-full bg-slate-700 px-6 py-3 text-sm font-semibold text-slate-300">
                      Purchases temporarily unavailable
                    </span>
                  )}
                  <Link
                    href="/account/signup"
                    className="inline-flex items-center justify-center rounded-full border border-slate-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:border-slate-500 hover:bg-slate-900"
                  >
                    Create an account
                  </Link>
                </>
              )}
            </div>
            <p className="mt-4 text-sm text-slate-400">
              {purchasingEnabled
                ? "Members and promoters can subscribe. Promoter trust status does not affect the price or planner access."
                : PURCHASING_PAUSED_MESSAGE}
            </p>
          </div>

          <div id="pricing" className="rounded-[2rem] border border-slate-700 bg-white p-7 text-slate-950 shadow-2xl shadow-cyan-950/30 sm:p-9">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">
              {purchasingEnabled ? "One-show plan" : "Purchasing paused"}
            </p>
            {purchasingEnabled ? (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-3xl border border-slate-200 p-5">
                  <p className="text-sm font-semibold text-slate-600">Monthly</p>
                  <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    {FLOORPLANNER_MONTHLY_PRICE_LABEL}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">per month</p>
                  <p className="mt-4 text-xs leading-5 text-slate-500">
                    Flexible billing. Cancel from the Stripe portal.
                  </p>
                </div>
                <div className="relative rounded-3xl border-2 border-cyan-500 bg-cyan-50 p-5">
                  <span className="absolute right-4 top-4 rounded-full bg-cyan-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                    Save 17%
                  </span>
                  <p className="text-sm font-semibold text-cyan-800">Yearly</p>
                  <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    {FLOORPLANNER_YEARLY_PRICE_LABEL}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">per year</p>
                  <p className="mt-4 text-xs leading-5 text-slate-600">
                    {FLOORPLANNER_YEARLY_MONTHLY_EQUIVALENT_LABEL}/month equivalent · Save {FLOORPLANNER_YEARLY_SAVINGS_LABEL} yearly
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-2xl font-semibold tracking-tight text-slate-950">
                New subscriptions are not available right now.
              </p>
            )}
            <p className="mt-4 text-sm leading-6 text-slate-600">
              {purchasingEnabled
                ? "One active cloud floor plan. Edit it as often as you need while your subscription is active."
                : "Existing subscribers keep their access. No new charges or subscriptions can be started from this site while purchasing is paused."}
            </p>
            <ul className="mt-7 space-y-3 text-sm text-slate-700">
              {[
                "One active cloud project",
                "Unlimited edits and browser backups",
                "Vendor and table assignments",
                "PNG, CSV, and printable exports",
                "Show-day check-in mode",
                purchasingEnabled
                  ? "Cancel from the Stripe billing portal"
                  : "Existing subscribers can still manage billing",
              ].map((feature) => (
                <li key={feature} className="flex gap-3">
                  <span className="mt-0.5 text-emerald-600">✓</span>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <p className="mt-7 border-t border-slate-200 pt-5 text-xs leading-5 text-slate-500">
              Your browser copy remains on your device. Cloud access requires an active
              subscription.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
