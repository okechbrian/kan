import { NextResponse } from "next/server";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { getServerDb } from "../../../../lib/server-db";
import { readStoreOrders } from "../../../../lib/platform/store-orders";
import { fulfilStoreOrder } from "../../../../lib/platform/store-fulfilment";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  let response;
  try {
    const token = sessionToken(request);
    const ctx = await PlatformService.create().requireSession(token);
    const params = new URL(request.url).searchParams;
    response = NextResponse.json(await readStoreOrders(getServerDb()!, ctx, token!, params.get("shop") ?? "", params.get("cursor")));
  } catch (error) {
    response = platformErrorResponse(error);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function POST(request: Request) {
  let response;
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = sessionToken(request);
    const ctx = await PlatformService.create().requireSession(token);
    const device = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!device) throw new PlatformError("Use the paired branch till.", 403);
    const text = await request.text();
    if (text.length > 5000) throw new PlatformError("Request too large.", 413);
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { throw new PlatformError("Invalid fulfilment request.", 400); }
    response = NextResponse.json(await fulfilStoreOrder(getServerDb()!, ctx, token!, device, data));
  } catch (error) {
    response = platformErrorResponse(error);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
