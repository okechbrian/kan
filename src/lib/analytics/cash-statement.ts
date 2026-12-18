import { ugandaDate } from "../commerce/batch-ledger";
import type { CashMovement } from "../db";
import { inSalesPeriod } from "./sales-report";
import { toCsv } from "./suite";

type Period = { from: string; to: string };
type CashSale = {
  id: string;
  status: string;
  created_at: string;
  tenders: readonly { method: string; amount: number }[];
};

const movementKinds = {
  collection_cash: { label: "Cash collection", direction: 1 },
  draw: { label: "Cash draw", direction: -1 },
  expense: { label: "Till expense", direction: -1 },
  refund: { label: "Cash refund", direction: -1 },
};

export function cashStatement(
  sales: readonly CashSale[],
  movements: readonly CashMovement[],
  voidDates: Readonly<Record<string, string>>,
  period: Period,
) {
  const entries: { id: string; reference: string; posted: string; kind: string; amount: number }[] = [];
  let undatedVoids = 0;
  for (const sale of sales) {
    if (sale.status !== "completed" && sale.status !== "voided") continue;
    const cash = sale.tenders.reduce((sum, tender) => tender.method === "cash" ? sum + tender.amount : sum, 0);
    if (!cash) continue;
    const voidedAt = voidDates[sale.id];
    if (sale.status === "voided" && !voidedAt) {
      undatedVoids++;
      continue;
    }
    if (inSalesPeriod(sale.created_at, period)) {
      entries.push({ id: "sale:" + sale.id, reference: sale.id, posted: sale.created_at, kind: "Cash sale", amount: cash });
    }
    if (sale.status === "voided" && inSalesPeriod(voidedAt, period)) {
      entries.push({ id: "void:" + sale.id, reference: sale.id, posted: voidedAt, kind: "Cash void", amount: -cash });
    }
  }
  for (const movement of movements) {
    if (!inSalesPeriod(movement.created_at, period)) continue;
    const kind = movementKinds[movement.type];
    entries.push({ id: "movement:" + movement.id, reference: movement.id, posted: movement.created_at,
      kind: kind.label, amount: movement.amount * kind.direction });
  }

  const rows = entries.sort((a, b) => Date.parse(b.posted) - Date.parse(a.posted) || a.id.localeCompare(b.id))
    .map(row => ({ ...row, day: ugandaDate(row.posted) }));
  const cashIn = rows.reduce((sum, row) => sum + Math.max(0, row.amount), 0);
  const cashOut = rows.reduce((sum, row) => sum + Math.max(0, -row.amount), 0);
  return { rows, cashIn, cashOut, net: cashIn - cashOut, undatedVoids };
}

export function cashStatementCsv(branch: string, period: Period, statement: ReturnType<typeof cashStatement>) {
  const scope = ["Branch: " + branch, period.from, period.to, statement.undatedVoids] as const;
  return toCsv(["Uganda date", "Reference", "Type", "Cash in UGX", "Cash out UGX", "Net UGX",
    "Branch", "From Uganda date", "To Uganda date", "Undated void pairs omitted"], [
    ...statement.rows.map(row => [row.day, "Ref: " + row.reference, row.kind,
      Math.max(0, row.amount), Math.max(0, -row.amount), row.amount, ...scope]),
    ["", "", "Total", statement.cashIn, statement.cashOut, statement.net, ...scope],
  ]);
}
