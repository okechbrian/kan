import { describe, expect, it } from "vitest";
import { cashStatement, cashStatementCsv } from "../src/lib/analytics/cash-statement";
import type { CashMovement } from "../src/lib/db";

describe("branch till cash statement", () => {
  it("reconciles split tenders, later voids and cash movements across Uganda days", () => {
    const before = "2026-12-16T20:59:59Z";
    const during = "2026-12-16T21:00:00Z";
    const sales = [
      { id: "split", status: "completed", created_at: during, tenders: [
        { method: "cash", amount: 12000 }, { method: "momo", amount: 4000 }, { method: "credit", amount: 1000 },
      ] },
      { id: "void", status: "voided", created_at: before, tenders: [{ method: "cash", amount: 2000 }] },
      { id: "undated", status: "voided", created_at: during, tenders: [{ method: "cash", amount: 4000 }] },
      { id: "credit", status: "completed", created_at: during, tenders: [{ method: "credit", amount: 9000 }] },
    ];
    const movement = (type: CashMovement["type"], amount: number): CashMovement => ({
      id: type, type, amount, shop_id: "branch", shift_id: "shift", user_id: "owner", reason: "", created_at: during,
    });
    const movements = [movement("collection_cash", 3000), movement("expense", 1500),
      movement("draw", 500), movement("refund", 1000)];
    const period = { from: "2026-12-17", to: "2026-12-17" };
    const statement = cashStatement(sales, movements, { void: during }, period);
    expect(statement).toMatchObject({ cashIn: 15000, cashOut: 5000, net: 10000, undatedVoids: 1 });
    expect(statement.rows.map(row => row.kind).sort()).toEqual(
      ["Cash collection", "Cash draw", "Cash refund", "Cash sale", "Cash void", "Till expense"],
    );
    expect(cashStatementCsv("Fixture branch", period, statement)).toContain(
      ",,Total,15000,5000,10000,Branch: Fixture branch,2026-12-17,2026-12-17,1",
    );
    const full = cashStatement(sales, movements, { void: during }, { from: "", to: "" });
    const expectedClosingCash = 2000 + 12000 + 3000 - 1500 - 500 - 1000;
    expect(2000 + full.net).toBe(expectedClosingCash);
  });
});
