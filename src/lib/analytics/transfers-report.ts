import { toCsv } from "./suite";

export type TransferReportRow = {
  id: string;
  day: string;
  from: string;
  to: string;
  status: string;
  items: number;
};

export function transferReportCsv(branch: string, rows: readonly TransferReportRow[]) {
  return toCsv(["Created Uganda date", "Reference", "Source", "Destination", "Status", "Product lines", "Branch"],
    rows.map(row => [row.day, "Ref: " + row.id, "Source: " + row.from,
      "Destination: " + row.to, row.status, row.items, "Branch: " + branch]));
}
