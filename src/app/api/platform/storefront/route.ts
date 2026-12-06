import { NextResponse } from "next/server";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { readStoreSettings, saveStoreSettings } from "../../../../lib/platform/storefront";
import { getServerDb } from "../../../../lib/server-db";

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
    const ctx = await PlatformService.create().requireSession(token);
    const query = new URL(request.url).searchParams;
    return readStoreSettings(getServerDb()!, ctx, token!, query.get("shop") ?? "", (query.get("q") ?? "").trim().slice(0, 120));
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = sessionToken(request);
    const ctx = await PlatformService.create().requireSession(token);
    const device = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!device) throw new PlatformError("paired_branch_required", 403);
    const text = await request.text();
    if (text.length > 660000) throw new PlatformError("request_too_large", 413);
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { throw new PlatformError("invalid_json", 400); }
    return saveStoreSettings(getServerDb()!, ctx, token!, device, data);
  });
}
