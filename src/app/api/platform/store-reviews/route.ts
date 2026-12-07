import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { moderateFeedback, readMerchantFeedback } from "../../../../lib/platform/store-reviews";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function response(work: () => Promise<unknown>) {
  const result = await work().then(data => NextResponse.json(data), platformErrorResponse);
  result.headers.set("Cache-Control", "private, no-store");
  return result;
}

export function GET(request: Request) {
  return response(async () => {
    const token = sessionToken(request);
    const ctx = await PlatformService.create().requireSession(token);
    const query = new URL(request.url).searchParams;
    return readMerchantFeedback(getServerDb()!, ctx, token!, query.get("shop") ?? "", query.get("cursor"));
  });
}

export function POST(request: Request) {
  return response(async () => {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("Request origin is not allowed.", 403);
    const token = sessionToken(request);
    const ctx = await PlatformService.create().requireSession(token);
    const device = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!device) throw new PlatformError("Use the paired branch till.", 403);
    if (Number(request.headers.get("content-length")) > 5000) throw new PlatformError("Moderation request is too large.", 413);
    const text = await request.text();
    if (text.length > 5000) throw new PlatformError("Moderation request is too large.", 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new PlatformError("Invalid moderation request.", 400); }
    return moderateFeedback(getServerDb()!, ctx, token!, device, body);
  });
}
