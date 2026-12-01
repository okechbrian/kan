import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/lib/db";
import { seedDemoData } from "../src/lib/seed";
import { addToOutbox, getSyncCursor, pullSync, pushOutbox } from "../src/lib/sync";
import {GET as photoGet} from "../src/app/api/catalogue/photos/[productId]/route";
import { GET, POST } from "../src/app/api/sync/route";
import * as serverDatabase from "../src/lib/server-db";
import { recordSale } from "../src/lib/sale";
import { createHash } from "node:crypto";
import { setSyncProof } from "../src/lib/sync-proof";

let storage: Map<string, string>;
beforeEach(async () => {
  for (const table of db.tables) await table.clear();
  storage = new Map([["duuka_device_token", "shop-A-token"],["duuka_user_id","owner"]]);
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key,value), removeItem: (key: string) => storage.delete(key) });
  setSyncProof({id:"owner",pin:"5678",shopId:"shop-A"});
});
afterEach(() => { setSyncProof(null); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("audit regression — durable client sync", () => {
  it("does not acknowledge HTTP 200 with zero saved mutations or a legacy response", async () => {
    await addToOutbox("customers","c","insert",{id:"c"});
    vi.stubGlobal("fetch",vi.fn(async () => new Response(JSON.stringify({applied:0}),{status:200})));
    expect(await pushOutbox()).toEqual({pushed:0,failed:1});
    expect((await db.outbox.toArray())[0].synced_at).toBeNull();
  });
  it("acknowledges only explicitly accepted mutation IDs", async () => {
    await addToOutbox("customers","one","insert",{id:"one"});
    await addToOutbox("customers","two","insert",{id:"two"});
    const rows = await db.outbox.toArray();
    vi.stubGlobal("fetch",vi.fn(async () => new Response(JSON.stringify({protocol:2,acknowledged:[rows[0].id,"unsubmitted-id"]}),{status:200})));
    expect(await pushOutbox()).toEqual({pushed:1,failed:1});
    expect((await db.outbox.get(rows[1].id))?.synced_at).toBeNull();
  });
  it("keeps all pending entries on a network failure", async () => {
    await addToOutbox("sales","sale","insert",{id:"sale"});
    vi.stubGlobal("fetch",vi.fn(async () => {throw new Error("Offline");}));
    expect(await pushOutbox()).toEqual({pushed:0,failed:1});
    expect((await db.outbox.toArray())[0].synced_at).toBeNull();
  });
  it("keeps a credit sale intact after 503 and retries the same durable mutations", async () => {
    vi.stubGlobal("navigator", {onLine:false});
    await seedDemoData();
    const shop=(await db.shops.toArray())[0], owner=(await db.users.toArray())[0], product=(await db.products.toArray())[0];
    await db.shifts.add({id:"shift",shop_id:shop.id,user_id:owner.id,opened_at:new Date().toISOString(),closed_at:null,opening_float:50000,counted_cash:null,expected_cash:null,variance:null,status:"open"});
    await db.customers.add({id:"customer",shop_id:shop.id,name:"Customer",phone:"",notes:"",balance:0,server_updated_at:new Date().toISOString()});
    await db.outbox.clear();
    await recordSale({shopId:shop.id,shiftId:"shift",userId:owner.id,customerId:"customer",lines:[{productId:product.id,qty:1,unitPrice:5000,overrideReason:"Agreed fixture price"}],tenders:[{method:"credit",amount:5000}]});
    const pending=await db.outbox.toArray();
    const requests:unknown[]=[];
    vi.stubGlobal("fetch",vi.fn(async (_url:unknown, options:any) => {
      const mutations=JSON.parse(options.body).mutations;
      requests.push(mutations);
      return requests.length===1 ? new Response(JSON.stringify({error:"temporarily unavailable"}),{status:503}) : new Response(JSON.stringify({protocol:2,acknowledged:mutations.map((m:any)=>m.id)}));
    }));
    expect(await pushOutbox()).toEqual({pushed:0,failed:pending.length});
    expect(await db.outbox.toArray()).toEqual(pending);
    expect(await pushOutbox()).toEqual({pushed:pending.length,failed:0});
    expect(requests[1]).toEqual(requests[0]);
    expect(await db.sales.count()).toBe(1);
    expect(await db.deni_ledger.count()).toBe(1);
    expect((await db.customers.get("customer"))?.balance).toBe(5000);
    expect((await db.products.get(product.id))?.stock_qty).toBe(product.stock_qty-1);
  });
  it("preserves write order at equal timestamps and never splits a local transaction", async () => {
    const rows=Array.from({length:1002},(_,index)=>({id:`event-${String(1002-index).padStart(4,"0")}`,table:"customers",row_id:"customer",op:"update" as const,payload:JSON.stringify({id:"customer",name:`Edit ${index}`}),created_at:"2026-11-26T09:00:00Z",synced_at:null,sequence:index+1,batch_id:index<501?"first-transaction":"second-transaction"}));
    await db.outbox.bulkAdd(rows);
    const fetcher=vi.fn(async (_url:unknown,options:any)=>{
      const sent=JSON.parse(options.body).mutations;
      expect(sent[0].payload.name).toBe("Edit 0");expect(sent.at(-1).payload.name).toBe("Edit 500");
      return new Response(JSON.stringify({protocol:2,acknowledged:sent.map((m:any)=>m.id)}));
    });
    vi.stubGlobal("fetch",fetcher);
    expect(await pushOutbox()).toEqual({pushed:501,failed:0});
    expect(await db.outbox.filter((row)=>row.synced_at===null).count()).toBe(501);
  }, 30000); // Fake IndexedDB cursor iteration is slow on the Windows runner.
  it("bounds image-sized payloads by bytes without splitting transaction groups",async()=>{
    const rows=Array.from({length:20},(_,i)=>({id:`image-event-${i}`,table:"customers",row_id:`image-row-${i}`,op:"insert" as const,payload:JSON.stringify({id:`image-row-${i}`,notes:"x".repeat(80000)}),created_at:new Date().toISOString(),synced_at:null,sequence:i+1,batch_id:`image-group-${Math.floor(i/2)}`}));await db.outbox.bulkAdd(rows);
    let sent:any[]=[];vi.stubGlobal("fetch",vi.fn(async(_url:unknown,options:any)=>{expect(new TextEncoder().encode(options.body).length).toBeLessThanOrEqual(1000000);sent=JSON.parse(options.body).mutations;return new Response(JSON.stringify({protocol:2,acknowledged:sent.map(m=>m.id)}));}));
    await pushOutbox();expect(sent.length).toBeGreaterThan(0);expect(sent.length).toBeLessThan(rows.length);expect(sent.length%2).toBe(0);expect(await db.outbox.filter(row=>row.synced_at===null).count()).toBe(rows.length-sent.length);
  });
  it("rolls back a malformed pull and does not advance its cursor", async () => {
    await seedDemoData(); await db.outbox.clear();
    const product = (await db.products.toArray())[0];
    storage.set("duuka_sync_cursor","old-cursor");
    vi.stubGlobal("fetch",vi.fn(async () => new Response(JSON.stringify({protocol:2,shop_id:product.shop_id,new_cursor:"new-cursor",rows:{products:[{...product,name:"Should not commit"},{id:7,shop_id:product.shop_id}]}}))));
    expect(await pullSync()).toBeNull();
    expect((await db.products.get(product.id))?.name).toBe(product.name);
    expect(getSyncCursor()).toBe("old-cursor");
    expect(await db.outbox.count()).toBe(0);
  });
  it("does not overwrite unsent edits or echo pulled rows into the outbox", async () => {
    await seedDemoData(); await db.outbox.clear();
    const product = (await db.products.toArray())[0];
    await db.products.update(product.id,{name:"Unsent local edit"});
    const count = await db.outbox.count();
    vi.stubGlobal("fetch",vi.fn(async () => new Response(JSON.stringify({protocol:2,shop_id:product.shop_id,new_cursor:"new-cursor",rows:{products:[{...product,name:"Old remote edit"}]}}))));
    expect(await pullSync()).not.toBeNull();
    expect((await db.products.get(product.id))?.name).toBe("Unsent local edit");
    expect(await db.outbox.count()).toBe(count);
  });
});

/** Exercise the real route and Prisma transaction boundary with a rollback-capable store. */
function serverFixture(role = "owner") {
  vi.stubEnv("DATABASE_URL","postgresql://test.invalid/audit");
  let records: Record<string, Map<string, any>> = {};
  const tables = ["shop","user","product","customer","shift","sale","saleLine","tender","stockMovement","deniLedger","cashMovement","expense","warehouse","batch","auditEvent"];
  for (const table of tables) records[table] = new Map();
  records.shop.set("shop-A",{id:"shop-A",business_id:"business-A",active:true});
  records.shop.set("shop-B",{id:"shop-B",business_id:"business-B",active:true});
  records.user.set("owner",{id:"owner",business_id:"business-A",shop_id:role==="owner"?null:"shop-A",role,active:true,pin_hash:createHash("sha256").update("duuka-v1:5678").digest("hex")});
  const tx: any = {};
  const matches = (row: any, where: any) => Object.entries(where ?? {}).every(([key,value]: any) => key === "OR" ? value.some((clause: any) => matches(row,clause)) : typeof value === "object" && value !== null && "in" in value ? value.in.includes(row[key]) : row[key] === value);
  for (const table of tables) tx[table] = {
    findUnique:vi.fn(async ({where,include}:any) => {
      const row=records[table].get(where.id);
      if(!row) return null;
      if(table === "sale" && include) return {...row,tenders:Array.from(records.tender.values()).filter((t) => t.sale_id === row.id),sale_lines:Array.from(records.saleLine.values()).filter((l) => l.sale_id === row.id)};
      return row;
    }),
    findMany:vi.fn(async ({where,include}:any) => Array.from(records[table].values()).filter((row) => matches(row,where)).map((row) => table === "sale" && include ? {...row,tenders:Array.from(records.tender.values()).filter((t) => t.sale_id === row.id),sale_lines:Array.from(records.saleLine.values()).filter((line) => line.sale_id === row.id)} : row)),
    count:vi.fn(async ({where}:any) => Array.from(records[table].values()).filter(row=>matches(row,where)).length),
    create:vi.fn(async ({data}:any) => {if(records[table].has(data.id)) throw new Error("Duplicate"); records[table].set(data.id,data);return data;}),
    createMany:vi.fn(async ({data}:any) => {for(const row of data){if(records[table].has(row.id))throw new Error("Duplicate");records[table].set(row.id,row);}return {count:data.length};}),
    upsert:vi.fn(async ({where,create,update}:any) => {const row=records[table].has(where.id)?{...records[table].get(where.id),...update}:create;records[table].set(where.id,row);return row;}),
    update:vi.fn(async ({where,data}:any) => {const row={...records[table].get(where.id),...data};records[table].set(where.id,row);return row;}),
    updateMany:vi.fn(async ({where,data}:any) => {for(const [id,row] of Array.from(records[table])) if(matches(row,where)) records[table].set(id,{...row,...data});}),
  };
  tx.deniLedger.groupBy = vi.fn(async ({where}:any) => {
    const sums = new Map<string, number>();
    for (const row of Array.from(records.deniLedger.values())) if (matches(row, where)) sums.set(row.customer_id, (sums.get(row.customer_id) ?? 0) + row.amount);
    return Array.from(sums, ([customer_id, amount]) => ({customer_id, _sum: {amount}}));
  });
  tx.subscription = {findFirst:vi.fn(async()=>({plan:"basic"}))};
  tx.auditEvent = {...tx.auditEvent,count:vi.fn(async()=>0)};
  tx.device = {findUnique:vi.fn(async ({where}:any) => where.token === "shop-A-token" ? {id:"device-A",shop_id:"shop-A",shop:records.shop.get("shop-A")} : null)};
  const prisma = {...tx,$disconnect:vi.fn(async () => {}),$transaction:vi.fn(async (callback:any) => {
    const before = structuredClone(records);
    try{return await callback(tx);}catch(error){records=before;throw error;}
  })};
  vi.spyOn(serverDatabase,"getServerDb").mockReturnValue(prisma as any);
  const request = (mutations:any[], actor:unknown={id:"owner",pin:"5678"}) => new Request("http://localhost/api/sync",{method:"POST",headers:{authorization:"Bearer shop-A-token"},body:JSON.stringify({mutations,actor})});
  const mutation = (table:string,row_id:string,payload:any,id=row_id) => ({id,table,row_id,op:"insert",payload});
  return {tx,prisma,request,mutation,records:() => records};
}

describe("audit regression — server authorization and commit acknowledgements", () => {
  it("requires current actor proof, records bad attempts and enforces the server lockout", async () => {
    const f=serverFixture();
    expect((await POST(f.request([],null))).status).toBe(401);
    expect((await POST(f.request([],{id:"owner",pin:"0000"}))).status).toBe(401);
    expect(f.tx.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.tx.auditEvent.create.mock.calls)).not.toContain("0000");
    f.tx.auditEvent.count.mockResolvedValueOnce(5);
    expect((await POST(f.request([]))).status).toBe(429);
  });
  it.each(["attendant","manager"])("denies %s staff administration and forged owner attribution", async(role)=>{
    const f=serverFixture(role);
    const changes=[f.mutation("users","new",{business_id:"business-A",shop_id:"shop-A",name:"New",role:"attendant",pin_hash:"hash",active:true}),f.mutation("cash_movements","draw",{shop_id:"shop-A",user_id:"owner",shift_id:"shift",type:"draw",amount:1000}),f.mutation("stock_movements","void",{shop_id:"shop-A",user_id:"someone-else",type:"void"})];
    for(const m of changes) expect((await POST(f.request([m]))).status).toBe(403);
    expect(f.records().user.size).toBe(1);
  });
  it("allows manager product changes but denies attendant changes",async()=>{
    const product={shop_id:"shop-A",name:"Sugar",unit:"kg",selling_price:5000,buying_price:4000};
    for(const role of ["manager","attendant"]){const f=serverFixture(role);expect((await POST(f.request([f.mutation("products","p",product)]))).status).toBe(role==="manager"?200:403);}
  });
  it("enforces catalogue validation, code reservation, variant scope and historical unit locking",async()=>{
    const f=serverFixture();const product={id:"base",shop_id:"shop-A",name:"Shirt",unit:"pc",selling_price:15000,buying_price:10000,sku_code:"SHIRT",barcode:"5901234567890",active:true};f.records().product.set("base",product);
    f.records().product.set("foreign",{...product,id:"foreign",shop_id:"shop-B"});
    for(const patch of [{photo_url:"javascript:alert(1)"},{reorder_level:-1},{unit:"unapproved"}]){const response=await POST(f.request([f.mutation("products","new",{...product,id:"new",sku_code:"NEW",barcode:"",...patch})]));expect(response.status).toBe(400);expect((await response.json()).acknowledged).toBeUndefined();}
    expect((await POST(f.request([f.mutation("products","duplicate",{...product,id:"duplicate"})]))).status).toBe(409);
    expect((await POST(f.request([f.mutation("products","variant",{...product,id:"variant",sku_code:"VARIANT",barcode:"",variant_of_id:"foreign",variant_label:"Blue"})]))).status).toBe(403);
    f.records().stockMovement.set("opening",{id:"opening",product_id:"base",shop_id:"shop-A",qty_delta:2});
    expect((await POST(f.request([{...f.mutation("products","base",{...product,unit:"kg"}),op:"update"}]))).status).toBe(409);
    expect(f.records().product.get("base").unit).toBe("pc");expect(f.records().product.size).toBe(2);
  });
  it("locks a unit when the same sync batch also introduces stock history",async()=>{
    const f=serverFixture();const product={shop_id:"shop-A",name:"Pack",unit:"pc",selling_price:5000,buying_price:4000};
    const response=await POST(f.request([f.mutation("products","pack",product,"create-pack"),f.mutation("stock_movements","pack-opening",{shop_id:"shop-A",product_id:"pack",user_id:"owner",type:"receive",qty_delta:2},"opening-pack"),{...f.mutation("products","pack",{...product,unit:"kg"},"edit-pack"),op:"update"}]));
    expect(response.status).toBe(409);expect((await response.json()).acknowledged).toBeUndefined();expect(f.records().product.has("pack")).toBe(false);
  });
  it("requires a matching immutable batch receipt and ignores uploaded batch quantities",async()=>{
    const f=serverFixture(),at="2026-11-30T12:00:00.000Z",product={shop_id:"shop-A",name:"Batch milk",unit:"pc",selling_price:5000,buying_price:2000,expiry_tracked:true},batch={shop_id:"shop-A",product_id:"batch-product",warehouse_id:null,quantity:999,ledger_tracked:true,receive_id:"receipt",batch_code:"LOT",unit_cost:2000,manufactured_date:"2026-11-01",expiry_date:"2026-12-01",created_at:at},movement={shop_id:"shop-A",product_id:"batch-product",batch_id:"lot",type:"receive",qty_delta:2,unit_cost:2000,ref_id:"receipt",user_id:"owner",reason:"Receive",created_at:at};
    const p=f.mutation("products","batch-product",product),b=f.mutation("batches","lot",batch),m=f.mutation("stock_movements","receipt-row",movement);
    expect((await POST(f.request([p,b]))).status).toBe(409);expect(f.records().batch.size).toBe(0);
    expect((await POST(f.request([p,b,m]))).status).toBe(200);expect(f.records().batch.get("lot").quantity).toBe(2);
    expect((await POST(f.request([{...b,op:"update",payload:{...batch,quantity:777}}]))).status).toBe(200);expect(f.records().batch.get("lot").quantity).toBe(2);
    expect((await POST(f.request([{...b,op:"update",payload:{...batch,unit_cost:100}}]))).status).toBe(409);expect(f.records().batch.get("lot").unit_cost).toBe(2000);
  });
  it("rejects forged lot costs, expired allocation and cross-branch lot references without acknowledgements",async()=>{
    for(const kind of ['cost','expired','foreign']){
     const f=serverFixture(),at="2026-11-30T12:00:00.000Z";f.records().product.set('p',{id:'p',shop_id:'shop-A',name:'Milk',unit:'pc',buying_price:2000,selling_price:5000});f.records().shift.set('shift',{id:'shift',shop_id:'shop-A',user_id:'owner',status:'open',opening_float:0});
     f.records().batch.set('b',{id:'b',shop_id:kind==='foreign'?'shop-B':'shop-A',product_id:'p',quantity:2,ledger_tracked:true,receive_id:'r',batch_code:'LOT',unit_cost:2000,manufactured_date:null,expiry_date:new Date(kind==='expired'?'2026-11-29':'2026-12-01'),created_at:new Date(at)});f.records().stockMovement.set('r',{id:'r',shop_id:'shop-A',product_id:'p',batch_id:'b',type:'receive',qty_delta:2,unit_cost:2000,ref_id:'r',user_id:'owner',created_at:new Date(at)});
     const response=await POST(f.request([f.mutation('sales','s',{shop_id:'shop-A',shift_id:'shift',user_id:'owner',customer_id:null,status:'completed',total:5000,created_at:at,void_reason:'',note:''}),f.mutation('sale_lines','l',{sale_id:'s',product_id:'p',batch_id:'b',qty:1,unit_price:5000,line_total:5000,buying_price_snapshot:kind==='cost'?1:2000}),f.mutation('tenders','t',{sale_id:'s',method:'cash',amount:5000,amount_tendered:5000,change:0}),f.mutation('stock_movements','sm',{shop_id:'shop-A',product_id:'p',batch_id:'b',type:'sale',qty_delta:-1,unit_cost:2000,ref_id:'s',user_id:'owner',reason:'',created_at:at})]));expect([403,409]).toContain(response.status);expect((await response.json()).acknowledged).toBeUndefined();expect(f.records().sale.size).toBe(0);expect(f.records().batch.get('b').quantity).toBe(2);
    }
  });
  it("keeps uploaded image bytes out of snapshots and serves them only to the paired branch",async()=>{
    const f=serverFixture();const image="data:image/jpeg;base64,/9j/AAAA";
    const product={id:"photo",shop_id:"shop-A",name:"Photo product",unit:"pc",selling_price:5000,buying_price:4000,photo_url:image};
    expect((await POST(f.request([f.mutation("products","photo",product)]))).status).toBe(200);
    const stored=f.records().product.get("photo");expect(stored.photo_data).toBe(image);expect(stored.photo_url).toMatch(/^\/api\/catalogue\/photos\/photo\?v=/);
    const snapshot=await GET(new Request("http://localhost/api/sync",{headers:{authorization:"Bearer shop-A-token"}}));const data=await snapshot.json();expect(data.rows.products[0].photo_data).toBeUndefined();expect(JSON.stringify(data)).not.toContain(image);
    const clone={...product,id:"clone",photo_url:stored.photo_url,sku_code:"CLONE",variant_of_id:"photo",variant_label:"Copy"};expect((await POST(f.request([f.mutation("products","clone",clone)]))).status).toBe(200);expect(f.records().product.get("clone").photo_data).toBe(image);
    const url="http://localhost"+stored.photo_url;
    const allowed=await photoGet(new Request(url,{headers:{authorization:"Bearer shop-A-token"}}),{params:{productId:"photo"}});expect(allowed.status).toBe(200);expect((await allowed.json()).image).toBe(image);
    expect((await photoGet(new Request(url),{params:{productId:"photo"}})).status).toBe(401);
    f.records().product.set("foreign-photo",{...stored,id:"foreign-photo",shop_id:"shop-B"});expect((await photoGet(new Request(url,{headers:{authorization:"Bearer shop-A-token"}}),{params:{productId:"foreign-photo"}})).status).toBe(404);
    expect((await POST(f.request([{...f.mutation("products","photo",{...product,photo_url:"",__changed_fields:["photo_url"]}),op:"update"}]))).status).toBe(200);expect(f.records().product.get("photo").photo_data).toBe("");
  });
  it("keeps a new SKU pending when the business active-SKU quota is full",async()=>{
    const f=serverFixture();for(let i=0;i<500;i++)f.records().product.set(`p${i}`,{id:`p${i}`,shop_id:"shop-A",active:true,barcode:"",sku_code:`P${i}`});
    const response=await POST(f.request([f.mutation("products","new",{shop_id:"shop-A",name:"New",unit:"pc",selling_price:5000,buying_price:4000,active:true})]));expect(response.status).toBe(409);expect((await response.json()).acknowledged).toBeUndefined();expect(f.records().product.size).toBe(500);
  });
  it("rejects stock adjustments disguised as an attendant sale",async()=>{
    const f=serverFixture("attendant");
    f.records().product.set("p",{id:"p",shop_id:"shop-A"});
    for(const payload of [{qty_delta:5,ref_id:""},{qty_delta:-1,ref_id:""},{qty_delta:-1,ref_id:"missing"}]){
      const response=await POST(f.request([f.mutation("stock_movements","forged",{shop_id:"shop-A",user_id:"owner",product_id:"p",type:"sale",created_at:"2026-11-29T09:00:00Z",reason:"",...payload})]));
      expect([400,403]).toContain(response.status);
    }
    expect(f.records().stockMovement.size).toBe(0);
  });
  it("leaves customer balances alone when a batch does not change credit", async () => {
    const f = serverFixture();
    f.records().customer.set("existing", {id:"existing",shop_id:"shop-A",balance:12000});
    f.records().deniLedger.set("old",{id:"old",shop_id:"shop-A",customer_id:"existing",amount:12000});
    expect((await POST(f.request([f.mutation("products","p",{shop_id:"shop-A",name:"Sugar",unit:"kg",selling_price:5000,buying_price:4000})]))).status).toBe(200);
    expect(f.records().customer.get("existing").balance).toBe(12000);
    expect(f.tx.deniLedger.groupBy).not.toHaveBeenCalled();
    expect(f.tx.customer.updateMany).not.toHaveBeenCalled();
  });
  it("recomputes only touched customers from their full ledger, including replay and net-zero credit", async () => {
    const f = serverFixture();
    f.records().user.set("owner",{...f.records().user.get("owner"),id:"owner",business_id:"business-A",shop_id:null,role:"owner",active:true});
    f.records().customer.set("touched",{id:"touched",shop_id:"shop-A",balance:9000});
    f.records().customer.set("untouched",{id:"untouched",shop_id:"shop-A",balance:7000});
    f.records().deniLedger.set("unrelated",{id:"unrelated",shop_id:"shop-A",customer_id:"untouched",amount:7000});
    f.records().deniLedger.set("old",{id:"old",shop_id:"shop-A",customer_id:"touched",amount:9000});
    const m=f.mutation("deni_ledger","collection",{shop_id:"shop-A",customer_id:"touched",type:"collection",amount:-9000,sale_id:"",user_id:"owner",created_at:"2026-11-26T09:00:00Z",note:""});
    for(let i=0;i<2;i++) expect((await POST(f.request([m]))).status).toBe(200);
    expect(f.records().customer.get("touched").balance).toBe(0);
    expect(f.records().customer.get("untouched").balance).toBe(7000);
    expect(f.tx.deniLedger.groupBy).toHaveBeenCalledWith({by:["customer_id"],where:{shop_id:"shop-A",customer_id:{in:["touched"]}},_sum:{amount:true}});
    expect(f.tx.customer.updateMany).not.toHaveBeenCalled();
  });
  it("rejects cross-shop device/token creation and business mutations", async () => {
    const f = serverFixture();
    for(const table of ["devices","businesses","accounts","outbox"]) {
      const result=await POST(f.request([f.mutation(table,"evil",{shop_id:"shop-B",token:"chosen-token"})]));
      expect(result.status).toBe(400);
      expect(await result.json()).not.toHaveProperty("acknowledged");
    }
  });
  it("rejects foreign shops, forged parent relationships, and existing foreign user IDs", async () => {
    const f=serverFixture();
    f.records().user.set("foreign-user",{id:"foreign-user",business_id:"business-B",shop_id:"shop-B",role:"attendant"});
    const cases=[f.mutation("shops","shop-B",{business_id:"business-A"}),f.mutation("users","foreign-user",{business_id:"business-A",shop_id:"shop-A",role:"attendant"}),f.mutation("tenders","t",{sale_id:"foreign-sale"})];
    for(const m of cases) expect((await POST(f.request([m]))).status).toBe(403);
    expect(f.records().user.get("foreign-user").business_id).toBe("business-B");
  });
  it("acknowledges committed rows and treats duplicate inserts as idempotent", async () => {
    const f=serverFixture();
    const m=f.mutation("customers","customer-A",{shop_id:"shop-A",name:"Mary",phone:"",notes:"",balance:0});
    for(let i=0;i<2;i++) {
      const response=await POST(f.request([m]));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({protocol:2,acknowledged:[m.id]});
    }
    expect(f.records().customer.size).toBe(1);
  });
  it("persists a balanced sale atomically and rejects a second device's duplicate void", async () => {
    const f=serverFixture();
    f.records().user.set("owner",{...f.records().user.get("owner"),id:"owner",business_id:"business-A",shop_id:null,role:"owner",active:true});
    f.records().product.set("product",{id:"product",shop_id:"shop-A",selling_price:5000});
    f.records().shift.set("shift",{id:"shift",shop_id:"shop-A"});
    const sale={shop_id:"shop-A",shift_id:"shift",user_id:"owner",customer_id:null,total:5000,status:"completed",void_reason:"",note:"",created_at:"2026-11-26T09:00:00Z"};
    const batch=[f.mutation("sales","sale",sale),f.mutation("sale_lines","line",{sale_id:"sale",product_id:"product",qty:1,unit_price:5000,line_total:5000,buying_price_snapshot:4000}),f.mutation("tenders","tender",{sale_id:"sale",method:"cash",amount:5000,amount_tendered:5000,change:0})];
    for(let i=0;i<2;i++) expect((await POST(f.request(batch))).status).toBe(200);
    expect(f.records().sale.size).toBe(1);
    const voidBatch=[{...f.mutation("sales","sale",{...sale,status:"voided",void_reason:"Return"},"void-event"),op:"void"},f.mutation("stock_movements","reversal",{shop_id:"shop-A",product_id:"product",type:"void",qty_delta:1,reason:"Return",user_id:"owner",created_at:"2026-11-26T10:00:00Z",ref_id:"sale"})];
    expect((await POST(f.request(voidBatch))).status).toBe(200);
    expect((await POST(f.request(voidBatch))).status).toBe(200);
    const otherDevice=[voidBatch[0],{...voidBatch[1],id:"other-event",row_id:"different-reversal"}];
    expect((await POST(f.request(otherDevice))).status).toBe(409);
    expect(f.records().stockMovement.size).toBe(1);
  });
  it("rolls back the entire batch and sends no acknowledgement on a database failure", async () => {
    const f=serverFixture();
    f.tx.customer.createMany.mockImplementationOnce(async ({data}:any) => {f.records().customer.set(data[0].id,data[0]);throw new Error("Database unavailable");});
    const result=await POST(f.request([f.mutation("customers","one",{shop_id:"shop-A",name:"One"}),f.mutation("customers","two",{shop_id:"shop-A",name:"Two"})]));
    expect(result.status).toBe(409);
    expect(await result.json()).not.toHaveProperty("acknowledged");
    expect(f.records().customer.size).toBe(0);
  });
  it("reports a serializable write conflict as retryable without acknowledging writes", async () => {
    const f=serverFixture();
    f.tx.customer.createMany.mockImplementationOnce(async ({data}:any) => {f.records().customer.set(data[0].id,data[0]);throw Object.assign(new Error("Concurrent write"),{code:"P2034"});});
    const mutation=f.mutation("customers","one",{shop_id:"shop-A",name:"One"});
    const failed=await POST(f.request([mutation]));
    expect(failed.status).toBe(503);
    expect(await failed.json()).not.toHaveProperty("acknowledged");
    expect(f.records().customer.size).toBe(0);
    const retry=await POST(f.request([mutation]));expect(retry.status).toBe(200);
    expect((await retry.json()).acknowledged).toEqual([mutation.id]);
    expect(f.records().customer.size).toBe(1);
  });
  it("applies only changed catalogue fields so receiving cannot undo a newer name", async () => {
    const f=serverFixture();
    f.records().product.set("p",{id:"p",shop_id:"shop-A",name:"New remote name",selling_price:5000,buying_price:4000});
    const response=await POST(f.request([{...f.mutation("products","p",{shop_id:"shop-A",name:"Stale local name",selling_price:5000,buying_price:4500,__changed_fields:["buying_price"]}),op:"update"}]));
    expect(response.status).toBe(200);expect(f.records().product.get("p").name).toBe("New remote name");expect(f.records().product.get("p").buying_price).toBe(4500);
  });
  it("pulls old voids and closed shifts on every snapshot without invalid timestamp filters", async () => {
    const f=serverFixture();
    f.records().shift.set("old-shift",{id:"old-shift",shop_id:"shop-A",opened_at:new Date("2026-01-01"),status:"closed"});
    const response=await GET(new Request("http://localhost/api/sync?since=2026-11-25T00:00:00Z",{headers:{authorization:"Bearer shop-A-token"}}));
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.rows.shifts[0].status).toBe("closed");
    expect(f.tx.shift.findMany).toHaveBeenCalledWith({where:{shop_id:"shop-A"}});
    expect(body.rows.shops.every((s:any) => s.id === "shop-A")).toBe(true);
  });
  it("validates location names, retries and roles without changing stock",async()=>{
    const f=serverFixture(),payload={shop_id:'shop-A',name:'Back store',active:true,created_at:'2026-11-30T09:00:00.000Z'},m=f.mutation('warehouses','store',payload);
    expect((await POST(f.request([m]))).status).toBe(200);expect((await POST(f.request([m]))).status).toBe(200);expect(f.records().warehouse.size).toBe(1);
    const duplicate=await POST(f.request([f.mutation('warehouses','duplicate',{...payload,name:'back STORE'})]));expect(duplicate.status).toBe(409);expect(await duplicate.json()).not.toHaveProperty('acknowledged');
    const bad=await POST(f.request([f.mutation('warehouses','bad',{...payload,name:' '})]));expect(bad.status).toBe(400);
    const employee=serverFixture('attendant');expect((await POST(employee.request([employee.mutation('warehouses','denied',payload)]))).status).toBe(403);
    expect(f.records().stockMovement.size).toBe(0);
  });
  it("rejects a foreign location on a new batch before creating its receipt",async()=>{
    const f=serverFixture();f.records().warehouse.set('foreign',{id:'foreign',shop_id:'shop-B',name:'Private',active:true});f.records().product.set('p',{id:'p',shop_id:'shop-A'});
    const result=await POST(f.request([f.mutation('batches','b',{shop_id:'shop-A',product_id:'p',warehouse_id:'foreign',ledger_tracked:true,receive_id:'r',batch_code:'B',unit_cost:1000,created_at:'2026-11-30T09:00:00.000Z'})]));expect(result.status).toBe(403);expect(await result.json()).not.toHaveProperty('acknowledged');expect(f.records().batch.size).toBe(0);
  });

});
