import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { db } from "../src/lib/db";
import { seedDemoData } from "../src/lib/seed";
import { saveTillStaff } from "../src/lib/till-staff";
import { getCurrentUser, setSession, requireOwner, requireTillPermission, getSession } from "../src/lib/session";
import { getSyncProof, setSyncProof } from "../src/lib/sync-proof";
import { verifyPin, hashPin } from "../src/lib/pin";
import { receiveStock } from "../src/lib/stock";
import { openTillShift, recordDraw } from "../src/lib/till";
import { pullSync, syncNow } from "../src/lib/sync";
import { hasPermission, canAccessShop } from "../src/lib/platform/access";

let values:Map<string,string>;
beforeEach(async()=>{
  for(const table of db.tables)await table.clear();
  values=new Map();
  vi.stubGlobal("window",{dispatchEvent:vi.fn()});
  vi.stubGlobal("navigator",{onLine:false});
  vi.stubGlobal("sessionStorage",undefined);
  vi.stubGlobal("localStorage",{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
  await seedDemoData();
  const owner=(await db.users.toArray())[0],shop=(await db.shops.toArray())[0];
  await setSession(owner.id,shop.id,"1234");
});
afterEach(()=>{setSyncProof(null);vi.unstubAllGlobals();vi.restoreAllMocks();});
describe("PIN staff lifecycle",()=>{
  it("discards the old proof when another tab changes the shared user identity",()=>{
    expect(getSyncProof()).not.toBeNull();values.set("duuka_user_id","different-user");expect(getSyncProof()).toBeNull();
  });
  it("uses the real business ID and never persists raw PIN proof",async()=>{
    const users=await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"});
    const staff=users.find(u=>u.name==="Amina")!,shop=(await db.shops.toArray())[0];
    expect(staff.business_id).toBe(shop.business_id);
    expect(staff.business_id).not.toBe(shop.id.split("-")[0]);
    expect(await verifyPin("5678",staff.pin_hash)).toBe(true);
    for(const entry of await db.outbox.toArray()) expect(JSON.stringify(JSON.parse(entry.payload))).not.toContain('"pin":');
    expect(Array.from(values.values())).not.toContain("1234");
    expect(getSyncProof()?.pin).toBe("1234");
  });
  it("rejects invalid/duplicate PINs, owner changes, foreign users and stale writes",async()=>{
    await expect(saveTillStaff("create",{name:"Bad",pin:"abcd",role:"attendant"})).rejects.toThrow("digit PIN");
    await expect(saveTillStaff("create",{name:"Duplicate",pin:"1234",role:"attendant"})).rejects.toThrow("different PIN");
    const owner=(await db.users.toArray())[0];
    await expect(saveTillStaff("update",{id:owner.id,active:false})).rejects.toThrow("access denied");
    await db.users.add({...owner,id:"foreign",business_id:"foreign-business",shop_id:"foreign-shop",role:"attendant"});
    await expect(saveTillStaff("update",{id:"foreign",pin:"5678"})).rejects.toThrow("access denied");
    const staff=(await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"})).find(u=>u.name==="Amina")!;
    await expect(saveTillStaff("update",{id:staff.id,active:false,expectedVersion:"old"})).rejects.toThrow("reload");
    expect((await db.users.get(staff.id))?.active).toBe(true);
  });
  it("gives managers branch stock access but keeps staff administration and cash draws owner-only",async()=>{
    const manager=(await saveTillStaff("create",{name:"Manager",pin:"6789",role:"manager"})).find(u=>u.name==="Manager")!;
    await setSession(manager.id,manager.shop_id!,"6789");
    expect((await getCurrentUser())?.role).toBe("manager");
    await requireTillPermission(manager.id,manager.shop_id!,"manage_stock");
    await expect(requireOwner(manager.id)).rejects.toThrow("Owner only");
    await expect(saveTillStaff("create",{name:"Forged",pin:"7890",role:"attendant"})).rejects.toThrow("owner PIN");
    const product=(await db.products.toArray())[0];
    await receiveStock({shopId:manager.shop_id!,userId:manager.id,lines:[{productId:product.id,qty:2,unitCost:4000}]});
    expect((await db.products.get(product.id))?.stock_qty).toBe(product.stock_qty+2);
    await expect(recordDraw({shopId:manager.shop_id!,shiftId:"shift",userId:manager.id,amount:1000,reason:"Denied"})).rejects.toThrow("Owner only");
    expect(hasPermission("attendant","manage_products")).toBe(false);
    expect(hasPermission("manager","view_reports")).toBe(true);
    expect(canAccessShop("unknown","b","b","s","s")).toBe(false);
  });
  it("disables/resets without deleting staff and prevents disabled shift opening",async()=>{
    const staff=(await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"})).find(u=>u.name==="Amina")!;
    let next=(await saveTillStaff("update",{id:staff.id,pin:"8765",expectedVersion:staff.server_updated_at})).find(u=>u.id===staff.id)!;
    expect(await verifyPin("5678",next.pin_hash)).toBe(false);
    expect(await verifyPin("8765",next.pin_hash)).toBe(true);
    next=(await saveTillStaff("update",{id:staff.id,active:false,expectedVersion:next.server_updated_at})).find(u=>u.id===staff.id)!;
    expect(await db.users.get(staff.id)).toBeDefined();
    await expect(saveTillStaff("update",{id:staff.id,active:true,expectedVersion:next.server_updated_at})).rejects.toThrow("new PIN");
    await setSession(staff.id,staff.shop_id!,"8765");
    expect(await getCurrentUser()).toBeNull();
    await expect(openTillShift({userId:staff.id,shopId:staff.shop_id!,openingFloat:0})).rejects.toThrow("access denied");
    expect(await db.shifts.count()).toBe(0);
  });
  it("locks the local session on a remote PIN reset without dropping pending books",async()=>{
    const staff=(await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"})).find(u=>u.name==="Amina")!;
    await db.outbox.clear();
    await setSession(staff.id,staff.shop_id!,"5678");
    values.set("duuka_device_token","token");values.set("duuka_paired_shop_id",staff.shop_id!);
    const replacement={...staff,pin_hash:await hashPin("8765")};
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({protocol:2,shop_id:staff.shop_id,new_cursor:"next",rows:{users:[replacement]}}))));
    expect(await pullSync()).not.toBeNull();
    expect(getSession()).toBeNull();expect(getSyncProof()).toBeNull();
    expect(await db.outbox.count()).toBe(0);
    expect(await verifyPin("8765",(await db.users.get(staff.id))!.pin_hash)).toBe(true);
  });
  it("refreshes a reset PIN with pending work even after page memory proof is lost",async()=>{
    const staff=(await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"})).find(u=>u.name==="Amina")!;
    await db.outbox.clear();await setSession(staff.id,staff.shop_id!,"5678");
    await db.customers.add({id:"pending",shop_id:staff.shop_id!,name:"Unsent contact",phone:"",notes:"",balance:0,server_updated_at:new Date().toISOString()});
    const pending=await db.outbox.toArray();values.set("duuka_device_token","token");values.set("duuka_paired_shop_id",staff.shop_id!);setSyncProof(null);
    const replacement={...staff,pin_hash:await hashPin("8765")};
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({protocol:2,shop_id:staff.shop_id,new_cursor:"next",rows:{users:[replacement],customers:[{...(await db.customers.get("pending")),name:"Old contact"}]}})));
    vi.stubGlobal("navigator",{onLine:true});vi.stubGlobal("fetch",fetcher);
    expect((await syncNow()).failed).toBe(1);
    expect(fetcher.mock.calls).toHaveLength(1);
    expect(await db.outbox.toArray()).toEqual(pending);
    expect((await db.customers.get("pending"))?.name).toBe("Unsent contact");
    expect(await verifyPin("8765",(await db.users.get(staff.id))!.pin_hash)).toBe(true);
  });
  it("does not let an older queued user edit mask a server disable",async()=>{
    const staff=(await saveTillStaff("create",{name:"Amina",pin:"5678",role:"attendant"})).find(u=>u.name==="Amina")!;
    await db.outbox.clear();await setSession(staff.id,staff.shop_id!,"5678");
    await db.users.update(staff.id,{name:"Queued old edit"});const pending=await db.outbox.toArray();
    values.set("duuka_device_token","token");values.set("duuka_paired_shop_id",staff.shop_id!);
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({protocol:2,shop_id:staff.shop_id,new_cursor:"next",rows:{users:[{...staff,active:false}]}}))));
    expect(await pullSync()).not.toBeNull();
    expect((await db.users.get(staff.id))?.active).toBe(false);
    expect(await getCurrentUser()).toBeNull();expect(getSyncProof()).toBeNull();
    expect(await db.outbox.toArray()).toEqual(pending);
  });
});
