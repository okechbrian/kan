import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { readBranchOverview } from "../../../../lib/platform/branch-overview";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformNotConfiguredError } from "../../../../lib/platform/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  let response: Response;
  try {
    const token = sessionToken(request);
    if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
    const db = getServerDb();
    if (!db) throw new PlatformNotConfiguredError();
    const shop = new URL(request.url).searchParams.get("shop");
    response = NextResponse.json(await readBranchOverview(db, token, shop));
  } catch (error) { response = platformErrorResponse(error); }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
