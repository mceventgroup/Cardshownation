import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { db } from "../apps/web/lib/db";

const edison = { city: "Edison", state: "NJ", name: "New Jersey Convention & Exposition Center", address1: "97 Sunfield Ave", postalCode: "08837" };
const westin = { city: "Jersey City", state: "NJ", name: "The Westin Jersey City Newport", address1: "479 Washington Boulevard", postalCode: "07310" };
const madison = { city: "Madison", state: "WI", name: "Alliant Energy Center", address1: "1919 Alliant Energy Center Way", postalCode: "53713" };
const allen = { city: "Allen", state: "TX", name: "Marriott Dallas Allen Hotel & Convention Center", address1: "777 Watters Creek Boulevard", postalCode: "75013" };
const waxahachie = { city: "Waxahachie", state: "TX", name: "Waxahachie Civic Center", address1: "2000 Civic Center Ln", postalCode: "75165" };

const edisonSource = "https://collectaconusa.com/new-jersey-2/";
const jerseySource = "https://evolvingtcg.net/";
const madisonSource = "https://madisoncardshow.com/2026/01/09/madison-card-show-announces-2026-schedule/";
const allenSource = "https://www.dallascardshow.com/2026schedule";

const corrections = [
  { slug: "collect-a-con-edison-edison-nj", date: "2026-11-21", updated: "2026-09-02T01:25:11.379Z", venue: edison,
    fields: { websiteUrl: edisonSource, startTimeLabel: "10:00 AM", endTimeLabel: "6:00 PM", admissionNotes: "Children age 7 and younger attend free. Check the organizer for ticket prices." } },
  { slug: "collect-a-con-edison-edison-nj-2", date: "2026-11-22", updated: "2026-09-02T01:25:11.718Z", venue: edison,
    fields: { websiteUrl: edisonSource, startTimeLabel: "10:00 AM", endTimeLabel: "5:00 PM", admissionNotes: "Children age 7 and younger attend free. Check the organizer for ticket prices." } },
  { slug: "jersey-city-evolving-tcg-show-jersey-city-nj-2", date: "2026-11-28", updated: "2026-09-02T01:25:08.222Z", venue: westin,
    fields: { websiteUrl: jerseySource } },
  { slug: "jersey-city-evolving-tcg-show-jersey-city-nj-3", date: "2027-01-17", updated: "2026-09-02T01:25:08.632Z", venue: westin,
    fields: { websiteUrl: jerseySource } },
  { slug: "madison-card-show-madison-wi-3", date: "2026-11-28", updated: "2026-10-26T13:58:49.403Z", venue: madison,
    fields: { websiteUrl: madisonSource } },
  { slug: "madison-card-show-madison-wi-4", date: "2026-12-26", updated: "2026-10-26T13:58:50.016Z", venue: madison,
    fields: { websiteUrl: madisonSource } },
  { slug: "texas-tcg-expo-waxahachie-tx-2", date: "2026-12-06", updated: "2026-09-02T01:26:33.302Z", venue: waxahachie,
    fields: { websiteUrl: "https://www.texastcgexpo.com/", ticketUrl: "https://www.texastcgexpo.com/tickets",
      startTimeLabel: "10:00 AM", endTimeLabel: "5:00 PM", admissionPrice: "$6 online or $8 at the door",
      admissionNotes: "VIP entry starts at 9:00 AM. Children 13 and under attend free.", parkingInfo: "Free parking at the civic center." } },
  ...([
    ["8", "14", "2026-09-02T01:26:23.902Z"],
    ["9", "15", "2026-09-02T01:26:24.548Z"],
    ["10", "16", "2026-09-02T01:26:25.309Z"],
    ["4", "17", "2026-09-02T01:26:21.456Z"],
  ] as const).map(([suffix, day, updated]) => ({
    slug: "dallas-card-show-allen-tx-" + suffix, date: "2027-01-" + day, updated, venue: allen,
    fields: { websiteUrl: allenSource },
  })),
];

async function main() {
  const slugs = corrections.map(item => item.slug);
  const records = await db.show.findMany({
    where: { slug: { in: slugs } },
    select: { id: true, slug: true, state: true, city: true, startDate: true, updatedAt: true, status: true,
      websiteUrl: true, ticketUrl: true, venueId: true, startTimeLabel: true, endTimeLabel: true,
      admissionPrice: true, admissionNotes: true, parkingInfo: true, lastVerifiedAt: true },
  });
  for (const item of corrections) {
    const show = records.find(row => row.slug === item.slug);
    assert.ok(show, item.slug);
    assert.equal(show.status, "APPROVED", item.slug);
    assert.equal(show.state, item.venue.state, item.slug);
    assert.equal(show.city, item.venue.city, item.slug);
    assert.equal(show.startDate.toISOString().slice(0, 10), item.date, item.slug);
    assert.equal(show.updatedAt.toISOString(), item.updated, item.slug + " changed since review");
  }
  if (!process.argv.includes("--apply")) {
    console.log(JSON.stringify(corrections, null, 2));
    return;
  }

  const snapshotPath = process.argv[process.argv.indexOf("--apply") + 1];
  assert.ok(snapshotPath?.endsWith(".json"));
  await writeFile(snapshotPath, JSON.stringify({ priorShows: records, proposed: corrections }, null, 2), { flag: "wx" });
  const verifiedAt = new Date();
  await db.$transaction(async tx => {
    for (const item of corrections) {
      const show = records.find(row => row.slug === item.slug)!;
      const { name, city, state, address1, postalCode } = item.venue;
      const venue = show.venueId
        ? await tx.venue.findUniqueOrThrow({ where: { id: show.venueId } })
        : await tx.venue.upsert({
            where: { name_city_state: { name, city, state } },
            create: item.venue,
            update: {},
          });
      assert.equal(venue.city, city, item.slug);
      assert.equal(venue.state, state, item.slug);
      if (venue.address1 === "TBD") {
        await tx.venue.updateMany({ where: { id: venue.id, name, city, state, address1: "TBD" }, data: { address1 } });
      } else {
        assert.equal(venue.address1.toLowerCase(), address1.toLowerCase(), item.slug + " has conflicting venue address");
      }
      if (!venue.postalCode) {
        await tx.venue.updateMany({ where: { id: venue.id, postalCode: null }, data: { postalCode } });
      }
      const result = await tx.show.updateMany({
        where: { id: show.id, updatedAt: new Date(item.updated) },
        data: { ...item.fields, venueId: venue.id, lastVerifiedAt: verifiedAt },
      });
      assert.equal(result.count, 1, item.slug + " changed during update");
    }
  }, { timeout: 30000 });
  console.log("Verified listing updates applied: " + corrections.length);
}

main().catch(error => {
  console.error(error.code === "ERR_ASSERTION" ? error.message : error.code ?? error.name);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
