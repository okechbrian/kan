import Dexie from "dexie";
import { expect, it } from "vitest";
import { db } from "../src/lib/db";

it("opens v1 till books without rewriting a pending sale or its outbox", async () => {
  const legacy = new Dexie("duuka");
  legacy.version(1).stores({
    businesses: "id",
    shops: "id, business_id, shop_code",
    users: "id, business_id, shop_id, [business_id+shop_id]",
    products: "id, shop_id, name, [shop_id+name]",
    customers: "id, shop_id, name, [shop_id+name]",
    shifts: "id, shop_id, user_id, status, [shop_id+status]",
    sales: "id, shop_id, shift_id, user_id, customer_id, status, created_at, [shop_id+created_at]",
    sale_lines: "id, sale_id, product_id",
    tenders: "id, sale_id",
    stock_movements: "id, shop_id, product_id, type, ref_id, created_at, [shop_id+product_id]",
    deni_ledger: "id, shop_id, customer_id, type, created_at, [shop_id+customer_id]",
    cash_movements: "id, shop_id, shift_id, type, created_at",
    devices: "id, shop_id, token",
    outbox: "id, table, row_id, created_at, synced_at",
  });
  const scope = { business_id: "demo", shop_id: "branch" };
  const sale = { ...scope, id: "sale", status: "completed", total: 5000 };
  const product = { ...scope, id: "sugar", stock_qty: 9 };
  const queued = { ...scope, id: "event", table: "sales", row_id: sale.id,
    payload: JSON.stringify(sale), synced_at: null, batch_id: "batch" };
  try {
    await legacy.table("sales").add(sale);
    await legacy.table("products").add(product);
    await legacy.table("outbox").add(queued);
    legacy.close();
    await db.open();
    expect(db.tables.map(table => table.name)).toContain("staff_sign_ins");
    expect(await db.sales.toArray()).toEqual([sale]);
    expect(await db.products.toArray()).toEqual([product]);
    expect(await db.outbox.toArray()).toEqual([queued]);
  } finally {
    legacy.close();
    await db.delete();
  }
});
