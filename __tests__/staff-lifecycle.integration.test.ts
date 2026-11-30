import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { hashPin } from "../src/lib/pin";
import * as database from "../src/lib/server-db";
import { POST as staffRoute } from "../src/app/api/till/staff/route";
import { POST as syncRoute } from "../src/app/api/sync/route";

describe.skipIf(process.env.KAN_STAFF_INTEGRATION!=="1")("isolated staff lifecycle in Postgres",()=>{
  let db:PrismaClient,committed=false;
  const businessA=randomUUID(),businessB=randomUUID(),shopA=randomUUID(),shopB=randomUUID(),ownerA=randomUUID(),ownerB=randomUUID();
  const tokenA=randomUUID(),tokenB=randomUUID(),staffId=randomUUID(),foreignId=randomUUID(),shiftId=randomUUID(),productId=randomUUID();
  const legacyId=randomUUID(),ownerAccount=randomUUID(),legacySession=randomUUID();
  const businesses=[businessA,businessB],shops=[shopA,shopB];
  const manifest=join(tmpdir(),`kan-staff-cleanup-${randomUUID()}.json`);
  const remote=process.env.KAN_STAFF_BASE_URL;
  const owner={id:ownerA,pin:"5678"};
  async function call(path:string,body:unknown,token=tokenA){
    const payload=JSON.stringify(body);
    for(let attempt=0;;attempt++){
      const request=new Request(new URL(path,remote??"http://localhost"),{method:"POST",headers:{authorization:`Bearer ${token}`,"Content-Type":"application/json",...(remote?{origin:new URL(remote).origin}:{})},body:payload});
      const started=Date.now();
      const response=await(remote?fetch(request):path.endsWith("staff")?staffRoute(request):syncRoute(request));
      if(process.env.KAN_STAFF_PROFILE==="1") console.info(JSON.stringify({path,action:(body as any).action,status:response.status,elapsedMs:Date.now()-started,attempt}));
      if(response.status!==503||attempt===1)return response;
      const data=await response.json();
      // Model one explicit retry, preserving exactly the same IDs/body. Never
      // retry policy denials or hide repeated failures; no credentials are logged.
      console.info(JSON.stringify({path,status:503,code:data.code,elapsedMs:Date.now()-started,retry:"same request once"}));
    }
  }
  const staff=(body:Record<string,unknown>,actor=owner,token=tokenA)=>call("/api/till/staff",{...body,actor},token);
  const mutation=(table:string,row_id:string,payload:unknown)=>({id:randomUUID(),table,row_id,op:"insert",payload});
  const sync=(mutations:unknown[],actor:typeof owner)=>call("/api/sync",{mutations,actor});
  beforeAll(async()=>{
    process.loadEnvFile(".env.local");
    const connection=new URL(process.env.DATABASE_URL!);connection.searchParams.set("connect_timeout","20");connection.searchParams.set("pool_timeout","20");connection.searchParams.set("connection_limit","2");
    connection.searchParams.set("socket_timeout","15");
    db=new PrismaClient({datasources:{db:{url:connection.toString()}}});await db.$connect();vi.spyOn(database,"getServerDb").mockReturnValue(db);
    const pinHash=await hashPin("5678");
    await db.$transaction(async tx=>{
      await tx.business.createMany({data:businesses.map(id=>({id,name:"Staff lifecycle fixture"}))});
      await tx.shop.createMany({data:[{id:shopA,business_id:businessA,name:"Staff fixture A",shop_code:randomUUID()},{id:shopB,business_id:businessB,name:"Staff fixture B",shop_code:randomUUID()}]});
      await tx.user.createMany({data:[{id:ownerA,business_id:businessA,shop_id:null,name:"Owner A",role:"owner",pin_hash:pinHash},{id:ownerB,business_id:businessB,shop_id:null,name:"Owner B",role:"owner",pin_hash:pinHash}]});
      await tx.device.createMany({data:[{id:randomUUID(),shop_id:shopA,token:tokenA,name:"Staff fixture A"},{id:randomUUID(),shop_id:shopB,token:tokenB,name:"Staff fixture B"}]});
    },{timeout:45000,maxWait:10000});
    committed=true;writeFileSync(manifest,JSON.stringify({businesses,shops}));
  },90000);
  afterAll(async()=>{
    if(!db)return;
    try{if(committed){await db.$transaction(async tx=>{
      const sales=await tx.sale.findMany({where:{shop_id:{in:shops}},select:{id:true}}),ids=sales.map(s=>s.id);
      await tx.saleLine.deleteMany({where:{sale_id:{in:ids}}});await tx.tender.deleteMany({where:{sale_id:{in:ids}}});
      await tx.stockMovement.deleteMany({where:{shop_id:{in:shops}}});await tx.deniLedger.deleteMany({where:{shop_id:{in:shops}}});await tx.cashMovement.deleteMany({where:{shop_id:{in:shops}}});
      await tx.sale.deleteMany({where:{shop_id:{in:shops}}});await tx.shift.deleteMany({where:{shop_id:{in:shops}}});await tx.product.deleteMany({where:{shop_id:{in:shops}}});
      await tx.device.deleteMany({where:{shop_id:{in:shops}}});await tx.auditEvent.deleteMany({where:{business_id:{in:businesses}}});await tx.user.deleteMany({where:{business_id:{in:businesses}}});
      await tx.account.deleteMany({where:{business_id:{in:businesses}}});
      await tx.shop.deleteMany({where:{id:{in:shops}}});await tx.business.deleteMany({where:{id:{in:businesses}}});
    },{timeout:120000,maxWait:10000});expect(await db.business.count({where:{id:{in:businesses}}})).toBe(0);unlinkSync(manifest);}}
    finally{await db.$disconnect();vi.restoreAllMocks();}
  },180000);
  it("enforces tenant/role/quota/version/PIN lifecycle and preserves correct staff sales",async()=>{
    const create={action:"create",id:staffId,name:"Amina",role:"attendant",pin:"2468"};
    const duplicates=await Promise.all([staff(create),staff(create)]);
    expect(duplicates.map(r=>r.status)).toEqual([200,200]);
    expect(await db.user.count({where:{id:staffId}})).toBe(1);
    expect(await db.auditEvent.count({where:{target_id:staffId,action:"staff.created"}})).toBe(1);
    let current=(await (await staff({action:"list"})).json()).users.find((u:any)=>u.id===staffId);
    expect(current.business_id).toBe(businessA);expect(current.shop_id).toBe(shopA);
    await db.account.createMany({data:[{id:legacyId,business_id:businessA,email:`staff-${legacyId}@example.invalid`,role:"manager",password_hash:"isolated-fixture-not-a-password"},{id:ownerAccount,business_id:businessA,email:`owner-${ownerAccount}@example.invalid`,role:"owner",password_hash:"isolated-fixture-not-a-password"}]});
    await db.session.create({data:{id:legacySession,account_id:legacyId,token_hash:randomUUID(),expires_at:new Date(Date.now()+60000)}});
    expect((await staff({action:"create",id:randomUUID(),name:"Blocked by legacy quota",role:"attendant",pin:"9753"})).status).toBe(409);
    expect((await staff({action:"disable_legacy",id:ownerAccount})).status).toBe(403);
    const retired=await staff({action:"disable_legacy",id:legacyId});expect(retired.status).toBe(200);
    const retiredBody=await retired.json();expect(retiredBody.legacy_accounts[0].active).toBe(false);expect(retiredBody.legacy_accounts[0]).not.toHaveProperty("password_hash");
    expect((await db.session.findUnique({where:{id:legacySession}}))?.revoked_at).not.toBeNull();
    const candidates=[{action:"create",id:randomUUID(),name:"Manager 1",role:"manager",pin:"1357"},{action:"create",id:randomUUID(),name:"Manager 2",role:"manager",pin:"3579"}];
    const quota=await Promise.all(candidates.map(c=>staff(c)));
    expect(quota.map(r=>r.status).sort()).toEqual([200,409]);
    const manager=candidates[quota.findIndex(r=>r.status===200)],managerProof={id:manager.id,pin:manager.pin};
    expect(await db.user.count({where:{business_id:businessA,active:true,role:{in:["manager","attendant"]}}})).toBe(2);
    const foreign=await staff({action:"create",id:foreignId,name:"Other",role:"attendant",pin:"2468"},{id:ownerB,pin:"5678"},tokenB);expect(foreign.status).toBe(200);
    expect((await staff({action:"update",id:foreignId,active:false,expectedVersion:current.server_updated_at})).status).toBe(403);
    expect((await staff({action:"update",id:ownerA,active:false,expectedVersion:current.server_updated_at})).status).toBe(403);
    expect((await staff({action:"update",id:staffId,active:false,expectedVersion:current.server_updated_at},managerProof)).status).toBe(403);
    const reset=await staff({action:"update",id:staffId,pin:"8642",expectedVersion:current.server_updated_at});expect(reset.status).toBe(200);
    current=(await reset.json()).users.find((u:any)=>u.id===staffId);
    expect((await sync([],{id:staffId,pin:"2468"})).status).toBe(401);
    const attendant={id:staffId,pin:"8642"};expect((await sync([],attendant)).status).toBe(200);
    const product={shop_id:shopA,name:"Sugar",unit:"kg",selling_price:5000,buying_price:4000};
    expect((await sync([mutation("products",productId,product)],attendant)).status).toBe(403);
    expect((await sync([mutation("products",productId,product),mutation("stock_movements",randomUUID(),{shop_id:shopA,product_id:productId,user_id:manager.id,type:"receive",qty_delta:20,reason:"Opening",ref_id:"",created_at:new Date().toISOString()})],managerProof)).status).toBe(200);
    const shift={shop_id:shopA,user_id:staffId,opening_float:50000,opened_at:new Date().toISOString(),status:"open",closed_at:null,counted_cash:null,expected_cash:null,variance:null};
    expect((await sync([mutation("shifts",shiftId,shift)],attendant)).status).toBe(200);
    const saleId=randomUUID(),sale={shop_id:shopA,user_id:staffId,shift_id:shiftId,customer_id:null,total:10000,status:"completed",void_reason:"",note:"Fixture",created_at:new Date().toISOString()};
    const batch=[mutation("sales",saleId,sale),mutation("sale_lines",randomUUID(),{sale_id:saleId,product_id:productId,qty:2,unit_price:5000,line_total:10000,buying_price_snapshot:4000}),mutation("tenders",randomUUID(),{sale_id:saleId,method:"cash",amount:10000,amount_tendered:10000,change:0}),mutation("stock_movements",randomUUID(),{shop_id:shopA,product_id:productId,user_id:staffId,type:"sale",qty_delta:-2,ref_id:saleId,reason:"",created_at:sale.created_at})];
    expect((await sync(batch,attendant)).status).toBe(200);expect((await sync(batch,attendant)).status).toBe(200);
    expect((await sync([mutation("stock_movements",randomUUID(),{shop_id:shopA,product_id:productId,user_id:staffId,type:"sale",qty_delta:-1,ref_id:saleId,reason:"",created_at:sale.created_at})],attendant)).status).toBe(409);
    expect((await sync([{...mutation("sales",randomUUID(),{...sale,user_id:ownerA})}],attendant)).status).toBe(403);
    expect(await db.sale.count({where:{shop_id:shopA}})).toBe(1);
    expect((await db.stockMovement.aggregate({where:{shop_id:shopA,product_id:productId},_sum:{qty_delta:true}}))._sum.qty_delta).toBe(18);
    const oldVersion=current.server_updated_at;
    const disabled=await staff({action:"update",id:staffId,active:false,expectedVersion:oldVersion});expect(disabled.status).toBe(200);
    current=(await disabled.json()).users.find((u:any)=>u.id===staffId);
    expect((await sync([],attendant)).status).toBe(401);
    expect((await sync([{...mutation("shifts",shiftId,{...shift,status:"closed",closed_at:new Date().toISOString(),counted_cash:60000,expected_cash:0,variance:0}),op:"update"}],owner)).status).toBe(200);
    expect((await db.shift.findUnique({where:{id:shiftId}}))?.expected_cash).toBe(60000);
    expect((await staff({action:"update",id:staffId,active:true,expectedVersion:current.server_updated_at})).status).toBe(400);
    expect((await staff({action:"update",id:staffId,active:true,pin:"8643",expectedVersion:current.server_updated_at})).status).toBe(200);
    expect((await staff({action:"update",id:staffId,active:false,expectedVersion:oldVersion})).status).toBe(409);
    expect((await sync([],attendant)).status).toBe(401);expect((await sync([],{id:staffId,pin:"8643"})).status).toBe(200);
    const audit=await db.auditEvent.findMany({where:{business_id:{in:businesses}},select:{metadata:true}});
    for(const event of audit) expect(Object.keys(JSON.parse(event.metadata)).some(key=>/pin|password|token/i.test(key))).toBe(false);
    await db.auditEvent.deleteMany({where:{business_id:businessA,action:"till.pin_denied"}});
    for(let n=0;n<5;n++)expect((await staff({action:"list"},{id:ownerA,pin:"0000"})).status).toBe(401);
    const locked=await staff({action:"list"});expect(locked.status).toBe(429);expect(locked.headers.get("retry-after")).toBe("30");
    await db.auditEvent.updateMany({where:{business_id:businessA,action:"till.pin_denied"},data:{created_at:new Date(Date.now()-31000)}});
    expect((await staff({action:"list"})).status).toBe(200);
  },300000);
});
