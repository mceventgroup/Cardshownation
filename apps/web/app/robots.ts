import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";
import { isSiteIndexable } from "@/site-indexing";

export default function robots(): MetadataRoute.Robots {
  if (!isSiteIndexable()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/account",
          "/admin",
          "/api/",
          "/floorplanner/billing",
          "/floorplanner/workspace",
          "/floorplanner/test-workspace",
          "/login",
          "/submit-show/thank-you",
          "/moderator",
          "/promoter",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
