import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { db } from "../src/lib/db";
import { seedDemoData } from "../src/lib/seed";
import { exportBackup, importBackup, validateBackup } from "../src/lib/backup";
import { recordSale } from "../src/lib/sale";
import { getSyncProof, setSyncProof } from "../src/lib/sync-proof";
import { pullSync, setDeviceToken } from "../src/lib/sync";
import { SYNC_TABLES } from "../src/lib/sync-tables";
import { setSession } from "../src/lib/session";

beforeEach(async () => {
 const values=new Map<string,string>();
 vi.stubGlobal("localStorage",{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)});
 vi.stubGlobal("window",{dispatchEvent:vi.fn()});
 for(const table of db.tables)await table.clear();
 await seedDemoData();
});
afterEach(()=>{setSyncProof(null);vi.unstubAllGlobals();vi.restoreAllMocks();});
async function books(){
 const shop=(await db.shops.toArray())[0],owner=(await db.users.toArray())[0],product=(await db.products.toArray())[0];
 await db.outbox.clear();
 await db.shifts.add({id:"shift",shop_id:shop.id,user_id:owner.id,status:"open",opened_at:new Date().toISOString(),closed_at:null,opening_float:50000,counted_cash:null,expected_cash:null,variance:null});
 await recordSale({shopId:shop.id,userId:owner.id,shiftId:"shift",lines:[{productId:product.id,qty:2,unitPrice:5000,overrideReason:"Agreed fixture price"}],tenders:[{method:"cash",amount:10000}]});
 return {shop,owner,product};
}
describe("backup recovery",()=>{
 it("restores exact pending IDs, order and groups without requeuing already synced books",async()=>{
  await books();const pending=await db.outbox.toArray();const backup=await exportBackup();
  expect(backup.version).toBe(3);expect(backup.pending).toEqual(pending);
  for(const table of db.tables)await table.clear();
  await importBackup(backup);expect(await db.outbox.toArray()).toEqual(pending);expect(await db.sales.count()).toBe(1);
  await importBackup(backup);expect(await db.outbox.toArray()).toEqual(pending);expect(await db.sales.count()).toBe(1);
 });
 it("clears old credentials and PIN proof only after successful restore",async()=>{
  const {shop,owner}=await books();const backup=await exportBackup();
  await setSession(owner.id,shop.id,"1234");
  for(const key of ["duuka_device_token","duuka_sync_cursor","duuka_paired_shop_id","kan_cloud_pair_device_id"])localStorage.setItem(key,"old");
  await importBackup(backup);
  expect(getSyncProof()).toBeNull();
  for(const key of ["duuka_user_id","duuka_shop_id","duuka_role","duuka_device_token","duuka_sync_cursor","duuka_paired_shop_id","kan_cloud_pair_device_id"])expect(localStorage.getItem(key)).toBeNull();
  expect(await db.devices.count()).toBe(0);
 });
 it("rejects corrupt pending payloads and cross-shop sale references before replacing any books",async()=>{
  await books();const backup=await exportBackup();
  const bad=structuredClone(backup);bad.pending![0].payload="bad json";
  expect(()=>validateBackup(bad)).toThrow();
  const cross=structuredClone(backup);cross.sales[0].shift_id="missing";
  await expect(importBackup(cross)).rejects.toThrow();expect(await db.sales.count()).toBe(1);
  const foreign=structuredClone(backup);foreign.shops.push({...foreign.shops[0],id:"other-shop"});foreign.products[0].shop_id="other-shop";
  await expect(importBackup(foreign)).rejects.toThrow("Foreign backup reference");expect(await db.sales.count()).toBe(1);
 });
 it("rolls back book, device and queue replacement on storage failure",async()=>{
  await books();const backup=await exportBackup(),pending=await db.outbox.toArray();
  const write=vi.spyOn(db.outbox,"bulkAdd").mockRejectedValueOnce(new Error("disk_full"));
  await expect(importBackup(backup)).rejects.toThrow("disk_full");write.mockRestore();
  expect(await db.outbox.toArray()).toEqual(pending);expect(await db.sales.count()).toBe(1);
 });
 it("derives restored stock from ledger and rejects an unbalanced sale before replacement",async()=>{
  const {product}=await books();const backup=await exportBackup();const expected=(await db.products.get(product.id))!.stock_qty;
  const damaged=structuredClone(backup);damaged.sales[0].total+=1;
  await expect(importBackup(damaged)).rejects.toThrow("balance");expect(await db.sales.count()).toBe(1);
  backup.products.find(row=>row.id===product.id).stock_qty=999;
  await importBackup(backup);expect((await db.products.get(product.id))?.stock_qty).toBe(expected);
 });
 it("ignores a cloud response started before restoring books",async()=>{
  const {shop,product}=await books();const backup=await exportBackup();setDeviceToken("old-device");
  let respond!:(response:Response)=>void;
  vi.stubGlobal("fetch",vi.fn(()=>new Promise<Response>(resolve=>{respond=resolve;})));
  const pendingPull=pullSync();
  await importBackup(backup);
  const rows=Object.fromEntries(SYNC_TABLES.map(name=>[name,structuredClone(backup[name])]));rows.products[0].name="Late cloud overwrite";
  respond(new Response(JSON.stringify({protocol:2,shop_id:shop.id,rows,new_cursor:"late"})));
  expect(await pendingPull).toBeNull();expect((await db.products.get(product.id))?.name).toBe(product.name);
 });
 it("atomically refuses fresh-browser restore when books already exist",async()=>{
  await books();const backup=await exportBackup();
  await expect(importBackup(backup,{requireEmpty:true})).rejects.toThrow("already holds books");
  expect(await db.sales.count()).toBe(1);
 });
 it("still accepts legacy v2 snapshots and groups sale cohorts atomically",async()=>{
  await books();const backup=await exportBackup();const legacy={...backup,version:2};delete legacy.pending;
  await importBackup(legacy);const entries=await db.outbox.toArray();
  const sale=(await db.sales.toArray())[0];const cohort=entries.filter(e=>e.row_id===sale.id||JSON.parse(e.payload).sale_id===sale.id||JSON.parse(e.payload).ref_id===sale.id);
  expect(cohort.length).toBeGreaterThanOrEqual(4);expect(new Set(cohort.map(e=>e.batch_id)).size).toBe(1);
 });
});
