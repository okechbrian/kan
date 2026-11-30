import {it,expect} from "vitest";
import {PrismaClient} from "@prisma/client";
import {readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,resolve,basename} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {copyCloudCatalogue} from "../src/lib/platform/catalogue-copy";
it.skipIf(process.env.KAN_IMPORT_INTEGRATION!=="1")("isolated Postgres copy: scope, PIN, stale preview, quota rollback, private photo and replay",async()=>{
 const path=resolve(process.env.KAN_IMPORT_MANIFEST??'');if(dirname(path)!==resolve(tmpdir())||!/^kan-step11-import-[a-f0-9-]+\.json$/.test(basename(path)))throw new Error('Private fixture manifest required');
 const f=JSON.parse(readFileSync(path,'utf8'));process.loadEnvFile('.env.local');const db=new PrismaClient();const ctx={businessId:f.business,accountId:f.account,role:'owner'},probe=randomUUID(),prefix=`GUARD-${randomUUID()}`.toUpperCase();let plan='growth';const image='data:image/jpeg;base64,/9j/AAAA';
 try{
  const business=await db.business.findUnique({where:{id:f.business}});if(business?.name!==`Step11 catalogue ${f.run}`)throw new Error('Fixture identity mismatch');plan=(await db.subscription.findFirst({where:{business_id:f.business}}))!.plan;
  await db.product.create({data:{id:probe,shop_id:f.source,name:prefix,sku_code:prefix,unit:'pc',selling_price:2000,buying_price:1000,photo_data:image,photo_url:`/api/catalogue/photos/${probe}?v=${createHash('sha256').update(image).digest('hex')}`}});
  const input={action:'preview',from:f.source,to:f.shop,ids:[probe]},actor={id:f.owner,pin:f.ownerPin};
  await expect(copyCloudCatalogue(db,{...ctx,role:'attendant'},input)).rejects.toMatchObject({status:403});await expect(copyCloudCatalogue(db,ctx,{...input,from:f.control.shop})).rejects.toMatchObject({status:404});
  const preview=await copyCloudCatalogue(db,ctx,input);await expect(copyCloudCatalogue(db,ctx,{...input,action:'copy',fingerprint:preview.fingerprint,actor:{...actor,pin:'000000'}})).rejects.toMatchObject({status:401});
  await expect(copyCloudCatalogue(db,ctx,{...input,action:'copy',fingerprint:preview.fingerprint,actor:{id:f.manager,pin:f.managerPin}})).rejects.toMatchObject({status:403});
  expect(await db.auditEvent.count({where:{business_id:f.business,action:'till.pin_denied'}})).toBeGreaterThan(0);
  await db.product.update({where:{id:probe},data:{brand:'Changed'}});await expect(copyCloudCatalogue(db,ctx,{...input,action:'copy',fingerprint:preview.fingerprint,actor})).rejects.toMatchObject({status:409});expect(await db.product.count({where:{shop_id:f.shop,sku_code:prefix}})).toBe(0);
  const current=await db.product.count({where:{shop:{business_id:f.business},active:true}});await db.subscription.updateMany({where:{business_id:f.business},data:{plan:'basic'}});await db.product.createMany({data:Array.from({length:500-current},(_,i)=>({id:randomUUID(),shop_id:f.source,name:`${prefix}-${i}`,sku_code:`${prefix}-${i}`,unit:'pc',selling_price:1,buying_price:0}))});
  await expect(copyCloudCatalogue(db,ctx,input)).rejects.toMatchObject({status:409});expect(await db.product.count({where:{shop_id:f.shop,sku_code:prefix}})).toBe(0);
  await db.product.deleteMany({where:{shop_id:f.source,sku_code:{startsWith:prefix+'-'}}});await db.subscription.updateMany({where:{business_id:f.business},data:{plan}});
  const fresh=await copyCloudCatalogue(db,ctx,input),commit={...input,action:'copy',fingerprint:fresh.fingerprint,actor};const attempts=await Promise.allSettled([copyCloudCatalogue(db,ctx,commit),copyCloudCatalogue(db,ctx,commit)]);expect(attempts.some(r=>r.status==='fulfilled'&&r.value.copied===1)).toBe(true);for(const attempt of attempts)if(attempt.status==='rejected')expect(['P2034','P2028']).toContain(attempt.reason.code);expect((await copyCloudCatalogue(db,ctx,commit)).copied).toBe(0);expect(await db.product.count({where:{shop_id:f.shop,sku_code:prefix}})).toBe(1);
  const row=await db.product.findFirstOrThrow({where:{shop_id:f.shop,sku_code:prefix}});expect(row.photo_data).toBe(image);expect(row.photo_url).toContain(row.id);expect(row.stock_qty).toBe(0);expect(await db.stockMovement.count({where:{product_id:row.id}})).toBe(0);
 }finally{await db.product.deleteMany({where:{shop_id:{in:[f.source,f.shop]},sku_code:{startsWith:prefix}}});await db.subscription.updateMany({where:{business_id:f.business},data:{plan}});await db.$disconnect();}
},180000);
