import { NextRequest, NextResponse } from "next/server";
import { getPublicUpcomingShows as getUpcomingShows } from "@/lib/public-directory";
import { directoryInteger } from "@/lib/directory-pagination";

// Public JSON API — for future mobile app consumption
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;

  const page = directoryInteger(searchParams.get("page"), 1, 10_000);
  const limit = directoryInteger(searchParams.get("limit"), 24, 50);
  if (page === null || limit === null) return NextResponse.json({ error: "Page and limit must be positive whole numbers." }, { status: 400 });
  const offset = (page - 1) * limit;

  const { shows, total } = await getUpcomingShows({
    state: searchParams.get("state") ?? undefined,
    city: searchParams.get("city") ?? undefined,
    category: searchParams.get("category") ?? undefined,
    isFree: searchParams.get("free") === "1" ? true : undefined,
    q: searchParams.get("q") ?? undefined,
    limit,
    offset,
  });

  return NextResponse.json({
    shows,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  });
}
