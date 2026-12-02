import { NextResponse } from "next/server";
import { PlatformService, PlatformError } from "../../../../lib/platform/service";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { getServerDb } from "../../../../lib/server-db";
import { postSaleReturn, readSaleReturns } from "../../../../lib/platform/sale-returns";

export const maxDuration = 60;

async function handle(request: Request, write: boolean) {
  let response;
  try {
    const token = sessionToken(request);
    const context = await PlatformService.create().requireSession(token);
    const database = getServerDb()!;
    const url = new URL(request.url);
    if (write) {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) throw new PlatformError("Forbidden",403);
      const body = await request.text();
      if (body.length > 32000) throw new PlatformError("Request too large",413);
      let input;
      try { input = JSON.parse(body); } catch { throw new PlatformError("Invalid JSON",400); }
      response = NextResponse.json(await postSaleReturn(database,context,token!,request.headers.get("authorization")?.replace(/^Bearer /,"") ?? "",input));
    } else {
      response = NextResponse.json(await readSaleReturns(database,context,token!,url.searchParams.get("shop") ?? "",url.searchParams.get("sale") ?? ""));
    }
  } catch (error) {
    response = platformErrorResponse(error);
  }
  response.headers.set("Cache-Control","private, no-store");
  return response;
}

export const GET = (request:Request) => handle(request,false);
export const POST = (request:Request) => handle(request,true);
