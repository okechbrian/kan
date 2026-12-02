/* Opt-in purchasing fixture. Its private TEMP manifest contains test-only credentials. */
const { PrismaClient } = require('@prisma/client');
const { randomUUID, randomBytes, randomInt, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function main() {
  if (process.env.KAN_HELD_FIXTURE !== '1') throw new Error('Explicit purchasing fixture opt-in required');
  const action=process.argv[2],file=process.argv[3];
  if(!['create','status','cleanup'].includes(action)||!file)throw new Error('Use create/status/cleanup and a private TEMP manifest path');
  const resolved=path.resolve(file);
  if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!/^kan-step18-held-[a-f0-9-]+\.json$/.test(path.basename(resolved)))throw new Error('Manifest must be a task-scoped TEMP file');
  process.loadEnvFile('.env.local');
  const url=new URL(process.env.DATABASE_URL);
  for(const [key,value] of Object.entries({connection_limit:'2',connect_timeout:'10',pool_timeout:'10',socket_timeout:'15'}))url.searchParams.set(key,value);
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try {
    if(action==='create') {
      if(fs.existsSync(resolved))throw new Error('Do not overwrite an existing purchasing fixture');
      const run=randomUUID(),business=randomUUID(),shop=randomUUID(),account=randomUUID(),owner=randomUUID(),manager=randomUUID(),attendant=randomUUID(),product=randomUUID(),customer=randomUUID();
      const pins=new Set();while(pins.size<3)pins.add(String(randomInt(100000,1000000)));const [ownerPin,managerPin,attendantPin]=[...pins];
      const sessions=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
      const sha=value=>createHash('sha256').update(value).digest('hex');
      const source=randomUUID(),sourceBase=randomUUID(),sourceVariant=randomUUID();
      const control={business:randomUUID(),shop:randomUUID(),product:randomUUID(),warehouse:randomUUID(),batch:randomUUID(),owner:randomUUID()};
      const supplier=randomUUID();const fromWarehouse=randomUUID(),toWarehouse=randomUUID(),secondWarehouse=randomUUID(),lotIds=[randomUUID(),randomUUID()];
      const fixture={supplier,fromWarehouse,toWarehouse,secondWarehouse,lotIds,source,sourceBase,sourceVariant,run,business,shop,account,owner,manager,attendant,product,customer,ownerPin,managerPin,attendantPin,sessions,control,base:'https://kan-sme.vercel.app',created_at:new Date().toISOString()};
      await db.$transaction(async tx=>{
        await tx.business.create({data:{id:control.business,name:`Step18 control ${run}`}});
        await tx.shop.create({data:{id:control.shop,business_id:control.business,name:'Catalogue control',shop_code:`CONTROL-${run}`}});
        await tx.product.create({data:{id:control.product,shop_id:control.shop,name:'Foreign control',unit:'pc',selling_price:2000,buying_price:1000}});
        const received=new Date(),expiry=new Date(Date.now()+86400000*30);
        await tx.user.create({data:{id:control.owner,business_id:control.business,shop_id:null,role:'owner',name:'Control owner',pin_hash:'unusable-control-pin'}});
        await tx.warehouse.create({data:{id:control.warehouse,shop_id:control.shop,name:'Private foreign warehouse'}});
        await tx.batch.create({data:{id:control.batch,shop_id:control.shop,product_id:control.product,warehouse_id:control.warehouse,ledger_tracked:true,receive_id:'control-receipt',batch_code:'Foreign control batch',unit_cost:1000,quantity:3,created_at:received,expiry_date:expiry}});
        await tx.stockMovement.create({data:{id:randomUUID(),shop_id:control.shop,product_id:control.product,batch_id:control.batch,type:'receive',qty_delta:3,unit_cost:1000,ref_id:'control-receipt',user_id:control.owner,created_at:received,reason:'Isolated foreign batch'}});
        await tx.business.create({data:{id:business,name:`Step18 catalogue ${run}`}});
        await tx.shop.create({data:{id:shop,business_id:business,name:'Catalogue sync test',shop_code:`TEST-${run}`,currency:'UGX'}});
        await tx.account.create({data:{id:account,business_id:business,email:`step18-${run}@example.invalid`,password_hash:'isolated-batches-fixture-no-password-login',role:'owner'}});
        await tx.session.createMany({data:sessions.map(token=>({id:randomUUID(),account_id:account,token_hash:sha(token),expires_at:new Date(Date.now()+7200000)}))});
        await tx.subscription.create({data:{id:randomUUID(),business_id:business,plan:'growth',status:'trialing'}});
        await tx.user.create({data:{id:owner,business_id:business,shop_id:null,name:'Catalogue owner',role:'owner',pin_hash:sha('duuka-v1:'+ownerPin)}});
        await tx.user.createMany({data:[{id:manager,business_id:business,shop_id:shop,name:'Catalogue manager',role:'manager',pin_hash:sha('duuka-v1:'+managerPin)},{id:attendant,business_id:business,shop_id:shop,name:'Catalogue attendant',role:'attendant',pin_hash:sha('duuka-v1:'+attendantPin)}]});
        await tx.product.create({data:{id:product,shop_id:shop,name:'Batch milk',sku_code:'MILK',unit:'pc',buying_price:2000,selling_price:5000,is_fast_mover:true}});
        await tx.shop.create({data:{id:source,business_id:business,name:'Import source',shop_code:`SOURCE-${run}`}});
        await tx.product.create({data:{id:sourceBase,shop_id:source,name:'Batch milk',unit:'pc',selling_price:7000,buying_price:3000,sku_code:'MILK',stock_qty:0}});
        await tx.product.create({data:{id:sourceVariant,shop_id:source,name:'Branch shirt Blue',unit:'pc',selling_price:18000,buying_price:11000,sku_code:'BRANCH-BLUE',variant_of_id:sourceBase,variant_label:'Blue'}});
        await tx.warehouse.createMany({data:[{id:fromWarehouse,shop_id:shop,name:'Source store'},{id:secondWarehouse,shop_id:shop,name:'Second store'},{id:toWarehouse,shop_id:source,name:'Destination store'}]});
        const at=new Date();for(let i=0;i<2;i++){const qty=i?3:2,cost=i?2000:1000;await tx.batch.create({data:{id:lotIds[i],shop_id:shop,product_id:product,warehouse_id:fromWarehouse,ledger_tracked:true,receive_id:'fixture-'+lotIds[i],batch_code:i?'LATER':'EARLY',quantity:qty,unit_cost:cost,created_at:at,expiry_date:new Date(Date.now()+86400000*(i?10:7))}});await tx.stockMovement.create({data:{id:randomUUID(),shop_id:shop,product_id:product,batch_id:lotIds[i],type:'receive',qty_delta:qty,unit_cost:cost,ref_id:'fixture-'+lotIds[i],user_id:owner,created_at:at}});}await tx.product.update({where:{id:product},data:{expiry_tracked:true,stock_qty:5}});
        await tx.customer.create({data:{id:customer,shop_id:shop,name:'Sync test customer'}});
        await tx.supplier.create({data:{id:randomUUID(),shop_id:shop,name:'Legacy supplier for review',balance:12345}});
        await tx.supplier.create({data:{id:supplier,shop_id:shop,name:'Purchase wholesaler',ledger_managed:true,normalized_name:'purchase wholesaler'}});
        await tx.supplier.create({data:{id:randomUUID(),shop_id:source,name:'Other branch supplier',ledger_managed:true,normalized_name:'other branch supplier'}});
      },{timeout:45000,maxWait:10000});
      fs.writeFileSync(resolved,JSON.stringify(fixture),{flag:'wx'});
      console.info(JSON.stringify({fixtureCreated:true,businessId:business,shopId:shop,manifestContainsPrivateTestCredentials:true}));
      return;
    }
    const f=JSON.parse(fs.readFileSync(resolved,'utf8'));
    const business=await db.business.findUnique({where:{id:f.business}});
    if(!business||business.name!==`Step18 catalogue ${f.run}`)throw new Error('Fixture business identity does not match; refusing action');
    const shop=await db.shop.findUnique({where:{id:f.shop}});
    if(!shop||shop.business_id!==f.business||shop.shop_code!==`TEST-${f.run}`)throw new Error('Fixture branch identity does not match; refusing action');
    if(action==='status') {
      const entries=await db.supplierLedgerEntry.findMany({where:{business_id:f.business},orderBy:[{created_at:'asc'},{id:'asc'}]});
      const suppliers=await db.supplier.findMany({where:{shop_id:{in:[f.shop,f.source]}}});
      const cash=await db.cashMovement.count({where:{shop_id:{in:[f.shop,f.source]}}}),expenses=await db.expense.count({where:{shop_id:{in:[f.shop,f.source]}}}),purchases=await db.purchase.count({where:{shop_id:{in:[f.shop,f.source]}}});
      console.info(JSON.stringify({businessId:f.business,held:await db.heldOrder.findMany({where:{business_id:f.business},select:{id:true,status:true,revision:true,invoice_id:true}}),shifts:await db.shift.findMany({where:{shop_id:f.shop},select:{expected_cash:true,counted_cash:true,variance:true,status:true}}),customers:await db.customer.findMany({where:{shop_id:f.shop},select:{balance:true}}),pricingAudits:await db.auditEvent.count({where:{business_id:f.business,action:"pricing.promotion"}}),sales:await db.sale.findMany({where:{shop_id:f.shop},select:{id:true,total:true,status:true}}),pricingLines:await db.saleLine.findMany({where:{sale:{shop_id:f.shop}},select:{id:true,unit_price:true,pricing:true}}),suppliers: suppliers.map(s=>({id:s.id,shop_id:s.shop_id,name:s.name,managed:s.ledger_managed,projection:s.balance,derived:entries.filter(e=>e.supplier_id===s.id).reduce((n,e)=>n+e.amount,0)})),orders:await db.purchase.findMany({where:{shop_id:f.shop}}),events:await db.purchaseEvent.findMany({where:{business_id:f.business}}),lots:await db.batch.findMany({where:{shop_id:f.shop,id:{startsWith:'buy:'}}}),entries:entries.map(e=>({id:e.id,kind:e.kind,amount:e.amount,reversal_of:e.reversal_of,reference:e.reference})),cash,expenses,purchases,stock:(await db.stockMovement.aggregate({where:{shop_id:f.shop},_sum:{qty_delta:true}}))._sum.qty_delta,controlStock:(await db.stockMovement.aggregate({where:{shop_id:f.control.shop},_sum:{qty_delta:true}}))._sum.qty_delta}));return;
    }
    await db.$transaction(async tx=>{
      await tx.purchaseEvent.deleteMany({where:{business_id:f.business,kind:'return'}});await tx.purchaseEvent.deleteMany({where:{business_id:f.business}});
      await tx.supplierLedgerEntry.deleteMany({where:{business_id:f.business,kind:'reversal'}});
      await tx.supplierLedgerEntry.deleteMany({where:{business_id:f.business}});
      const purchaseIds=(await tx.purchase.findMany({where:{shop_id:{in:[f.shop,f.source]}},select:{id:true}})).map(p=>p.id);
      await tx.purchaseItem.deleteMany({where:{purchase_id:{in:purchaseIds}}});await tx.purchase.deleteMany({where:{id:{in:purchaseIds}}});
      await tx.supplier.deleteMany({where:{shop_id:{in:[f.shop,f.source]}}});
      await tx.stockTransfer.deleteMany({where:{business_id:f.business}});
      if(f.control){
        const control=await tx.business.findUnique({where:{id:f.control.business}});
        const controlShop=await tx.shop.findUnique({where:{id:f.control.shop}});
        if(control?.name!==`Step18 control ${f.run}`||controlShop?.business_id!==f.control.business||controlShop.shop_code!==`CONTROL-${f.run}`)throw new Error('Control identity does not match');
        await tx.stockMovement.deleteMany({where:{shop_id:f.control.shop}});await tx.customer.deleteMany({where:{shop_id:f.control.shop}});await tx.batch.deleteMany({where:{shop_id:f.control.shop}});await tx.product.deleteMany({where:{shop_id:f.control.shop}});await tx.warehouse.deleteMany({where:{shop_id:f.control.shop}});await tx.user.deleteMany({where:{business_id:f.control.business}});await tx.shop.delete({where:{id:f.control.shop}});await tx.business.delete({where:{id:f.control.business}});
      }
      const source=await tx.shop.findUnique({where:{id:f.source}});if(source?.business_id!==f.business||source.shop_code!==`SOURCE-${f.run}`)throw new Error('Source identity does not match');
      const sourceSales=(await tx.sale.findMany({where:{shop_id:f.source},select:{id:true}})).map(row=>row.id);await tx.saleLine.deleteMany({where:{sale_id:{in:sourceSales}}});await tx.tender.deleteMany({where:{sale_id:{in:sourceSales}}});
      for(const table of ['stockMovement','deniLedger','cashMovement','expense','sale','heldOrder','shift','device'])await tx[table].deleteMany({where:{shop_id:f.source}});await tx.batch.deleteMany({where:{shop_id:f.source}});await tx.product.deleteMany({where:{shop_id:f.source}});await tx.warehouse.deleteMany({where:{shop_id:f.source}});await tx.shop.delete({where:{id:f.source}});
      const saleIds=(await tx.sale.findMany({where:{shop_id:f.shop},select:{id:true}})).map(row=>row.id);
      await tx.saleLine.deleteMany({where:{sale_id:{in:saleIds}}});await tx.tender.deleteMany({where:{sale_id:{in:saleIds}}});
      for(const name of ['stockMovement','deniLedger','cashMovement','expense','sale','heldOrder','shift','batch','product','warehouse','customer','device'])await tx[name].deleteMany({where:{shop_id:f.shop}});
      await tx.auditEvent.deleteMany({where:{business_id:f.business}});await tx.notification.deleteMany({where:{business_id:f.business}});
      await tx.user.deleteMany({where:{business_id:f.business}});await tx.account.deleteMany({where:{business_id:f.business}});await tx.subscription.deleteMany({where:{business_id:f.business}});
      await tx.shop.delete({where:{id:f.shop}});await tx.business.delete({where:{id:f.business}});
    },{timeout:120000,maxWait:10000});
    if(await db.business.count({where:{id:{in:[f.business,...(f.control?[f.control.business]:[])]}}}))throw new Error('Fixture cleanup incomplete');
    fs.unlinkSync(resolved);console.info(JSON.stringify({fixtureRemoved:true,absenceVerified:true}));
  } finally {await db.$disconnect();}
}
main().catch(error=>{console.error('Supplier fixture action failed:',error.code??error.name);process.exitCode=1;});
