import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {receiveStock,adjustStock} from "../src/lib/stock";
import {recordSale,voidSale} from "../src/lib/sale";
import {exportBackup,importBackup} from "../src/lib/backup";
import {createWarehouse,readWarehouseBalances} from "../src/lib/commerce/warehouses";
let shop:string,owner:string,product:string;
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('window',{dispatchEvent:vi.fn()});vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));for(const table of db.tables)await table.clear();await seedDemoData();await db.products.clear();await db.stock_movements.clear();shop=(await db.shops.toArray())[0].id;owner=(await db.users.toArray())[0].id;localStorage.setItem('duuka_shop_id',shop);localStorage.setItem('duuka_user_id',owner);product='batch-product';await db.products.add({id:product,shop_id:shop,name:'Batch milk',unit:'pc',sku_code:'BATCH-MILK',selling_price:5000,buying_price:3000,stock_qty:0,is_fast_mover:true,photo_url:'',active:true,server_updated_at:new Date().toISOString()});await db.shifts.add({id:'batch-shift',shop_id:shop,user_id:owner,status:'open',opening_float:0,counted_cash:null,expected_cash:null,variance:null,opened_at:new Date().toISOString(),closed_at:null});await db.outbox.clear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('reconciles locations from movements, exact batch costs and estimated unassigned stock through sale/void/count/restore',async()=>{
 const a=await createWarehouse({shopId:shop,userId:owner,name:'Back store',id:'back'}),b=await createWarehouse({shopId:shop,userId:owner,name:'Front store',id:'front'});
 await receiveStock({shopId:shop,userId:owner,lines:[{productId:product,qty:4,unitCost:1000}]});
 for(const [id,qty,cost] of [[a,2,2000],[b,3,3000]] as const)await receiveStock({shopId:shop,userId:owner,lines:[{productId:product,qty,unitCost:cost,batch:{warehouseId:id,code:id,expiryDate:id==='back'?'2026-12-01':'2026-12-10'}}]});
 await db.products.update(product,{stock_qty:999});await db.batches.toCollection().modify({quantity:999});
 let report=await readWarehouseBalances(shop);expect(report.rows.filter(r=>r.productId===product).map(r=>[r.locationId,r.quantity,r.value]).sort()).toEqual([[null,4,12000],['back',2,4000],['front',3,9000]].sort());expect(report.totalValue).toBe(25000);
 const sale=await recordSale({shopId:shop,userId:owner,shiftId:'batch-shift',lines:[{productId:product,qty:4,unitPrice:5000}],tenders:[{method:'cash',amount:20000}]});expect(sale.allocations.join(' ')).toContain('Back store');
 report=await readWarehouseBalances(shop);expect(report.rows.reduce((s,r)=>s+r.quantity,0)).toBe(5);expect(report.totalValue).toBe(15000);
 await voidSale({saleId:sale.saleId,userId:owner,reason:'Original location reversal'});expect((await readWarehouseBalances(shop)).totalValue).toBe(25000);
 const batch=(await db.batches.toArray()).find(row=>row.warehouse_id===b)!;await adjustStock({shopId:shop,userId:owner,productId:product,batchId:batch.id,countedQty:0,reason:'Physical count'});
 const before=await readWarehouseBalances(shop);expect(before.totalValue).toBe(16000);await importBackup(await exportBackup());localStorage.setItem('duuka_shop_id',shop);localStorage.setItem('duuka_user_id',owner);expect(await readWarehouseBalances(shop)).toEqual(before);
});
it('replays location and receipt creation without extra stock and rejects conflicting metadata',async()=>{
 for(let i=0;i<2;i++)await createWarehouse({shopId:shop,userId:owner,name:'Store',id:'store'});expect(await db.warehouses.count()).toBe(1);
 const opts={shopId:shop,userId:owner,operationId:'same-receipt',lines:[{productId:product,qty:2,unitCost:1000,batch:{code:'LOT',warehouseId:'store'}}]};await receiveStock(opts);await receiveStock(opts);expect((await readWarehouseBalances(shop)).totalValue).toBe(2000);
 await expect(receiveStock({...opts,lines:[{...opts.lines[0],batch:{code:'LOT',warehouseId:null}}]})).rejects.toThrow(/replay/i);
 await expect(createWarehouse({shopId:shop,userId:owner,name:'Other',id:'store'})).rejects.toThrow();await expect(createWarehouse({shopId:shop,userId:owner,name:' store '})).rejects.toThrow();
});
it('denies foreign/inactive receipt locations and forged backup references before changing books',async()=>{
 await db.warehouses.bulkAdd([{id:'foreign',shop_id:'other',name:'Private store',active:true,created_at:new Date().toISOString()},{id:'closed',shop_id:shop,name:'Closed',active:false,created_at:new Date().toISOString()}]);
 for(const warehouseId of ['foreign','closed','missing'])await expect(receiveStock({shopId:shop,userId:owner,lines:[{productId:product,qty:2,unitCost:1000,batch:{warehouseId}}]})).rejects.toThrow(/location/i);
 expect(await db.batches.count()).toBe(0);await db.warehouses.delete('foreign');await receiveStock({shopId:shop,userId:owner,lines:[{productId:product,qty:1,unitCost:1000,batch:{code:'valid'}}]});
 const file=await exportBackup();file.batches[0].warehouse_id='missing';await expect(importBackup(file)).rejects.toThrow(/reference/i);expect(await db.batches.count()).toBe(1);
});
it('denies attendant creation/read and rolls back receipt/queue on storage failure',async()=>{
 const user={...(await db.users.get(owner))!,id:'attendant',role:'attendant' as const,shop_id:shop};await db.users.add(user);localStorage.setItem('duuka_user_id',user.id);await expect(createWarehouse({shopId:shop,userId:user.id,name:'Denied'})).rejects.toThrow();await expect(readWarehouseBalances(shop)).rejects.toThrow();localStorage.setItem('duuka_user_id',owner);
 await createWarehouse({shopId:shop,userId:owner,name:'Store',id:'store'});await db.outbox.clear();const fail=vi.spyOn(db.stock_movements,'add').mockRejectedValueOnce(new Error('disk full'));await expect(receiveStock({shopId:shop,userId:owner,lines:[{productId:product,qty:2,unitCost:1000,batch:{warehouseId:'store'}}]})).rejects.toThrow();fail.mockRestore();expect(await db.batches.count()).toBe(0);expect(await db.outbox.count()).toBe(0);
});

it('supports manager locations but refuses another selected branch and retains negative valuation',async()=>{
 const manager={...(await db.users.get(owner))!,id:'manager',role:'manager' as const,shop_id:shop};await db.users.add(manager);localStorage.setItem('duuka_user_id',manager.id);await createWarehouse({shopId:shop,userId:manager.id,name:'Manager store',id:'manager-store'});await expect(readWarehouseBalances('other')).rejects.toThrow();
 await receiveStock({shopId:shop,userId:manager.id,lines:[{productId:product,qty:1,unitCost:1000,batch:{warehouseId:'manager-store',code:'NEG'}}]});const batch=(await db.batches.toArray())[0];await db.stock_movements.add({id:'negative-sync',shop_id:shop,product_id:product,batch_id:batch.id,unit_cost:1000,qty_delta:-3,type:'sale',ref_id:'concurrent-sale',user_id:manager.id,created_at:new Date().toISOString(),reason:'Test convergence'});const report=await readWarehouseBalances(shop);expect(report.rows[0]).toMatchObject({quantity:-2,value:-2000});expect(report.totalValue).toBe(-2000);
});
