import { NextResponse } from "next/server";
import { PlatformService } from "../../../../lib/platform/service";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { getServerDb } from "../../../../lib/server-db";
import { readStoreOrders } from "../../../../lib/platform/store-orders";

export const dynamic = "force-dynamic";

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
