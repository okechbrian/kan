import { expiryAlerts, stockAlerts, type BatchLike, type ProductLike } from "../analytics/alerts";
import { averageBasket, completedSales, salesByDay, type SaleLike } from "../analytics/sales";
import type { Product } from "../db";
import {parseImportCsv} from "../commerce/catalogue-import";
import {branchCopyPlan} from "../commerce/branch-copy";

export type CsvProductRow = {
  name: string;
  unit: string;
  buying_price: number;
  selling_price: number;
  stock_qty: number;
  barcode: string;
  brand: string;
};

export function parseProductsCsv(text:string){const result=parseImportCsv(text);return {errors:result.errors,rows:result.rows.map(row=>({name:row.input.name,unit:row.input.unit,buying_price:row.input.buyingPrice,selling_price:row.input.sellingPrice,stock_qty:row.openingQty,barcode:row.input.barcode??"",brand:row.input.brand??""}))};}
export function buildBranchCopyPlan(source:readonly Product[],target:string,existingNames:readonly string[]):Product[]{return branchCopyPlan([...source],existingNames.map((name,index)=>({id:String(index),name,barcode:"",sku_code:""}) as Product),target).rows;}

export function summarizeDashboard(input: {
  sales: SaleLike[];
  expenses: { amount: number }[];
  products: ProductLike[];
  batches: BatchLike[];
  customers: { balance: number }[];
}) {
  const completed = completedSales(input.sales);
  const totalRevenue = completed.reduce((sum, sale) => sum + sale.total, 0);
  const orderCount = completed.length;
  const avgBasket = averageBasket(completed);
  const totalExpenses = input.expenses.reduce((sum, item) => sum + item.amount, 0);
  const cogs = completed.reduce(
    (sum, sale) =>
      sum +
      sale.lines.reduce(
        (lineSum, line) => lineSum + line.buyingPriceSnapshot * line.qty,
        0,
      ),
    0,
  );
  const netEstimate = totalRevenue - cogs - totalExpenses;
  const totalDeni = input.customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0);
  const lowStockCount = stockAlerts(input.products).length;
  const expiringCount = expiryAlerts(input.batches).length;
  const dailySeries = salesByDay(completed).slice(-7);

  return {
    totalRevenue,
    orderCount,
    averageBasket: avgBasket,
    totalExpenses,
    netEstimate,
    totalDeni,
    lowStockCount,
    expiringCount,
    dailySeries,
  };
}

export function validateExpenseInput(input: {
  category: string;
  amount: number;
  description: string;
}) {
  const category = input.category.trim();
  const description = input.description.trim();
  if (!category) return { ok: false as const, error: "Category is required." };
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    return { ok: false as const, error: "Amount must be a positive integer in UGX." };
  }
  return {
    ok: true as const,
    value: { category, amount: input.amount, description },
  };
}

export function validatePurchaseInput(input: {
  supplierName: string;
  items: { name: string; qty: number; unit_cost: number }[];
  paid: number;
}) {
  const supplierName = input.supplierName.trim();
  if (!supplierName) {
    return { ok: false as const, error: "Supplier name is required." };
  }
  if (input.items.length === 0) {
    return { ok: false as const, error: "Add at least one item." };
  }
  let total = 0;
  for (const item of input.items) {
    if (!item.name.trim()) {
      return { ok: false as const, error: "Each item needs a product name." };
    }
    if (!Number.isSafeInteger(item.qty) || item.qty <= 0) {
      return { ok: false as const, error: "Quantity must be a positive integer." };
    }
    if (!Number.isSafeInteger(item.unit_cost) || item.unit_cost < 0) {
      return { ok: false as const, error: "Unit cost must be an integer in UGX." };
    }
    total += item.qty * item.unit_cost;
  }
  if (!Number.isSafeInteger(input.paid) || input.paid < 0 || input.paid > total) {
    return { ok: false as const, error: "Paid amount must be an integer between 0 and total." };
  }
  return { ok: true as const, total };
}

export function validateReservedOrderInput(input: {
  customerName: string;
  lines: { name: string; qty: number; unit_price: number }[];
  depositUgx: number;
}) {
  const customerName = input.customerName.trim();
  if (!customerName) {
    return { ok: false as const, error: "Customer name is required." };
  }
  if (input.lines.length === 0) {
    return { ok: false as const, error: "Add at least one line item." };
  }
  let total = 0;
  for (const line of input.lines) {
    if (!line.name.trim()) {
      return { ok: false as const, error: "Item name is required." };
    }
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0) {
      return { ok: false as const, error: "Quantity must be a positive integer." };
    }
    if (!Number.isSafeInteger(line.unit_price) || line.unit_price <= 0) {
      return { ok: false as const, error: "Unit price must be a positive integer UGX." };
    }
    total += line.qty * line.unit_price;
  }
  if (!Number.isSafeInteger(input.depositUgx) || input.depositUgx < 0 || input.depositUgx > total) {
    return { ok: false as const, error: "Deposit must be an integer between 0 and order total." };
  }
  return { ok: true as const, total };
}
