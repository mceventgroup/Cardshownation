import { NextResponse } from "next/server";
import { isFixtureMode } from "@/lib/data-mode";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    if (process.env.CSN_STAGING === "1") {
      // Confirm the directory and sharing migrations are present without exposing any rows.
      await db.show.findFirst({ select: { id: true, categories: true } });
      await db.personalFloorplan.findFirst({ select: { id: true, publicKey: true, collaborators: true } });
    }
    return NextResponse.json(
      { status: "ok", ...(process.env.CSN_STAGING === "1" ? { mode: isFixtureMode() ? "fixture" : "database" } : {}), timestamp: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[health] database check failed", error instanceof Error ? error.name : "unknown");
    return NextResponse.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
