import {NextResponse} from "next/server";
import {PlatformService,PlatformError} from "../../../../lib/platform/service";
import {platformErrorResponse,sessionToken} from "../../../../lib/platform/http";
import {getServerDb} from "../../../../lib/server-db";
import {planById} from "../../../../lib/platform/plans";
import {copyCloudCatalogue} from "../../../../lib/platform/catalogue-copy";
export const maxDuration=60;
export async function POST(request:Request){
 let response:NextResponse;
 try{
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)throw new PlatformError('forbidden',403);
 const service=PlatformService.create(),ctx=await service.requireSession(sessionToken(request));const text=await request.text();if(text.length>20000)throw new PlatformError('request_too_large',413);
 response=NextResponse.json(await copyCloudCatalogue(getServerDb()!,ctx,await Promise.resolve().then(()=>{try{return JSON.parse(text);}catch{throw new PlatformError("invalid_json",400);}})));
 }catch(error){response=platformErrorResponse(error);}response.headers.set('Cache-Control','private, no-store');return response;
}
export async function GET(request:Request){let response:NextResponse;try{
 const ctx=await PlatformService.create().requireSession(sessionToken(request));if(ctx.role!=="owner")throw new PlatformError("owner_only",403);
 const db=getServerDb()!,url=new URL(request.url),from=url.searchParams.get('from'),cursor=url.searchParams.get('cursor');const shops=await db.shop.findMany({where:{business_id:ctx.businessId,active:true},select:{id:true,name:true},orderBy:{id:'asc'}});
 if(from&&!shops.some(s=>s.id===from))throw new PlatformError('branch_not_found',404);
 const rows=from?await db.product.findMany({where:{shop_id:from,...(cursor?{id:{gt:cursor}}:{})},select:{id:true,name:true,variant_of_id:true,variant_label:true,active:true},orderBy:{id:'asc'},take:101}):[];
 const [count,subscription]=await Promise.all([db.product.count({where:{shop:{business_id:ctx.businessId},active:true}}),db.subscription.findFirst({where:{business_id:ctx.businessId},select:{plan:true}})]);const limit=planById(subscription?.plan??"basic")?.skus??500;
 response=NextResponse.json({shops,products:rows.slice(0,100),next:rows.length>100?rows[99].id:null,activeSkus:count,skuLimit:Number.isFinite(limit)?limit:null});
 }catch(error){response=platformErrorResponse(error);}response.headers.set('Cache-Control','private, no-store');return response;}
