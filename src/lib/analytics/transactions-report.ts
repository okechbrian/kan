import { inSalesPeriod } from "./sales-report";
import { toCsv } from "./suite";

type Period = Parameters<typeof inSalesPeriod>[1];
type LedgerRow = { id: string; created_at: string; total: number };

export function transactionRows(
  sales: readonly (LedgerRow & { status: string })[],
  returns: readonly LedgerRow[],
  period: Period,
) {
  const rows = [
    ...sales.filter(row => row.status === "completed" || row.status === "voided").map(row => ({
      ...row,
      kind: row.status === "voided" ? "Voided sale" : "Completed sale",
      net: row.status === "voided" ? 0 : row.total,
    })),
    ...returns.map(row => ({ ...row, kind: "Return", net: -row.total })),
  ];
  return rows.filter(row => inSalesPeriod(row.created_at, period))
    .map(row => ({
      reference: row.id,
      timestamp: Date.parse(row.created_at),
      when: new Date(Date.parse(row.created_at) + 3 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " "),
      kind: row.kind,
      amount: row.total,
      net: row.net,
    }))
    .sort((a, b) => b.timestamp - a.timestamp || a.reference.localeCompare(b.reference));
}

export function transactionCsv(branch: string, period: Period, rows: ReturnType<typeof transactionRows>) {
  return toCsv(["Uganda date and time", "Reference", "Type", "Amount UGX", "Net sales UGX",
    "Branch", "From Uganda date", "To Uganda date"], rows.map(row =>
    [row.when, "Ref: " + row.reference, row.kind, row.amount, row.net, "Branch: " + branch, period.from, period.to]));
}
