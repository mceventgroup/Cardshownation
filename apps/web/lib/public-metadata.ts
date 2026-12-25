import type { Metadata } from "next";
import { absoluteSiteUrl } from "./site-url";

export const DEFAULT_SOCIAL_IMAGE = {
  url: absoluteSiteUrl("/social-card.png"),
  width: 1200,
  height: 630,
  alt: "Card Show Nation — find upcoming card shows",
};

/** Next replaces nested metadata objects; repeat shared images per public page. */
export function publicPageMetadata(input: Metadata, fallbackPath?: string): Metadata {
  const path = input.alternates?.canonical ?? fallbackPath;
  const title = input.openGraph?.title ?? input.title;
  const description = input.openGraph?.description ?? input.description;
  const images = input.openGraph?.images ?? [DEFAULT_SOCIAL_IMAGE];
  return {
    ...input,
    alternates: path ? { ...input.alternates, canonical: path } : input.alternates,
    openGraph: {
      siteName: "Card Show Nation",
      type: "website",
      locale: "en_US",
      ...input.openGraph,
      title: title ?? undefined,
      description: description ?? undefined,
      url: input.openGraph?.url ?? (typeof path === "string" ? absoluteSiteUrl(path) : undefined),
      images,
    },
    twitter: {
      card: "summary_large_image",
      title: title ?? undefined,
      description: description ?? undefined,
      // Flyer images may differ from the default branded image.
      images: typeof images === "string" || images instanceof URL ? [images] : images,
      ...input.twitter,
    },
  };
}
