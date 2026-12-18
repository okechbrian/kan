import { toCsv } from "./suite";

export type PurchaseReportRow = {
  id: string;
  day: string;
  supplier: string;
  reference: string;
  kind: "Receipt" | "Supplier return";
  amount: number;
};

export function purchaseReportCsv(branch: string, rows: readonly PurchaseReportRow[]) {
  return toCsv(["Uganda date", "Supplier", "Reference", "Type", "Net received UGX", "Branch"],
    rows.map(row => [row.day, "Supplier: " + row.supplier, "Ref: " + row.reference,
      row.kind, row.amount, "Branch: " + branch]));
}
