import {createHash} from "node:crypto";
import {Prisma,type PrismaClient} from "@prisma/client";
import {owner,branch} from "./suppliers";
import {PlatformError,type SessionContext} from "./service";
import {authenticateTillActor} from "../till-auth";
import {applySyncBatch,deviceIdentity,SyncError,SYNC_TRANSACTION_OPTIONS} from "../server-sync";
import {allocateBatches,batchBalance} from "../commerce/batch-ledger";
import {parseHeldCommand,currentHeldQuote,heldTotal,heldSaleMutations,tableReferencePrefix,type HeldManifest,type HeldOverride,type HeldSaleSlice} from "../commerce/held-orders";
import {loyaltyDiscount} from "../commerce/loyalty";
import {loyaltyBalance,loyaltyRedemptionAction} from "./loyalty";
type Tx=Prisma.TransactionClient;
const actions=['held.create','held.edit','held.invoice','held.cancel','held.checkout'];
function fail(message:string,status=409):never{throw new PlatformError(message,status);}
function pure<T>(read:()=>T):T{try{return read();}catch(e){fail(e instanceof Error?e.message:'Order requires review');}}
function manifest(value:unknown):HeldManifest{const m=value as HeldManifest;if(m?.version!==1||!Array.isArray(m.lines)||!m.lines.length||m.lines.some(l=>!l.unit||!l.productId))fail('Order lines require review');return m;}
function hash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
async function customer(tx:Tx,id:string|null,shopId:string){if(!id)return null;const c=await tx.customer.findUnique({where:{id}});if(!c||c.shop_id!==shopId)fail('Customer not found',404);return c;}
async function selected(tx:Tx,ctx:SessionContext,shopId:string,id:string){const h=await tx.heldOrder.findUnique({where:{id},include:{sale:{select:{id:true,status:true,total:true}}}});if(!h||h.business_id!==ctx.businessId||h.shop_id!==shopId)fail('Held order not found',404);manifest(h.manifest);if((h.status==='completed')!==!!h.sale)fail('Held order completion requires review');return h;}
export async function heldCheckoutQuote(tx:Tx,ctx:SessionContext,order:any,overrides:HeldOverride[]=[],when=new Date().toISOString()){
 const saved=manifest(order.manifest),ids=saved.lines.map(l=>l.productId);
 const products=await tx.product.findMany({where:{shop_id:order.shop_id,id:{in:ids}}});
 const lines=pure(()=>currentHeldQuote(saved.lines,products,ctx.businessId,order.shop_id,overrides,when)),total=pure(()=>heldTotal(lines));
 const [batches,movements]=await Promise.all([tx.batch.findMany({where:{shop_id:order.shop_id,product_id:{in:ids}},include:{warehouse:{select:{name:true}}}}),tx.stockMovement.findMany({where:{shop_id:order.shop_id,product_id:{in:ids}}})]);
 const slices:HeldSaleSlice[]=[],warnings:string[]=[];
 for(const line of lines){const p=products.find(p=>p.id===line.productId)!;const events=movements.filter(m=>m.product_id===p.id),stock=events.reduce((n,m)=>n+m.qty_delta,0);if(!Number.isSafeInteger(stock))fail('Stock quantity requires review');if(stock<line.qty)warnings.push(`${p.name}: stock will be negative; check physical goods.`);
  const lots=batches.filter(b=>b.product_id===p.id).map(b=>({...b,quantity:b.ledger_tracked?batchBalance(b.id,events):b.quantity,created_at:b.created_at.toISOString(),expiry_date:b.expiry_date?.toISOString().slice(0,10)??null,manufactured_date:b.manufactured_date?.toISOString().slice(0,10)??null}));
  const allocated=p.expiry_tracked?pure(()=>allocateBatches(lots,line.qty,p.buying_price,when)):{slices:[{batchId:null,qty:line.qty,cost:p.buying_price}],shortfall:0,expired:false};
  if(allocated.expired)warnings.push(`${p.name}: expired lots excluded. Do not issue expired goods.`);if(allocated.shortfall)warnings.push(`${p.name}: ${allocated.shortfall} units have no allocated batch; cost is estimated.`);
  for(const slice of allocated.slices)slices.push({productId:p.id,qty:slice.qty,unitPrice:line.unitPrice,pricing:line.pricing,batchId:slice.batchId,cost:slice.cost});
 }
 const allocations=slices.map(s=>{const lot=batches.find(b=>b.id===s.batchId);return {productId:s.productId,quantity:s.qty,batchCode:lot?.batch_code??'Unallocated',location:lot?.warehouse?.name??'Till / unassigned',estimated:!lot||lot.cost_estimated};});
 return {lines,total,reviewHash:hash([order.id,order.revision,lines]),warnings,allocations,slices};
}
async function checkoutQuote(tx:Tx,ctx:SessionContext,order:any,command:ReturnType<typeof parseHeldCommand>,when:string){
 if(!command.loyalty)return heldCheckoutQuote(tx,ctx,order,command.overrides,when);
 const person=await customer(tx,command.customerId??order.customer_id,order.shop_id);
 if(!person||person.id!==order.customer_id)fail('Save this order with its loyalty customer before redeeming points');
 if(await loyaltyBalance(tx,ctx.businessId,order.shop_id,person.id)<command.loyalty.points)fail('The customer has insufficient loyalty points');
 const standard=await heldCheckoutQuote(tx,ctx,order,[],when);
 const selected=standard.lines.find(line=>line.productId===command.loyalty!.productId);
 const reduction=selected&&loyaltyDiscount(command.loyalty.points,selected.qty,selected.unitPrice,standard.total);
 if(!selected||reduction==null)fail('Choose points that split evenly across the product quantity and leave a positive checkout total');
 const quote=await heldCheckoutQuote(tx,ctx,order,[{productId:selected.productId,unitPrice:selected.unitPrice-reduction,reason:'Loyalty points redemption'}],when);
 return {...quote, loyalty:command.loyalty, reviewHash:hash([quote.reviewHash,person.id,command.loyalty])};
}
export async function mutateHeldOrder(db:PrismaClient,ctx:SessionContext,token:string,deviceToken:string|null,input:unknown){
 let c;try{c=parseHeldCommand(input);}catch(e){throw new PlatformError(e instanceof Error?e.message:'Invalid order command',400);}const fingerprint=hash(c),auditId='held-command:'+c.id;
 const result=await db.$transaction(async tx=>{
  await owner(tx,ctx,token);const shop=await branch(tx,ctx,c.shopId);const device=deviceToken?await deviceIdentity(tx,deviceToken):null;if(c.action==='checkout'&&(!device||device.shopId!==c.shopId||device.businessId!==ctx.businessId))fail('Checkout requires the paired device for this branch',403);
  const auth=await authenticateTillActor(tx,{businessId:ctx.businessId,shopId:c.shopId,...(device&&device.businessId===ctx.businessId&&device.shopId===c.shopId?{deviceId:device.deviceId}:{})},(input as any).actor);if(!auth.ok)return {denied:auth.status,error:auth.error};if(auth.actor.role!=='owner')fail('Owner only',403);
  if(c.action!=='preview'){const previous=await tx.auditEvent.findUnique({where:{id:auditId}});if(previous){if(previous.business_id!==ctx.businessId||previous.target_id!==c.heldId)fail('Held order not found',404);const saved=JSON.parse(previous.metadata);if(saved.fingerprint!==fingerprint)fail('Retry the original saved order command');return {heldId:c.heldId,saleId:saved.saleId??null,replayed:true};}}
  let saleId:string|null=null,metadata:any={fingerprint,note:c.note};
  if(c.action==='create'){
   if(await tx.heldOrder.findUnique({where:{id:c.heldId}})||await tx.heldOrder.findUnique({where:{shop_id_reference:{shop_id:c.shopId,reference:c.reference}}}))fail('Order reference already exists');
   const tablePrefix = /^Table order \/ [1-9][0-9]{0,2} \/ /.exec(c.reference)?.[0];
   if (tablePrefix && await tx.heldOrder.findFirst({
    where: { shop_id: c.shopId, status: { in: ["held", "invoiced"] }, reference: { startsWith: tablePrefix } },
    select: { id: true },
   })) fail("This table already has an open order. Refresh and resume it.");
   const person=await customer(tx,c.customerId,c.shopId),products=await tx.product.findMany({where:{shop_id:c.shopId,id:{in:c.lines.map(l=>l.productId)}}});const lines=pure(()=>currentHeldQuote(c.lines,products,ctx.businessId,c.shopId));pure(()=>heldTotal(lines));const m={version:1,lines};
   await tx.heldOrder.create({data:{id:c.heldId,business_id:ctx.businessId,shop_id:c.shopId,reference:c.reference,customer_id:person?.id??null,customer_name:person?.name??'',customer_phone:person?.phone??'',manifest:m as any,created_by:auth.actor.id,note:c.note}});metadata={...metadata,manifest:m,customer:{id:person?.id??null,name:person?.name??'',phone:person?.phone??''},revision:1};
  }else{
   const order=await selected(tx,ctx,c.shopId,c.heldId);if(order.revision!==c.revision)fail('Order changed. Refresh before continuing.');if(!['held','invoiced'].includes(order.status))fail(order.status==='completed'?'Order already completed; view its linked sale':'Order is cancelled');
   if(c.action==='preview'){const quote=await checkoutQuote(tx,ctx,order,c,new Date().toISOString());const {slices:unused,...publicQuote}=quote;void unused;return {heldId:order.id,quote:publicQuote};}
   const update:any={revision:{increment:1},updated_at:new Date()};
   if(c.action==='edit'){
    if(order.status!=='held')fail('Issued invoice is immutable; cancel it and create a new order');const person=await customer(tx,c.customerId,c.shopId),products=await tx.product.findMany({where:{shop_id:c.shopId,id:{in:c.lines.map(l=>l.productId)}}});const lines=pure(()=>currentHeldQuote(c.lines,products,ctx.businessId,c.shopId));pure(()=>heldTotal(lines));const m={version:1,lines};Object.assign(update,{manifest:m,customer_id:person?.id??null,customer_name:person?.name??'',customer_phone:person?.phone??'',note:c.note});metadata={...metadata,before:order.manifest,beforeCustomer:{id:order.customer_id,name:order.customer_name,phone:order.customer_phone},manifest:m,customer:{id:person?.id??null,name:person?.name??'',phone:person?.phone??''}};
   }else if(c.action==='invoice'){
    if(order.status!=='held')fail('Invoice already issued');const person=await customer(tx,order.customer_id,c.shopId);if(!person)fail('Choose a customer before issuing an invoice');const business=await tx.business.findUnique({where:{id:ctx.businessId}});const invoiceId='invoice:'+order.id,invoice={id:invoiceId,reference:order.reference,issuedAt:new Date().toISOString(),businessName:business!.name,shopName:shop.name,logo:shop.document_logo,note:shop.document_note,customerName:person.name,customerPhone:person.phone,lines:manifest(order.manifest).lines,total:heldTotal(manifest(order.manifest).lines),currency:'UGX'};Object.assign(update,{status:'invoiced',invoice_id:invoiceId,invoice,customer_name:person.name,customer_phone:person.phone});metadata={...metadata,invoice};
   }else if(c.action==='cancel'){Object.assign(update,{status:'cancelled',cancel_reason:c.note});}
   else if(c.action==='checkout'){
    const person=await customer(tx,c.customerId??order.customer_id,c.shopId);if(order.status==='invoiced'&&person?.id!==order.customer_id)fail('Use the invoice customer or cancel and create a new order');
    const shift=await tx.shift.findUnique({where:{id:c.shiftId}});if(!shift||shift.shop_id!==c.shopId||shift.status!=='open')fail('Open and sync this branch till before checkout');
    const when=new Date().toISOString(),quote=await checkoutQuote(tx,ctx,order,c,when);if(quote.reviewHash!==c.reviewHash)fail('Prices changed. Refresh and review current checkout prices.');
    const posting=pure(()=>heldSaleMutations({heldId:order.id,shopId:c.shopId,shiftId:shift.id,userId:auth.actor.id,customerId:person?.id??null,lines:quote.slices,tenders:c.tenders,when,note:'Held order '+order.reference}));
    const acknowledged=await applySyncBatch(tx,{businessId:ctx.businessId,shopId:c.shopId,deviceId:device!.deviceId,actor:auth.actor,authorizedHeldSaleId:posting.saleId},posting.rows);if(acknowledged.length!==posting.rows.length)fail("Checkout did not acknowledge its complete ledger");
    if(c.loyalty){
     await tx.auditEvent.create({data:{id:'loyalty:'+posting.saleId,business_id:ctx.businessId,account_id:ctx.accountId,
      action:loyaltyRedemptionAction,target_type:'sale',target_id:posting.saleId,metadata:JSON.stringify({...c.loyalty})}});
    }
    saleId=posting.saleId;Object.assign(update,{status:'completed',customer_id:person?.id??null,customer_name:person?.name??'',customer_phone:person?.phone??''});metadata={...metadata,saleId,finalLines:quote.lines,total:posting.total,warnings:quote.warnings};
   }
   await tx.heldOrder.update({where:{id:order.id},data:update});metadata.revision=order.revision+1;
  }
  await tx.auditEvent.create({data:{id:auditId,business_id:ctx.businessId,account_id:ctx.accountId,action:'held.'+c.action,target_type:'held_order',target_id:c.heldId,metadata:JSON.stringify(metadata)}});return {heldId:c.heldId,saleId,replayed:false};
 },SYNC_TRANSACTION_OPTIONS).catch(e=>{if(e instanceof SyncError)throw new PlatformError(e.message,e.status);if(e?.code==='P2002'||e?.code==='P2034')throw new PlatformError('Retry the same saved order command',503);throw e;});if('denied' in result)throw new PlatformError(result.error!,result.denied!);return result;
}
export async function readHeldOrders(db:PrismaClient,ctx:SessionContext,token:string,q:URLSearchParams){return db.$transaction(async tx=>{
 await owner(tx,ctx,token);const shopId=q.get('shop');if(!shopId)fail('Choose a branch',400);await branch(tx,ctx,shopId);const search=(q.get('q')??'').trim().slice(0,120),personSearch=(q.get('customerSearch')??'').trim().slice(0,120),state=q.get('state')??'open',id=q.get('held'),cursor=q.get('cursor');if(!['all','open','held','invoiced','completed','cancelled'].includes(state))fail('Invalid order state',400);
 if(cursor)await selected(tx,ctx,shopId,cursor);
 const [shops,products,customers,orders]=await Promise.all([tx.shop.findMany({where:{business_id:ctx.businessId,active:true},select:{id:true,name:true}}),tx.product.findMany({where:{shop_id:shopId,active:true,...(search?{OR:[{name:{contains:search,mode:'insensitive'}},{sku_code:{contains:search,mode:'insensitive'}}]}:{})},select:{id:true,name:true,unit:true,sku_code:true,selling_price:true},orderBy:{name:'asc'},take:201}),tx.customer.findMany({where:{shop_id:shopId,...(personSearch?{OR:[{name:{contains:personSearch,mode:'insensitive'}},{phone:{contains:personSearch}}]}:{})},select:{id:true,name:true,phone:true},orderBy:{name:'asc'},take:201}),tx.heldOrder.findMany({where:{shop_id:shopId,business_id:ctx.businessId,...(q.get("tables")==="1"?{reference:{startsWith:tableReferencePrefix}}:{}),...(state==='all'?{}:state==='open'?{status:{in:['held','invoiced']}}:{status:state})},orderBy:[{created_at:'desc'},{id:'desc'}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{}),include:{sale:{select:{id:true,status:true,total:true}}}})]);
 let order:any=null,history:any[]=[],quote:any=null,quoteError='',historyNext:string|null=null;if(id){order=await selected(tx,ctx,shopId,id);if(['held','invoiced'].includes(order.status)){try{const {slices:unused,...publicQuote}=await heldCheckoutQuote(tx,ctx,order);void unused;quote=publicQuote;}catch(e){if(!(e instanceof PlatformError))throw e;quoteError=e.code;}}
 const hc=q.get('historyCursor');if(hc){const prior=await tx.auditEvent.findUnique({where:{id:hc}});if(prior?.business_id!==ctx.businessId||prior.target_id!==id||!actions.includes(prior.action))fail('History not found',404);}const events=await tx.auditEvent.findMany({where:{business_id:ctx.businessId,target_id:id,action:{in:actions}},orderBy:[{created_at:'desc'},{id:'desc'}],take:51,...(hc?{cursor:{id:hc},skip:1}:{})});history=events.slice(0,50).map(e=>({id:e.id,action:e.action,createdAt:e.created_at,...JSON.parse(e.metadata)}));historyNext=events.length>50?events[49].id:null;}
 return {businessId:ctx.businessId,shops,products:products.slice(0,200),moreProducts:products.length>200,customers:customers.slice(0,200),moreCustomers:customers.length>200,orders:orders.slice(0,50),next:orders.length>50?orders[49].id:null,selected:order,quote,quoteError,history,historyNext};
 },{...SYNC_TRANSACTION_OPTIONS,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
