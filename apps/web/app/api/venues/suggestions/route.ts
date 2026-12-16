import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isFixtureMode } from "@/lib/data-mode";

export async function GET(request: NextRequest) {
  if (isFixtureMode()) return NextResponse.json({ venues: [] });
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 80) ?? "";
  const state = request.nextUrl.searchParams.get("state")?.trim().toUpperCase() ?? "";
  if (q.length < 2) return NextResponse.json({ venues: [] });
  try {
    // Venue identity uses an exact name, but suggestions should ignore capitalization.
    const venues = await db.$queryRaw<Array<{
      id: string; name: string; address1: string; city: string; state: string;
    }>>`
      SELECT id, name, address1, city, state FROM Venue
      WHERE LOCATE(${q}, name COLLATE utf8mb4_unicode_ci) > 0
        AND (${state} = '' OR state = ${state})
      ORDER BY name COLLATE utf8mb4_unicode_ci, id LIMIT 6
    `;
    return NextResponse.json({ venues });
  } catch {
    return NextResponse.json({ venues: [] });
  }
}
