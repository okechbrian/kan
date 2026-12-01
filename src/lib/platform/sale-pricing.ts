import {createHash} from "node:crypto";
import type {PrismaClient} from "@prisma/client";
import {owner,branch} from "./suppliers";
import {PlatformError,type SessionContext} from "./service";
import {authenticateTillActor} from "../till-auth";
import {SYNC_TRANSACTION_OPTIONS} from "../server-sync";
import {pricingId,pricingDay,pricingMoney,pricingText,parsePromotion} from "../commerce/pricing";
import {ugandaDate} from "../commerce/batch-ledger";
export async function publishPromotion(db:PrismaClient,ctx:SessionContext,token:string,input:any){
 let c;try{c={id:pricingId(input?.id),shopId:pricingId(input.shopId),productId:pricingId(input.productId),name:pricingText(input.name,80),unitPrice:pricingMoney(input.unitPrice),start:pricingDay(input.start),end:pricingDay(input.end)};}catch(e){throw new PlatformError(e instanceof Error?e.message:"Invalid promotion",400);}
 const fingerprint=createHash("sha256").update(JSON.stringify(c)).digest("hex"),auditId="promotion:"+c.id;
 const result=await db.$transaction(async tx=>{
  await owner(tx,ctx,token);await branch(tx,ctx,c.shopId);const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:c.shopId},input.actor);if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=="owner")throw new PlatformError("Owner only",403);
  const saved=await tx.auditEvent.findUnique({where:{id:auditId}});if(saved){if(saved.business_id!==ctx.businessId)throw new PlatformError("Promotion not found",404);const data=JSON.parse(saved.metadata);if(data.fingerprint!==fingerprint)throw new PlatformError("Retry the original promotion request",409);return {promotion:data.rule,replayed:true};}
  const product=await tx.product.findUnique({where:{id:c.productId}});if(!product?.active||product.shop_id!==c.shopId)throw new PlatformError("Product not found",404);
  if(c.start<ugandaDate()||c.start>c.end)throw new PlatformError("Choose today or a future non-empty promotion window",400);
  if(product.promotion&&parsePromotion(product.promotion).end>=c.start)throw new PlatformError("This product already has a promotion through that date",409);
  let rule;try{rule=parsePromotion({...c,listPrice:product.selling_price,publishedAt:new Date().toISOString(),ownerId:auth.actor.id,businessId:ctx.businessId});}catch(e){throw new PlatformError(e instanceof Error?e.message:"Invalid promotion",400);}
  await tx.product.update({where:{id:product.id},data:{promotion:JSON.stringify(rule),server_updated_at:new Date()}});
  await tx.auditEvent.create({data:{id:auditId,business_id:ctx.businessId,account_id:ctx.accountId,action:"pricing.promotion",target_type:"product",target_id:product.id,metadata:JSON.stringify({fingerprint,rule})}});
  return {promotion:rule,replayed:false};
 },SYNC_TRANSACTION_OPTIONS).catch(e=>{if(e?.code==="P2002")throw new PlatformError("Retry the same promotion request",503);throw e;});
 if("denied" in result)throw new PlatformError(result.error!,result.denied!);return result;
}
export async function readPricing(db:PrismaClient,ctx:SessionContext,token:string,q:URLSearchParams){return db.$transaction(async tx=>{
 await owner(tx,ctx,token);const shopId=q.get("shop");if(!shopId)throw new PlatformError("Choose a branch",400);await branch(tx,ctx,shopId);const search=(q.get("q")??"").trim().slice(0,120),id=q.get("product");
 const [shops,rows]=await Promise.all([tx.shop.findMany({where:{business_id:ctx.businessId,active:true},select:{id:true,name:true}}),tx.product.findMany({where:{shop_id:shopId,active:true,...(search?{OR:[{name:{contains:search,mode:"insensitive"}},{sku_code:{contains:search,mode:"insensitive"}}]}:{})},select:{id:true,name:true,selling_price:true,promotion:true},orderBy:{name:"asc"},take:201})]);
 let selected=null,history:any[]=[],next:string|null=null;if(id){selected=await tx.product.findUnique({where:{id}});if(!selected||selected.shop_id!==shopId)throw new PlatformError("Product not found",404);const cursor=q.get("cursor");if(cursor){const prior=await tx.auditEvent.findUnique({where:{id:cursor}});if(prior?.business_id!==ctx.businessId||prior.target_id!==id||prior.action!=="pricing.promotion")throw new PlatformError("History not found",404);}
 const events=await tx.auditEvent.findMany({where:{business_id:ctx.businessId,action:"pricing.promotion",target_id:id},orderBy:[{created_at:"desc"},{id:"desc"}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{})});history=events.slice(0,50).map(e=>JSON.parse(e.metadata).rule);next=events.length>50?events[49].id:null;selected={id:selected.id,name:selected.name,selling_price:selected.selling_price,promotion:selected.promotion};}
 return {businessId:ctx.businessId,shops,products:rows.slice(0,200),moreProducts:rows.length>200,selected,history,next};
 },SYNC_TRANSACTION_OPTIONS);}
