import {quotePricing,overridePricing,pricingId,pricingMoney,pricingText,type Pricing} from "./pricing";
export type HeldLine={productId:string;qty:number;prepNote?:string};
export type HeldQuoteLine=HeldLine&{name:string;unit:string;skuCode:string;unitPrice:number;pricing:string};
export type HeldManifest={version:1;lines:HeldQuoteLine[]};
export type HeldOverride={productId:string;unitPrice:number;reason:string};
export type HeldLoyalty={productId:string;points:number};
export type HeldTender={method:"cash"|"mtn_momo"|"airtel_money"|"credit";amount:number;amountTendered?:number};
export type HeldCommand={id:string;shopId:string;heldId:string;action:"create"|"edit"|"invoice"|"cancel"|"preview"|"checkout";revision:number;reference:string;note:string;customerId:string|null;lines:HeldLine[];overrides:HeldOverride[];tenders:HeldTender[];shiftId:string;reviewHash:string;confirmed:boolean;loyalty?:HeldLoyalty};
export const tableReferencePrefix = "Table order / ";
export function tableOrderLabel(reference: string) {
 const match = /^Table order \/ ([1-9][0-9]{0,2}) \/ /.exec(reference);
 return match ? "Table " + match[1] : reference;
}
export function heldTotal(lines:{qty:number;unitPrice:number}[]){let total=0;for(const l of lines){if(!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>2147483647)throw new Error("Quantity must be a positive whole number");total+=l.qty*pricingMoney(l.unitPrice);if(!Number.isSafeInteger(total)||total>2147483647)throw new Error("Order total exceeds the supported UGX range");}if(total<=0)throw new Error("Order needs a positive total");return total;}
export function parseHeldCommand(input:unknown):HeldCommand{
 const b=input as any;if(!b||!["create","edit","invoice","cancel","preview","checkout"].includes(b.action))throw new Error("Invalid held order action");const action=b.action as HeldCommand['action'];const revision=action==='create'?0:b.revision;if(!Number.isSafeInteger(revision)||revision<0||revision>2147483646)throw new Error("Invalid held order revision");
 if([b.deposit,b.depositUgx,b.deposit_ugx].some(v=>v!==undefined&&v!==0))throw new Error("Advance deposits are not supported for held orders");if(action!=="checkout"&&b.tenders?.length)throw new Error("Only final checkout accepts payment");
 const c:HeldCommand={id:pricingId(b.id),shopId:pricingId(b.shopId),heldId:action==='create'?pricingId(b.id):pricingId(b.heldId),action,revision,reference:action==='create'?pricingText(b.table === undefined ? b.reference : "Table",120):"",note:b.note?pricingText(b.note,300):"",customerId:b.customerId?pricingId(b.customerId):null,lines:[],overrides:[],tenders:[],shiftId:action==='checkout'?pricingId(b.shiftId):"",reviewHash:action==='checkout'?String(b.reviewHash??""):"",confirmed:b.confirmed===true};
 if (action === "create" && b.table !== undefined) {
  if (!/^[1-9][0-9]{0,2}$/.test(String(b.table))) throw new Error("Enter a table number from 1 to 999");
  c.reference = tableReferencePrefix + b.table + " / " + c.heldId;
 }
 if (action === "create" && c.reference.startsWith(tableReferencePrefix) &&
     !/^Table order \/ [1-9][0-9]{0,2} \/ /.test(c.reference)) throw new Error("Invalid table order reference");
 if(['edit','cancel'].includes(action)&&!c.note)throw new Error("Give a reason for this change");
 if(['create','edit'].includes(action)){if(!Array.isArray(b.lines)||!b.lines.length||b.lines.length>20)throw new Error("Choose 1 to 20 products");c.lines=b.lines.map((l:any)=>{if(!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>2147483647)throw new Error("Quantity must be a positive whole number");return {productId:pricingId(l.productId),qty:l.qty,...(l.prepNote?.trim() ? {prepNote:pricingText(l.prepNote,120)} : {})};});if(new Set(c.lines.map(l=>l.productId)).size!==c.lines.length)throw new Error("Choose each product once");}
 if(['preview','checkout'].includes(action)){if(b.overrides!==undefined&&!Array.isArray(b.overrides)||b.overrides?.length>20)throw new Error("Invalid owner prices");c.overrides=(b.overrides??[]).map((o:any)=>({productId:pricingId(o.productId),unitPrice:pricingMoney(o.unitPrice),reason:pricingText(o.reason)}));if(new Set(c.overrides.map(o=>o.productId)).size!==c.overrides.length)throw new Error("Duplicate owner price");}
 if(action==='checkout'){if(!c.confirmed)throw new Error("Confirm all listed goods are being issued");if(!/^[a-f0-9]{64}$/.test(c.reviewHash))throw new Error("Review current checkout prices first");if(!Array.isArray(b.tenders)||!b.tenders.length||b.tenders.length>20)throw new Error("Choose a payment method");c.tenders=b.tenders.map((t:any)=>{if(!['cash','mtn_momo','airtel_money','credit'].includes(t.method)||pricingMoney(t.amount)<=0)throw new Error("Invalid payment");return {method:t.method,amount:t.amount,...(t.method==='cash'?{amountTendered:pricingMoney(t.amountTendered??t.amount)}:{})};});}
 if (b.loyalty !== undefined) {
  if ((action !== "preview" && action !== "checkout") || c.overrides.length ||
      !Number.isSafeInteger(b.loyalty?.points) || b.loyalty.points <= 0 || b.loyalty.points > 214748364) {
   throw new Error("Choose valid points and use current prices for loyalty checkout.");
  }
  c.loyalty = { productId: pricingId(b.loyalty.productId), points: b.loyalty.points };
 }
 return c;
}
export function currentHeldQuote(lines:(HeldLine&{unit?:string})[],products:{id:string;shop_id:string;active:boolean;name:string;unit:string;sku_code?:string;selling_price:number;promotion?:string}[],businessId:string,shopId:string,overrides:HeldOverride[]=[],when=new Date().toISOString()):HeldQuoteLine[]{
 for(const o of overrides)if(!lines.some(l=>l.productId===o.productId))throw new Error("Owner price is not in this order");
 return lines.map(l=>{const p=products.find(p=>p.id===l.productId);if(!p?.active||p.shop_id!==shopId)throw new Error("An order product is unavailable; edit or cancel the order");if(l.unit&&l.unit!==p.unit)throw new Error("Product unit changed; review the order");const base=quotePricing(p,businessId,when),override=overrides.find(o=>o.productId===p.id),price:Pricing=override?overridePricing(base,override.unitPrice,override.reason,'owner'):base;return {productId:p.id,qty:l.qty,name:p.name,unit:p.unit,skuCode:p.sku_code??'',unitPrice:price.unitPrice,pricing:JSON.stringify(price),...(l.prepNote ? {prepNote:l.prepNote} : {})};});
}
export function checkedHeldTenders(tenders:HeldTender[],total:number,customerId:string|null){let sum=0;const rows=tenders.map(t=>{const amount=pricingMoney(t.amount),gross=t.method==='cash'?pricingMoney(t.amountTendered??amount):amount;if(amount<=0||gross<amount)throw new Error("Payment must cover its applied amount");sum+=amount;return {method:t.method,amount,amount_tendered:gross,change:gross-amount};});if(!Number.isSafeInteger(sum)||sum!==total)throw new Error("Payments must equal the reviewed total");if(rows.some(t=>t.method==='credit')&&!customerId)throw new Error("Credit sale requires a customer");return rows;}
export type HeldSaleSlice={productId:string;qty:number;unitPrice:number;pricing:string;batchId:string|null;cost:number};
export function heldSaleMutations(input:{heldId:string;shopId:string;shiftId:string;userId:string;customerId:string|null;lines:HeldSaleSlice[];tenders:HeldTender[];when:string;note:string}){
 const total=heldTotal(input.lines);
 return orderSaleMutations({...input,saleId:'held:'+input.heldId,total,deliveryFee:0,payments:checkedHeldTenders(input.tenders,total,input.customerId)});
}
export function orderSaleMutations(input:{saleId:string;heldId?:string;shopId:string;shiftId:string;userId:string;customerId:string|null;lines:HeldSaleSlice[];payments:ReturnType<typeof checkedHeldTenders>;total:number;deliveryFee:number;when:string;note:string}){
 const {heldId,shopId,shiftId,userId,customerId,lines,payments,when,note,saleId,total,deliveryFee}=input,rows:any[]=[];
 const add=(table:string,id:string,payload:any)=>rows.push({id:table+':'+id,table,row_id:id,op:'insert',payload});
 add('sales',saleId,{shop_id:shopId,shift_id:shiftId,user_id:userId,customer_id:customerId,created_at:when,status:'completed',void_reason:'',total,note,...(heldId?{held_order_id:heldId}:{delivery_fee:deliveryFee})});
 lines.forEach((l,i)=>{add('sale_lines',saleId+':line:'+i,{sale_id:saleId,product_id:l.productId,qty:l.qty,unit_price:l.unitPrice,line_total:l.qty*l.unitPrice,buying_price_snapshot:l.cost,batch_id:l.batchId,pricing:l.pricing});add('stock_movements',saleId+':stock:'+i,{shop_id:shopId,product_id:l.productId,batch_id:l.batchId,type:'sale',qty_delta:-l.qty,unit_cost:l.cost,reason:'',user_id:userId,created_at:when,ref_id:saleId});});
 payments.forEach((p,i)=>add('tenders',saleId+':tender:'+i,{sale_id:saleId,...p}));const credit=payments.filter(p=>p.method==='credit').reduce((n,p)=>n+p.amount,0);if(credit)add('deni_ledger',saleId+':credit',{shop_id:shopId,customer_id:customerId,type:'sale_credit',amount:credit,sale_id:saleId,user_id:userId,created_at:when,note:'Credit from held order'});
 return {saleId,total,rows};
}
