import { isProductionPosting } from "./commerce/production";
import {validDocumentLogo,documentNote} from "./commerce/customer-document";
import {rememberCataloguePrice,validatePricingLine} from "./server-pricing";
import {warehouseName} from "./commerce/warehouse-name";
import {validateBatchSync,BatchLedgerError} from "./server-batches";
import {validateBatchDates,batchBalance} from "./commerce/batch-ledger";
import {createHash} from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { SYNC_TABLES, SYNC_TABLE_SET } from "./sync-tables";
import { validateProduct, UNITS, validProductPhoto, isPrivateProductPhoto } from "./commerce/catalogue";
import { catalogueCode } from "./commerce/catalogue-codes";
import { planById } from "./platform/plans";
import { hasPermission } from "./platform/access";
import type { TillActor } from "./till-auth";

export class SyncError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const DELEGATES: Record<string, string> = {
  shops: "shop", users: "user", products: "product", customers: "customer", shifts: "shift",
  sales: "sale", sale_lines: "saleLine", tenders: "tender", stock_movements: "stockMovement",
  deni_ledger: "deniLedger", cash_movements: "cashMovement",
  expenses: "expense", warehouses: "warehouse", batches: "batch",
};
type Identity = { shopId: string; businessId: string; deviceId?: string; actor?: TillActor; authorizedHeldSaleId?: string; authorizedReturnId?: string; authorizedOnlineSaleId?: string };
type Tx = Prisma.TransactionClient;
// Prisma's generated delegate union has incompatible method overloads; validate at the protocol boundary.
function model(tx: Tx, table: string): any { return (tx as any)[DELEGATES[table]]; }
const APPEND = new Set(["sales", "sale_lines", "tenders", "stock_movements", "deni_ledger", "cash_movements"]);
const LOCAL_ONLY = new Set(["stock_qty", "balance", "published_online", "photo_cache", "promotion"]);
const PRODUCT_SELECT=Object.fromEntries(Prisma.dmmf.datamodel.models.find(model=>model.name==="Product")!.fields.filter(field=>field.kind==="scalar"&&field.name!=="photo_data").map(field=>[field.name,true]));
function photoReference(id:string,image:string){return `/api/catalogue/photos/${encodeURIComponent(id)}?v=${createHash("sha256").update(image).digest("hex")}`;}


/** Prefetch referenced IDs and batch inserts. No network/SQL is done per sale line. */
async function bufferedClient(database: Tx, mutations: any[]) {
  const ids = new Map<string, Set<string>>(SYNC_TABLES.map((table) => [table, new Set<string>()]));
  const references: Record<string, string> = { user_id: "users", product_id: "products", variant_of_id: "products", customer_id: "customers", shift_id: "shifts", sale_id: "sales", warehouse_id: "warehouses",batch_id:"batches" };
  for (const mutation of mutations) {
    ids.get(mutation.table)!.add(mutation.row_id);
    for (const [field, table] of Object.entries(references)) if (typeof mutation.payload[field] === "string" && mutation.payload[field]) ids.get(table)!.add(mutation.payload[field]);
    if (mutation.table === "stock_movements" && mutation.payload.type === "sale" && mutation.payload.ref_id) ids.get("sales")!.add(mutation.payload.ref_id);
  }
  const rows = new Map<string, Map<string, any>>();
  const creates = new Map<string, Map<string, any>>();
  const updates = new Map<string, Map<string, any>>();
  for (const table of SYNC_TABLES) {
    const requested = Array.from(ids.get(table)!);
    const existing = requested.length ? await model(database, table).findMany({ where: { id: { in: requested } }, ...(table==="products"?{select:PRODUCT_SELECT}:{}) }) : [];
    rows.set(table, new Map(existing.map((row: any) => [row.id, row])));
    creates.set(table, new Map()); updates.set(table, new Map());
  }
  const delegates = new Map(Object.entries(DELEGATES).map(([table, name]) => [name, table]));
  const client = new Proxy(database, {
    get(target, property) {
      const table = delegates.get(String(property));
      if (!table) return Reflect.get(target, property);
      const delegate = model(database, table);
      const current = rows.get(table)!, added = creates.get(table)!, changed = updates.get(table)!;
      const create = async ({ data }: any) => {
        if (current.has(data.id)) throw new SyncError("Duplicate row", 409);
        added.set(data.id, data); current.set(data.id, data); return data;
      };
      const update = async ({ where, data }: any) => {
        if (!current.has(where.id)) throw new SyncError("Row not found", 409);
        const row = { ...current.get(where.id), ...data };
        current.set(where.id, row);
        if (added.has(where.id)) added.set(where.id, row);
        else changed.set(where.id, { ...changed.get(where.id), ...data });
        return row;
      };
      return {
        ...delegate,
        findUnique: (args: any) => args.include ? delegate.findUnique(args) : Promise.resolve(current.get(args.where.id) ?? null),
        create, update,
        upsert: (args: any) => current.has(args.where.id) ? update({ where: args.where, data: args.update }) : create({ data: args.create }),
      };
    },
  });
  return { client, async flush() {
    for (const table of SYNC_TABLES) {
      const delegate = model(database, table), added = Array.from(creates.get(table)!.values());
      if (added.length) await delegate.createMany({ data: added });
      for (const [id, data] of Array.from(updates.get(table)!)) await delegate.update({ where: { id }, data });
    }
  } };
}

export async function deviceIdentity(tx: Tx, token: string): Promise<Identity | null> {
  const device = await tx.device.findUnique({ where: { token }, include: { shop: true } });
  if (!device?.shop.active) return null;
  return { shopId: device.shop_id, businessId: device.shop.business_id, deviceId: device.id };
}

function assertActor(table: string, row: any, actor: TillActor) {
  if (!hasPermission(actor.role, "sell")) throw new SyncError("User access denied", 403);
  if (actor.role !== "owner" && row.user_id && row.user_id !== actor.id) throw new SyncError("Actor attribution denied", 403);
  if (["users", "shops", "expenses"].includes(table) && actor.role !== "owner") throw new SyncError("Owner only", 403);
  if (table === "products" && !hasPermission(actor.role, "manage_products")) throw new SyncError("Product permission denied", 403);
  if (["warehouses", "batches"].includes(table) && !hasPermission(actor.role, "manage_stock")) throw new SyncError("Stock permission denied", 403);
  if (table === "stock_movements" && ["receive", "adjust"].includes(row.type) && !hasPermission(actor.role, "manage_stock")) throw new SyncError("Stock permission denied", 403);
  if ((table === "sales" && row.status === "voided") || (table === "stock_movements" && row.type === "void") || (table === "deni_ledger" && row.type === "void") || (table === "cash_movements" && row.type !== "collection_cash")) {
    if (actor.role !== "owner") throw new SyncError("Owner only", 403);
  }
}

async function assertRowScope(tx: Tx, table: string, row: any, identity: Identity) {
  if (table === "shops") {
    if (row.id !== identity.shopId || row.business_id !== identity.businessId) throw new SyncError("Shop access denied", 403);
  } else if (table === "users") {
    if (row.business_id !== identity.businessId || (row.shop_id !== null && row.shop_id !== identity.shopId)) throw new SyncError("User access denied", 403);
  } else if (table === "sale_lines" || table === "tenders") {
    const parentSale = await tx.sale.findUnique({ where: { id: row.sale_id } });
    if (!parentSale || parentSale.shop_id !== identity.shopId) throw new SyncError("Sale access denied", 403);
    if (identity.actor?.role !== "owner" && parentSale.user_id !== identity.actor?.id) throw new SyncError("Actor attribution denied", 403);
  } else if (row.shop_id !== identity.shopId) throw new SyncError("Shop access denied", 403);
}

function scalarData(table: string, payload: Record<string, unknown>) {
  const name = DELEGATES[table];
  const schema = Prisma.dmmf.datamodel.models.find((m) => m.name.toLowerCase() === name.toLowerCase())!;
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key === "photo_data") throw new SyncError("Private photo data is not a writable field");
    if (key === "__changed_fields") continue;
    if (LOCAL_ONLY.has(key)||(table==="batches"&&key==="quantity")) continue;
    const field = schema.fields.find((f) => f.name === key && f.kind === "scalar");
    if (!field) throw new SyncError(`Unsupported field ${table}.${key}`);
    if (key === "warehouse_id" && value === "") { data[key] = null; continue; }
    if (value === null && !field.isRequired) { data[key] = null; continue; }
    if (field.type === "Int" && (!Number.isSafeInteger(value) || Number(value) < -2147483648 || Number(value) > 2147483647)) throw new SyncError("Invalid integer");
    if (field.type === "String" && typeof value !== "string") throw new SyncError("Invalid text");
    if (field.type === "Boolean" && typeof value !== "boolean") throw new SyncError("Invalid flag");
    if (field.type === "DateTime") {
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new SyncError("Invalid date");
      data[key] = new Date(value);
    } else data[key] = value;
  }
  if (schema.fields.some((f) => f.name === "server_updated_at")) data.server_updated_at = new Date();
  if (table === "products") {
    data.updated_at = new Date();
    if(typeof data.photo_url==="string"&&data.photo_url.startsWith("data:")){
      if(!validProductPhoto(data.photo_url))throw new SyncError("Invalid photo");
      data.photo_data=data.photo_url;data.photo_url=photoReference(String(payload.id),data.photo_url);
    }else if(typeof data.photo_url==="string"&&!isPrivateProductPhoto(data.photo_url))data.photo_data="";
  }
  return data;
}

async function assertReferences(tx: Tx, table: string, row: any, identity: Identity) {
  if (row.user_id) {
    const user = await tx.user.findUnique({ where: { id: row.user_id } });
    if (!user || (!user.active && !(table === "shifts" && identity.actor?.role === "owner")) || user.business_id !== identity.businessId || (user.role !== "owner" && user.shop_id !== identity.shopId)) throw new SyncError("User access denied", 403);
    if ((table === "stock_movements" && ["receive", "adjust", "void"].includes(row.type)) || (table === "cash_movements" && ["draw", "expense"].includes(row.type))) {
      if (row.type === "void" || table === "cash_movements" ? user.role !== "owner" : !hasPermission(user.role, "manage_stock")) throw new SyncError("Permission denied", 403);
    }
  }
  if (row.product_id) {
    const product = await tx.product.findUnique({ where: { id: row.product_id } });
    if (!product || product.shop_id !== identity.shopId) throw new SyncError("Product access denied", 403);
  }
  if (row.warehouse_id) {
    const warehouse = await tx.warehouse.findUnique({ where: { id: row.warehouse_id } });
    if (!warehouse || warehouse.shop_id !== identity.shopId) throw new SyncError("Warehouse access denied", 403);
  }
  if(row.batch_id){const batch=await tx.batch.findUnique({where:{id:row.batch_id}});if(!batch?.ledger_tracked||batch.shop_id!==identity.shopId||batch.product_id!==row.product_id)throw new SyncError("Batch access denied",403);}
  if (row.customer_id) {
    const customer = await tx.customer.findUnique({ where: { id: row.customer_id } });
    if (!customer || customer.shop_id !== identity.shopId) throw new SyncError("Customer access denied", 403);
  }
  if (row.shift_id) {
    const shift = await tx.shift.findUnique({ where: { id: row.shift_id } });
    if (!shift || shift.shop_id !== identity.shopId) throw new SyncError("Shift access denied", 403);
    if (identity.actor?.role !== "owner" && shift.user_id !== identity.actor?.id) throw new SyncError("Shift actor denied", 403);
  }
  if (identity.actor?.role !== "owner" && table === "stock_movements" && row.type === "sale") {
    if (!row.ref_id || row.qty_delta >= 0) throw new SyncError("Sale stock requires a sale and negative quantity");
    const sale = await tx.sale.findUnique({ where: { id: row.ref_id } });
    if (!sale || sale.shop_id !== identity.shopId || sale.user_id !== identity.actor?.id) throw new SyncError("Sale actor denied", 403);
  }
  if (identity.actor?.role !== "owner" && table === "deni_ledger" && (!["sale_credit", "collection"].includes(row.type) || (row.type === "sale_credit" && (!row.sale_id || row.amount <= 0)) || (row.type === "collection" && row.amount >= 0))) throw new SyncError("Invalid credit event");
  if (table === "deni_ledger" && row.sale_id) {
    const sale = await tx.sale.findUnique({ where: { id: row.sale_id } });
    if (!sale || sale.shop_id !== identity.shopId || sale.customer_id !== row.customer_id || (identity.actor?.role !== "owner" && sale.user_id !== identity.actor?.id)) throw new SyncError("Credit sale access denied", 403);
  }
  if (table === "products" && (row.selling_price < 0 || row.buying_price < 0)) throw new SyncError("Invalid price");
  if (table === "shifts" && (!["open", "closed"].includes(row.status) || row.opening_float < 0 || (row.status === "closed" && (!Number.isSafeInteger(row.counted_cash) || row.counted_cash < 0 || !row.closed_at)))) throw new SyncError("Invalid shift");
  if (table === "sale_lines" && (row.qty <= 0 || row.unit_price < 0 || row.buying_price_snapshot<0 || row.line_total !== row.qty * row.unit_price)) throw new SyncError("Invalid sale line");
  if(table==="stock_movements"&&row.unit_cost!=null&&row.unit_cost<0)throw new SyncError("Invalid unit cost");
  if (table === "tenders" && (!["cash", "mtn_momo", "airtel_money", "credit"].includes(row.method) || row.amount <= 0 || row.change < 0 || (row.method === "cash" && row.amount_tendered - row.amount !== row.change))) throw new SyncError("Invalid tender");
}

export async function applySyncBatch(tx: Tx, identity: Identity, mutations: unknown) {
  if (!identity.actor) throw new SyncError("PIN unlock required", 401);
  if (!Array.isArray(mutations) || mutations.length > 10000) throw new SyncError("Invalid mutations");
  const ids = new Set<string>();
  for (const m of mutations) {
    if (!m || !SYNC_TABLE_SET.has(m.table) || typeof m.id !== "string" || !m.id || ids.has(m.id) || typeof m.row_id !== "string" || !m.row_id || !["insert", "update", "void"].includes(m.op) || !m.payload || typeof m.payload !== "object" || Array.isArray(m.payload)) throw new SyncError("Invalid mutation");
    if ((["batches","stock_movements"].includes(m.table)&&m.row_id.startsWith("xfer:")) || m.table==="stock_movements"&&(String(m.payload.type).startsWith("transfer_")||String(m.payload.ref_id??"").startsWith("xfer:")) || m.table==="batches"&&String(m.payload.receive_id??"").startsWith("xfer:")) throw new SyncError("Transfers are posted by the owner transfer service",403);
    if ((["batches","stock_movements"].includes(m.table)&&m.row_id.startsWith("buy:")) || m.table==="stock_movements"&&(String(m.payload.type).startsWith("purchase_")||String(m.payload.ref_id??"").startsWith("buy:")) || m.table==="batches"&&String(m.payload.receive_id??"").startsWith("buy:")) throw new SyncError("Purchases are posted by the owner purchasing service",403);
    if (isProductionPosting(m.table, m.row_id, m.payload)) {
      throw new SyncError("Production is posted by the owner production service", 403);
    }
    const returnPosting = m.row_id.startsWith("ret:") || (["stock_movements","deni_ledger"].includes(m.table) && m.payload.type === "sale_return") || (m.table === "cash_movements" && m.payload.type === "refund");
    if (returnPosting && (!identity.authorizedReturnId || !m.row_id.startsWith(identity.authorizedReturnId + ":"))) throw new SyncError("Returns are posted by the owner return service",403);
    const heldSaleRef=m.table==='sales'?m.row_id:['sale_lines','tenders','deni_ledger'].includes(m.table)?m.payload.sale_id:m.table==='stock_movements'?m.payload.ref_id:null;
    const heldPosting=m.table==='sales'&&m.op!=='void'||['sale_lines','tenders'].includes(m.table)||m.table==='stock_movements'&&m.payload.type==='sale'||m.table==='deni_ledger'&&m.payload.type==='sale_credit';
    if(heldPosting&&typeof heldSaleRef==='string'&&heldSaleRef.startsWith('held:')&&identity.authorizedHeldSaleId!==heldSaleRef)throw new SyncError('Held orders are completed through the shared checkout service',403);
    if(heldPosting&&typeof heldSaleRef==='string'&&heldSaleRef.startsWith('online:')&&identity.authorizedOnlineSaleId!==heldSaleRef)throw new SyncError('Online orders are completed through the fulfilment service',403);
    if(m.table==='sales'&&m.op!=='void'&&m.payload.delivery_fee!==undefined&&m.payload.delivery_fee!==0&&identity.authorizedOnlineSaleId!==m.row_id)throw new SyncError('Delivery fees are server-authoritative',403);
    if(m.table==='sales'&&m.op!=='void'&&m.payload.held_order_id&&(identity.authorizedHeldSaleId!==m.row_id||m.row_id!=='held:'+m.payload.held_order_id))throw new SyncError('Held sale origin is server-authoritative',403);
    ids.add(m.id);
    assertActor(m.table, m.payload, identity.actor);
  }
  const catalogueCodes=new Map<string,{id:string;barcode:string;sku_code:string}>();
  if(mutations.some(item=>item.table==="products"))for(const row of await tx.product.findMany({where:{shop_id:identity.shopId},select:{id:true,barcode:true,sku_code:true}}))catalogueCodes.set(row.id,row);
  const warehouseNames=new Map<string,string>();
  if(mutations.some(item=>item.table==="warehouses"))for(const row of await tx.warehouse.findMany({where:{shop_id:identity.shopId}}))warehouseNames.set(row.id,row.name.trim().toLowerCase());
  const newPricingLines=new Set<string>();
  let catalogueActiveDelta=0;
  const database = tx;
  const buffered = await bufferedClient(tx, mutations);
  tx = buffered.client;
  // Dependencies first; preserve input order within a table, including multiple edits of one row.
  for (const table of SYNC_TABLES) {
    for (const m of mutations.filter((item) => item.table === table)) {
      const row = { ...m.payload, id: m.row_id };
      await assertRowScope(tx, table, row, identity);
      const delegate = model(tx, table);
      const existing = await delegate.findUnique({ where: { id: m.row_id } });
      if(table==="sale_lines"&&!existing)newPricingLines.add(m.row_id);
      if (existing) await assertRowScope(tx, table, existing, identity);
      await assertReferences(tx, table, row, identity);
      if(table==="warehouses"){
        const effective={...existing,...row};let name:string;
        try{name=warehouseName(effective.name);}catch{throw new SyncError("Invalid location name");}
        if(name!==effective.name||Array.from(warehouseNames).some(([id,value])=>id!==row.id&&value===name.toLowerCase()))throw new SyncError("Location name already exists or is not normalized",409);
        if(existing&&(['name','created_at'].some(key=>Object.hasOwn(row,key)&&String(row[key] instanceof Date?row[key].toISOString():row[key])!==String(existing[key] instanceof Date?existing[key].toISOString():existing[key]))))throw new SyncError("Location metadata is immutable",409);
        warehouseNames.set(row.id,name.toLowerCase());
      }
      if(table==="batches"){
       if(!existing&&row.warehouse_id){const location=await tx.warehouse.findUnique({where:{id:row.warehouse_id}});if(!location?.active)throw new SyncError("Location inactive",409);}
       const effective={...existing,...row};
       if(!existing&&!row.ledger_tracked)throw new SyncError("New batches require a ledger receipt");
       if(effective.ledger_tracked){try{validateBatchDates(effective.manufactured_date?String(effective.manufactured_date instanceof Date?effective.manufactured_date.toISOString():effective.manufactured_date).slice(0,10):null,effective.expiry_date?String(effective.expiry_date instanceof Date?effective.expiry_date.toISOString():effective.expiry_date).slice(0,10):null,new Date(effective.created_at).toISOString());}catch{throw new SyncError("Invalid batch dates");}
       if(typeof effective.receive_id!=="string"||!effective.receive_id||effective.receive_id.length>100||typeof effective.batch_code!=="string"||!effective.batch_code.trim()||effective.batch_code.length>80||!Number.isSafeInteger(effective.unit_cost)||effective.unit_cost<0)throw new SyncError("Invalid batch metadata");}
       if(existing){for(const field of ['shop_id','product_id','warehouse_id','created_at','expiry_date','manufactured_date','unit_cost','batch_code','receive_id','ledger_tracked','cost_estimated']){const canonical=(v:any)=>v instanceof Date?v.toISOString():['expiry_date','manufactured_date','created_at'].includes(field)&&v?new Date(v).toISOString():v??null;if(Object.hasOwn(row,field)&&canonical(row[field])!==canonical(existing[field]))throw new SyncError("Batch metadata is immutable",409);}}
      }
      const data = scalarData(table, row);
      const patch: Record<string, unknown> = { ...data };
      if (existing && ["products", "customers"].includes(table) && row.__changed_fields !== undefined) {
        const fields: unknown = row.__changed_fields;
        if (!Array.isArray(fields) || fields.some((key) => typeof key !== "string" || !Object.hasOwn(data, key) || ["id", "shop_id", "business_id", "created_at"].includes(key))) throw new SyncError("Invalid catalogue patch");
        for (const key of Object.keys(patch)) if (!["server_updated_at", "updated_at"].includes(key) && !(key==="photo_data"&&fields.includes("photo_url")) && !fields.includes(key)) delete patch[key];
      }
      if (table === "products") {
        if(typeof patch.photo_url==="string"&&isPrivateProductPhoto(patch.photo_url)&&patch.photo_url!==existing?.photo_url&&!patch.photo_data){
          const sourceId=decodeURIComponent(new URL(patch.photo_url,"https://kan.local").pathname.split("/").pop()!);
          let source:{id:string;shop_id:string;photo_url:string;photo_data?:string}|null=await tx.product.findUnique({where:{id:sourceId}});
          if(source&&source.photo_data===undefined)source=await database.product.findUnique({where:{id:sourceId},select:{id:true,shop_id:true,photo_url:true,photo_data:true}});
          if(!source||source.shop_id!==identity.shopId||source.photo_url!==patch.photo_url||!source.photo_data)throw new SyncError("Photo branch denied",403);
          patch.photo_data=data.photo_data=source.photo_data;patch.photo_url=data.photo_url=photoReference(row.id,source.photo_data);
        }
        const effective={...existing,...patch};
        catalogueActiveDelta+=(effective.active!==false?1:0)-(existing&&existing.active!==false?1:0);
        const unchanged=(key:string)=>existing && effective[key]===existing[key];
        const validation=validateProduct({name:effective.name,unit:unchanged("unit")&&!(UNITS as readonly string[]).includes(effective.unit)?"pc":effective.unit,sellingPrice:unchanged("selling_price")&&effective.selling_price===0?1:effective.selling_price,buyingPrice:effective.buying_price,brand:effective.brand,barcode:unchanged("barcode")?"":effective.barcode,skuCode:unchanged("sku_code")?"":effective.sku_code,photoUrl:unchanged("photo_url")?"":effective.photo_url,reorderLevel:effective.reorder_level,fastMover:effective.is_fast_mover,expiryTracked:effective.expiry_tracked});
        if(!validation.ok)throw new SyncError(validation.error);
        if(existing?.expiry_tracked&&!effective.expiry_tracked)throw new SyncError("Batch tracking cannot be disabled",409);
        if(existing&&effective.unit!==existing.unit&&(mutations.some(item=>["stock_movements","sale_lines"].includes(item.table)&&item.payload.product_id===row.id)||await database.stockMovement.count({where:{product_id:row.id}})||await database.saleLine.count({where:{product_id:row.id}})))throw new SyncError("Product unit is locked after stock or sales",409);
        if(existing&&(existing.variant_of_id??null)!==(effective.variant_of_id??null))throw new SyncError("Variant parent is immutable",409);
        if(effective.variant_of_id){const parent=await tx.product.findUnique({where:{id:effective.variant_of_id}});if(!parent||parent.id===row.id||parent.shop_id!==identity.shopId||parent.variant_of_id)throw new SyncError("Variant branch denied",403);}
        const label=effective.variant_label??"";
        if(typeof label!=="string"||label.length>80||(effective.variant_of_id?!label.trim():!!label))throw new SyncError("Invalid variant label");
        if(!existing||effective.barcode!==existing.barcode||effective.sku_code!==existing.sku_code){
          const wanted=new Set([effective.barcode,effective.sku_code].filter(Boolean).map(catalogueCode));
          for(const product of Array.from(catalogueCodes.values()))if(product.id!==row.id&&[product.barcode,product.sku_code].some(code=>code&&wanted.has(catalogueCode(code))))throw new SyncError("Product code already used",409);
        }
        if(existing&&effective.selling_price!==existing.selling_price)await rememberCataloguePrice(database,identity.businessId,identity.shopId,row.id,existing.selling_price);
        catalogueCodes.set(row.id,{id:row.id,barcode:effective.barcode??"",sku_code:effective.sku_code??""});
      }
      if (table === "shops") {
        if (!existing) throw new SyncError("Create shops through pairing", 403);
        if (data.document_logo!==undefined && !validDocumentLogo(data.document_logo) || data.document_note!==undefined && !documentNote(data.document_note)) throw new SyncError("Invalid document branding");
        await delegate.update({ where: { id: m.row_id }, data: { name: data.name, momo_number: data.momo_number, document_logo:data.document_logo, document_note:data.document_note } });
      } else if (table === "users") {
        // Lifecycle changes use the version-checked owner API, never stale snapshots.
        if (!existing || ["name", "role", "pin_hash", "active", "shop_id", "business_id"].some((key) => row[key] !== existing[key])) throw new SyncError("Manage staff online from Users & PINs", 403);
      } else if (table === "sales" && m.op === "void") {
        if (await database.stockMovement.count({where:{shop_id:identity.shopId,type:"sale_return",ref_id:row.id}})) throw new SyncError("Sale already has a return",409);
        if (!existing || !row.void_reason?.trim()) throw new SyncError("Invalid void");
        const reversal = mutations.find((item) => item.table === "stock_movements" && item.payload.type === "void" && item.payload.ref_id === row.id);
        const owner = reversal && await tx.user.findUnique({ where: { id: reversal.payload.user_id } });
        if (!owner?.active || owner.role !== "owner" || owner.business_id !== identity.businessId) throw new SyncError("Owner only", 403);
        if (existing.status === "voided") {
          const reversals = mutations.filter((item) => item.table === "stock_movements" && item.payload.type === "void" && item.payload.ref_id === row.id);
          for (const item of reversals) {
            if (!await tx.stockMovement.findUnique({ where: { id: item.row_id } })) throw new SyncError("Sale already voided on another device", 409);
          }
        }
        await delegate.update({ where: { id: m.row_id }, data: { status: "voided", void_reason: row.void_reason } });
      } else if (APPEND.has(table)) {
        if (!existing) await delegate.create({ data });
        else {
          // A replay is safe only if it describes the same immutable record.
          for (const key of Object.keys(data)) {
            if (key === "server_updated_at" || (table === "sales" && ["status", "void_reason"].includes(key))) continue;
            const a = data[key] instanceof Date ? (data[key] as Date).toISOString() : data[key];
            const b = existing[key] instanceof Date ? existing[key].toISOString() : existing[key];
            if (a !== b) throw new SyncError("Immutable row conflict", 409);
          }
        }
      } else if (table === "shifts" && existing) {
        if (existing.shop_id !== row.shop_id || existing.user_id !== row.user_id || existing.opening_float !== row.opening_float) throw new SyncError("Shift conflict", 409);
        if (existing.status !== "closed") await delegate.update({ where: { id: row.id }, data });
      } else await delegate.upsert({ where: { id: m.row_id }, create: data, update: patch });
    }
  }
  if(catalogueActiveDelta>0){
    const shops=await database.shop.findMany({where:{business_id:identity.businessId},select:{id:true}});
    const [count,subscription]=await Promise.all([database.product.count({where:{shop_id:{in:shops.map(shop=>shop.id)},active:true}}),database.subscription.findFirst({where:{business_id:identity.businessId},select:{plan:true}})]);
    if(count+catalogueActiveDelta>(planById(subscription?.plan??"basic")?.skus??500))throw new SyncError("Active product limit reached; pending work kept for owner review",409);
  }
  await buffered.flush();
  tx = database;
  try{await validateBatchSync(tx,identity.shopId,mutations);}catch(error){if(error instanceof BatchLedgerError)throw new SyncError(error.message,error.status);throw error;}
  const saleIds = new Set<string>(mutations.filter((m) => m.table === "sales" || m.table === "tenders" || m.table === "sale_lines" || (identity.actor?.role !== "owner" && ((m.table === "stock_movements" && m.payload.type === "sale") || (m.table === "deni_ledger" && m.payload.type === "sale_credit")))).map((m) => m.table === "sales" ? m.row_id : m.table === "stock_movements" ? m.payload.ref_id : m.payload.sale_id));
  const changedSales = saleIds.size ? await tx.sale.findMany({ where: { id: { in: Array.from(saleIds) } }, include: { tenders: true, sale_lines: true } }) : [];
  if (changedSales.length !== saleIds.size) throw new SyncError("Sale not found", 409);
  for (const sale of changedSales) {
    const id = sale.id;
    if (!sale || sale.shop_id !== identity.shopId || !sale.sale_lines.length || sale.tenders.reduce((sum, t) => sum + t.amount, 0) !== sale.total || sale.sale_lines.reduce((sum, l) => sum + l.line_total, 0) + (sale.delivery_fee ?? 0) !== sale.total || (sale.tenders.some((t) => t.method === "credit") && !sale.customer_id)) throw new SyncError("Sale does not balance", 409);
    for(const line of sale.sale_lines)if(newPricingLines.has(line.id)){try{await validatePricingLine(tx,identity.businessId,identity.shopId,sale,line);}catch(error){throw new SyncError(error instanceof Error?error.message:"Invalid pricing",409);}}
    if (identity.actor.role !== "owner") {
      const movements = await tx.stockMovement.findMany({ where: { shop_id: identity.shopId, type: "sale", ref_id: id } });
      const quantities = new Map<string, number>();
      for (const line of sale.sale_lines) quantities.set(line.product_id, (quantities.get(line.product_id) ?? 0) + line.qty);
      for (const movement of movements) quantities.set(movement.product_id, (quantities.get(movement.product_id) ?? 0) + movement.qty_delta);
      if (Array.from(quantities.values()).some((q) => q !== 0)) throw new SyncError("Sale stock does not balance", 409);
      const credit = sale.tenders.filter((t) => t.method === "credit").reduce((sum, t) => sum + t.amount, 0);
      const ledger = await tx.deniLedger.findMany({ where: { shop_id: identity.shopId, sale_id: id, type: "sale_credit" } });
      if (ledger.reduce((sum, row) => sum + row.amount, 0) !== credit) throw new SyncError("Sale credit does not balance", 409);
    }
    if (sale.status === "voided") {
      const movements = await tx.stockMovement.findMany({ where: { shop_id: identity.shopId, type: "void", ref_id: id } });
      const quantities = new Map<string, number>();
      for (const line of sale.sale_lines) quantities.set(line.product_id, (quantities.get(line.product_id) ?? 0) + line.qty);
      for (const movement of movements) quantities.set(movement.product_id, (quantities.get(movement.product_id) ?? 0) - movement.qty_delta);
      if (Array.from(quantities.values()).some((qty) => qty !== 0)) throw new SyncError("Void stock reversal does not balance", 409);
      const credit = sale.tenders.filter((t) => t.method === "credit").reduce((sum, t) => sum + t.amount, 0);
      const ledger = await tx.deniLedger.findMany({ where: { shop_id: identity.shopId, sale_id: id, type: "void" } });
      if (ledger.reduce((sum, row) => sum + row.amount, 0) !== -credit) throw new SyncError("Void credit reversal does not balance", 409);
    }
  }
  // Customer balances are projections of the append-only ledger, never LWW fields.
  // A cash sale/catalogue edit must not lock every customer in the shop. Derive
  // only affected projections from their full ledger, including idempotent replay.
  const customerIds = Array.from(new Set<string>(mutations.filter((m) => m.table === "deni_ledger" || m.table === "customers").map((m) => m.table === "customers" ? m.row_id : m.payload.customer_id)));
  if (customerIds.length) {
    const balances = await tx.deniLedger.groupBy({ by: ["customer_id"], where: { shop_id: identity.shopId, customer_id: { in: customerIds } }, _sum: { amount: true } });
    const totals = new Map(balances.map((b) => [b.customer_id, b._sum.amount ?? 0]));
    for (const id of customerIds) await tx.customer.update({ where: { id }, data: { balance: totals.get(id) ?? 0 } });
  }
  const touchedShifts = new Set<string>(changedSales.map((sale) => sale.shift_id));
  for (const m of mutations) {
    if (m.table === "shifts") touchedShifts.add(m.row_id);
    if (m.table === "cash_movements") touchedShifts.add(m.payload.shift_id);
  }
  if (touchedShifts.size) {
    const closed = await tx.shift.findMany({ where: { id: { in: Array.from(touchedShifts) }, shop_id: identity.shopId, status: "closed" } });
    if (closed.length) {
      const shiftIds = closed.map((shift) => shift.id);
      const completed = await tx.sale.findMany({ where: { shift_id: { in: shiftIds }, status: "completed" }, include: { tenders: true } });
      const cash = await tx.cashMovement.findMany({ where: { shift_id: { in: shiftIds }, shop_id: identity.shopId } });
      for (const shift of closed) {
        const applied = completed.filter((sale) => sale.shift_id === shift.id).flatMap((sale) => sale.tenders).filter((t) => t.method === "cash").reduce((sum, t) => sum + t.amount, 0);
        const movementTotal = cash.filter((m) => m.shift_id === shift.id).reduce((sum, m) => sum + (m.type === "collection_cash" ? m.amount : ["draw", "expense", "refund"].includes(m.type) ? -m.amount : 0), 0);
        const expected = shift.opening_float + applied + movementTotal;
        await tx.shift.update({ where: { id: shift.id }, data: { expected_cash: expected, variance: (shift.counted_cash ?? 0) - expected } });
      }
    }
  }
  return Array.from(ids);
}

export async function readShopSnapshot(tx: Tx, identity: Identity) {
  const { shopId, businessId } = identity;
  const rows: Record<string, any[]> = {};
  rows.shops = await tx.shop.findMany({ where: { id: shopId, business_id: businessId } });
  rows.users = await tx.user.findMany({ where: { business_id: businessId, OR: [{ shop_id: shopId }, { shop_id: null }] } });
  for (const table of SYNC_TABLES.filter((name) => !["shops", "users", "sale_lines", "tenders"].includes(name))) rows[table] = await model(tx, table).findMany({ where: { shop_id: shopId }, ...(table==="products"?{select:PRODUCT_SELECT}:{}) });
  const saleIds = rows.sales.map((s) => s.id);
  rows.sale_lines = saleIds.length ? await tx.saleLine.findMany({ where: { sale_id: { in: saleIds } } }) : [];
  rows.tenders = saleIds.length ? await tx.tender.findMany({ where: { sale_id: { in: saleIds } } }) : [];
  rows.batches=rows.batches.map(batch=>batch.ledger_tracked?{...batch,quantity:batchBalance(batch.id,rows.stock_movements)}:batch);
  rows.products=rows.products.map(({stock_qty,photo_data,...product})=>product);
  return rows;
}

export const SYNC_TRANSACTION_OPTIONS = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 45000 };
export type SyncDatabase = PrismaClient;
