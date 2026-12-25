import { upcomingShowWhere } from "@/lib/show-calendar";
import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { getStateByCode } from "@/lib/states";
import { slugify } from "@/lib/utils";
import { isFixtureMode } from "@/lib/data-mode";
import { MIN_INDEXABLE_CITY_SHOWS } from "@/lib/city-seo";
import { DALLAS_FORT_WORTH_CITIES, DALLAS_FORT_WORTH_PATH, getDallasFortWorthCalendar, getWeekendCalendar, WISCONSIN_WEEKEND_PATH } from "@/lib/local-calendars";
import { getPublicCalendarShows } from "@/lib/public-directory";
import { SITE_URL } from "@/lib/site-url";
import { isSiteIndexable } from "@/site-indexing";

const BASE_URL = SITE_URL;

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isSiteIndexable()) return [];
  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE_URL, priority: 1.0, changeFrequency: "daily" },
    { url: `${BASE_URL}/card-shows`, priority: 0.9, changeFrequency: "daily" },
    { url: `${BASE_URL}/submit-show`, priority: 0.8, changeFrequency: "weekly" },
    { url: `${BASE_URL}/submit-shows`, priority: 0.7, changeFrequency: "weekly" },
    { url: `${BASE_URL}/floorplanner`, priority: 0.7, changeFrequency: "monthly" },
    { url: `${BASE_URL}/about`, priority: 0.5, changeFrequency: "monthly" },
    { url: `${BASE_URL}/legal`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/privacy`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/terms`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/cookies`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/billing-terms`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/accessibility`, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE_URL}/contact`, priority: 0.3, changeFrequency: "monthly" },
  ];

  if (isFixtureMode()) return staticPages;

  try {
    const where = upcomingShowWhere();

    const shows = await db.show.findMany({
      where,
      select: { slug: true, updatedAt: true },
    });

    const showPages: MetadataRoute.Sitemap = shows.map((show) => ({
      url: `${BASE_URL}/shows/${show.slug}`,
      lastModified: show.updatedAt,
      priority: 0.7,
      changeFrequency: "weekly" as const,
    }));

    const stateResults = await db.show.groupBy({
      by: ["state"],
      where,
      _count: { state: true },
      _max: { updatedAt: true },
    });

    const statePages: MetadataRoute.Sitemap = stateResults.flatMap(({ state, _max }) => {
      const record = getStateByCode(state);
      if (!record) return [];
      return [
        {
          url: `${BASE_URL}/card-shows/${record.slug}`,
          lastModified: _max.updatedAt ?? undefined,
          priority: 0.8,
          changeFrequency: "daily" as const,
        },
      ];
    });

    const cityResults = await db.show.groupBy({
      by: ["city", "state"],
      where,
      _count: { city: true },
      _max: { updatedAt: true },
    });

    const cityPages: MetadataRoute.Sitemap = cityResults.flatMap(({ city, state, _count, _max }) => {
      if (_count.city < MIN_INDEXABLE_CITY_SHOWS) return [];
      const record = getStateByCode(state);
      if (!record) return [];
      return [
        {
          url: `${BASE_URL}/card-shows/${record.slug}/${slugify(city)}`,
          lastModified: _max.updatedAt ?? undefined,
          priority: 0.7,
          changeFrequency: "weekly" as const,
        },
      ];
    });

    const weekend = getWeekendCalendar();
    const metro = getDallasFortWorthCalendar();
    const [wisconsinShows, dallasShows] = await Promise.allSettled([
      getPublicCalendarShows("WI", weekend.from, weekend.before),
      getPublicCalendarShows("TX", metro.from, metro.before, DALLAS_FORT_WORTH_CITIES),
    ]);
    const localPages: MetadataRoute.Sitemap = [];
    if (wisconsinShows.status === "fulfilled" && wisconsinShows.value.length) {
      localPages.push({ url: BASE_URL + WISCONSIN_WEEKEND_PATH, changeFrequency: "daily" });
    }
    if (dallasShows.status === "fulfilled" && dallasShows.value.length) {
      localPages.push({ url: BASE_URL + DALLAS_FORT_WORTH_PATH, changeFrequency: "daily" });
    }
    return [...staticPages, ...statePages, ...cityPages, ...localPages, ...showPages];
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.error("[sitemap] falling back to static pages:", error);
    }
    return staticPages;
  }
}
