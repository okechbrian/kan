/* Opt-in physical-device fixture. Its private TEMP manifest contains test-only credentials. */
const { PrismaClient } = require('@prisma/client');
const { randomUUID, randomBytes, randomInt, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function main() {
  if (process.env.KAN_PHYSICAL_FIXTURE !== '1') throw new Error('Explicit physical fixture opt-in required');
  const action=process.argv[2],file=process.argv[3];
  if(!['create','control','status','cleanup'].includes(action)||!file)throw new Error('Use create/control/status/cleanup and a private TEMP manifest path');
  const resolved=path.resolve(file);
  if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!/^kan-step08-physical-[a-f0-9-]+\.json$/.test(path.basename(resolved)))throw new Error('Manifest must be a task-scoped TEMP file');
  process.loadEnvFile('.env.local');
  const url=new URL(process.env.DATABASE_URL);
  for(const [key,value] of Object.entries({connection_limit:'2',connect_timeout:'10',pool_timeout:'10',socket_timeout:'15'}))url.searchParams.set(key,value);
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try {
    if(action==='create') {
      if(fs.existsSync(resolved))throw new Error('Do not overwrite an existing physical fixture');
      const run=randomUUID(),business=randomUUID(),shop=randomUUID(),account=randomUUID(),owner=randomUUID(),staffA=randomUUID(),staffB=randomUUID(),product=randomUUID(),customer=randomUUID();
      const pins=new Set();while(pins.size<5)pins.add(String(randomInt(100000,1000000)));
      const [ownerPin,pinA,pinB,resetPinB,enablePinB]=[...pins];
      const sessions=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
      const sha=value=>createHash('sha256').update(value).digest('hex');
      const fixture={run,business,shop,account,owner,staffA,staffB,product,customer,ownerPin,pinA,pinB,resetPinB,enablePinB,sessions,base:'https://kan-sme.vercel.app',created_at:new Date().toISOString()};
      await db.$transaction(async tx=>{
        await tx.business.create({data:{id:business,name:`Step08 physical ${run}`}});
        await tx.shop.create({data:{id:shop,business_id:business,name:'Physical sync test',shop_code:`TEST-${run}`,currency:'UGX'}});
        await tx.account.create({data:{id:account,business_id:business,email:`step08-${run}@example.invalid`,password_hash:'isolated-physical-fixture-no-password-login',role:'owner'}});
        await tx.session.createMany({data:sessions.map(token=>({id:randomUUID(),account_id:account,token_hash:sha(token),expires_at:new Date(Date.now()+7200000)}))});
        await tx.subscription.create({data:{id:randomUUID(),business_id:business,plan:'basic',status:'trialing'}});
        await tx.user.createMany({data:[{id:owner,business_id:business,shop_id:null,name:'Physical owner',role:'owner',pin_hash:sha('duuka-v1:'+ownerPin)},{id:staffA,business_id:business,shop_id:shop,name:'Physical A',role:'attendant',pin_hash:sha('duuka-v1:'+pinA)},{id:staffB,business_id:business,shop_id:shop,name:'Physical B',role:'attendant',pin_hash:sha('duuka-v1:'+pinB)}]});
        await tx.product.create({data:{id:product,shop_id:shop,name:'Sync test sugar',unit:'pc',buying_price:4000,selling_price:5000,is_fast_mover:true}});
        await tx.stockMovement.create({data:{id:randomUUID(),shop_id:shop,product_id:product,type:'receive',qty_delta:2,user_id:owner,reason:'Isolated physical acceptance opening'}});
        await tx.customer.create({data:{id:customer,shop_id:shop,name:'Sync test customer'}});
      },{timeout:45000,maxWait:10000});
      fs.writeFileSync(resolved,JSON.stringify(fixture),{flag:'wx'});
      console.info(JSON.stringify({fixtureCreated:true,businessId:business,shopId:shop,manifestContainsPrivateTestCredentials:true}));
      return;
    }
    const f=JSON.parse(fs.readFileSync(resolved,'utf8'));
    const business=await db.business.findUnique({where:{id:f.business}});
    if(!business||business.name!==`Step08 physical ${f.run}`)throw new Error('Fixture business identity does not match; refusing action');
    const shop=await db.shop.findUnique({where:{id:f.shop}});
    if(!shop||shop.business_id!==f.business||shop.shop_code!==`TEST-${f.run}`)throw new Error('Fixture branch identity does not match; refusing action');
    if(action==='control') {
      if(f.control)throw new Error('Control already exists');
      const control={business:randomUUID(),shop:randomUUID(),owner:randomUUID(),product:randomUUID()};
      await db.$transaction(async tx=>{
        await tx.business.create({data:{id:control.business,name:`Step08 control ${f.run}`}});
        await tx.shop.create({data:{id:control.shop,business_id:control.business,name:'Isolated control branch',shop_code:`CONTROL-${f.run}`}});
        await tx.user.create({data:{id:control.owner,business_id:control.business,role:'owner',name:'Control owner',pin_hash:randomBytes(32).toString('hex')}});
        await tx.product.create({data:{id:control.product,shop_id:control.shop,name:'Control stock',unit:'pc',buying_price:1000,selling_price:2000}});
        await tx.stockMovement.create({data:{id:randomUUID(),shop_id:control.shop,product_id:control.product,user_id:control.owner,type:'receive',qty_delta:10}});
      },{timeout:30000,maxWait:10000});
      f.control=control;fs.writeFileSync(resolved,JSON.stringify(f));console.info(JSON.stringify({isolatedControlCreated:true}));return;
    }
    if(action==='status') {
      const [sales,shifts,stock,customer,devices]=await Promise.all([
        db.sale.findMany({where:{shop_id:f.shop},select:{id:true,user_id:true,shift_id:true,status:true,total:true}}),
        db.shift.findMany({where:{shop_id:f.shop},select:{id:true,user_id:true,status:true,opening_float:true,expected_cash:true,counted_cash:true,variance:true}}),
        db.stockMovement.aggregate({where:{shop_id:f.shop,product_id:f.product},_sum:{qty_delta:true}}),
        db.customer.findUnique({where:{id:f.customer},select:{balance:true}}),
        db.device.findMany({where:{shop_id:f.shop},select:{id:true,shop_id:true}}),
      ]);
      const control=f.control?await db.stockMovement.aggregate({where:{shop_id:f.control.shop},_sum:{qty_delta:true}}):null;
      console.info(JSON.stringify({businessId:f.business,shopId:f.shop,sales,shifts,stock:stock._sum.qty_delta??0,balance:customer?.balance,devices,controlStock:control?control._sum.qty_delta:null}));
      return;
    }
    await db.$transaction(async tx=>{
      if(f.control){
        const control=await tx.business.findUnique({where:{id:f.control.business}});
        const controlShop=await tx.shop.findUnique({where:{id:f.control.shop}});
        if(control?.name!==`Step08 control ${f.run}`||controlShop?.business_id!==f.control.business||controlShop.shop_code!==`CONTROL-${f.run}`)throw new Error('Control identity does not match');
        await tx.stockMovement.deleteMany({where:{shop_id:f.control.shop}});await tx.customer.deleteMany({where:{shop_id:f.control.shop}});await tx.product.deleteMany({where:{shop_id:f.control.shop}});await tx.user.deleteMany({where:{business_id:f.control.business}});await tx.shop.delete({where:{id:f.control.shop}});await tx.business.delete({where:{id:f.control.business}});
      }
      const saleIds=(await tx.sale.findMany({where:{shop_id:f.shop},select:{id:true}})).map(row=>row.id);
      await tx.saleLine.deleteMany({where:{sale_id:{in:saleIds}}});await tx.tender.deleteMany({where:{sale_id:{in:saleIds}}});
      for(const name of ['stockMovement','deniLedger','cashMovement','expense','sale','shift','product','customer','device'])await tx[name].deleteMany({where:{shop_id:f.shop}});
      await tx.auditEvent.deleteMany({where:{business_id:f.business}});await tx.notification.deleteMany({where:{business_id:f.business}});
      await tx.user.deleteMany({where:{business_id:f.business}});await tx.account.deleteMany({where:{business_id:f.business}});await tx.subscription.deleteMany({where:{business_id:f.business}});
      await tx.shop.delete({where:{id:f.shop}});await tx.business.delete({where:{id:f.business}});
    },{timeout:60000,maxWait:10000});
    if(await db.business.count({where:{id:{in:[f.business,...(f.control?[f.control.business]:[])]}}}))throw new Error('Fixture cleanup incomplete');
    fs.unlinkSync(resolved);console.info(JSON.stringify({fixtureRemoved:true,absenceVerified:true}));
  } finally {await db.$disconnect();}
}
main().catch(error=>{console.error('Physical fixture action failed:',error.code??error.name);process.exitCode=1;});
