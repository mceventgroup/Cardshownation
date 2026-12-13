import { matchesWorkspace } from "@floorplanner/lib/runtime";
import { NextResponse } from "next/server";
import {
  getAdminFloorplanAccess,
  getPromoterFloorplanAccess,
  type FloorplanAccess,
} from "@/lib/floorplan-auth";

export async function getFloorplanAccess(showId: string, headers: Headers): Promise<FloorplanAccess | null> {
  const promoterAccess = await getPromoterFloorplanAccess(showId);
  if (promoterAccess && matchesWorkspace(headers, promoterAccess.actorUserId, "promoter", showId)) {
    return promoterAccess;
  }

  const admin = await getAdminFloorplanAccess(showId);
  return admin && matchesWorkspace(headers, admin.actorUserId, "admin", showId) ? admin : null;
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: "Sign in required." }, { status: 401 });
}
