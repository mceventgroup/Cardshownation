import { db } from "../apps/web/lib/db";

async function main() {
  const shows = await db.show.findMany({
    where: {
      status: "APPROVED",
      startDate: { gte: new Date("2026-11-21"), lt: new Date("2027-02-01") },
      OR: [
        { state: "NJ", title: { contains: "evolving tcg" } },
        { state: "NJ", city: "Freehold", title: { contains: "convention" } },
        { state: "NJ", city: "Edison", title: { contains: "Collect-A-Con" } },
        { state: "WI", city: "Madison", title: { contains: "Madison Card Show" } },
        { state: "TX", city: "Waxahachie", title: { contains: "TCG" } },
        { state: "TX", city: "Allen", title: { contains: "Dallas Card Show" } },
      ],
    },
    select: {
      slug: true, title: true, city: true, state: true, startDate: true, endDate: true, updatedAt: true,
      startTimeLabel: true, endTimeLabel: true, admissionPrice: true, isFree: true, websiteUrl: true,
      venue: { select: { name: true, address1: true, postalCode: true } },
    },
    orderBy: { startDate: "asc" },
  });
  console.log(JSON.stringify(shows.map(show => ({slug: show.slug, updatedAt: show.updatedAt, venue: show.venue}))));
  const venues = await db.venue.findMany({
    where: { name: { in: ["New Jersey Convention & Exposition Center", "The Westin Jersey City Newport", "Alliant Energy Center", "Waxahachie Civic Center", "Marriott Dallas Allen Hotel & Convention Center"] } },
    select: { name: true, address1: true, city: true, state: true, postalCode: true },
  });
  console.log(JSON.stringify(venues));
}

main().catch(error => { console.error("Listing lookup failed:", error.code ?? error.name); process.exitCode = 1; })
  .finally(() => db.$disconnect());
