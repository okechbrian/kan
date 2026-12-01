import { db, type Batch, type Product, type StockMovement, type Warehouse } from "../db";
import { getCurrentUser, requireTillPermission } from "../session";
import { generateId } from "../uuid";
import { syncNow } from "../sync";
import { warehouseName } from "./warehouse-name";

export type LocationBalance = { locationId: string | null; productId: string; name: string; unit: string; quantity: number; value: number; estimated: boolean };
function integer(value: number) {
  if (!Number.isSafeInteger(value)) throw new Error("Location balance exceeds the supported integer range");
  return value;
}

/** One movement contributes to exactly one location. Never trust quantity projections. */
export function warehouseBalances(shopId: string, products: Product[], batches: Batch[], warehouses: Warehouse[], movements: StockMovement[]) {
  const items = new Map(products.filter(p => p.shop_id === shopId).map(p => [p.id, p]));
  const lots = new Map(batches.filter(b => b.shop_id === shopId && b.ledger_tracked).map(b => [b.id, b]));
  const locations = new Map(warehouses.filter(w => w.shop_id === shopId).map(w => [w.id, w]));
  const result = new Map<string, LocationBalance>();
  for (const movement of movements.filter(m => m.shop_id === shopId)) {
    const product = items.get(movement.product_id);
    const batch = movement.batch_id ? lots.get(movement.batch_id) : undefined;
    if (!product || movement.batch_id && (!batch || batch.product_id !== product.id) || batch?.warehouse_id && !locations.has(batch.warehouse_id)) throw new Error("Invalid stock location reference; owner review required");
    const locationId = batch?.warehouse_id || null;
    const key = JSON.stringify([product.id, locationId]);
    const row = result.get(key) ?? { locationId, productId: product.id, name: product.name, unit: product.unit, quantity: 0, value: 0, estimated: false };
    const cost = batch ? batch.unit_cost : product.buying_price;
    if (!Number.isSafeInteger(cost) || cost! < 0) throw new Error("Invalid location unit cost");
    row.quantity = integer(row.quantity + integer(movement.qty_delta));
    row.value = integer(row.value + integer(movement.qty_delta * cost!));
    row.estimated ||= !batch || !!batch.cost_estimated;
    result.set(key, row);
  }
  const rows = Array.from(result.values()).sort((a,b) => a.name.localeCompare(b.name) || (a.locationId ?? "").localeCompare(b.locationId ?? ""));
  return { rows, totalValue: rows.reduce((sum, row) => integer(sum + row.value), 0) };
}

export async function readWarehouseBalances(shopId: string) {
  return db.transaction("r", [db.users, db.shops, db.products, db.batches, db.warehouses, db.stock_movements], async () => {
    const actor = await getCurrentUser();
    if (!actor || actor.shopId !== shopId) throw new Error("Unlock this shop with an authorized PIN");
    await requireTillPermission(actor.userId, shopId, "manage_stock");
    const [products, batches, warehouses, movements] = await Promise.all([
      db.products.where("shop_id").equals(shopId).toArray(), db.batches.where("shop_id").equals(shopId).toArray(),
      db.warehouses.where("shop_id").equals(shopId).toArray(), db.stock_movements.where("shop_id").equals(shopId).toArray(),
    ]);
    return { ...warehouseBalances(shopId, products, batches, warehouses, movements), warehouses, legacyBatches: batches.filter(b => !b.ledger_tracked).length };
  });
}

export async function createWarehouse(opts: { shopId: string; userId: string; name: string; id?: string }) {
  const name = warehouseName(opts.name), id = opts.id ?? generateId();
  await db.transaction("rw", [db.users, db.shops, db.warehouses], async () => {
    const actor = await getCurrentUser();
    if (!actor || actor.userId !== opts.userId || actor.shopId !== opts.shopId) throw new Error("Unlock this shop first");
    await requireTillPermission(opts.userId, opts.shopId, "manage_stock");
    const existing = await db.warehouses.get(id);
    if (existing) {
      if (existing.shop_id !== opts.shopId || existing.name !== name || !existing.active) throw new Error("Location retry conflicts with saved details");
      return;
    }
    const locations = await db.warehouses.where("shop_id").equals(opts.shopId).toArray();
    if (locations.some(w => w.name.trim().toLowerCase() === name.toLowerCase())) throw new Error("A location with this name already exists");
    await db.warehouses.add({ id, shop_id: opts.shopId, name, active: true, created_at: new Date().toISOString() });
  });
  void syncNow();
  return id;
}
