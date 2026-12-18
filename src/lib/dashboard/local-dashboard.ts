import { returnReport } from "../analytics/returns";
import { inSalesPeriod } from "../analytics/sales-report";
import { db } from "../db";
import { dashboardDates, dashboardMetrics } from "./live-metrics";

export async function readLocalDashboard(shopId: string, now: Date) {
  return db.transaction("r", [db.shops, db.sales, db.sale_lines, db.stock_movements, db.expenses,
    db.cash_movements, db.customers, db.deni_ledger, db.products, db.batches], async () => {
    const [branch, sales, stock, expenses, cashExpenses, customers, deni, products, batches] = await Promise.all([
      db.shops.get(shopId),
      db.sales.where("shop_id").equals(shopId).toArray(),
      db.stock_movements.where("shop_id").equals(shopId).toArray(),
      db.expenses.where("shop_id").equals(shopId).toArray(),
      db.cash_movements.where("shop_id").equals(shopId).toArray(),
      db.customers.where("shop_id").equals(shopId).toArray(),
      db.deni_ledger.where("shop_id").equals(shopId).toArray(),
      db.products.where("shop_id").equals(shopId).toArray(),
      db.batches.where("shop_id").equals(shopId).toArray(),
    ]);
    if (!branch) return null;
    const dates = dashboardDates(now);
    const returnMoves = stock.filter(row => row.type === "sale_return" &&
      inSalesPeriod(row.created_at, { from: dates.previous.from, to: dates.current.to }));
    const saleIds = new Set(sales.map(row => row.id));
    const returnLines = await db.sale_lines.where("sale_id")
      .anyOf(Array.from(new Set(returnMoves.map(row => row.ref_id).filter(id => saleIds.has(id))))).toArray();
    const quantities = new Map<string, number>();
    for (const row of stock) {
      if (!inSalesPeriod(row.created_at, { from: "", to: dates.current.to })) continue;
      quantities.set(row.product_id, (quantities.get(row.product_id) ?? 0) + row.qty_delta);
    }
    const customerIds = new Set(customers.map(row => row.id));
    const deniThrough = (to: string) => deni.reduce((sum, row) =>
      customerIds.has(row.customer_id) && inSalesPeriod(row.created_at, { from: "", to }) ? sum + row.amount : sum, 0);
    return {
      branch,
      metrics: dashboardMetrics({
        sales, returns: returnReport(returnMoves, returnLines), expenses, cashExpenses,
        deni: deniThrough(dates.current.to), previousDeni: deniThrough(dates.previous.to),
        products: products.filter(row => row.active),
        quantities,
        batches: batches.filter(row => row.ledger_tracked && row.quantity > 0).map(row => ({
          id: row.id, productId: row.product_id, quantity: row.quantity, expiryDate: row.expiry_date,
        })),
      }, now),
    };
  });
}
