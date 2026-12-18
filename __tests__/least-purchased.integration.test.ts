import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { SYNC_TRANSACTION_OPTIONS } from "../src/lib/server-sync";
import { ugandaDate } from "../src/lib/commerce/batch-ledger";
import { GET } from "../src/app/api/platform/least-purchased/route";
import { GET as MOST } from "../src/app/api/platform/most-purchased/route";

it.skipIf(process.env.KAN_LEAST_PURCHASED_INTEGRATION !== "1")("ranks both ends of net units over seven completed Uganda days", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const zero = randomUUID(), out = randomUUID(), shift = randomUUID();
  const now = new Date();
  const date = (offset: number) => new Date(ugandaDate(new Date(now.getTime() + offset * 86_400_000)) + "T00:00:00+03:00");
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.$transaction(async tx => {
      await tx.shift.create({ data: { id: shift, shop_id: fixture.shop, user_id: fixture.owner } });
      for (const [id, name] of [[zero, "Fixture zero sales"], [out, "Fixture exhausted"]]) {
        await tx.product.create({ data: { id, name, shop_id: fixture.shop, unit: "pc", buying_price: 1000, selling_price: 2000 } });
      }
      await tx.stockMovement.create({ data: { id: randomUUID(), product_id: zero, shop_id: fixture.shop,
        user_id: fixture.owner, qty_delta: 3, type: "adjust", created_at: date(-3) } });
      const sales = [
        { id: randomUUID(), created_at: date(-7), status: "completed", qty: 4 },
        { id: randomUUID(), created_at: new Date(date(-7).getTime() - 1), status: "completed", qty: 20 },
        { id: randomUUID(), created_at: date(0), status: "completed", qty: 20 },
        { id: randomUUID(), created_at: date(-2), status: "voided", qty: 20 },
        { id: randomUUID(), created_at: date(-2), status: "completed", qty: 8, productId: out },
      ];
      for (const sale of sales) {
        await tx.sale.create({ data: { id: sale.id, shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner,
          status: sale.status, created_at: sale.created_at, total: 1000 * sale.qty } });
        const line = randomUUID();
        await tx.saleLine.create({ data: { id: line, sale_id: sale.id, product_id: sale.productId ?? fixture.product,
          qty: sale.qty, unit_price: 1000, line_total: 1000 * sale.qty, buying_price_snapshot: 500 } });
        if (sale === sales[0]) await tx.stockMovement.create({ data: {
          id: "ret:" + randomUUID() + ":" + line, ref_id: sale.id, product_id: fixture.product,
          shop_id: fixture.shop, user_id: fixture.owner, qty_delta: 1, type: "sale_return", created_at: date(-1),
        } });
      }
    }, SYNC_TRANSACTION_OPTIONS);
    const view = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/least-purchased?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const response = await view(fixture.shop, fixture.sessions[0]);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ from: ugandaDate(date(-7)), to: ugandaDate(date(-1)) });
    expect(result.products.map((row: { id: string; net: number }) => [row.id, row.net]))
      .toEqual([[zero, 0], [fixture.product, 3]]);
    expect((await (await view(fixture.shop, fixture.sessions[1])).json())).toEqual(result);
    expect((await view(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
    expect((await view(fixture.shop)).status).toBe(401);
    const top = (shop: string, session: string) => MOST(new Request("http://localhost/api/platform/most-purchased?" +
      new URLSearchParams({ shop }), { headers: { Cookie: "kan_session=" + session } }));
    const best = await top(fixture.shop, fixture.sessions[0]);
    expect(best.status).toBe(200);
    const ranked = await best.json();
    expect(ranked).toMatchObject({ from: result.from, to: result.to });
    expect(ranked.products.map((row: { id: string; net: number }) => [row.id, row.net]))
      .toEqual([[out, 8], [fixture.product, 3]]);
    expect(await (await top(fixture.shop, fixture.sessions[1])).json()).toEqual(ranked);
    expect((await top(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
  } finally { await db.$disconnect(); }
}, 180000);
