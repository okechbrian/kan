import {createHash} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {parsePricing,parsePromotion,assertPromotionPrice} from "./commerce/pricing";
export const cataloguePriceKey=(productId:string,price:number)=>"catalogue-price:"+createHash("sha256").update(JSON.stringify([productId,price])).digest("hex");
export async function rememberCataloguePrice(tx:Prisma.TransactionClient,businessId:string,shopId:string,productId:string,price:number){
 const id=cataloguePriceKey(productId,price);if(await tx.auditEvent.findUnique({where:{id}}))return;
 await tx.auditEvent.create({data:{id,business_id:businessId,action:"pricing.catalogue",target_type:"product",target_id:productId,metadata:JSON.stringify({shopId,price})}});
}
export async function validatePricingLine(tx:Prisma.TransactionClient,businessId:string,shopId:string,sale:any,line:any){
 const product=await tx.product.findUnique({where:{id:line.product_id}});if(!product||product.shop_id!==shopId)throw new Error("Pricing product access denied");
 const snapshot=line.pricing?parsePricing(line.pricing):{version:1 as const,source:"catalogue" as const,listPrice:line.unit_price,unitPrice:line.unit_price,ruleId:"",reason:""};
 if(snapshot.unitPrice!==line.unit_price)throw new Error("Pricing does not match the charged unit price");
 if(snapshot.source==="override"){const user=await tx.user.findUnique({where:{id:sale.user_id}});if(user?.role!=="owner"||user.business_id!==businessId)throw new Error("Owner only: price override");return;}
 let rule=null;if(snapshot.source==="promotion"){const event=await tx.auditEvent.findUnique({where:{id:"promotion:"+snapshot.ruleId}});if(!event||event.business_id!==businessId||event.action!=="pricing.promotion")throw new Error("Promotion was not published by this owner");rule=parsePromotion(JSON.parse(event.metadata).rule);assertPromotionPrice(rule,snapshot,line.product_id,shopId,businessId,new Date(sale.created_at).toISOString());}
 if(snapshot.listPrice!==product.selling_price&&snapshot.listPrice!==rule?.listPrice){const old=await tx.auditEvent.findUnique({where:{id:cataloguePriceKey(product.id,snapshot.listPrice)}});if(!old||old.business_id!==businessId||old.target_id!==product.id||old.action!=="pricing.catalogue"||JSON.parse(old.metadata).shopId!==shopId)throw new Error("Older price requires owner review; pending sale kept");}
}
