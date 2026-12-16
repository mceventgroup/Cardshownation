import { NextRequest, NextResponse } from "next/server";
import { getFloorplanAccess, unauthorizedResponse } from "../shared";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ showId: string }> }
) {
  const { showId } = await context.params;
  const access = await getFloorplanAccess(showId, request.headers);

  if (!access) return unauthorizedResponse();
  return NextResponse.json({
    available: true,
    authenticated: true,
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ showId: string }> }
) {
  const { showId } = await context.params;
  const access = await getFloorplanAccess(showId, request.headers);
  if (!access) {
    return unauthorizedResponse();
  }

  return NextResponse.json({ authenticated: true });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ showId: string }> }
) {
  const { showId } = await context.params;
  const access = await getFloorplanAccess(showId, request.headers);
  if (!access) {
    return unauthorizedResponse();
  }

  return NextResponse.json({ authenticated: true });
}
