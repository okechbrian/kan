import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { readStaffActivity, saveStaffTarget } from "../../../../lib/platform/staff-activity";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function respond(work: () => Promise<unknown>) {
  const response = await work().then(data => NextResponse.json(data), platformErrorResponse);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function GET(request: Request) {
  return respond(async () => {
    const token = sessionToken(request);
    const context = await PlatformService.create().requireSession(token);
    const shop = new URL(request.url).searchParams.get("shop") ?? "";
    return readStaffActivity(getServerDb()!, context, token!, shop, new URL(request.url).searchParams.get("month") ?? "");
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = sessionToken(request);
    const context = await PlatformService.create().requireSession(token);
    const device = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!device) throw new PlatformError("paired_branch_required", 403);
    const text = await request.text();
    if (text.length > 3000) throw new PlatformError("request_too_large", 413);
    let input: unknown;
    try { input = JSON.parse(text); }
    catch { throw new PlatformError("invalid_json", 400); }
    return saveStaffTarget(getServerDb()!, context, token!, device, input);
  });
}
