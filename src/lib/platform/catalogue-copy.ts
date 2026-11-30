import {createHash,randomUUID} from "node:crypto";
import type {PrismaClient} from "@prisma/client";
import type {Product} from "../db";
import {branchCopyPlan} from "../commerce/branch-copy";
import {isPrivateProductPhoto} from "../commerce/catalogue";
import {authenticateTillActor} from "../till-auth";
import {PlatformError,type SessionContext} from "./service";
import {planById} from "./plans";
import {SYNC_TRANSACTION_OPTIONS} from "../server-sync";
export async function copyCloudCatalogue(db:PrismaClient,ctx:SessionContext,body:unknown){
 const input=body as {from?:string;to?:string;ids?:string[];action?:string;fingerprint?:string;actor?:unknown}|null;
 if(ctx.role!=="owner")throw new PlatformError("owner_only",403);
 if(!input||typeof input.from!=="string"||typeof input.to!=="string"||input.from===input.to||!Array.isArray(input.ids)||!input.ids.length||input.ids.length>100||input.ids.some(id=>typeof id!=="string")||new Set(input.ids).size!==input.ids.length||!["preview","copy"].includes(input.action??""))throw new PlatformError("invalid_copy",400);
 const {from,to,ids}=input;
 const result=await db.$transaction(async tx=>{
  const account=await tx.account.findUnique({where:{id:ctx.accountId}});if(!account?.active||account.role!=="owner"||account.business_id!==ctx.businessId)throw new PlatformError("owner_only",403);
  const shops=await tx.shop.findMany({where:{business_id:ctx.businessId,active:true}});if(!shops.some(s=>s.id===from)||!shops.some(s=>s.id===to))throw new PlatformError("branch_not_found",404);
  const [source,target,subscription,count]=await Promise.all([tx.product.findMany({where:{shop_id:from,id:{in:ids}}}),tx.product.findMany({where:{shop_id:to},select:{id:true,name:true,sku_code:true,barcode:true,variant_of_id:true}}),tx.subscription.findFirst({where:{business_id:ctx.businessId}}),tx.product.count({where:{shop:{business_id:ctx.businessId},active:true}})]);
  if(source.length!==ids.length)throw new PlatformError("product_not_found",404);
  source.sort((a,b)=>a.id.localeCompare(b.id));target.sort((a,b)=>a.id.localeCompare(b.id));
  const fingerprint=createHash("sha256").update(JSON.stringify([source,target,count,subscription?.plan])).digest("hex");
  let plan;try{plan=branchCopyPlan(source as unknown as Product[],target as unknown as Product[],to);}catch(e){throw new PlatformError(e instanceof Error?e.message:"invalid_catalogue",400);}
  const addedActive=plan.rows.filter(p=>p.active).length;
  if(addedActive>0&&count+addedActive>(planById(subscription?.plan??"basic")?.skus??500))throw new PlatformError("active_product_limit",409);
  if(input.action==="preview")return {copied:0,ready:plan.rows.length,skipped:plan.skipped.length,fingerprint};
  const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:to},input.actor);if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=="owner")throw new PlatformError("owner_only",403);
  // A completed response may be lost; replay is a harmless duplicate skip.
  if(plan.rows.length&&input.fingerprint!==fingerprint)throw new PlatformError("catalogue_changed_preview_again",409);
  const data=plan.rows.map(row=>{
   const original=source.find(p=>p.name.trim()===row.name)!;let photo=row.photo_url,photoData="";
   if(isPrivateProductPhoto(original.photo_url)){photoData=original.photo_data;if(!photoData)throw new PlatformError("source_image_unavailable",409);photo=`/api/catalogue/photos/${encodeURIComponent(row.id)}?v=${createHash('sha256').update(photoData).digest('hex')}`;}
   const {photo_cache,stock_qty,server_updated_at,...product}=row;return {...product,photo_url:photo,photo_data:photoData,stock_qty:0,server_updated_at:new Date()};
  });
  // Insert bases before children for the self-reference foreign key.
  const bases=data.filter(p=>!p.variant_of_id),variants=data.filter(p=>p.variant_of_id);if(bases.length)await tx.product.createMany({data:bases});if(variants.length)await tx.product.createMany({data:variants});
  await tx.auditEvent.create({data:{id:randomUUID(),business_id:ctx.businessId,account_id:ctx.accountId,action:"catalogue.branch_copied",target_type:"shop",target_id:to,metadata:JSON.stringify({from,copied:data.length,skipped:plan.skipped.length})}});
  return {copied:data.length,ready:0,skipped:plan.skipped.length,fingerprint};
 },SYNC_TRANSACTION_OPTIONS);
 if('denied' in result)throw new PlatformError(result.error!,result.denied!);return result;
}
