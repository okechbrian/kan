import type { Batch, Product, StockMovement, Warehouse } from "../db";
import { warehouseBalances } from "../commerce/warehouses";
import { inSalesPeriod } from "./sales-report";
import { toCsv } from "./suite";

export function inventoryReport(
  shopId: string, products: Product[], batches: Batch[], warehouses: Warehouse[],
  movements: StockMovement[], asOf: string,
) {
  const balances = warehouseBalances(shopId, products, batches, warehouses,
    movements.filter(row => inSalesPeriod(row.created_at, { from: "", to: asOf })));
  const rows = new Map(products.filter(product => product.shop_id === shopId).map(product => [product.id, {
    id: product.id, name: product.name, unit: product.unit, quantity: 0, cost: 0,
    retail: 0, sellingPrice: product.selling_price, estimated: false,
  }]));
  for (const balance of balances.rows) {
    const row = rows.get(balance.productId);
    if (!row) continue;
    row.quantity += balance.quantity;
    row.cost += balance.value;
    row.estimated ||= balance.estimated;
  }
  return Array.from(rows.values()).map(row => ({ ...row, retail: row.quantity * row.sellingPrice }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function inventoryReportCsv(branch: string, asOf: string, rows: ReturnType<typeof inventoryReport>) {
  return toCsv(["Product", "Unit", "Quantity", "Cost UGX", "Retail UGX", "Cost basis", "Branch", "As of Uganda date"],
    rows.map(row => ["Product: " + row.name, row.unit, row.quantity, row.cost, row.retail,
      row.estimated ? "Includes estimates" : "Recorded lots", "Branch: " + branch, asOf]));
}
