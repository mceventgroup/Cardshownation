import type { Prisma } from "@csn/db";
import { db } from "./db";

export async function processBillingWebhook(
  event: { id: string; type: string },
  synchronize: (tx: Prisma.TransactionClient) => Promise<string | null>,
) {
  return db.$transaction(async (tx) => {
    // Serialize reconciliation and fetch current Stripe state inside the lock.
    // Both the entitlement and receipt commit together; failed work is retryable.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"stripe-floorplanner-billing"}, 0))::text`;
    const existing = await tx.billingWebhookEvent.findUnique({ where: { id: event.id }, select: { id: true } });
    if (existing) return { received: true, duplicate: true };
    const userId = await synchronize(tx);
    await tx.billingWebhookEvent.create({ data: { id: event.id, type: event.type, userId } });
    return { received: true, duplicate: false };
  }, { timeout: 30_000 });
}
