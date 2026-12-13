import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {receiveStock,adjustStock} from "../src/lib/stock";
import {previewDispensing,recordSale,voidSale} from "../src/lib/sale";
import {exportBackup,importBackup} from "../src/lib/backup";
let shop:string,owner:string,product:string;
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('window',{dispatchEvent:vi.fn()});vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));for(const table of db.tables)await table.clear();await seedDemoData();shop=(await db.shops.toArray())[0].id;owner=(await db.users.toArray())[0].id;localStorage.setItem('duuka_shop_id',shop);localStorage.setItem('duuka_user_id',owner);product='batch-product';await db.products.add({id:product,shop_id:shop,name:'Batch milk',unit:'pc',sku_code:'BATCH-MILK',selling_price:5000,buying_price:3000,stock_qty:0,is_fast_mover:true,photo_url:'',active:true,server_updated_at:new Date().toISOString()});await db.shifts.add({id:'batch-shift',shop_id:shop,user_id:owner,status:'open',opening_float:0,counted_cash:null,expected_cash:null,variance:null,opened_at:new Date().toISOString(),closed_at:null});await db.outbox.clear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function receive(id:string,qty:number,cost:number,expiry:string|null){return receiveStock({shopId:shop,userId:owner,operationId:id,lines:[{productId:product,qty,unitCost:cost,batch:{code:id,expiryDate:expiry,manufacturedDate:'2026-11-01'}}]});}
it('atomically receives lot metadata/cost/movements and replays the same receipt without more stock',async()=>{
 await receive('receipt-a',2,2000,'2026-12-01');await receive('receipt-a',2,2000,'2026-12-01');expect(await db.batches.count()).toBe(1);const batch=(await db.batches.toArray())[0];expect(batch).toMatchObject({quantity:2,unit_cost:2000,ledger_tracked:true,batch_code:'receipt-a'});expect((await db.products.get(product))?.stock_qty).toBe(2);expect(await db.stock_movements.where('product_id').equals(product).count()).toBe(1);const queue=await db.outbox.toArray();expect(new Set(queue.map(x=>x.batch_id)).size).toBe(1);
});
it('splits FEFO costs without fractional UGX and restores original allocations on owner void',async()=>{
 await receive('later',2,3000,'2026-12-10');await receive('first',2,2000,'2026-12-01');const sale=await recordSale({shopId:shop,userId:owner,shiftId:'batch-shift',lines:[{productId:product,qty:3,unitPrice:5000}],tenders:[{method:'cash',amount:15000}]});const lines=await db.sale_lines.where('sale_id').equals(sale.saleId).toArray();expect(lines.map(l=>[l.qty,l.buying_price_snapshot]).sort()).toEqual([[1,3000],[2,2000]]);expect((await db.products.get(product))?.stock_qty).toBe(1);expect((await db.batches.toArray()).map(b=>b.quantity).sort()).toEqual([0,1]);await voidSale({saleId:sale.saleId,userId:owner,reason:'Test reversal'});expect((await db.products.get(product))?.stock_qty).toBe(4);expect((await db.batches.toArray()).map(b=>b.quantity)).toEqual([2,2]);
});
it('keeps expiry-day stock eligible, excludes expired lots and records a shortage without blocking',async()=>{
 await receive('expired',3,1000,'2026-11-29');await receive('today',1,2000,'2026-11-30');const result=await recordSale({shopId:shop,userId:owner,shiftId:'batch-shift',lines:[{productId:product,qty:5,unitPrice:5000}],tenders:[{method:'cash',amount:25000}]});const lines=await db.sale_lines.where('sale_id').equals(result.saleId).toArray();expect(lines.reduce((sum,l)=>sum+l.qty,0)).toBe(5);expect(lines.filter(l=>l.batch_id).reduce((sum,l)=>sum+l.qty,0)).toBe(1);expect((await db.batches.toArray()).find(b=>b.batch_code==='expired')?.quantity).toBe(3);expect((await db.products.get(product))?.stock_qty).toBe(-1);expect(result.warnings.length).toBeGreaterThan(0);
});
it('rejects bad dates/costs and rolls back receipt/sale on storage failure',async()=>{
 await expect(receive('bad',1,1000,'2026-02-30')).rejects.toThrow();const fail=vi.spyOn(db.stock_movements,'add').mockRejectedValueOnce(new Error('disk_full'));await expect(receive('rollback',1,1000,'2026-12-01')).rejects.toThrow('disk_full');fail.mockRestore();expect(await db.batches.count()).toBe(0);expect((await db.products.get(product))?.stock_qty).toBe(0);
 await receive('good',2,1000,'2026-12-01');const write=vi.spyOn(db.tenders,'add').mockRejectedValueOnce(new Error('sale_disk_full'));await expect(recordSale({shopId:shop,userId:owner,shiftId:'batch-shift',lines:[{productId:product,qty:1,unitPrice:5000}],tenders:[{method:'cash',amount:5000}]})).rejects.toThrow('sale_disk_full');write.mockRestore();expect((await db.batches.toArray())[0].quantity).toBe(2);expect(await db.sales.count()).toBe(0);
});
it('restores batch quantities from the ledger instead of forged projection values',async()=>{
 await receive('backup-lot',2,1000,'2026-12-01');const file=await exportBackup();file.batches[0].quantity=999;await importBackup(file);expect((await db.batches.toArray())[0].quantity).toBe(2);
});

it('records a reasoned expired-batch count in the same stock ledger',async()=>{
 await receive('dispose',3,1000,'2026-11-29');const batch=(await db.batches.toArray())[0];await adjustStock({shopId:shop,userId:owner,productId:product,batchId:batch.id,countedQty:0,reason:'Expired stock removed after physical count'});expect((await db.batches.get(batch.id))?.quantity).toBe(0);expect((await db.products.get(product))?.stock_qty).toBe(0);const adjustment=(await db.stock_movements.where('product_id').equals(product).toArray()).find(m=>m.type==='adjust');expect(adjustment).toMatchObject({batch_id:batch.id,qty_delta:-3,unit_cost:1000});
});

it('dispenses only dated stock and rejects a stale review before posting any ledger rows', async () => {
 const line = { productId: product, qty: 3, unitPrice: 5000 };
 await receive('expired', 10, 1000, '2026-11-29');
 await receive('undated', 10, 1000, null);
 await expect(previewDispensing(shop, [line])).rejects.toThrow('only 0 of 3');
 await receive('today', 2, 2000, '2026-11-30');
 await receive('later', 2, 3000, '2026-12-10');
 const picks = await previewDispensing(shop, [line]);
 expect(picks.map(pick => pick.qty)).toEqual([2, 1]);
 expect(picks[0].label).toContain('today · expires 2026-11-30');
 const options = { shopId: shop, userId: owner, shiftId: 'batch-shift', lines: [line], tenders: [{ method: 'cash' as const, amount: 15000 }], dispensingPicks: picks };
 const result = await recordSale(options);
 const sold = await db.sale_lines.where('sale_id').equals(result.saleId).toArray();
 expect(sold.map(row => [row.qty, row.buying_price_snapshot]).sort()).toEqual([[1, 3000], [2, 2000]]);
 const before = await Promise.all([db.sales.count(), db.tenders.count(), db.stock_movements.count(), db.outbox.count()]);
 await expect(recordSale(options)).rejects.toThrow('only 1 of 3');
 expect(await Promise.all([db.sales.count(), db.tenders.count(), db.stock_movements.count(), db.outbox.count()])).toEqual(before);
 expect((await db.batches.toArray()).filter(batch => batch.batch_code === 'expired' || batch.batch_code === 'undated').map(batch => batch.quantity)).toEqual([10, 10]);
});

it('requires a new review when an expiry boundary changes which lots can fill the order', async () => {
 await receive('today', 2, 2000, '2026-11-30');
 await receive('later', 2, 3000, '2026-12-10');
 const line = { productId: product, qty: 2, unitPrice: 5000 };
 vi.setSystemTime(new Date('2026-11-30T20:59:59Z'));
 const picks = await previewDispensing(shop, [line]);
 vi.setSystemTime(new Date('2026-11-30T21:00:00Z'));
 await expect(recordSale({shopId: shop, userId: owner, shiftId: 'batch-shift', lines: [line], tenders: [{method: 'cash', amount: 10000}], dispensingPicks: picks})).rejects.toThrow('Batch allocations changed');
 expect(await db.sales.count()).toBe(0);
 expect((await previewDispensing(shop, [line]))[0].label).toContain('later');
});
