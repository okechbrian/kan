import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {receiveStock,adjustStock} from "../src/lib/stock";
import {recordSale,voidSale} from "../src/lib/sale";
import {exportBackup,importBackup} from "../src/lib/backup";
let shop:string,owner:string,product:string;
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('window',{dispatchEvent:vi.fn()});vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));for(const table of db.tables)await table.clear();await seedDemoData();shop=(await db.shops.toArray())[0].id;owner=(await db.users.toArray())[0].id;localStorage.setItem('duuka_shop_id',shop);localStorage.setItem('duuka_user_id',owner);product='batch-product';await db.products.add({id:product,shop_id:shop,name:'Batch milk',unit:'pc',sku_code:'BATCH-MILK',selling_price:5000,buying_price:3000,stock_qty:0,is_fast_mover:true,photo_url:'',active:true,server_updated_at:new Date().toISOString()});await db.shifts.add({id:'batch-shift',shop_id:shop,user_id:owner,status:'open',opening_float:0,counted_cash:null,expected_cash:null,variance:null,opened_at:new Date().toISOString(),closed_at:null});await db.outbox.clear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('restores downloaded held-origin sale and pricing without re-posting; void preserves origin and invalid origin cannot clear books',async()=>{
 const {heldSaleMutations}=await import('../src/lib/commerce/held-orders');const {REMOTE_TRANSACTION}=await import('../src/lib/sync-tables');const at=new Date().toISOString();
 const pricing=JSON.stringify({version:1,source:'catalogue',listPrice:5000,unitPrice:5000,ruleId:'',reason:''});
 const posting=heldSaleMutations({heldId:'accepted-hold',shopId:shop,shiftId:'batch-shift',userId:owner,customerId:null,when:at,note:'H-1',lines:[{productId:product,qty:2,unitPrice:5000,pricing,batchId:null,cost:3000}],tenders:[{method:'cash',amount:10000,amountTendered:15000}]});
 await db.transaction('rw',db.tables,async tx=>{(tx as any)[REMOTE_TRANSACTION]=true;await db.stock_movements.add({id:'opening',shop_id:shop,product_id:product,type:'receive',qty_delta:5,unit_cost:3000,ref_id:'opening',user_id:owner,created_at:at,reason:'Opening'});for(const row of posting.rows)await db.table(row.table).add({...row.payload,id:row.row_id});});
 expect(await db.outbox.count()).toBe(0);const backup=await exportBackup();await importBackup(backup);expect(await db.outbox.count()).toBe(0);expect(await db.sales.get(posting.saleId)).toMatchObject({held_order_id:'accepted-hold',total:10000});expect((await db.products.get(product))?.stock_qty).toBe(3);
 const bad=structuredClone(backup);bad.sales[0].held_order_id='different-hold';await expect(importBackup(bad)).rejects.toThrow('origin');expect((await db.products.get(product))?.stock_qty).toBe(3);expect((await db.sales.get(posting.saleId))?.held_order_id).toBe('accepted-hold');
 await voidSale({saleId:posting.saleId,userId:owner,reason:'Original held goods returned'});expect((await db.products.get(product))?.stock_qty).toBe(5);expect(await db.sales.get(posting.saleId)).toMatchObject({held_order_id:'accepted-hold',status:'voided'});expect((await db.outbox.toArray()).filter(e=>e.table==='sales').map(e=>e.op)).toEqual(['void']);
});
