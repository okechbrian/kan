import {NextResponse} from "next/server";
import {PlatformService,PlatformError} from "../../../../lib/platform/service";
import {platformErrorResponse,sessionToken} from "../../../../lib/platform/http";
import {getServerDb} from "../../../../lib/server-db";
import {mutateHeldOrder,readHeldOrders} from "../../../../lib/platform/held-orders";
export const maxDuration=60;
export async function GET(request:Request){let response:NextResponse;try{const token=sessionToken(request),ctx=await PlatformService.create().requireSession(token);response=NextResponse.json(await readHeldOrders(getServerDb()!,ctx,token!,new URL(request.url).searchParams));}catch(error){response=platformErrorResponse(error);}response.headers.set('Cache-Control','private, no-store');return response;}
export async function POST(request:Request){let response:NextResponse;try{const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)throw new PlatformError('forbidden',403);const token=sessionToken(request),ctx=await PlatformService.create().requireSession(token);const text=await request.text();if(text.length>32000)throw new PlatformError('request_too_large',413);let body;try{body=JSON.parse(text);}catch{throw new PlatformError('invalid_json',400);}response=NextResponse.json(await mutateHeldOrder(getServerDb()!,ctx,token!,request.headers.get("authorization")?.replace(/^Bearer /,"")??null,body));}catch(error){response=platformErrorResponse(error);}response.headers.set('Cache-Control','private, no-store');return response;}
