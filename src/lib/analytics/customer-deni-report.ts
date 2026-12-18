import type { Customer, DeniLedger } from "../db";
import { ugandaDate } from "../commerce/batch-ledger";
import { toCsv } from "./suite";

type Period = { from: string; to: string };

export function customerDeniRows(customers: readonly Customer[], ledger: readonly DeniLedger[], period: Period) {
  const rows = new Map(customers.map(customer => [customer.id, {
    id: customer.id, name: customer.name, shopId: customer.shop_id,
    opening: 0, credit: 0, collections: 0, reversals: 0, closing: 0,
  }]));
  for (const entry of ledger) {
    const row = rows.get(entry.customer_id);
    if (!row || entry.shop_id !== row.shopId || !Number.isFinite(Date.parse(entry.created_at))) continue;
    const day = ugandaDate(entry.created_at);
    if (period.to && day > period.to) continue;
    row.closing += entry.amount;
    if (period.from && day < period.from) row.opening += entry.amount;
    else if (entry.type === "sale_credit") row.credit += entry.amount;
    else if (entry.type === "collection") row.collections -= entry.amount;
    else row.reversals -= entry.amount;
  }
  return Array.from(rows.values()).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function customerDeniCsv(branch: string, period: Period, rows: ReturnType<typeof customerDeniRows>) {
  return toCsv(["Customer", "Opening UGX", "Credit sales UGX", "Collections UGX", "Reversals UGX",
    "Closing UGX", "Branch", "From Uganda date", "To Uganda date"], rows.map(row => [
    "Customer: " + row.name, row.opening, row.credit, row.collections, row.reversals, row.closing,
    "Branch: " + branch, period.from, period.to,
  ]));
}
