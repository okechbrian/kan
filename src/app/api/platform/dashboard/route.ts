import { NextResponse } from "next/server";
import { readCloudDashboard } from "../../../../lib/dashboard/cloud";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    if (actor.role !== "owner") throw new PlatformError("forbidden", 403);
    const query = new URL(request.url).searchParams;
    if (query.get("business") !== actor.businessId) throw new PlatformError("forbidden", 403);
    const selected = query.get("shop");
    const snapshot = await readCloudDashboard(actor, token!, selected);
    return NextResponse.json(snapshot, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return platformErrorResponse(error);
  }
}
