import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/platform/dashboard/route";

it.skipIf(process.env.KAN_DASHBOARD_INTEGRATION !== "1")("reconciles separate owner sessions to the same branch snapshot and rejects foreign branches", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const shift = randomUUID();
  const sale = randomUUID();
  const line = randomUUID();
  const expense = randomUUID();
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.$transaction(async tx => {
      await tx.shift.create({ data: { id: shift, shop_id: fixture.shop, user_id: fixture.owner } });
      await tx.sale.create({ data: { id: sale, shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner, total: 12000 } });
      await tx.saleLine.create({ data: { id: line, sale_id: sale, product_id: fixture.product,
        qty: 2, unit_price: 6000, line_total: 12000, buying_price_snapshot: 1000 } });
      await tx.stockMovement.create({ data: { id: "ret:" + randomUUID() + ":" + line, shop_id: fixture.shop,
        product_id: fixture.product, user_id: fixture.owner, type: "sale_return", ref_id: sale, qty_delta: 1 } });
      await tx.deniLedger.create({ data: { id: randomUUID(), shop_id: fixture.shop, customer_id: fixture.customer,
        user_id: fixture.owner, type: "sale_credit", amount: 3000, sale_id: sale } });
      await tx.expense.create({ data: { id: expense, shop_id: fixture.shop, category: "Transport", amount: 1000 } });
      await tx.cashMovement.create({ data: { id: expense, shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner,
        type: "expense", amount: 1000, reason: "Mirrored expense" } });
    });
    const dashboard = (shop: string, session?: string, business = fixture.business) => GET(new Request(
      "http://localhost/api/platform/dashboard?" + new URLSearchParams({ shop, business }),
      { headers: session ? { Cookie: "kan_session=" + session } : {} },
    ));
    const first = await dashboard(fixture.shop, fixture.sessions[0]);
    const second = await dashboard(fixture.shop, fixture.sessions[1]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const snapshot = await first.json();
    expect((await second.json()).metrics).toEqual(snapshot.metrics);
    expect(snapshot.metrics).toMatchObject({ net: 6000, count: 1, expenses: 1000, deni: 3000,
      delta: { net: 6000, count: 1, expenses: 1000, deni: 3000 } });
    expect(snapshot.metrics.daily.at(-1)).toMatchObject({ gross: 12000, refunds: 6000, net: 6000 });
    expect(snapshot.channels).toMatchObject({ storefront: false, directory: false });
    expect(snapshot.branches.map((row: { id: string }) => row.id).sort()).toEqual([fixture.shop, fixture.source].sort());
    const other = await dashboard(fixture.source, fixture.sessions[0]);
    expect(other.status).toBe(200);
    expect((await other.json()).metrics).toMatchObject({ net: 0, expenses: 0, deni: 0 });
    expect((await dashboard(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
    expect((await dashboard(fixture.shop, fixture.sessions[0], fixture.control.business)).status).toBe(403);
    expect((await dashboard(fixture.shop)).status).toBe(401);
  } finally {
    await db.$disconnect();
  }
}, 180000);
