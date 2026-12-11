import { isProductionPosting } from "./commerce/production";
import { validDocumentLogo, documentNote } from "./commerce/customer-document";
import { returnLineId } from "./commerce/sale-returns";
import {parsePromotion,parsePricing} from "./commerce/pricing";
import Dexie from "dexie";
import {batchBalance,validateBatchDates} from "./commerce/batch-ledger";
import {warmPhotosForBackup} from "./commerce/product-photo-cache";
import {isPrivateProductPhoto,validProductPhoto} from "./commerce/catalogue";
import { db, type OutboxItem } from "./db";
import { BACKUP_TABLES } from "./backup-tables";
import { clearDeviceToken, recomputeStockQty, invalidateSyncRequests } from "./sync";
import { clearSession } from "./session";
import { REMOTE_TRANSACTION, SYNC_TABLE_SET } from "./sync-tables";

export type BackupData = { version: number; exported_at: string; pending?: OutboxItem[]; uncached_photos?:number } & Record<(typeof BACKUP_TABLES)[number], any[]>;
const LEGACY_TABLES = BACKUP_TABLES.slice(0, 12);
const INTEGER_FIELD = /^(amount|amount_tendered|change|balance|total|subtotal|delivery_fee|selling_price|buying_price|unit_price|unit_cost|line_total|buying_price_snapshot|opening_float|counted_cash|expected_cash|variance|paid|deposit_ugx|cost_ugx|qty|qty_delta|stock_qty|quantity|qty_produced)$/;
function validateIntegers(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value)) {
    if (nested !== null && INTEGER_FIELD.test(key) && !Number.isSafeInteger(nested)) throw new Error("Invalid integer in backup");
    validateIntegers(nested);
  }
}

export async function exportBackup(): Promise<BackupData> {
  await warmPhotosForBackup();
  return db.transaction("r", [...BACKUP_TABLES.map((name) => db.table(name)), db.outbox], async () => {
    const data: any = { version: 3, exported_at: new Date().toISOString() };
    for (const name of BACKUP_TABLES) data[name] = await db.table(name).toArray();
    data.uncached_photos=data.products.filter((row:any)=>isPrivateProductPhoto(row.photo_url??"")&&!row.photo_cache).length;
    data.pending = await db.outbox.filter((entry) => entry.synced_at === null).toArray();
    return data as BackupData;
  });
}

export function validateBackup(input: unknown): BackupData {
  if (!input || typeof input !== "object") throw new Error("Invalid backup");
  const source = input as Record<string, any>;
  if (source.version !== 1 && source.version !== 2 && source.version !== 3) throw new Error("Unsupported backup version");
  if (typeof source.exported_at !== "string" || !Number.isFinite(Date.parse(source.exported_at))) throw new Error("Invalid backup export date");
  const data: any = { version: source.version, exported_at: source.exported_at };
  for (const name of BACKUP_TABLES) {
    const rows = source[name] ?? (name === "staff_sign_ins" || (source.version === 1 && !LEGACY_TABLES.includes(name)) ? [] : null);
    if (!Array.isArray(rows)) throw new Error(`Missing backup table: ${name}`);
    const ids = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row !== "object" || typeof row.id !== "string" || !row.id || ids.has(row.id)) throw new Error(`Invalid backup row: ${name}`);
      ids.add(row.id);
      validateIntegers(row);
    }
    data[name] = rows;
  }
  const ids = (name: string) => new Set(data[name].map((row: any) => row.id));
  const shops = ids("shops"), businesses = ids("businesses"), sales = ids("sales"), products = ids("products");
  for (const row of data.shops) {
    if (!businesses.has(row.business_id)) throw new Error("Unknown backup business");
    if (row.document_logo!==undefined && !validDocumentLogo(row.document_logo) || row.document_note!==undefined && !documentNote(row.document_note)) throw new Error("Invalid backup document branding");
  }
  for (const name of BACKUP_TABLES) for (const row of data[name]) {
    if (row.shop_id && !shops.has(row.shop_id)) throw new Error("Unknown backup shop");
    if (["sale_lines", "tenders"].includes(name) && !sales.has(row.sale_id)) throw new Error("Unknown backup sale");
    if (["sale_lines", "stock_movements", "batches"].includes(name) && !products.has(row.product_id)) throw new Error("Unknown backup product");
  }
  for(const product of data.products)if(product.promotion){const rule=parsePromotion(product.promotion);if(rule.productId!==product.id||rule.shopId!==product.shop_id||rule.businessId!==data.shops.find((shop:any)=>shop.id===product.shop_id)?.business_id)throw new Error("Foreign backup promotion");}
  for(const line of data.sale_lines)if(line.pricing){const price=parsePricing(line.pricing);if(price.unitPrice!==line.unit_price)throw new Error("Backup pricing does not match sale line");if(price.source==="override"){const sale=data.sales.find((row:any)=>row.id===line.sale_id),user=data.users.find((row:any)=>row.id===sale?.user_id);if(user?.role!=="owner")throw new Error("Backup price override requires owner");}}
  for(const product of data.products)if(product.photo_cache&&(typeof product.photo_cache!=="string"||!product.photo_cache.startsWith("data:image/")||!validProductPhoto(product.photo_cache)))throw new Error("Invalid cached product photo");
  data.uncached_photos=data.products.filter((row:any)=>isPrivateProductPhoto(row.photo_url??"")&&!row.photo_cache).length;
  const indexed = new Map<string, Map<string, any>>(BACKUP_TABLES.map((name) => [name,new Map(data[name].map((row: any) => [row.id,row]))]));
  const lookup = (table: string, id: string) => indexed.get(table)?.get(id);
  for (const name of BACKUP_TABLES) for (const row of data[name]) {
    if (name === "users" && (!businesses.has(row.business_id) || (row.shop_id && lookup("shops",row.shop_id)?.business_id !== row.business_id))) throw new Error("Foreign backup user");
    for (const [field, table] of Object.entries({shift_id:"shifts",sale_id:"sales",product_id:"products",variant_of_id:"products",batch_id:"batches",warehouse_id:"warehouses",customer_id:"customers",user_id:"users",status_user_id:"users"})) {
      if (!row[field]) continue;
      const parent=lookup(table,row[field]);
      if (!parent) throw new Error("Unknown backup reference");
      const shop=row.shop_id ?? (row.sale_id ? lookup("sales",row.sale_id)?.shop_id : null);
      if (shop && (table === "users" ? parent.business_id !== lookup("shops",shop)?.business_id || (parent.shop_id && parent.shop_id !== shop) : parent.shop_id !== shop)) throw new Error("Foreign backup reference");
    }
  }
  for(const batch of data.batches)if(batch.ledger_tracked){if(batch.cost_estimated!==undefined&&typeof batch.cost_estimated!=="boolean")throw new Error("Invalid batch cost estimate");validateBatchDates(batch.manufactured_date??null,batch.expiry_date??null,batch.created_at);if(!batch.receive_id||!Number.isSafeInteger(batch.unit_cost)||batch.unit_cost<0)throw new Error("Invalid tracked batch");}
  for(const row of [...data.stock_movements,...data.sale_lines])if(row.batch_id){const batch=lookup("batches",row.batch_id);if(!batch?.ledger_tracked||batch.product_id!==row.product_id||(row.unit_cost??row.buying_price_snapshot)!==batch.unit_cost)throw new Error("Backup batch product or cost mismatch");}
  for(const batch of data.batches)if(batch.ledger_tracked){const receipts=data.stock_movements.filter((m:any)=>m.batch_id===batch.id&&m.type==="receive");if(receipts.length!==1||receipts[0].qty_delta<=0||receipts[0].ref_id!==batch.receive_id)throw new Error("Backup batch receipt mismatch");}
  const lines = new Map<string, any[]>(), tenders = new Map<string, any[]>();
  for (const row of data.sale_lines) lines.set(row.sale_id,[...(lines.get(row.sale_id) ?? []),row]);
  for (const row of data.tenders) tenders.set(row.sale_id,[...(tenders.get(row.sale_id) ?? []),row]);
  for (const sale of data.sales) {
    if(sale.held_order_id||sale.id.startsWith('held:')){if(typeof sale.held_order_id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(sale.held_order_id)||sale.id!=='held:'+sale.held_order_id)throw new Error('Invalid held sale origin in backup');}
    const items=lines.get(sale.id) ?? [], payments=tenders.get(sale.id) ?? [];
    const fee=sale.delivery_fee ?? 0;
    if(!Number.isSafeInteger(fee)||fee<0||(fee>0&&!/^online:[a-f0-9]{32}$/.test(sale.id)))throw new Error("Invalid delivery fee in backup");
    const total=items.reduce((sum,row) => sum+row.line_total,0)+fee, paid=payments.reduce((sum,row) => sum+row.amount,0);
    if (!items.length || !Number.isSafeInteger(total) || total !== sale.total || paid !== sale.total || items.some(row => row.qty <= 0 || row.line_total !== row.qty*row.unit_price) || payments.some(row => row.amount < 0 || (row.method === "credit" && !sale.customer_id))) throw new Error("Backup sale does not balance");
  }
  for (const move of data.stock_movements) {
    if (move.type === "production_input" && (!/^prod:[a-f0-9-]{36}$/.test(move.ref_id) ||
        !move.id.startsWith(move.ref_id + ":input:") || move.qty_delta >= 0 ||
        !Number.isSafeInteger(move.unit_cost) || move.unit_cost < 0)) throw new Error("Invalid backup production input");
  }
  const returnedQuantities = new Map<string,number>();
  for (const move of data.stock_movements) if (move.type === "sale_return") {
    const original = lookup("sale_lines",returnLineId(move.id) ?? "");
    const sale = lookup("sales",move.ref_id);
    if (!original || sale?.status !== "completed" || sale.shop_id !== move.shop_id || original.sale_id !== move.ref_id ||
        original.product_id !== move.product_id || (original.batch_id ?? null) !== (move.batch_id ?? null) ||
        original.buying_price_snapshot !== move.unit_cost || move.qty_delta <= 0) throw new Error("Invalid backup return line");
    const returned = (returnedQuantities.get(original.id) ?? 0) + move.qty_delta;
    if (returned > original.qty) throw new Error("Backup return exceeds original quantity");
    returnedQuantities.set(original.id,returned);
  }
  if (source.version < 3 && ["batches", "stock_movements"].some(table =>
    data[table].some((row: { id: string; type?: unknown; ref_id?: unknown; receive_id?: unknown }) => isProductionPosting(table, row.id, row)))) {
    throw new Error("Posted production requires a version 3 backup");
  }
  if (source.version === 3) {
    if (!Array.isArray(source.pending)) throw new Error("Missing pending backup work");
    const seen=new Set<string>();
    data.pending=source.pending.map((entry: OutboxItem) => {
      if (!entry || typeof entry.id !== "string" || !entry.id || seen.has(entry.id) || !SYNC_TABLE_SET.has(entry.table) || !["insert","update","void"].includes(entry.op) || entry.synced_at !== null || typeof entry.payload !== "string" || typeof entry.created_at !== "string" || (entry.batch_id !== undefined && typeof entry.batch_id !== "string") || (entry.actor_id !== undefined && typeof entry.actor_id !== "string") || !lookup(entry.table,entry.row_id) || (entry.sequence !== undefined && (!Number.isSafeInteger(entry.sequence) || entry.sequence < 1))) throw new Error("Invalid pending backup work");
      seen.add(entry.id);
      const payload=JSON.parse(entry.payload);
      if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.id !== entry.row_id) throw new Error("Invalid pending payload");
      if (isProductionPosting(entry.table, entry.row_id, payload)) {
        throw new Error("Posted production cannot be queued from backup");
      }
      validateIntegers(payload);
      // Explicit fields keep credentials or arbitrary queue metadata out of imports.
      return {id:entry.id,table:entry.table,row_id:entry.row_id,op:entry.op,payload:entry.payload,created_at:entry.created_at,synced_at:null,...(entry.sequence === undefined?{}:{sequence:entry.sequence}),...(entry.batch_id === undefined?{}:{batch_id:entry.batch_id}),...(entry.actor_id === undefined?{}:{actor_id:entry.actor_id})};
    });
  }
  return data as BackupData;
}

export async function importBackup(input: unknown, options: { requireEmpty?: boolean } = {}): Promise<void> {
  const data = validateBackup(input); // Validate before clearing ANY existing books.
  invalidateSyncRequests();
  await db.transaction("rw", [...BACKUP_TABLES.map((name) => db.table(name)), db.outbox, db.devices], async () => {
    if (options.requireEmpty && (await Promise.all(db.tables.map((table) => table.count()))).some(Boolean)) throw new Error("This browser already holds books. Unlock as owner before replacing them.");
    if (data.version === 3) (Dexie.currentTransaction as unknown as Record<string, unknown>)[REMOTE_TRANSACTION] = true;
    await db.outbox.clear();
    await db.devices.clear();
    for (const name of BACKUP_TABLES) {
      await db.table(name).clear();
      await db.table(name).bulkAdd(data[name]);
    }
    for (const product of data.products) {
      const stock_qty=await recomputeStockQty(product.id);
      if (!Number.isSafeInteger(stock_qty)) throw new Error("Invalid restored stock");
      await db.products.update(product.id,{stock_qty});
    }
    for(const batch of data.batches)if(batch.ledger_tracked)await db.batches.update(batch.id,{quantity:batchBalance(batch.id,data.stock_movements)});
    for (const customer of data.customers) {
      const balance=data.deni_ledger.filter((row: any) => row.customer_id === customer.id).reduce((sum: number,row: any) => sum+row.amount,0);
      if (!Number.isSafeInteger(balance)) throw new Error("Invalid restored balance");
      await db.customers.update(customer.id,{balance});
    }
    // A whole backup may contain weeks of sales. Preserve each sale's atomic
    // cohort, rather than trying to send the entire restore in one HTTP batch.
    if (data.version === 3) await db.outbox.bulkAdd(data.pending!);
    else await db.outbox.toCollection().modify((entry) => {
      const row = JSON.parse(entry.payload);
      const saleId = entry.table === "sales" ? row.id
        : ["sale_lines", "tenders", "deni_ledger"].includes(entry.table) ? row.sale_id
        : entry.table === "stock_movements" && ["sale", "void"].includes(row.type) ? row.ref_id : null;
      entry.batch_id = saleId ? `restored-sale:${saleId}` : `restored-event:${row.created_at ?? row.incurred_at ?? row.id}:${row.user_id ?? ""}`;
    });
  });
  // A backup must never retain another shop's cloud identity or cursor.
  if (typeof window !== "undefined") {
    clearSession();
    localStorage.setItem("kan_backup_restored", "1");
    clearDeviceToken();
    localStorage.removeItem("kan_cloud_pair_device_id");
    localStorage.removeItem("duuka_paired_shop_id");
  }
}

export function downloadBackup(data: BackupData): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kan-${new Date().toISOString().split("T")[0]}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Keep the URL alive until the browser has consumed the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function uploadBackup(): Promise<BackupData> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.oncancel = () => reject(new Error("No file selected"));
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        reject(new Error("No file selected"));
        return;
      }
      try {
        const text = await file.text();
        const data = JSON.parse(text) as BackupData;
        resolve(data);
      } catch (err) {
        reject(err);
      }
    };
    input.click();
  });
}
