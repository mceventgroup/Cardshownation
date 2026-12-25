import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { db } from "../apps/web/lib/db";
import { isFixtureMode } from "../apps/web/lib/data-mode";
import { buildShowDedupeKey, findDuplicateForPayload } from "../apps/web/lib/submissions";

type Event = {
  state: "AK" | "MT" | "SD" | "WY";
  city: string; slug: string; title: string; start: string; end: string; tz: string;
  organizer: string; organizerUrl?: string; venue: string; street: string; zip: string;
  source: string; venueSource?: string; corroboration?: string; ticket?: string; categories: string[];
  hours?: string; endsAt?: string; free?: boolean; admission?: string; admissionNotes?: string; description: string;
};

const date = (value: string) => new Date(value + "T00:00:00.000Z");
const dayAfter = (value: string) => new Date(date(value).getTime() + 86_400_000);
const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const addressKey = (s: string) => normalized(s.replace(/\bdrive\s*\.?$/i, "Dr"));

async function main() {
  assert.ok(!isFixtureMode(), "Expected the configured live database");
  const file = process.argv[2];
  assert.ok(file);
  const events: Event[] = JSON.parse(await readFile(file, "utf8"));
  assert.equal(events.length, 6);
  assert.equal(new Set(events.map(event => event.slug)).size, events.length);
  assert.deepEqual([...new Set(events.map(event => event.state))].sort(), ["AK", "MT", "SD", "WY"]);
  const verifiedAt = new Date();
  const pending: { event: Event; dedupeKey: string }[] = [];
  for (const event of events) {
    assert.match(event.start, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(event.end, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(date(event.start).getTime() >= date(verifiedAt.toISOString().slice(0, 10)).getTime());
    assert.ok(date(event.end) >= date(event.start));
    for (const url of [event.source, event.venueSource, event.organizerUrl, event.ticket, event.corroboration].filter(Boolean)) {
      assert.equal(new URL(url!).protocol, "https:");
    }
    const payload = { showName: event.title, startDate: event.start, city: event.city, state: event.state, venueName: event.venue, venueAddress: event.street };
    const dedupeKey = buildShowDedupeKey(payload);
    assert.ok(dedupeKey, event.slug);
    const existing = await db.show.findUnique({ where: { slug: event.slug }, select: { status: true, state: true } });
    if (existing?.status === "APPROVED" && existing.state === event.state) {
      console.log("Already published: " + event.slug);
      continue;
    }
    assert.ok(!existing, "Conflicting listing slug: " + event.slug);
    const match = await findDuplicateForPayload(payload);
    assert.ok(!match, "Check existing " + match?.kind + " for " + event.slug + ": " + match?.title);
    const overlap = await db.show.findMany({
      where: { state: event.state, city: { equals: event.city, mode: "insensitive" },
        startDate: { lt: dayAfter(event.end) }, endDate: { gte: date(event.start) } },
      select: { title: true, slug: true, status: true },
    });
    assert.ok(!overlap.length, "Review overlapping listings for " + event.slug + ": " + JSON.stringify(overlap));
    pending.push({ event, dedupeKey });
  }

  if (process.argv[3] !== "--publish") {
    console.log(JSON.stringify(pending.map(({ event }) => ({ slug: event.slug, start: event.start, end: event.end, source: event.source })), null, 2));
    return;
  }
  if (!pending.length) return;
  const published = await db.$transaction(async tx => {
    const created: { id: string; slug: string; state: string }[] = [];
    for (const { event, dedupeKey } of pending) {
      const { city, state } = event;
      const venues = await tx.venue.findMany({ where: { city: { equals: city, mode: "insensitive" }, state }, select: { id: true, name: true, address1: true } });
      const sameName = venues.find(venue => normalized(venue.name) === normalized(event.venue));
      assert.ok(!sameName || addressKey(sameName.address1) === addressKey(event.street), "Verify existing venue address for " + event.slug);
      const venue = sameName ?? await tx.venue.upsert({
        where: { name_city_state: { name: event.venue, city, state } },
        create: { name: event.venue, city, state, address1: event.street, postalCode: event.zip },
        update: {},
      });
      assert.equal(addressKey(venue.address1), addressKey(event.street), event.slug);
      if (sameName) {
        await tx.venue.updateMany({ where: { id: venue.id, postalCode: null }, data: { postalCode: event.zip } });
      }
      const organizer = await tx.organizer.findFirst({
        where: { name: { equals: event.organizer, mode: "insensitive" } },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      }) ?? await tx.organizer.create({
        data: { name: event.organizer, websiteUrl: event.organizerUrl },
        select: { id: true },
      });
      const show = await tx.show.create({
        data: {
          title: event.title, slug: event.slug, dedupeKey, city, state, timezone: event.tz,
          status: "APPROVED", sourceType: "MANUAL",
          startDate: date(event.start), endDate: date(event.end), expiresAt: dayAfter(event.end),
          startTimeLabel: event.hours, endTimeLabel: event.endsAt,
          description: event.description, categories: event.categories,
          isFree: event.free ?? false, admissionPrice: event.admission, admissionNotes: event.admissionNotes,
          websiteUrl: event.source, ticketUrl: event.ticket, venueId: venue.id, organizerId: organizer.id,
          lastVerifiedAt: verifiedAt,
        },
        select: { id: true, slug: true, state: true },
      });
      await tx.auditLog.create({
        data: { action: "shows.published_from_verified_public_source", targetType: "Show", targetId: show.id,
          details: { url: event.source, venueSource: event.venueSource ?? null, corroboration: event.corroboration ?? null } },
      });
      created.push(show);
    }
    return created;
  }, { timeout: 40000, isolationLevel: "Serializable" });
  console.log(JSON.stringify({ created: published.map(({ slug, state }) => ({ slug, state })) }, null, 2));
}

main().catch(error => {
  console.error(error.code === "ERR_ASSERTION" ? error.message : error.code ?? error.name);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
