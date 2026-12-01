import {createHash} from "node:crypto";
import {Prisma,type PrismaClient} from "@prisma/client";
import {authenticateTillActor} from "../till-auth";
import {hashSecret} from "./tokens";
import {PlatformError,type SessionContext} from "./service";
import {SYNC_TRANSACTION_OPTIONS} from "../server-sync";
import {parseSupplierCommand,supplierKey,supplierBalance,checkedSupplierBalance,supplierEntryDelta,signedSupplierBalance} from "../commerce/supplier-ledger";

type Tx=Prisma.TransactionClient;
function fail(code:string,status=409):never{throw new PlatformError(code,status);}
export async function owner(tx:Tx,ctx:SessionContext,token:string){
 const [session,account]=await Promise.all([tx.session.findUnique({where:{token_hash:hashSecret(token)}}),tx.account.findUnique({where:{id:ctx.accountId}})]);
 if(!session||session.account_id!==ctx.accountId||session.revoked_at||session.expires_at.getTime()<=Date.now()||!account?.active||account.role!=='owner'||account.business_id!==ctx.businessId||ctx.role!=='owner')fail('owner_session_required',401);
}
export async function branch(tx:Tx,ctx:SessionContext,id:string){const shop=await tx.shop.findUnique({where:{id}});if(!shop?.active||shop.business_id!==ctx.businessId)fail('branch_not_found',404);return shop;}
export async function balance(tx:Tx,supplierId:string){const total=(await tx.supplierLedgerEntry.aggregate({where:{supplier_id:supplierId},_sum:{amount:true}}))._sum.amount??0;try{return signedSupplierBalance(total);}catch{fail('supplier_books_require_review');}}
export async function mutateSupplier(db:PrismaClient,ctx:SessionContext,token:string,input:unknown){
 if(ctx.role!=='owner')fail('owner_only',403);let command;try{command=parseSupplierCommand(input);}catch(error){fail(error instanceof Error?error.message:'invalid_supplier_command',400);}
 const c=command!,fingerprint=createHash('sha256').update(JSON.stringify(c)).digest('hex'),auditId='supplier:'+c.id;
 const result=await db.$transaction(async tx=>{
  await owner(tx,ctx,token);await branch(tx,ctx,c.shopId);
  const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:c.shopId},(input as any).actor);
  if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=='owner')fail('owner_only',403);
  const previous=await tx.auditEvent.findUnique({where:{id:auditId}});
  if(previous){if(previous.business_id!==ctx.businessId)fail('supplier_command_not_found',404);let metadata;try{metadata=JSON.parse(previous.metadata);}catch{fail('supplier_command_requires_review');}if(metadata.fingerprint!==fingerprint)fail('supplier_retry_conflict');return {supplierId:c.supplierId,entryId:metadata.entryId??null,replayed:true};}
  let supplier=await tx.supplier.findUnique({where:{id:c.supplierId}}),entryId:string|null=null,priorContact:unknown;
  if(c.action==='create'){
   if(supplier)fail('supplier_id_conflict');
   if(await tx.supplier.findFirst({where:{shop_id:c.shopId,normalized_name:supplierKey(c.name)}}))fail('supplier_name_exists');
   supplier=await tx.supplier.create({data:{id:c.supplierId,shop_id:c.shopId,name:c.name,phone:c.phone,email:'',balance:0,ledger_managed:true,normalized_name:supplierKey(c.name),ledger_revision:0}});
  }else{
   if(!supplier||supplier.shop_id!==c.shopId)fail('supplier_not_found',404);if(!supplier.ledger_managed)fail('legacy_supplier_requires_review');
   if(c.action==='edit'){
    if(supplier.ledger_revision!==c.revision)fail('supplier_changed_refresh');
    const duplicate=await tx.supplier.findFirst({where:{shop_id:c.shopId,normalized_name:supplierKey(c.name),id:{not:supplier.id}}});if(duplicate)fail('supplier_name_exists');
    priorContact={name:supplier.name,phone:supplier.phone};
    await tx.supplier.update({where:{id:supplier.id},data:{name:c.name,phone:c.phone,normalized_name:supplierKey(c.name),ledger_revision:{increment:1}}});
   }else{
    const current=await balance(tx,supplier.id);let original;
    if(c.action==='reverse'){
     original=await tx.supplierLedgerEntry.findUnique({where:{id:c.entryId}});
     if(!original||original.supplier_id!==supplier.id||original.shop_id!==c.shopId||original.business_id!==ctx.businessId)fail('supplier_entry_not_found',404);
     if(await tx.purchaseEvent.findUnique({where:{ledger_entry_id:original.id}}))fail('purchase_entry_use_original_return');
     if(await tx.supplierLedgerEntry.findUnique({where:{reversal_of:original.id}}))fail('supplier_entry_already_reversed');
    }
    let delta:number,next:number;try{delta=supplierEntryDelta(c.action,c.amount,original??undefined);if(c.action==='payment'||c.action==='reverse'&&original?.kind==='bill')checkedSupplierBalance(current,delta);if(c.action==='refund'&&(current>=0||delta> -current))fail('refund_exceeds_supplier_credit');next=signedSupplierBalance(current,delta);}catch(error){fail(error instanceof Error?error.message:'invalid_supplier_entry');}
    const reference=c.action==='reverse'?c.entryId:c.reference,kind=c.action==='reverse'?'reversal':c.action;
    if(await tx.supplierLedgerEntry.findFirst({where:{supplier_id:supplier.id,kind,reference}}))fail('supplier_reference_exists');
    await tx.supplierLedgerEntry.create({data:{id:c.id,business_id:ctx.businessId,shop_id:c.shopId,supplier_id:supplier.id,kind,amount:delta!,reference,note:c.note,occurred_on:c.occurredOn,user_id:auth.actor.id,account_id:ctx.accountId,reversal_of:original?.id??null}});
    await tx.supplier.update({where:{id:supplier.id},data:{balance:next!,ledger_revision:{increment:1}}});entryId=c.id;
   }
  }
  await tx.auditEvent.create({data:{id:auditId,business_id:ctx.businessId,account_id:ctx.accountId,action:'supplier.'+c.action,target_type:'supplier',target_id:supplier!.id,metadata:JSON.stringify({fingerprint,entryId,...(priorContact?{priorContact}:{})})}});
  return {supplierId:supplier!.id,entryId,replayed:false};
 },SYNC_TRANSACTION_OPTIONS).catch(error=>{if(error?.code==='P2002')throw new PlatformError('supplier_retry_same_command',503);throw error;});
 if('denied' in result)throw new PlatformError(result.error!,result.denied!);return result;
}
export async function readSupplierData(db:PrismaClient,ctx:SessionContext,token:string,query:URLSearchParams){
 if(ctx.role!=='owner')fail('owner_only',403);
 return db.$transaction(async tx=>{
  await owner(tx,ctx,token);const shops=await tx.shop.findMany({where:{business_id:ctx.businessId,active:true},select:{id:true,name:true},orderBy:{id:'asc'}}),shopId=query.get('shop');
  if(!shopId)return {businessId:ctx.businessId,shops,suppliers:[],entries:[],next:null,totals:null,legacyCount:0};await branch(tx,ctx,shopId);
  const q=(query.get('q')??'').trim().slice(0,120),supplierId=query.get('supplier'),cursor=query.get('cursor');
  const suppliers=await tx.supplier.findMany({where:{shop_id:shopId,ledger_managed:true,...(q?{OR:[{name:{contains:q,mode:'insensitive'}},{phone:{contains:q}}]}:{})},orderBy:[{normalized_name:'asc'},{id:'asc'}],take:201});
  const allTotals=await tx.supplierLedgerEntry.groupBy({by:['supplier_id'],where:{shop_id:shopId,business_id:ctx.businessId},_sum:{amount:true}});let payable:number;try{for(const row of allTotals)signedSupplierBalance(row._sum.amount??0);payable=supplierBalance(allTotals.map(row=>({amount:Math.max(0,row._sum.amount??0)})));}catch{fail('supplier_books_require_review');}
  let selected=null,entries:unknown[]=[],next:string|null=null;
  if(supplierId){const found=await tx.supplier.findUnique({where:{id:supplierId}});if(!found||found.shop_id!==shopId||!found.ledger_managed)fail('supplier_not_found',404);selected={...found,balance:await balance(tx,found.id)};
   if(cursor){const previous=await tx.supplierLedgerEntry.findUnique({where:{id:cursor}});if(!previous||previous.supplier_id!==supplierId||previous.shop_id!==shopId)fail('supplier_entry_not_found',404);}
   const rows=await tx.supplierLedgerEntry.findMany({where:{shop_id:shopId,supplier_id:supplierId,business_id:ctx.businessId},orderBy:[{created_at:'desc'},{id:'desc'}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{})});
   const reversed=await tx.supplierLedgerEntry.findMany({where:{reversal_of:{in:rows.map(r=>r.id)}},select:{reversal_of:true}}),linked=await tx.purchaseEvent.findMany({where:{ledger_entry_id:{in:rows.map(r=>r.id)}},select:{ledger_entry_id:true}});entries=rows.slice(0,50).map(row=>({...row,purchaseLinked:linked.some(e=>e.ledger_entry_id===row.id),reversed:reversed.some(r=>r.reversal_of===row.id)}));next=rows.length>50?rows[49].id:null;
  }else if(cursor)fail('supplier_required',400);
  const legacyCount=await tx.supplier.count({where:{shop_id:shopId,ledger_managed:false}});
  return {businessId:ctx.businessId,shops,suppliers:suppliers.slice(0,200).map(row=>({...row,balance:allTotals.find(t=>t.supplier_id===row.id)?._sum.amount??0})),moreSuppliers:suppliers.length>200,selected,entries,next,totals:{payable:payable!,credit:supplierBalance(allTotals.map(row=>({amount:Math.max(0,-(row._sum.amount??0))})))},legacyCount};
 },{...SYNC_TRANSACTION_OPTIONS,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
