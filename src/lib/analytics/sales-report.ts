import { validBatchDate, ugandaDate } from "../commerce/batch-ledger";
import { toCsv } from "./suite";

type Period = { from: string; to: string };
type SalesDay = { day: string; count: number; gross: number; refunds: number; net: number };

export function validSalesPeriod({ from, to }: Period) {
  return (!from || validBatchDate(from)) && (!to || validBatchDate(to)) && (!from || !to || from <= to);
}

export function inSalesPeriod(timestamp: string, period: Period) {
  if (!Number.isFinite(Date.parse(timestamp))) return false;
  const day = ugandaDate(timestamp);
  return (!period.from || day >= period.from) && (!period.to || day <= period.to);
}

export function salesReportDays(
  sales: readonly { created_at: string; status: string; total: number }[],
  returns: readonly { created_at: string; total: number }[],
): SalesDay[] {
  const days = new Map<string, SalesDay>();
  function dayFor(timestamp: string) {
    const day = ugandaDate(timestamp);
    const row = days.get(day) ?? { day, count: 0, gross: 0, refunds: 0, net: 0 };
    days.set(day, row);
    return row;
  }
  for (const sale of sales) {
    if (sale.status !== "completed") continue;
    const row = dayFor(sale.created_at);
    row.count += 1;
    row.gross += sale.total;
    row.net += sale.total;
  }
  for (const entry of returns) {
    const row = dayFor(entry.created_at);
    row.refunds += entry.total;
    row.net -= entry.total;
  }
  return Array.from(days.values()).sort((a, b) => a.day.localeCompare(b.day));
}

export function salesReportCsv(branch: string, period: Period, days: readonly SalesDay[]) {
  return toCsv(["Uganda date", "Completed sales", "Gross UGX", "Returns UGX", "Net UGX",
    "Branch", "From Uganda date", "To Uganda date"], days.map(row =>
    [row.day, row.count, row.gross, row.refunds, row.net, "Branch: " + branch, period.from, period.to]));
}
