import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
import {createHash,webcrypto} from "node:crypto";
import {pullSync} from "../src/lib/sync";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {saveCatalogueProduct,setCatalogueActive} from "../src/lib/commerce/catalogue-service";
import {cacheProductPhoto} from "../src/lib/commerce/product-photo-cache";
import {exportBackup,importBackup} from "../src/lib/backup";
import {recordSale} from "../src/lib/sale";
let shop:string,owner:string;
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal("localStorage",{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal("window",{dispatchEvent:vi.fn()});for(const t of db.tables)await t.clear();await seedDemoData();shop=(await db.shops.toArray())[0].id;owner=(await db.users.toArray())[0].id;localStorage.setItem("duuka_shop_id",shop);localStorage.setItem("duuka_user_id",owner);await db.outbox.clear();});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
const input={name:"Shirt",unit:"pc",sellingPrice:15000,buyingPrice:10000,brand:"Kan fixture",barcode:"5901234567890",skuCode:"SHIRT-A",reorderLevel:3,photoUrl:"",fastMover:true};
describe("catalogue lifecycle",()=>{
 it("creates atomic opening stock and independent linked variants",async()=>{
 const parent=await saveCatalogueProduct({shopId:shop,input,openingQty:2});
 const child=await saveCatalogueProduct({shopId:shop,input:{...input,name:"Shirt Blue",barcode:"",skuCode:"SHIRT-B"},openingQty:1,variantOf:parent,variantLabel:"Blue / M"});
 expect((await db.products.get(parent))?.stock_qty).toBe(2);expect((await db.products.get(child))?.stock_qty).toBe(1);expect((await db.products.get(child))?.variant_of_id).toBe(parent);
 const queued=await db.outbox.toArray();for(const id of [parent,child]){const group=queued.filter(x=>x.row_id===id||(x.table==="stock_movements"&&JSON.parse(x.payload).product_id===id));expect(group).toHaveLength(2);expect(new Set(group.map(x=>x.batch_id)).size).toBe(1);}
 });
 it("edits metadata without changing stock or historical prices; units lock once counted",async()=>{
 const id=await saveCatalogueProduct({shopId:shop,input,openingQty:2});
 await db.shifts.add({id:"shift",shop_id:shop,user_id:owner,status:"open",opening_float:0,counted_cash:null,expected_cash:null,variance:null,opened_at:new Date().toISOString(),closed_at:null});
 await recordSale({shopId:shop,userId:owner,shiftId:"shift",lines:[{productId:id,qty:1,unitPrice:15000}],tenders:[{method:"cash",amount:15000}]});await db.outbox.clear();
 await saveCatalogueProduct({shopId:shop,id,input:{...input,sellingPrice:17000,brand:"Updated"}});
 expect((await db.products.get(id))?.stock_qty).toBe(1);expect((await db.sale_lines.toArray())[0].unit_price).toBe(15000);expect((await db.outbox.toArray()).every(x=>x.table==="products")).toBe(true);
 await expect(saveCatalogueProduct({shopId:shop,id,input:{...input,unit:"kg"}})).rejects.toThrow("unit");
 });
 it("archives/reactivates without deleting books and reserves codes even when archived",async()=>{
 const id=await saveCatalogueProduct({shopId:shop,input,openingQty:2});await setCatalogueActive(shop,id,false);expect((await db.products.get(id))?.active).toBe(false);expect(await db.stock_movements.where("product_id").equals(id).count()).toBe(1);
 await expect(saveCatalogueProduct({shopId:shop,input,openingQty:0})).rejects.toThrow("code");await setCatalogueActive(shop,id,true);expect((await db.products.get(id))?.stock_qty).toBe(2);
 });
 it("rejects fractions, invalid images, foreign parents and attendants before writing",async()=>{
 for(const patch of [{sellingPrice:1.2},{photoUrl:"javascript:alert(1)"},{reorderLevel:Number.MAX_SAFE_INTEGER+1}])await expect(saveCatalogueProduct({shopId:shop,input:{...input,...patch},openingQty:0})).rejects.toThrow();
 await expect(saveCatalogueProduct({shopId:shop,input,variantOf:"foreign",variantLabel:"Blue"})).rejects.toThrow();
 await db.users.add({...(await db.users.get(owner))!,id:"attendant",role:"attendant",shop_id:shop});localStorage.setItem("duuka_user_id","attendant");await expect(saveCatalogueProduct({shopId:shop,input})).rejects.toThrow("authorized");
 expect(await db.products.where("name").equals("Shirt").count()).toBe(0);
 });
 it("caches private photos without queuing them and restores their bytes offline",async()=>{
 const id=await saveCatalogueProduct({shopId:shop,input,openingQty:0});const reference=`/api/catalogue/photos/${id}?v=${"a".repeat(64)}`,image="data:image/jpeg;base64,/9j/AAAA";
 await db.products.update(id,{photo_url:reference});await db.outbox.clear();localStorage.setItem("duuka_device_token","test-photo-device");vi.stubGlobal("navigator",{onLine:true});vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({image}))));
 expect(await cacheProductPhoto(id,reference)).toBe(image);expect(await db.outbox.count()).toBe(0);
 const backup=await exportBackup();expect(backup.uncached_photos).toBe(0);expect(JSON.stringify(backup)).not.toContain("test-photo-device");await importBackup(backup);expect((await db.products.get(id))?.photo_cache).toBe(image);
 });
 it("retains an uploaded photo offline when its acknowledged snapshot becomes a private reference",async()=>{
 const image="data:image/jpeg;base64,/9j/AAAA";const id=await saveCatalogueProduct({shopId:shop,input:{...input,photoUrl:image}});const row=(await db.products.get(id))!;
 const reference=`/api/catalogue/photos/${id}?v=${createHash("sha256").update(image).digest("hex")}`;
 await db.outbox.clear();localStorage.setItem("duuka_device_token","photo-device");vi.stubGlobal("crypto",webcrypto);vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({protocol:2,shop_id:shop,new_cursor:"photo-cursor",rows:{products:[{...row,photo_url:reference}]}}))));
 expect(await pullSync()).not.toBeNull();expect((await db.products.get(id))?.photo_cache).toBe(image);expect((await db.products.get(id))?.photo_url).toBe(reference);expect(await db.outbox.count()).toBe(0);
 });
 it("rolls back catalogue and outbox when opening stock fails",async()=>{
 const write=vi.spyOn(db.stock_movements,"add").mockRejectedValueOnce(new Error("disk_full"));await expect(saveCatalogueProduct({shopId:shop,input,openingQty:2})).rejects.toThrow("disk_full");write.mockRestore();expect(await db.products.where("name").equals("Shirt").count()).toBe(0);expect(await db.outbox.count()).toBe(0);
 });
});
