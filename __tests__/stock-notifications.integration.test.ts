import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/platform/stock-notifications/route";

it.skipIf(process.env.KAN_STOCK_NOTIFICATIONS_INTEGRATION !== "1")("emits one stock exhaustion event per positive-to-nonpositive crossing", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    const now = Date.now();
    const movement = (product_id: string, shop_id: string, qty_delta: number, age: number) => ({
      id: randomUUID(), product_id, shop_id, qty_delta, created_at: new Date(now - age), user_id: fixture.owner, type: "adjust",
    });
    const old = 15 * 86_400_000;
    await db.stockMovement.updateMany({ where: { shop_id: fixture.shop, product_id: fixture.product },
      data: { created_at: new Date(now - old - 2000) } });
    await db.stockMovement.createMany({ data: [
      movement(fixture.product, fixture.shop, 10, old + 1000),
      movement(fixture.product, fixture.shop, -10, old),
      movement(fixture.product, fixture.shop, -5, 5000),
      movement(fixture.product, fixture.shop, -1, 4000),
      movement(fixture.product, fixture.shop, 4, 3000),
      movement(fixture.product, fixture.shop, -4, 2000),
      movement(fixture.product, fixture.shop, -1, 1000),
      movement(fixture.sourceBase, fixture.source, -3, 2000),
    ] });
    const view = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/stock-notifications?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const response = await view(fixture.shop, fixture.sessions[0]);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.events.map((row: { after: number }) => row.after)).toEqual([-1, 0]);
    expect(result.events.map((row: { productId: string }) => row.productId)).toEqual([fixture.product, fixture.product]);
    expect((await (await view(fixture.shop, fixture.sessions[1])).json()).events).toEqual(result.events);
    expect((await (await view(fixture.source, fixture.sessions[0])).json()).events).toEqual([]);
    expect((await view(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
    expect((await view(fixture.shop)).status).toBe(401);
  } finally { await db.$disconnect(); }
}, 180000);
