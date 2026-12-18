import { ugandaDate } from "../commerce/batch-ledger";
import { validSalesPeriod } from "../analytics/sales-report";
import type { TransferReportRow } from "../analytics/transfers-report";
import {randomUUID} from "node:crypto";
import {Prisma,type PrismaClient} from "@prisma/client";
import {authenticateTillActor} from "../till-auth";
import {hashSecret} from "./tokens";
import {PlatformError,type SessionContext} from "./service";
import {SYNC_TRANSACTION_OPTIONS} from "../server-sync";
import {allocateBatches,batchBalance} from "../commerce/batch-ledger";
import {compatibleTransferProducts,parseTransferDraft,transferManifest,transitionTransfer,type TransferManifest,type TransferSlice} from "../commerce/transfers";

type Tx=Prisma.TransactionClient;
function fail(message:string,status=409):never{throw new PlatformError(message,status);}
function count(n:number){if(!Number.isSafeInteger(n)||n < -2147483648||n>2147483647)fail("stock_out_of_range");return n;}
async function owner(tx:Tx,ctx:SessionContext,token:string){
 const session=await tx.session.findUnique({where:{token_hash:hashSecret(token)}}),account=await tx.account.findUnique({where:{id:ctx.accountId}});
 if(!session||session.account_id!==ctx.accountId||session.revoked_at||session.expires_at.getTime()<=Date.now()||!account?.active||account.role!=="owner"||account.business_id!==ctx.businessId||ctx.role!=="owner")fail("owner_session_required",401);
}
async function audit(tx:Tx,ctx:SessionContext,id:string,action:string){await tx.auditEvent.create({data:{id:randomUUID(),business_id:ctx.businessId,account_id:ctx.accountId,action:`stock.transfer.${action}`,target_type:"stock_transfer",target_id:id}});}
async function project(tx:Tx,shopId:string,productIds:string[],batchIds:string[]){
 const balances=await tx.stockMovement.groupBy({by:["product_id"],where:{shop_id:shopId,product_id:{in:productIds}},_sum:{qty_delta:true}});
 for(const id of productIds)await tx.product.update({where:{id},data:{stock_qty:count(balances.find(b=>b.product_id===id)?._sum.qty_delta??0)}});
 if(batchIds.length){const sums=await tx.stockMovement.groupBy({by:["batch_id"],where:{shop_id:shopId,batch_id:{in:batchIds}},_sum:{qty_delta:true}});for(const id of batchIds)await tx.batch.update({where:{id},data:{quantity:count(sums.find(b=>b.batch_id===id)?._sum.qty_delta??0)}});}
}
function dto(row:any){return {id:row.id,fromShopId:row.from_shop_id,toShopId:row.to_shop_id,status:row.status,createdAt:row.created_at,completedAt:row.completed_at,manifest:row.lines};}
export async function mutateTransfer(db:PrismaClient,ctx:SessionContext,token:string,input:unknown){
 const body=input as {id?:unknown;action?:unknown;draft?:unknown;actor?:unknown;reason?:unknown;returned?:unknown};
 if(ctx.role!=="owner")fail("owner_only",403);
 if(!body||typeof body.id!=="string"||!/^[-a-zA-Z0-9_]{1,80}$/.test(body.id)||!["create","dispatch","receive","cancel"].includes(String(body.action)))fail("invalid_transfer",400);
 const id=body.id,action=String(body.action);
 const result=await db.$transaction(async tx=>{
  await owner(tx,ctx,token);
  let record=await tx.stockTransfer.findUnique({where:{id}}),manifest:TransferManifest;
  if(record&&record.business_id!==ctx.businessId)fail("transfer_not_found",404);
  if(action==="create"){
   let draft;try{draft=parseTransferDraft(body.draft);}catch{fail("invalid_transfer_draft",400);}
   if(record){const saved=transferManifest(record.lines);if(JSON.stringify(parseTransferDraft(saved.draft))!==JSON.stringify(draft))fail("transfer_retry_conflict");manifest=saved;}
   else manifest={version:1,draft,slices:[],warnings:[],createdBy:""};
  }else{if(!record)fail("transfer_not_found",404);try{manifest=transferManifest(record.lines);}catch{fail("legacy_transfer_requires_review");}}
  const draft=manifest!.draft;
  const shops=await tx.shop.findMany({where:{business_id:ctx.businessId,id:{in:[draft.fromShopId,draft.toShopId]}}});
  const source=shops.find(s=>s.id===draft.fromShopId),destination=shops.find(s=>s.id===draft.toShopId);
  if(!source||!destination)fail("branch_not_found",404);
  const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:draft.fromShopId},body.actor);
  if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=="owner")fail("owner_only",403);
  if(record&&action==="create")return dto(record);
  let next:string;
  try{next=action==="create"?"pending":transitionTransfer(record!.status,action as "dispatch"|"receive"|"cancel");}catch{fail("transfer_state_changed");}
  if(record&&record.status===next)return dto(record);
  if(action!=="cancel"&&(!source.active||!destination.active))fail("branch_inactive");
  if(action==="cancel"&&record!.status==="dispatched"&&(!source.active||body.returned!==true))fail("confirm_all_goods_returned");
  const locations=await tx.warehouse.findMany({where:{id:{in:[draft.fromWarehouseId,draft.toWarehouseId].filter((v):v is string=>!!v)}}});
  for(const [location,shop] of [[draft.fromWarehouseId,draft.fromShopId],[draft.toWarehouseId,draft.toShopId]])if(location){const w=locations.find(w=>w.id===location);if(!w||w.shop_id!==shop||action!=="cancel"&&!w.active)fail("location_not_found",404);}
  const products=await tx.product.findMany({where:{id:{in:draft.lines.flatMap(l=>[l.productId,l.toProductId])}}});
  if(action==="create"||action==="dispatch")for(const line of draft.lines){const a=products.find(p=>p.id===line.productId),b=products.find(p=>p.id===line.toProductId);if(!a?.active||!b?.active||a.shop_id!==source.id||b.shop_id!==destination.id||!compatibleTransferProducts(a,b))fail("map_compatible_branch_products",400);}
  const now=new Date();
  if(action==="create"){
   manifest!.createdBy=auth.actor.id;manifest!.preview=draft.lines.map(line=>({name:products.find(p=>p.id===line.productId)!.name,targetName:products.find(p=>p.id===line.toProductId)!.name,unit:products.find(p=>p.id===line.productId)!.unit,quantity:line.quantity}));
   record=await tx.stockTransfer.create({data:{id,business_id:ctx.businessId,from_shop_id:source.id,to_shop_id:destination.id,lines:manifest as any,status:"pending",created_at:now}});
  }else if(action==="dispatch"){
   const ids=draft.lines.map(l=>l.productId),lots=await tx.batch.findMany({where:{shop_id:source.id,product_id:{in:ids},ledger_tracked:true,warehouse_id:draft.fromWarehouseId}}),moves=await tx.stockMovement.findMany({where:{shop_id:source.id,product_id:{in:ids}}});
   const slices:TransferSlice[]=[],warnings:string[]=[];
   for(const line of draft.lines){const product=products.find(p=>p.id===line.productId)!;
    const batches=lots.filter(b=>b.product_id===product.id).map(b=>({...b,quantity:batchBalance(b.id,moves),created_at:b.created_at.toISOString(),expiry_date:b.expiry_date?.toISOString().slice(0,10)??null,manufactured_date:b.manufactured_date?.toISOString().slice(0,10)??null}));
    const plan=allocateBatches(batches,line.quantity,product.buying_price,now);
    if(plan.expired)warnings.push(`${product.name}: expired lots excluded; do not dispatch expired goods.`);
    if(plan.shortfall)warnings.push(`${product.name}: ${plan.shortfall} units have no batch provenance. Source shortage stays Till / unassigned; destination cost is estimated and expiry unknown.`);
    for(const slice of plan.slices){const lot=batches.find(b=>b.id===slice.batchId);if(!Number.isSafeInteger(slice.cost*slice.qty))fail("transfer_value_out_of_range");slices.push({productId:product.id,toProductId:line.toProductId,batchId:slice.batchId,qty:slice.qty,cost:slice.cost,estimated:!lot||!!lot.cost_estimated,expiry:lot?.expiry_date??null,production:lot?.manufactured_date??null,name:product.name,unit:product.unit});}
   }
   if(slices.length>50)fail("split_transfer_into_smaller_shipments",400);
   await tx.stockMovement.createMany({data:slices.map((s,i)=>({id:`xfer:${id}:out:${i}`,shop_id:source.id,product_id:s.productId,batch_id:s.batchId,unit_cost:s.cost,type:"transfer_out",qty_delta:-s.qty,reason:"Transfer dispatched",user_id:auth.actor.id,ref_id:`xfer:${id}`,created_at:now}))});
   manifest={...manifest!,slices,warnings,dispatchedAt:now.toISOString(),dispatchedBy:auth.actor.id};
   await project(tx,source.id,ids,Array.from(new Set(slices.flatMap(s=>s.batchId?[s.batchId]:[]))));
  }else if(action==="receive"){
   for(const slice of manifest!.slices){const target=products.find(p=>p.id===slice.toProductId);if(!target?.active||target.shop_id!==destination.id||target.unit!==slice.unit)fail("destination_product_changed");}
   await tx.batch.createMany({data:manifest!.slices.map((s,i)=>({id:`xfer:${id}:lot:${i}`,shop_id:destination.id,product_id:s.toProductId,warehouse_id:draft.toWarehouseId,ledger_tracked:true,cost_estimated:s.estimated,receive_id:`xfer:${id}:receipt`,batch_code:`${s.estimated?"Estimated transfer":"Transfer"} ${id.slice(0,8)} / ${i+1}`,unit_cost:s.cost,expiry_date:s.expiry?new Date(s.expiry):null,manufactured_date:s.production?new Date(s.production):null,created_at:now,quantity:s.qty}))});
   await tx.stockMovement.createMany({data:manifest!.slices.map((s,i)=>({id:`xfer:${id}:in:${i}`,shop_id:destination.id,product_id:s.toProductId,batch_id:`xfer:${id}:lot:${i}`,unit_cost:s.cost,type:"receive",qty_delta:s.qty,reason:"Transfer received",user_id:auth.actor.id,ref_id:`xfer:${id}:receipt`,created_at:now}))});
   for(const line of draft.lines){const last=manifest!.slices.filter(s=>s.toProductId===line.toProductId).at(-1)!;await tx.product.update({where:{id:line.toProductId},data:{expiry_tracked:true,...(source.id!==destination.id?{buying_price:last.cost}:{}),server_updated_at:now}});}
   await project(tx,destination.id,draft.lines.map(l=>l.toProductId),[]);manifest={...manifest!,receivedAt:now.toISOString(),receivedBy:auth.actor.id};
  }else if(action==="cancel"){
   if(typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>300)fail("cancellation_reason_required",400);
   if(record!.status==="dispatched"){
    await tx.stockMovement.createMany({data:manifest!.slices.map((s,i)=>({id:`xfer:${id}:return:${i}`,shop_id:source.id,product_id:s.productId,batch_id:s.batchId,unit_cost:s.cost,type:"transfer_return",qty_delta:s.qty,reason:body.reason as string,user_id:auth.actor.id,ref_id:`xfer:${id}`,created_at:now}))});
    await project(tx,source.id,draft.lines.map(l=>l.productId),Array.from(new Set(manifest!.slices.flatMap(s=>s.batchId?[s.batchId]:[]))));
   }
   manifest={...manifest!,cancelledAt:now.toISOString(),cancelledBy:auth.actor.id,cancelReason:body.reason.trim()};
  }
  if(action!=="create")record=await tx.stockTransfer.update({where:{id},data:{status:next!,lines:manifest as any,completed_at:["completed","cancelled"].includes(next!)?now:null}});
  await audit(tx,ctx,id,action);return dto(record!);
 },SYNC_TRANSACTION_OPTIONS).catch(error=>{if(error?.code==="P2002")throw new PlatformError("transfer_retry_same_action",503);throw error;});
 if('denied' in result)throw new PlatformError(result.error!,result.denied!);return result;
}
export async function readTransferData(db:PrismaClient,ctx:SessionContext,token:string,query:URLSearchParams){
 if(ctx.role!=="owner")fail("owner_only",403);
 return db.$transaction(async tx=>{await owner(tx,ctx,token);
  const shops=await tx.shop.findMany({where:{business_id:ctx.businessId},select:{id:true,name:true,active:true}}),from=query.get('from'),to=query.get('to');
  if (query.get("report") === "transfers") {
    const shopId = query.get("shop") ?? "";
    if (!shops.some(shop => shop.id === shopId && shop.active)) fail("branch_not_found", 404);
    const fromDay = query.get("dateFrom") ?? "", toDay = query.get("dateTo") ?? "";
    if (!validSalesPeriod({ from: fromDay, to: toDay })) fail("invalid_transfer_report_dates", 400);
    const rows = await tx.stockTransfer.findMany({
      where: { business_id: ctx.businessId, OR: [{ from_shop_id: shopId }, { to_shop_id: shopId }],
        created_at: {
          ...(fromDay ? { gte: new Date(fromDay + "T00:00:00+03:00") } : {}),
          ...(toDay ? { lte: new Date(toDay + "T23:59:59.999+03:00") } : {}),
        },
      },
      orderBy: [{ created_at: "desc" }, { id: "asc" }],
      take: 1001,
    });
    if (rows.length > 1000) fail("Choose a shorter date range to report at most 1,000 transfers.", 422);
    const names = new Map(shops.map(shop => [shop.id, shop.name]));
    return { rows: rows.map((row): TransferReportRow => {
      const manifest = Array.isArray(row.lines) ? null : transferManifest(row.lines);
      const status = { pending: "Draft", dispatched: "In transit", completed: "Received", cancelled: "Cancelled" };
      return { id: row.id, day: ugandaDate(row.created_at),
        from: names.get(row.from_shop_id) ?? "Unknown branch", to: names.get(row.to_shop_id) ?? "Unknown branch",
        status: manifest ? status[row.status as keyof typeof status] ?? "Unknown" : "Legacy record",
        items: manifest?.draft.lines.length ?? (Array.isArray(row.lines) ? row.lines.length : 0) };
    }) };
  }
  for(const id of [from,to])if(id&&!shops.some(s=>s.id===id))fail("branch_not_found",404);
  const selected=[from,to].filter((id):id is string=>!!id),q=(query.get('q')??'').slice(0,80);
  const cursor=query.get('cursor'),state=query.get('state')??'all';if(!['all','open','pending','dispatched','completed','cancelled'].includes(state))fail('invalid_state',400);if(cursor){const previous=await tx.stockTransfer.findUnique({where:{id:cursor}});if(!previous||previous.business_id!==ctx.businessId)fail('transfer_not_found',404);}
  const [products,warehouses,transfers]=await Promise.all([tx.product.findMany({where:{shop_id:{in:selected},active:true,...(q?{OR:[{name:{contains:q,mode:'insensitive'}},{sku_code:{contains:q,mode:'insensitive'}},{barcode:{contains:q}}]}:{})},select:{id:true,shop_id:true,name:true,unit:true,brand:true,variant_label:true,sku_code:true,barcode:true},orderBy:{id:'asc'},take:201}),tx.warehouse.findMany({where:{shop_id:{in:selected}},select:{id:true,shop_id:true,name:true,active:true}}),tx.stockTransfer.findMany({where:{business_id:ctx.businessId,...(state==='all'?{}:state==='open'?{status:{in:['pending','dispatched']}}:{status:state})},orderBy:[{created_at:'desc'},{id:'desc'}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{})})]);
  return {businessId:ctx.businessId,shops,products:products.slice(0,200),moreProducts:products.length>200,warehouses,transfers:transfers.slice(0,50).map(dto),next:transfers.length>50?transfers[49].id:null};
 },{...SYNC_TRANSACTION_OPTIONS,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
