import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { readMarketplace, syncMarketplace } from "../../../../lib/platform/marketplace";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const context = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    return NextResponse.json(await readMarketplace(getServerDb()!, context, token!, shopId), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) { return platformErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = sessionToken(request);
    const context = await PlatformService.create().requireSession(token);
    const device = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!device) throw new PlatformError("Use the paired branch till.", 403);
    const text = await request.text();
    if (text.length > 3000) throw new PlatformError("Request too large.", 413);
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { throw new PlatformError("Invalid marketplace request.", 400); }
    return NextResponse.json(await syncMarketplace(getServerDb()!, context, token!, device, data), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) { return platformErrorResponse(error); }
}
