import { validSalesPeriod } from "../analytics/sales-report";
import type { PurchaseReportRow } from "../analytics/purchases-report";
import {createHash} from "node:crypto";
import {Prisma,type PrismaClient} from "@prisma/client";
import {owner,branch,balance} from "./suppliers";
import {authenticateTillActor} from "../till-auth";
import {PlatformError,type SessionContext} from "./service";
import {SYNC_TRANSACTION_OPTIONS} from "../server-sync";
import {signedSupplierBalance} from "../commerce/supplier-ledger";
import {parsePurchaseCommand,purchaseTotal,remainingOrder,remainingReceipt,type PurchaseManifest,type PurchaseEventView,type ReceiptSlice} from "../commerce/purchasing";
type Tx=Prisma.TransactionClient;
function fail(code:string,status=409):never{throw new PlatformError(code,status);}
function integer(n:number){if(!Number.isSafeInteger(n)||n< -2147483648||n>2147483647)fail('stock_out_of_range');return n;}
function manifest(value:unknown):PurchaseManifest{const m=value as PurchaseManifest;if(m?.version!==1||!Array.isArray(m.lines)||!m.lines.length)fail('legacy_purchase_requires_review');return m;}
function events(rows:any[]):PurchaseEventView[]{return rows.map(row=>{if(row.manifest?.version!==1||!Array.isArray(row.manifest.slices))fail('purchase_events_require_review');return row;});}
async function project(tx:Tx,shopId:string,slices:ReceiptSlice[]){
 for(const id of Array.from(new Set(slices.map(s=>s.productId)))){const qty=(await tx.stockMovement.aggregate({where:{shop_id:shopId,product_id:id},_sum:{qty_delta:true}}))._sum.qty_delta??0;await tx.product.update({where:{id},data:{stock_qty:integer(qty)}});}
 for(const id of Array.from(new Set(slices.map(s=>s.batchId)))){const qty=(await tx.stockMovement.aggregate({where:{shop_id:shopId,batch_id:id},_sum:{qty_delta:true}}))._sum.qty_delta??0;await tx.batch.update({where:{id},data:{quantity:integer(qty)}});}
}
export async function mutatePurchase(db:PrismaClient,ctx:SessionContext,token:string,input:unknown){
 if(ctx.role!=='owner')fail('owner_only',403);let command;try{command=parsePurchaseCommand(input);}catch(error){fail(error instanceof Error?error.message:'invalid_purchase_command',400);}const c=command!,fingerprint=createHash('sha256').update(JSON.stringify(c)).digest('hex'),auditId='purchase:'+c.id;
 const result=await db.$transaction(async tx=>{
  await owner(tx,ctx,token);await branch(tx,ctx,c.shopId);const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:c.shopId},(input as any).actor);if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=='owner')fail('owner_only',403);
  const previous=await tx.auditEvent.findUnique({where:{id:auditId}});if(previous){if(previous.business_id!==ctx.businessId)fail('purchase_not_found',404);const saved=JSON.parse(previous.metadata);if(saved.fingerprint!==fingerprint)fail('purchase_retry_conflict');return {purchaseId:c.purchaseId,eventId:saved.eventId??null,replayed:true};}
  let purchase=await tx.purchase.findUnique({where:{id:c.purchaseId}}),eventId:string|null=null;
  if(c.action==='create'){
   if(purchase)fail('purchase_id_conflict');const supplier=await tx.supplier.findUnique({where:{id:c.supplierId}});if(!supplier?.ledger_managed||supplier.shop_id!==c.shopId)fail('managed_supplier_required',404);
   if(await tx.purchase.findFirst({where:{shop_id:c.shopId,reference:c.reference}}))fail('purchase_reference_exists');
   const products=await tx.product.findMany({where:{shop_id:c.shopId,id:{in:c.lines.map(l=>l.productId)},active:true}});if(products.length!==c.lines.length)fail('purchase_product_not_found',404);
   const order:PurchaseManifest={version:1,createdBy:auth.actor.id,lines:c.lines.map((line,i)=>({...line,id:'line-'+i,name:products.find(p=>p.id===line.productId)!.name,unit:products.find(p=>p.id===line.productId)!.unit}))};
   purchase=await tx.purchase.create({data:{id:c.id,business_id:ctx.businessId,shop_id:c.shopId,supplier_id:c.supplierId,ledger_managed:true,reference:c.reference,total:purchaseTotal(order.lines),paid:0,status:'pending',note:c.note,manifest:order as any}});
   await tx.purchaseItem.createMany({data:order.lines.map((l,i)=>({id:`buy:${c.id}:item:${i}`,purchase_id:c.id,product_id:l.productId,name:l.name,qty:l.quantity,unit_cost:l.unitCost,line_total:l.quantity*l.unitCost}))});
  }else{
   if(!purchase||purchase.shop_id!==c.shopId||purchase.business_id!==ctx.businessId)fail('purchase_not_found',404);if(!purchase.ledger_managed)fail('legacy_purchase_requires_review');const order=manifest(purchase.manifest),supplier=await tx.supplier.findUnique({where:{id:purchase.supplier_id!}});if(!supplier?.ledger_managed||supplier.shop_id!==c.shopId)fail('managed_supplier_required',404);
   const prior=events(await tx.purchaseEvent.findMany({where:{purchase_id:purchase.id}}));
   if(c.action==='cancel'){
    if(purchase.status==='cancelled'||purchase.status==='received')fail('purchase_has_no_unreceived_remainder');await tx.purchase.update({where:{id:purchase.id},data:{status:'cancelled',manifest:{...order,cancelReason:c.note} as any}});
   }else{
    let slices:ReceiptSlice[]=[],total=0,ledgerId:string|null=null;
    if(c.action==='receive'){
     if(purchase.status==='cancelled')fail('purchase_cancelled');const remaining=remainingOrder(order.lines,prior),products=await tx.product.findMany({where:{id:{in:order.lines.map(l=>l.productId)},shop_id:c.shopId}});
     for(let i=0;i<c.receipts.length;i++){const line=c.receipts[i],ordered=remaining.find(l=>l.id===line.lineId);if(!ordered||line.quantity>ordered.remaining)fail('receipt_exceeds_order');const product=products.find(p=>p.id===ordered.productId);if(!product?.active||product.unit!==ordered.unit)fail('purchase_product_changed');if(line.warehouseId){const w=await tx.warehouse.findUnique({where:{id:line.warehouseId}});if(!w?.active||w.shop_id!==c.shopId)fail('purchase_location_not_found',404);}slices.push({lineId:ordered.id,productId:ordered.productId,name:ordered.name,unit:ordered.unit,quantity:line.quantity,unitCost:line.unitCost,batchId:`buy:${c.id}:lot:${i}`,warehouseId:line.warehouseId,code:line.code||`Purchase ${purchase.reference} / ${i+1}`.slice(0,80),expiry:line.expiry,production:line.production});}
     total=purchaseTotal(slices);
     if(c.billId){const bill=await tx.supplierLedgerEntry.findUnique({where:{id:c.billId}});if(!total||bill?.kind!=='bill'||bill.shop_id!==c.shopId||bill.business_id!==ctx.businessId||bill.supplier_id!==supplier.id||bill.amount!==total||bill.reference!==c.reference||await tx.supplierLedgerEntry.findUnique({where:{reversal_of:bill.id}})||await tx.purchaseEvent.findUnique({where:{ledger_entry_id:bill.id}}))fail('existing_bill_must_match_receipt_exactly');ledgerId=bill.id;}
     else if(await tx.supplierLedgerEntry.findFirst({where:{supplier_id:supplier.id,reference:c.reference,kind:{in:['bill','receipt']}}}))fail('bill_reference_already_recorded_link_existing_bill');
    }else{
     const receipt=prior.find(e=>e.id===c.receiptId&&e.kind==='receive');if(!receipt)fail('original_receipt_not_found',404);const available=remainingReceipt(receipt,prior);
     slices=c.returns.map(line=>{const original=available.find(s=>s.batchId===line.batchId);if(!original||line.quantity>original.remaining)fail('return_exceeds_original_receipt');const {remaining:unused,...slice}=original;void unused;return {...slice,quantity:line.quantity};});total=purchaseTotal(slices);
    }
    if(await tx.purchaseEvent.findFirst({where:{supplier_id:supplier.id,kind:c.action,reference:c.reference}}))fail('purchase_event_reference_exists');
    const current=await balance(tx,supplier.id),delta=ledgerId?0:total*(c.action==='receive'?1:-1);let next:number;try{next=signedSupplierBalance(current,delta);}catch{fail('supplier_balance_out_of_range');}
    if(total&&!ledgerId){ledgerId=c.id;await tx.supplierLedgerEntry.create({data:{id:ledgerId,business_id:ctx.businessId,shop_id:c.shopId,supplier_id:supplier.id,kind:c.action==='receive'?'receipt':'purchase_return',amount:delta,reference:c.reference,note:c.note,occurred_on:c.occurredOn,user_id:auth.actor.id,account_id:ctx.accountId,reversal_of:null}});}
    const now=new Date();if(c.action==='receive'){
     await tx.batch.createMany({data:slices.map(s=>({id:s.batchId,shop_id:c.shopId,product_id:s.productId,warehouse_id:s.warehouseId,quantity:s.quantity,ledger_tracked:true,cost_estimated:false,receive_id:`buy:${c.id}`,batch_code:s.code,unit_cost:s.unitCost,expiry_date:s.expiry?new Date(s.expiry):null,manufactured_date:s.production?new Date(s.production):null,created_at:now}))});
     for(const slice of slices)await tx.product.update({where:{id:slice.productId},data:{buying_price:slice.unitCost,expiry_tracked:true,server_updated_at:now}});
    }
    await tx.stockMovement.createMany({data:slices.map((s,i)=>({id:`buy:${c.id}:movement:${i}`,shop_id:c.shopId,product_id:s.productId,batch_id:s.batchId,type:c.action==='receive'?'receive':'purchase_return',qty_delta:s.quantity*(c.action==='receive'?1:-1),unit_cost:s.unitCost,reason:c.note||'Purchase receipt',user_id:auth.actor.id,ref_id:`buy:${c.id}`,created_at:now}))});
    await tx.purchaseEvent.create({data:{id:c.id,business_id:ctx.businessId,shop_id:c.shopId,supplier_id:supplier.id,purchase_id:purchase.id,kind:c.action,reference:c.reference,note:c.note,occurred_on:c.occurredOn,manifest:{version:1,slices,createdBy:auth.actor.id} as any,receipt_id:c.action==='return'?c.receiptId:null,ledger_entry_id:ledgerId}});
    await tx.supplier.update({where:{id:supplier.id},data:{balance:next,ledger_revision:{increment:1}}});await project(tx,c.shopId,slices);
    const after=[...prior,{id:c.id,kind:c.action,receipt_id:c.action==='return'?c.receiptId:null,manifest:{version:1 as const,slices}}],remaining=remainingOrder(order.lines,after);await tx.purchase.update({where:{id:purchase.id},data:{status:purchase.status==='cancelled'?'cancelled':remaining.every(l=>l.remaining===0)?'received':'partial'}});eventId=c.id;
   }
  }
  await tx.auditEvent.create({data:{id:auditId,business_id:ctx.businessId,account_id:ctx.accountId,action:'purchase.'+c.action,target_type:'purchase',target_id:c.purchaseId,metadata:JSON.stringify({fingerprint,eventId})}});return {purchaseId:c.purchaseId,eventId,replayed:false};
 },SYNC_TRANSACTION_OPTIONS).catch(error=>{if(error?.code==='P2002')throw new PlatformError('purchase_retry_same_command',503);throw error;});if('denied' in result)throw new PlatformError(result.error!,result.denied!);return result;
}
export async function readPurchaseData(db:PrismaClient,ctx:SessionContext,token:string,query:URLSearchParams){
 if(ctx.role!=='owner')fail('owner_only',403);return db.$transaction(async tx=>{
  await owner(tx,ctx,token);const shopId=query.get('shop');if(!shopId)fail('branch_required',400);await branch(tx,ctx,shopId);
  if (query.get("report") === "purchases") {
    const from = query.get("from") ?? "", to = query.get("to") ?? "";
    if (!validSalesPeriod({ from, to })) fail("invalid_purchase_report_dates", 400);
    const rows = await tx.purchaseEvent.findMany({
      where: { business_id: ctx.businessId, shop_id: shopId, kind: { in: ["receive", "return"] },
        occurred_on: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) },
        purchase: { business_id: ctx.businessId, shop_id: shopId, ledger_managed: true },
        supplier: { shop_id: shopId },
      },
      select: { id: true, kind: true, occurred_on: true, reference: true, manifest: true,
        supplier: { select: { name: true } } },
      orderBy: [{ occurred_on: "desc" }, { id: "asc" }],
      take: 1001,
    });
    if (rows.length > 1000) fail("Choose a shorter date range to report at most 1,000 entries.", 422);
    return { rows: rows.map((row): PurchaseReportRow => {
      const [event] = events([row]);
      return { id: row.id, day: row.occurred_on, reference: row.reference, supplier: row.supplier.name,
        kind: row.kind === "receive" ? "Receipt" : "Supplier return",
        amount: purchaseTotal(event.manifest.slices) * (row.kind === "receive" ? 1 : -1) };
    }) };
  }
  const supplierSearch=(query.get('supplierSearch')??'').trim().slice(0,120),q=(query.get('q')??'').trim().slice(0,120),selected=query.get('purchase'),cursor=query.get('cursor'),state=query.get('state')??'all';if(!['all','open','pending','partial','received','cancelled'].includes(state))fail('invalid_purchase_state',400);
  if(cursor){const old=await tx.purchase.findUnique({where:{id:cursor}});if(!old?.ledger_managed||old.shop_id!==shopId||old.business_id!==ctx.businessId)fail('purchase_not_found',404);}
  const [shops,suppliers,products,warehouses,orders,legacyCount]=await Promise.all([tx.shop.findMany({where:{business_id:ctx.businessId,active:true},select:{id:true,name:true}}),tx.supplier.findMany({where:{shop_id:shopId,ledger_managed:true,...(supplierSearch?{OR:[{name:{contains:supplierSearch,mode:'insensitive'}},{phone:{contains:supplierSearch}}]}:{})},orderBy:{normalized_name:'asc'},take:201}),tx.product.findMany({where:{shop_id:shopId,active:true,...(q?{OR:[{name:{contains:q,mode:'insensitive'}},{sku_code:{contains:q,mode:'insensitive'}}]}:{})},select:{id:true,name:true,unit:true,buying_price:true,sku_code:true},take:201,orderBy:{id:'asc'}}),tx.warehouse.findMany({where:{shop_id:shopId,active:true},select:{id:true,name:true}}),tx.purchase.findMany({where:{shop_id:shopId,business_id:ctx.businessId,ledger_managed:true,...(state==='all'?{}:state==='open'?{status:{in:['pending','partial']}}:{status:state})},orderBy:[{created_at:'desc'},{id:'desc'}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{})}),tx.purchase.count({where:{shop_id:shopId,ledger_managed:false}})]);
  let purchase:any=null,history:any[]=[],bills:any[]=[];if(selected){purchase=await tx.purchase.findUnique({where:{id:selected}});if(!purchase?.ledger_managed||purchase.shop_id!==shopId||purchase.business_id!==ctx.businessId)fail('purchase_not_found',404);manifest(purchase.manifest);history=await tx.purchaseEvent.findMany({where:{purchase_id:selected},orderBy:[{created_at:'asc'},{id:'asc'}]});events(history);bills=await tx.supplierLedgerEntry.findMany({where:{supplier_id:purchase.supplier_id,shop_id:shopId,kind:'bill',reversal:null,purchase_event:null},select:{id:true,reference:true,amount:true},take:201});}
  return {businessId:ctx.businessId,shops,suppliers:suppliers.slice(0,200).map(s=>({id:s.id,name:s.name})),products:products.slice(0,200),moreProducts:products.length>200,moreSuppliers:suppliers.length>200,warehouses,orders:orders.slice(0,50),next:orders.length>50?orders[49].id:null,selected:purchase,events:history,bills:bills.slice(0,200),legacyCount};
 },{...SYNC_TRANSACTION_OPTIONS,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
