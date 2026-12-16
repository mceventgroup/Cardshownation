import type { MetadataRoute } from "next";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "https://cardshownation.com";

export default function robots(): MetadataRoute.Robots {
  if (process.env.CSN_STAGING === "1") return { rules: { userAgent: "*", disallow: "/" } };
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
          "/moderator",
          "/promoter",
        ],
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
