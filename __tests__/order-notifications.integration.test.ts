import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/platform/order-notifications/route";
import { POST } from "../src/app/api/store/orders/route";
import { DELIVERY_BANDS } from "../src/lib/store/cart";

it.skipIf(process.env.KAN_ORDER_NOTIFICATIONS_INTEGRATION !== "1")("shows one owner notification per accepted checkout, including after fulfilment", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const slug = "notification-fixture-" + randomUUID();
  let verified = false;
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    verified = true;
    const product = await db.product.findUniqueOrThrow({ where: { id: fixture.product } });
    await db.storefront.create({ data: { id: randomUUID(), slug, title: "Synthetic store", shop_id: fixture.shop,
      active: true, revision: 1, product_ids: [fixture.product] } });
    const checkout = {
      slug, key: randomUUID(), phone: "0772000000", band: DELIVERY_BANDS[0].name,
      lines: [{ productId: fixture.product, quantity: 1, expectedPrice: product.selling_price }],
    };
    const place = () => POST(new Request("http://localhost/api/store/orders", { method: "POST", body: JSON.stringify(checkout) }));
    const first = await place();
    expect(first.status).toBe(201);
    const receipt = await first.json();
    const replay = await place();
    expect(replay.status).toBe(201);
    expect((await replay.json()).orderId).toBe(receipt.orderId);
    await db.storeOrder.update({ where: { id: receipt.orderId }, data: { status: "delivered" } });
    const feed = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/order-notifications?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    for (const session of fixture.sessions.slice(0, 2)) {
      const response = await feed(fixture.shop, session);
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.orders).toHaveLength(1);
      expect(result.orders[0]).toMatchObject({ id: receipt.orderId, total: receipt.total });
      expect(Object.keys(result.orders[0]).sort()).toEqual(["created_at", "id", "total"]);
    }
    expect((await (await feed(fixture.source, fixture.sessions[0])).json()).orders).toEqual([]);
    expect((await feed(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
    expect((await feed(fixture.shop)).status).toBe(401);
  } finally {
    try {
      if (verified) {
        const ids = (await db.storeOrder.findMany({ where: { shop_id: fixture.shop, slug }, select: { id: true } })).map(row => row.id);
        await db.$transaction([
          db.storeOrderItem.deleteMany({ where: { order_id: { in: ids } } }),
          db.storeOrder.deleteMany({ where: { shop_id: fixture.shop, slug } }),
          db.storefront.deleteMany({ where: { shop_id: fixture.shop, slug } }),
        ]);
      }
    } finally { await db.$disconnect(); }
  }
}, 180000);
