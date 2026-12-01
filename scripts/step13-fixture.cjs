/* Opt-in warehouse fixture. Its private TEMP manifest contains test-only credentials. */
const { PrismaClient } = require('@prisma/client');
const { randomUUID, randomBytes, randomInt, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function main() {
  if (process.env.KAN_WAREHOUSE_FIXTURE !== '1') throw new Error('Explicit warehouse fixture opt-in required');
  const action=process.argv[2],file=process.argv[3];
  if(!['create','status','cleanup'].includes(action)||!file)throw new Error('Use create/status/cleanup and a private TEMP manifest path');
  const resolved=path.resolve(file);
  if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!/^kan-step13-warehouse-[a-f0-9-]+\.json$/.test(path.basename(resolved)))throw new Error('Manifest must be a task-scoped TEMP file');
  process.loadEnvFile('.env.local');
  const url=new URL(process.env.DATABASE_URL);
  for(const [key,value] of Object.entries({connection_limit:'2',connect_timeout:'10',pool_timeout:'10',socket_timeout:'15'}))url.searchParams.set(key,value);
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try {
    if(action==='create') {
      if(fs.existsSync(resolved))throw new Error('Do not overwrite an existing warehouse fixture');
      const run=randomUUID(),business=randomUUID(),shop=randomUUID(),account=randomUUID(),owner=randomUUID(),manager=randomUUID(),attendant=randomUUID(),product=randomUUID(),customer=randomUUID();
      const pins=new Set();while(pins.size<3)pins.add(String(randomInt(100000,1000000)));const [ownerPin,managerPin,attendantPin]=[...pins];
      const sessions=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
      const sha=value=>createHash('sha256').update(value).digest('hex');
      const source=randomUUID(),sourceBase=randomUUID(),sourceVariant=randomUUID();
      const control={business:randomUUID(),shop:randomUUID(),product:randomUUID(),warehouse:randomUUID(),batch:randomUUID(),owner:randomUUID()};
      const fixture={source,sourceBase,sourceVariant,run,business,shop,account,owner,manager,attendant,product,customer,ownerPin,managerPin,attendantPin,sessions,control,base:'https://kan-sme.vercel.app',created_at:new Date().toISOString()};
      await db.$transaction(async tx=>{
        await tx.business.create({data:{id:control.business,name:`Step13 control ${run}`}});
        await tx.shop.create({data:{id:control.shop,business_id:control.business,name:'Catalogue control',shop_code:`CONTROL-${run}`}});
        await tx.product.create({data:{id:control.product,shop_id:control.shop,name:'Foreign control',unit:'pc',selling_price:2000,buying_price:1000}});
        const received=new Date(),expiry=new Date(Date.now()+86400000*30);
        await tx.user.create({data:{id:control.owner,business_id:control.business,shop_id:null,role:'owner',name:'Control owner',pin_hash:'unusable-control-pin'}});
        await tx.warehouse.create({data:{id:control.warehouse,shop_id:control.shop,name:'Private foreign warehouse'}});
        await tx.batch.create({data:{id:control.batch,shop_id:control.shop,product_id:control.product,warehouse_id:control.warehouse,ledger_tracked:true,receive_id:'control-receipt',batch_code:'Foreign control batch',unit_cost:1000,quantity:3,created_at:received,expiry_date:expiry}});
        await tx.stockMovement.create({data:{id:randomUUID(),shop_id:control.shop,product_id:control.product,batch_id:control.batch,type:'receive',qty_delta:3,unit_cost:1000,ref_id:'control-receipt',user_id:control.owner,created_at:received,reason:'Isolated foreign batch'}});
        await tx.business.create({data:{id:business,name:`Step13 catalogue ${run}`}});
        await tx.shop.create({data:{id:shop,business_id:business,name:'Catalogue sync test',shop_code:`TEST-${run}`,currency:'UGX'}});
        await tx.account.create({data:{id:account,business_id:business,email:`step13-${run}@example.invalid`,password_hash:'isolated-batches-fixture-no-password-login',role:'owner'}});
        await tx.session.createMany({data:sessions.map(token=>({id:randomUUID(),account_id:account,token_hash:sha(token),expires_at:new Date(Date.now()+7200000)}))});
        await tx.subscription.create({data:{id:randomUUID(),business_id:business,plan:'growth',status:'trialing'}});
        await tx.user.create({data:{id:owner,business_id:business,shop_id:null,name:'Catalogue owner',role:'owner',pin_hash:sha('duuka-v1:'+ownerPin)}});
        await tx.user.createMany({data:[{id:manager,business_id:business,shop_id:shop,name:'Catalogue manager',role:'manager',pin_hash:sha('duuka-v1:'+managerPin)},{id:attendant,business_id:business,shop_id:shop,name:'Catalogue attendant',role:'attendant',pin_hash:sha('duuka-v1:'+attendantPin)}]});
        await tx.product.create({data:{id:product,shop_id:shop,name:'Batch milk',unit:'pc',buying_price:4000,selling_price:5000,is_fast_mover:true}});
        await tx.shop.create({data:{id:source,business_id:business,name:'Import source',shop_code:`SOURCE-${run}`}});
        await tx.product.create({data:{id:sourceBase,shop_id:source,name:'Branch shirt',unit:'pc',selling_price:15000,buying_price:10000,sku_code:'BRANCH-BASE',stock_qty:0}});
        await tx.product.create({data:{id:sourceVariant,shop_id:source,name:'Branch shirt Blue',unit:'pc',selling_price:18000,buying_price:11000,sku_code:'BRANCH-BLUE',variant_of_id:sourceBase,variant_label:'Blue'}});
        await tx.stockMovement.createMany({data:[{id:randomUUID(),shop_id:source,product_id:sourceBase,type:'receive',qty_delta:7,user_id:owner,reason:'Isolated source stock'},{id:randomUUID(),shop_id:source,product_id:sourceVariant,type:'receive',qty_delta:3,user_id:owner,reason:'Isolated source stock'}]});
        await tx.customer.create({data:{id:customer,shop_id:shop,name:'Sync test customer'}});
      },{timeout:45000,maxWait:10000});
      fs.writeFileSync(resolved,JSON.stringify(fixture),{flag:'wx'});
      console.info(JSON.stringify({fixtureCreated:true,businessId:business,shopId:shop,manifestContainsPrivateTestCredentials:true}));
      return;
    }
    const f=JSON.parse(fs.readFileSync(resolved,'utf8'));
    const business=await db.business.findUnique({where:{id:f.business}});
    if(!business||business.name!==`Step13 catalogue ${f.run}`)throw new Error('Fixture business identity does not match; refusing action');
    const shop=await db.shop.findUnique({where:{id:f.shop}});
    if(!shop||shop.business_id!==f.business||shop.shop_code!==`TEST-${f.run}`)throw new Error('Fixture branch identity does not match; refusing action');
    if(action==='status') {
      const [sales,shifts,stock,customer,devices]=await Promise.all([
        db.sale.findMany({where:{shop_id:f.shop},select:{id:true,user_id:true,shift_id:true,status:true,total:true}}),
        db.shift.findMany({where:{shop_id:f.shop},select:{id:true,user_id:true,status:true,opening_float:true,expected_cash:true,counted_cash:true,variance:true}}),
        db.stockMovement.aggregate({where:{shop_id:f.shop,product_id:f.product},_sum:{qty_delta:true}}),
        db.customer.findUnique({where:{id:f.customer},select:{balance:true}}),
        db.device.findMany({where:{shop_id:f.shop},select:{id:true,shop_id:true}}),
      ]);
      const control=f.control?await db.stockMovement.aggregate({where:{shop_id:f.control.shop},_sum:{qty_delta:true}}):null;
      const catalogue=await db.product.findMany({where:{shop_id:f.shop},select:{id:true,name:true,unit:true,brand:true,barcode:true,sku_code:true,variant_of_id:true,variant_label:true,selling_price:true,buying_price:true,active:true,photo_url:true,photo_data:true}});
      const movements=await db.stockMovement.groupBy({by:['product_id'],where:{shop_id:f.shop},_sum:{qty_delta:true}});
      const products=catalogue.map(({photo_url,photo_data,...row})=>({...row,stock:movements.find(m=>m.product_id===row.id)?._sum.qty_delta??0,hasPhoto:!!photo_url,photoLength:photo_url.length,privatePhotoBytes:photo_data.length}));
      const batches=await db.batch.findMany({where:{shop_id:f.shop},select:{id:true,product_id:true,batch_code:true,quantity:true,unit_cost:true,expiry_date:true,manufactured_date:true,ledger_tracked:true,warehouse_id:true}});const saleLines=await db.saleLine.findMany({where:{sale:{shop_id:f.shop}},select:{id:true,sale_id:true,product_id:true,batch_id:true,qty:true,buying_price_snapshot:true,unit_price:true,line_total:true}});
      const sourceStock=await db.stockMovement.groupBy({by:['product_id'],where:{shop_id:f.source},_sum:{qty_delta:true}});
      console.info(JSON.stringify({businessId:f.business,shopId:f.shop,products,batches,saleLines,warehouses:await db.warehouse.findMany({where:{shop_id:f.shop},select:{id:true,name:true,active:true}}),sourceStock,sales,shifts,stock:stock._sum.qty_delta??0,balance:customer?.balance,devices,controlStock:control?control._sum.qty_delta:null}));
      return;
    }
    await db.$transaction(async tx=>{
      if(f.control){
        const control=await tx.business.findUnique({where:{id:f.control.business}});
        const controlShop=await tx.shop.findUnique({where:{id:f.control.shop}});
        if(control?.name!==`Step13 control ${f.run}`||controlShop?.business_id!==f.control.business||controlShop.shop_code!==`CONTROL-${f.run}`)throw new Error('Control identity does not match');
        await tx.stockMovement.deleteMany({where:{shop_id:f.control.shop}});await tx.customer.deleteMany({where:{shop_id:f.control.shop}});await tx.batch.deleteMany({where:{shop_id:f.control.shop}});await tx.product.deleteMany({where:{shop_id:f.control.shop}});await tx.warehouse.deleteMany({where:{shop_id:f.control.shop}});await tx.user.deleteMany({where:{business_id:f.control.business}});await tx.shop.delete({where:{id:f.control.shop}});await tx.business.delete({where:{id:f.control.business}});
      }
      const source=await tx.shop.findUnique({where:{id:f.source}});if(source?.business_id!==f.business||source.shop_code!==`SOURCE-${f.run}`)throw new Error('Source identity does not match');
      await tx.stockMovement.deleteMany({where:{shop_id:f.source}});await tx.batch.deleteMany({where:{shop_id:f.source}});await tx.product.deleteMany({where:{shop_id:f.source}});await tx.warehouse.deleteMany({where:{shop_id:f.source}});await tx.shop.delete({where:{id:f.source}});
      const saleIds=(await tx.sale.findMany({where:{shop_id:f.shop},select:{id:true}})).map(row=>row.id);
      await tx.saleLine.deleteMany({where:{sale_id:{in:saleIds}}});await tx.tender.deleteMany({where:{sale_id:{in:saleIds}}});
      for(const name of ['stockMovement','deniLedger','cashMovement','expense','sale','shift','batch','product','warehouse','customer','device'])await tx[name].deleteMany({where:{shop_id:f.shop}});
      await tx.auditEvent.deleteMany({where:{business_id:f.business}});await tx.notification.deleteMany({where:{business_id:f.business}});
      await tx.user.deleteMany({where:{business_id:f.business}});await tx.account.deleteMany({where:{business_id:f.business}});await tx.subscription.deleteMany({where:{business_id:f.business}});
      await tx.shop.delete({where:{id:f.shop}});await tx.business.delete({where:{id:f.business}});
    },{timeout:60000,maxWait:10000});
    if(await db.business.count({where:{id:{in:[f.business,...(f.control?[f.control.business]:[])]}}}))throw new Error('Fixture cleanup incomplete');
    fs.unlinkSync(resolved);console.info(JSON.stringify({fixtureRemoved:true,absenceVerified:true}));
  } finally {await db.$disconnect();}
}
main().catch(error=>{console.error('Batch fixture action failed:',error.code??error.name);process.exitCode=1;});
