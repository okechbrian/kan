import { ugandaDate } from "./batch-ledger";
const MAX=2147483647;
export type Promotion={id:string;businessId:string;shopId:string;productId:string;name:string;unitPrice:number;listPrice:number;start:string;end:string;publishedAt:string;ownerId:string};
export type Pricing={version:1;source:"catalogue"|"promotion"|"override";listPrice:number;unitPrice:number;ruleId:string;reason:string};
export function pricingMoney(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>MAX)throw new Error("Price must be an integer UGX amount");return Number(value);}
export function pricingText(value:unknown,max=160){if(typeof value!=="string"||!value.trim()||value.trim().length>max||/[\x00-\x1f]/.test(value))throw new Error("Enter a readable pricing name or reason");return value.trim();}
export function pricingId(value:unknown){if(typeof value!=="string"||!/^[-a-zA-Z0-9_]{1,80}$/.test(value))throw new Error("Invalid pricing reference");return value;}
export function pricingDay(value:unknown){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new Error("Use a valid calendar date");return value;}
export function parsePromotion(input:unknown):Promotion{
 const p=typeof input==="string"?JSON.parse(input):input as any;if(!p||typeof p!=="object")throw new Error("Invalid promotion");
 const result:Promotion={id:pricingId(p.id),businessId:pricingId(p.businessId),shopId:pricingId(p.shopId),productId:pricingId(p.productId),name:pricingText(p.name,80),unitPrice:pricingMoney(p.unitPrice),listPrice:pricingMoney(p.listPrice),start:pricingDay(p.start),end:pricingDay(p.end),publishedAt:p.publishedAt,ownerId:pricingId(p.ownerId)};
 if(!result.unitPrice||result.unitPrice>=result.listPrice||result.start>result.end||typeof result.publishedAt!=="string"||!Number.isFinite(Date.parse(result.publishedAt)))throw new Error("Promotion must reduce the list price within a valid date window");return result;
}
export function parsePricing(value:unknown):Pricing{
 const p=typeof value==="string"?JSON.parse(value):value as any;if(!p||p.version!==1||!["catalogue","promotion","override"].includes(p.source))throw new Error("Invalid sale pricing snapshot");
 const result:Pricing={version:1,source:p.source,listPrice:pricingMoney(p.listPrice),unitPrice:pricingMoney(p.unitPrice),ruleId:p.ruleId?pricingId(p.ruleId):"",reason:p.reason?pricingText(p.reason):""};
 if(result.source==="catalogue"&&(result.unitPrice!==result.listPrice||result.ruleId||result.reason)||result.source==="promotion"&&(!result.ruleId||result.reason||result.unitPrice>=result.listPrice)||result.source==="override"&&(!result.reason||result.ruleId))throw new Error("Invalid sale pricing source");return result;
}
export function promotionFor(product:{id:string;shop_id:string;selling_price:number;promotion?:string},businessId:string,when=new Date().toISOString()){
 if(!product.promotion)return null;const p=parsePromotion(product.promotion),day=ugandaDate(when);
 if(p.productId!==product.id||p.shopId!==product.shop_id||p.businessId!==businessId)throw new Error("Promotion belongs to another product or branch");
 return p.start<=day&&day<=p.end&&p.publishedAt<=when&&p.unitPrice<product.selling_price?p:null;
}
export function quotePricing(product:{id:string;shop_id:string;selling_price:number;promotion?:string},businessId:string,when=new Date().toISOString()):Pricing{
 const p=promotionFor(product,businessId,when);return {version:1,source:p?"promotion":"catalogue",listPrice:pricingMoney(product.selling_price),unitPrice:p?.unitPrice??product.selling_price,ruleId:p?.id??"",reason:""};
}
export function overridePricing(base:Pricing,unitPrice:unknown,reason:unknown,role:string):Pricing{
 if(role!=="owner")throw new Error("Owner only: price override");return parsePricing({...base,source:"override",unitPrice:pricingMoney(unitPrice),ruleId:"",reason:pricingText(reason)});
}
export function assertPromotionPrice(p:Promotion,snapshot:Pricing,productId:string,shopId:string,businessId:string,when:string){
 const day=ugandaDate(when);if(p.id!==snapshot.ruleId||p.productId!==productId||p.shopId!==shopId||p.businessId!==businessId||snapshot.unitPrice!==p.unitPrice||snapshot.unitPrice>=snapshot.listPrice||day<p.start||day>p.end||when<p.publishedAt)throw new Error("Promotion does not authorize this sale price");
}
