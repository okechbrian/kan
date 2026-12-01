import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {receiveStock,adjustStock} from "../src/lib/stock";
import {recordSale,voidSale} from "../src/lib/sale";
import {exportBackup,importBackup} from "../src/lib/backup";
let shop:string,owner:string,product:string;
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('window',{dispatchEvent:vi.fn()});vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));for(const table of db.tables)await table.clear();await seedDemoData();shop=(await db.shops.toArray())[0].id;owner=(await db.users.toArray())[0].id;localStorage.setItem('duuka_shop_id',shop);localStorage.setItem('duuka_user_id',owner);product='batch-product';await db.products.add({id:product,shop_id:shop,name:'Batch milk',unit:'pc',sku_code:'BATCH-MILK',selling_price:5000,buying_price:3000,stock_qty:0,is_fast_mover:true,photo_url:'',active:true,server_updated_at:new Date().toISOString()});await db.shifts.add({id:'batch-shift',shop_id:shop,user_id:owner,status:'open',opening_float:0,counted_cash:null,expected_cash:null,variance:null,opened_at:new Date().toISOString(),closed_at:null});await db.outbox.clear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('restores synced purchase receipts and original returns without re-queuing server postings',async()=>{
 const at=new Date().toISOString();await db.batches.add({id:'buy:example:lot:0',shop_id:shop,product_id:product,warehouse_id:null,ledger_tracked:true,cost_estimated:false,receive_id:'buy:example',batch_code:'Purchase lot',unit_cost:1234,quantity:999,expiry_date:null,manufactured_date:null,created_at:at});
 await db.stock_movements.bulkAdd([{id:'buy:example:movement:0',shop_id:shop,product_id:product,batch_id:'buy:example:lot:0',unit_cost:1234,type:'receive',qty_delta:3,ref_id:'buy:example',user_id:owner,created_at:at,reason:'Transfer received'},{id:'buy:returned:movement:0',shop_id:shop,product_id:product,batch_id:'buy:example:lot:0',unit_cost:1234,type:'purchase_return',qty_delta:-1,ref_id:'buy:returned',user_id:owner,created_at:at,reason:'Next shipment'}]);await db.outbox.clear();
 const backup=await exportBackup();expect(backup.pending).toHaveLength(0);await importBackup(backup);expect(await db.outbox.count()).toBe(0);expect(await db.batches.get('buy:example:lot:0')).toMatchObject({quantity:2,cost_estimated:false});expect((await db.products.get(product))?.stock_qty).toBe(2);
 backup.batches[0].cost_estimated='false';await expect(importBackup(backup)).rejects.toThrow('estimate');expect((await db.batches.get('buy:example:lot:0'))?.cost_estimated).toBe(false);
});
