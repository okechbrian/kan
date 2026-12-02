import { randomUUID, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { PrismaClient } from "@prisma/client";
import { expect, it } from "vitest";
import { POST } from "../src/app/api/platform/sale-returns/route";
import { POST as syncPost } from "../src/app/api/sync/route";

it.skipIf(process.env.KAN_RETURN_INTEGRATION!=="1")("reconciles returns from a closed sale, cumulative replay, stock, deni and the current cash close",async()=>{
  const path = resolve(process.env.KAN_RETURN_FIXTURE ?? "");
  if (dirname(path)!==resolve(tmpdir()) || !/^kan-step18-held-[a-f0-9-]+\.json$/.test(basename(path))) throw new Error("Use a private isolated fixture");
  const fixture = JSON.parse(readFileSync(path,"utf8"));
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  const token = randomBytes(32).toString("hex");
  const device = randomUUID();
  const originalShift = randomUUID(), currentShift = randomUUID(), saleId = randomUUID(), lineId = randomUUID();
  const originalDate = new Date(Date.now()-86_400_000);
  const headers = {"Content-Type":"application/json",Cookie:"kan_session="+fixture.sessions[0],Authorization:"Bearer "+token};
  const base = process.env.KAN_RETURN_BASE_URL ?? "http://localhost";
  const post = async (command:Record<string,unknown>, endpoint="platform/sale-returns") => {
    for (let attempt=0; attempt<5; attempt++) {
      const request = new Request(base+"/api/"+endpoint,{method:"POST",headers,body:JSON.stringify({actor:{id:fixture.owner,pin:fixture.ownerPin},...command})});
      const response = process.env.KAN_RETURN_BASE_URL ? await fetch(request) : await (endpoint==="sync"?syncPost:POST)(request);
      const data = await response.json();
      if (response.status!==503) return {status:response.status,data};
    }
    throw new Error("Return service unavailable after retries");
  };
  try {
    const business = await db.business.findUnique({where:{id:fixture.business}});
    expect(business?.name).toBe("Step18 catalogue "+fixture.run);
    const branch = await db.shop.findUnique({where:{id:fixture.shop}});
    expect(branch?.business_id).toBe(fixture.business);
    expect(await db.sale.count({where:{shop_id:fixture.shop}})).toBe(0);
    await db.$transaction(async tx=>{
      await tx.device.create({data:{id:device,shop_id:fixture.shop,token,name:"Step 19 acceptance"}});
      await tx.shift.create({data:{id:originalShift,shop_id:fixture.shop,user_id:fixture.owner,status:"closed",opening_float:10000,opened_at:originalDate,closed_at:originalDate,counted_cash:16000,expected_cash:16000,variance:0}});
      await tx.shift.create({data:{id:currentShift,shop_id:fixture.shop,user_id:fixture.owner,status:"open",opening_float:10000,opened_at:new Date()}});
      const batch = await tx.batch.findFirstOrThrow({where:{shop_id:fixture.shop,product_id:fixture.product},orderBy:{expiry_date:"desc"}});
      await tx.sale.create({data:{id:saleId,shop_id:fixture.shop,user_id:fixture.owner,shift_id:originalShift,customer_id:fixture.customer,created_at:originalDate,total:15000}});
      await tx.saleLine.create({data:{id:lineId,sale_id:saleId,product_id:fixture.product,batch_id:batch.id,qty:3,unit_price:5000,line_total:15000,buying_price_snapshot:batch.unit_cost}});
      await tx.stockMovement.create({data:{id:randomUUID(),shop_id:fixture.shop,product_id:fixture.product,batch_id:batch.id,unit_cost:batch.unit_cost,type:"sale",qty_delta:-3,ref_id:saleId,user_id:fixture.owner,created_at:originalDate}});
      await tx.tender.createMany({data:[{id:randomUUID(),sale_id:saleId,method:"cash",amount:6000,amount_tendered:10000,change:4000},{id:randomUUID(),sale_id:saleId,method:"credit",amount:9000,amount_tendered:9000,change:0}]});
      await tx.deniLedger.create({data:{id:randomUUID(),shop_id:fixture.shop,customer_id:fixture.customer,sale_id:saleId,user_id:fixture.owner,type:"sale_credit",amount:9000}});
      await tx.customer.update({where:{id:fixture.customer},data:{balance:9000}});
    },{timeout:45000});
    const command = { id:randomUUID(), shopId:fixture.shop,saleId,shiftId:currentShift,received:true,creditReviewed:true,reviewedBalance:9000,reason:"Sealed item returned", lines:[{lineId,qty:1}],refunds:{cash:2000,credit:3000} };
    expect((await post({...command,actor:{id:fixture.attendant,pin:fixture.attendantPin}})).status).toBe(403);
    expect((await post({...command,reviewedBalance:8000})).status).toBe(409);
    expect((await post({...command,shiftId:originalShift})).status).toBe(409);
    const replies = await Promise.all([post(command),post(command)]);
    expect(replies.map(reply=>reply.status)).toEqual([200,200]);
    expect(replies.map(reply=>reply.data.replayed).sort()).toEqual([false,true]);
    expect((await post({...command,id:randomUUID(),reviewedBalance:6000,lines:[{lineId,qty:3}]})).status).toBe(409);
    expect((await post({mutations:[{id:"reserved-return",row_id:"ret:invalid:cash",table:"cash_movements",op:"insert",payload:{type:"refund"}}]},"sync")).status).toBe(403);
    const lateVoid = { id:randomUUID(),row_id:saleId,table:"sales",op:"void",payload:{shop_id:fixture.shop,status:"voided",void_reason:"Void after return"} };
    expect((await post({mutations:[lateVoid]},"sync")).status).toBe(409);
    const original = await db.shift.findUniqueOrThrow({where:{id:originalShift}});
    expect(original.expected_cash).toBe(16000);
    expect((await db.customer.findUniqueOrThrow({where:{id:fixture.customer}})).balance).toBe(6000);
    expect((await db.stockMovement.aggregate({where:{shop_id:fixture.shop},_sum:{qty_delta:true}}))._sum.qty_delta).toBe(3);
    const close = {id:randomUUID(),row_id:currentShift,table:"shifts",op:"update",payload:{shop_id:fixture.shop,user_id:fixture.owner,status:"closed",opening_float:10000,closed_at:new Date().toISOString(),counted_cash:8000}};
    expect((await post({mutations:[close]},"sync")).status).toBe(200);
    expect(await db.shift.findUnique({where:{id:currentShift}})).toMatchObject({expected_cash:8000,variance:0});
    expect((await post(command)).data.replayed).toBe(true);
  } finally {
    await db.device.deleteMany({where:{id:device}});
    await db.$disconnect();
  }
},600000);
