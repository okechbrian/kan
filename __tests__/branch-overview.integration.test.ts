import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as database from "../src/lib/server-db";
import { hashSecret } from "../src/lib/platform/tokens";
import { ugandaBusinessDay } from "../src/lib/branch-overview";
import { GET } from "../src/app/api/platform/overview/route";

describe.skipIf(process.env.KAN_OVERVIEW_INTEGRATION!=="1")("cloud owner branch overview",()=>{
  const businesses=[randomUUID(),randomUUID()], shops=Array.from({length:5},()=>randomUUID());
  const accounts=Array.from({length:5},()=>randomUUID()),tokens=Array.from({length:5},()=>randomUUID());
  const owner=randomUUID(),product=randomUUID(),shift=randomUUID(),device=randomUUID(),deviceToken=randomUUID();
  const manifest=join(tmpdir(),`kan-overview-cleanup-${randomUUID()}.json`);
  const remote=process.env.KAN_OVERVIEW_BASE_URL;
  let db:PrismaClient,committed=false;
  const range=ugandaBusinessDay();
  async function get(token:string|undefined=tokens[0],shop?:string){
    const request=new Request(new URL(`/api/platform/overview${shop?`?shop=${encodeURIComponent(shop)}`:""}`,remote??"http://localhost"),{headers:token?{cookie:`kan_session=${token}`}:{}});
    return remote?fetch(request):GET(request);
  }
  beforeAll(async()=>{
    process.loadEnvFile(".env.local");
    db=new PrismaClient({datasources:{db:{url:database.boundedPostgresUrl(process.env.DATABASE_URL!)}}});
    vi.spyOn(database,"getServerDb").mockReturnValue(db);
    await db.$transaction(async tx=>{
      await tx.business.createMany({data:businesses.map(id=>({id,name:"Overview fixture"}))});
      await tx.shop.createMany({data:shops.map((id,i)=>({id,business_id:businesses[i===4?1:0],name:["Overview A","Overview B","Empty branch","Inactive branch","Foreign branch"][i],shop_code:randomUUID(),active:i!==3}))});
      await tx.account.createMany({data:accounts.map((id,i)=>({id,business_id:businesses[i===1?1:0],email:`overview-${id}@example.invalid`,password_hash:"not-a-login-password",role:i===2?"manager":i===3?"staff":"owner",active:i!==4}))});
      await tx.session.createMany({data:accounts.map((id,i)=>({id:randomUUID(),account_id:id,token_hash:hashSecret(tokens[i]),expires_at:new Date(Date.now()+3600000)}))});
      await tx.user.create({data:{id:owner,business_id:businesses[0],role:"owner",name:"Overview owner",pin_hash:"not-an-unlock-pin"}});
      await tx.device.create({data:{id:device,shop_id:shops[0],name:"Fixed overview fixture",token:deviceToken}});
      const shifts:Prisma.ShiftCreateManyInput[]=[],sales:Prisma.SaleCreateManyInput[]=[],tenders:Prisma.TenderCreateManyInput[]=[];
      for(let i=0;i<shops.length;i++){
        const sid=i===0?shift:randomUUID();
        shifts.push({id:sid,shop_id:shops[i],user_id:owner});
        const specs=i===0?[
          {at:range.start,total:5000,status:"completed"},
          {at:new Date(range.start.getTime()-1),total:8000,status:"completed"},
          {at:range.end,total:9000,status:"completed"},
          {at:new Date(range.start.getTime()+1000),total:6000,status:"voided"},
        ]:[{at:new Date(range.start.getTime()+1000),total:i===1?7000:i===2?0:i===3?100000:400000,status:"completed"}];
        for(const spec of specs){
          if(!spec.total)continue;
          const saleId=randomUUID();
          sales.push({id:saleId,shop_id:shops[i],shift_id:sid,user_id:owner,created_at:spec.at,status:spec.status,total:spec.total});
          const split=i===0&&spec.total===5000?[{method:"cash",amount:3000},{method:"mtn_momo",amount:1000},{method:"airtel_money",amount:500},{method:"credit",amount:500}]:[{method:"cash",amount:spec.total}];
          tenders.push(...split.map(t=>({id:randomUUID(),sale_id:saleId,amount_tendered:t.amount,change:0,...t})));
        }
      }
      await tx.shift.createMany({data:shifts});await tx.sale.createMany({data:sales});await tx.tender.createMany({data:tenders});
      await tx.product.create({data:{id:product,shop_id:shops[0],name:"Untouched stock",unit:"pc",buying_price:2000,selling_price:5000,stock_qty:17}});
    },{timeout:45000,maxWait:10000});
    committed=true;writeFileSync(manifest,JSON.stringify({businesses,shops}));
  },90000);
  afterAll(async()=>{
    if(!db)return;
    try{await db.$transaction(async tx=>{
      await tx.tender.deleteMany({where:{sale:{shop_id:{in:shops}}}});
      await tx.sale.deleteMany({where:{shop_id:{in:shops}}});await tx.shift.deleteMany({where:{shop_id:{in:shops}}});
      await tx.product.deleteMany({where:{id:product}});await tx.device.deleteMany({where:{id:device}});
      await tx.user.deleteMany({where:{business_id:{in:businesses}}});await tx.account.deleteMany({where:{business_id:{in:businesses}}});
      await tx.shop.deleteMany({where:{id:{in:shops}}});await tx.business.deleteMany({where:{id:{in:businesses}}});
    },{timeout:60000,maxWait:10000});expect(await db.business.count({where:{id:{in:businesses}}})).toBe(0);if(committed)unlinkSync(manifest);}
    finally{await db.$disconnect();vi.restoreAllMocks();}
  },90000);
  it("reconciles all branches and selected scope without changing the fixed till",async()=>{
    const all=await get();expect(all.status).toBe(200);expect(all.headers.get("cache-control")).toContain("no-store");
    const body=await all.json();expect(body.business_day).toBe(range.day);expect(body.shops).toHaveLength(3);
    expect(body.totals).toEqual({sales_total:12000,sale_count:2,cash:10000,mtn_momo:1000,airtel_money:500,credit:500,open_shifts:3});
    expect(body.branches.find((b:any)=>b.id===shops[2]).sales_total).toBe(0);
    const one=await get(tokens[0],shops[1]);expect(one.status).toBe(200);const selected=await one.json();expect(selected.branches).toHaveLength(1);expect(selected.totals.sales_total).toBe(7000);expect(selected.shops).toHaveLength(3);
    const restored=await(await get()).json();expect(restored.totals).toEqual(body.totals);
    expect((await db.device.findUnique({where:{id:device}}))?.shop_id).toBe(shops[0]);
    expect((await db.product.findUnique({where:{id:product}}))?.stock_qty).toBe(17);
    expect(await db.stockMovement.count({where:{shop_id:{in:shops}}})).toBe(0);
    const serialized=JSON.stringify(body);for(const secret of [deviceToken,"pin_hash","password_hash","token_hash","customer"])expect(serialized).not.toContain(secret);
  },120000);
  it("denies foreign/inactive/unknown branch selection and every employee account",async()=>{
    for(const id of [shops[3],shops[4],randomUUID()]){const response=await get(tokens[0],id);expect(response.status).toBe(404);expect(response.headers.get("cache-control")).toContain("no-store");}
    for(const i of [2,3])expect((await get(tokens[i])).status).toBe(403);
    expect((await get(tokens[4])).status).toBe(401);
    const other=await(await get(tokens[1])).json();expect(other.shops.map((s:any)=>s.id)).toEqual([shops[4]]);expect(other.totals.sales_total).toBe(400000);
    expect((await get("")).status).toBe(401);
    expect((await get(deviceToken)).status).toBe(401);
    await db.session.updateMany({where:{account_id:accounts[1]},data:{expires_at:new Date(Date.now()-1000)}});expect((await get(tokens[1])).status).toBe(401);
    await db.session.updateMany({where:{account_id:accounts[0]},data:{revoked_at:new Date()}});expect((await get()).status).toBe(401);
  },120000);
});
