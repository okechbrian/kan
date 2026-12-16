import {it,expect,vi,beforeEach} from "vitest";
import {heldFixture} from "./held-fixture";
import {mutateHeldOrder} from "../src/lib/platform/held-orders";
import {applySyncBatch} from "../src/lib/server-sync";
import {authenticateTillActor} from "../src/lib/till-auth";
vi.mock('../src/lib/till-auth',()=>({authenticateTillActor:vi.fn(async(_tx,_scope,a)=>a?.pin==='1234'?{ok:true,actor:{id:a.id,role:a.id==='owner'?'owner':'attendant'}}:{ok:false,status:401,error:'invalid_pin'})}));
vi.mock('../src/lib/server-sync',()=>({SYNC_TRANSACTION_OPTIONS:{},SyncError:class extends Error{},deviceIdentity:vi.fn(async(_db,token)=>token==='device'?{shopId:'shop',businessId:'business',deviceId:'device'}:token==='foreign-device'?{shopId:'foreign-shop',businessId:'foreign-business',deviceId:'foreign-device'}:null),applySyncBatch:vi.fn(async(tx,_identity,rows)=>{const names:any={sales:'sale',sale_lines:'saleLine',tenders:'tender',stock_movements:'stockMovement',deni_ledger:'deniLedger'};for(const m of rows)await tx[names[m.table]].create({data:{id:m.row_id,...m.payload}});return rows.map((m:any)=>m.id);})}));
beforeEach(()=>vi.clearAllMocks());
it("posts the discounted payment and spends points atomically once", async () => {
 const f = setup();
 f.put("sale", { id: "earned", shop_id: "shop", customer_id: "buyer", total: 30000, delivery_fee: 0, status: "completed" });
 await f.post("create", "hold", { customerId: "buyer" });
 const loyalty = { productId: "milk", points: 20 };
 const preview = await f.post("preview", "preview", { loyalty });
 if (!("quote" in preview) || !preview.quote) throw new Error("Expected checkout preview");
 expect(preview.quote.total).toBe(9800);
 const body = { loyalty, shiftId: "shift", reviewHash: preview.quote.reviewHash, confirmed: true,
  tenders: [{ method: "cash", amount: 9800 }] };
 f.fail();
 await expect(f.post("checkout", "checkout", body)).rejects.toThrow("injected");
 expect(f.rows("auditEvent").filter(event => event.action === "loyalty.redeem")).toHaveLength(0);
 await f.post("checkout", "checkout", body);
 expect((await f.post("checkout", "checkout", body)).replayed).toBe(true);
 expect(f.rows("sale").find(sale => sale.id === "held:hold").total).toBe(9800);
 expect(f.rows("tender")[0].amount).toBe(9800);
 expect(f.rows("auditEvent").filter(event => event.action === "loyalty.redeem")).toHaveLength(1);
});
function setup(){const f=heldFixture();return {...f,post:(action:string,id:string,extra:any={})=>mutateHeldOrder(f.db,f.ctx,'token','device',{action,id,heldId:'hold',shopId:'shop',revision:1,reference:'H-1',lines:[{productId:'milk',qty:2}],note:'Fixture order',actor:{id:'owner',pin:'1234'},...extra})};}
it('holds/invoices reserve and post nothing, require customer and retain immutable issued snapshots',async()=>{const f=setup();await f.post('create','hold');expect((await f.post('create','hold')).replayed).toBe(true);expect(f.rows('sale')).toHaveLength(0);expect(f.rows('stockMovement')).toHaveLength(1);await expect(f.post('invoice','invoice')).rejects.toMatchObject({status:409});await f.post('edit','edit',{customerId:'buyer'});await f.post('invoice','invoice',{revision:2});expect(f.rows('heldOrder')[0].invoice).toMatchObject({customerName:'Alice',total:10000});f.put('customer',{id:'buyer',shop_id:'shop',name:'New name'});expect(f.rows('heldOrder')[0].invoice.customerName).toBe('Alice');await expect(f.post('edit','other-edit',{revision:3})).rejects.toMatchObject({status:409});expect(f.rows('sale')).toHaveLength(0);});
it('guards owner/PIN/tenant, stale revisions, and cancellation without financial effects',async()=>{const f=setup();await expect(f.post('create','hold',{shopId:'foreign'})).rejects.toMatchObject({status:404});await expect(f.post('create','hold',{actor:{id:'worker',pin:'1234'}})).rejects.toMatchObject({status:403});await expect(f.post('create','hold',{actor:{id:'owner',pin:'0000'}})).rejects.toMatchObject({status:401});await f.post('create','hold');await f.post('cancel','cancel');await expect(f.post('preview','preview')).rejects.toMatchObject({status:409});expect(f.rows('heldOrder')[0].status).toBe('cancelled');expect(applySyncBatch).not.toHaveBeenCalled();});
it('rejects stale price review before posting and requires the paired checkout device',async()=>{const f=setup();await f.post('create','hold');const p:any=await f.post('preview','preview');f.put('product',{...f.rows('product')[0],selling_price:6000});const body={shiftId:'shift',reviewHash:p.quote.reviewHash,confirmed:true,tenders:[{method:'cash',amount:10000}]};await expect(f.post('checkout','checkout',body)).rejects.toMatchObject({status:409});await expect(mutateHeldOrder(f.db,f.ctx,'token',null,{action:'checkout',id:'c',heldId:'hold',shopId:'shop',revision:1,actor:{id:'owner',pin:'1234'},...body})).rejects.toMatchObject({status:403});expect(f.rows('sale')).toHaveLength(0);});
it('orchestrates one linked sale, rolls everything back on final audit failure, and recovers a lost reply',async()=>{const f=setup();await f.post('create','hold',{customerId:'buyer'});const p:any=await f.post('preview','preview');const body={shiftId:'shift',customerId:'buyer',reviewHash:p.quote.reviewHash,confirmed:true,tenders:[{method:'cash',amount:4000},{method:'credit',amount:6000}]};f.fail();await expect(f.post('checkout','checkout',body)).rejects.toThrow('injected');expect(f.rows('sale')).toHaveLength(0);expect(f.rows('stockMovement')).toHaveLength(1);expect(f.rows('heldOrder')[0].status).toBe('held');const first=await f.post('checkout','checkout',body);expect(first).toMatchObject({saleId:'held:hold',replayed:false});expect((await f.post('checkout','checkout',body)).replayed).toBe(true);expect(f.rows('sale')).toHaveLength(1);expect(f.rows('heldOrder')[0]).toMatchObject({status:'completed',revision:2});expect(f.rows('deniLedger')).toHaveLength(1);f.put('shift',{...f.rows('shift')[0],status:'closed'});expect((await f.post('checkout','checkout',body)).replayed).toBe(true);await expect(f.post('checkout','other-checkout',{...body,revision:2})).rejects.toMatchObject({status:409});});

it('returns a retryable response for database operation timeout or closed connection',async()=>{const {platformErrorResponse}=await import('../src/lib/platform/http');for(const code of ['P1008','P1017'])expect(platformErrorResponse({code}).status).toBe(503);});

it('does not use a foreign device as the owner PIN rate-limit scope',async()=>{const f=setup();await expect(mutateHeldOrder(f.db,f.ctx,'token','foreign-device',{id:'attempt',shopId:'shop',heldId:'hold',revision:1,action:'preview',actor:{id:'owner',pin:'0000'}})).rejects.toMatchObject({status:401});expect(vi.mocked(authenticateTillActor).mock.calls.at(-1)?.[1]).toEqual({businessId:'business',shopId:'shop'});expect(f.rows('heldOrder')).toHaveLength(0);});

it("allows one open ticket per table and releases it after one linked sale", async () => {
 const f = setup();
 const details = {table:"7",lines:[{productId:"milk",qty:2,prepNote:"No onions"}]};
 await f.post("create", "hold", details);
 expect((await f.post("create", "hold", details)).replayed).toBe(true);
 await expect(f.post("create", "duplicate", details)).rejects.toMatchObject({status:409});
 expect(f.rows("sale")).toHaveLength(0);
 expect(f.rows("stockMovement")).toHaveLength(1);
 const review = await f.post("preview", "preview");
 if (!("quote" in review) || !review.quote) throw new Error("Expected table quote");
 expect(review.quote.lines[0].prepNote).toBe("No onions");
 const payment = {shiftId:"shift",reviewHash:review.quote.reviewHash,confirmed:true,tenders:[{method:"cash",amount:10000}]};
 await f.post("checkout", "settle", payment);
 expect((await f.post("checkout", "settle", payment)).replayed).toBe(true);
 expect(f.rows("sale")).toHaveLength(1);
 expect(f.rows("tender")[0].amount).toBe(10000);
 expect(f.rows("stockMovement").find(row => row.type === "sale").qty_delta).toBe(-2);
 await f.post("create", "next", details);
 expect(f.rows("heldOrder").filter(order => order.status === "held")).toHaveLength(1);
});
