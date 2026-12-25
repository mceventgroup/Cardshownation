import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_NEARBY_RADIUS, normalizeNearbyRadius } from "@/lib/nearby-radius";
import { getNearbyShows } from "@/lib/shows";
import { readJsonBodyLimited, RequestTooLargeError } from "@/lib/request-json";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getRequestIp } from "@/lib/request-ip";

export const dynamic = "force-dynamic";

function finiteCoordinate(value: unknown, min: number, max: number) {
  const number = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const requestOrigin = `${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`;
  if (!origin || origin !== requestOrigin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const rate = await consumeRateLimit("nearby-shows", getRequestIp(request.headers) ?? "unknown", {
    maxAttempts: 30, windowMs: 60_000, blockMs: 60_000,
  });
  if (!rate.allowed) return NextResponse.json({ error: "Please wait a minute and try again." }, { status: 429, headers: { "Retry-After": "60" } });

  let body: Record<string, unknown>;
  try {
    body = await readJsonBodyLimited<Record<string, unknown>>(request, 1024);
  } catch (error) {
    if (error instanceof RequestTooLargeError) return NextResponse.json({ error: "Location request is too large." }, { status: 413 });
    return NextResponse.json({ error: "Invalid location request." }, { status: 400 });
  }

  const lat = finiteCoordinate(body.lat, -90, 90);
  const lng = finiteCoordinate(body.lng, -180, 180);
  if (lat === null || lng === null) {
    return NextResponse.json({ error: "Invalid location." }, { status: 400 });
  }

  const radiusMiles = normalizeNearbyRadius(
    typeof body.radius === "string" || typeof body.radius === "number"
      ? body.radius
      : DEFAULT_NEARBY_RADIUS,
  );
  const shows = await getNearbyShows({ lat, lng, radiusMiles, limit: 50 });
  const response = NextResponse.json({ shows });
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
