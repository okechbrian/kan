import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { ugandaDate } from "../src/lib/commerce/batch-ledger";
import { SYNC_TRANSACTION_OPTIONS } from "../src/lib/server-sync";
import { GET } from "../src/app/api/platform/expiry-notifications/route";

it.skipIf(process.env.KAN_EXPIRY_NOTIFICATIONS_INTEGRATION !== "1")("shows tracked positive lot balances up to the thirtieth Uganda day", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const now = Date.now();
  const day = (offset: number) => ugandaDate(new Date(now + offset * 86_400_000));
  const date = (offset: number) => new Date(day(offset) + "T00:00:00Z");
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.$transaction(async tx => {
      await tx.batch.update({ where: { id: fixture.lotIds[0] }, data: { expiry_date: date(0) } });
      await tx.batch.update({ where: { id: fixture.lotIds[1] }, data: { expiry_date: date(30) } });
      const excluded = [
        { id: randomUUID(), expiry_date: date(-1), ledger_tracked: true, delta: 2 },
        { id: randomUUID(), expiry_date: date(31), ledger_tracked: true, delta: 2 },
        { id: randomUUID(), expiry_date: date(2), ledger_tracked: false, delta: 2 },
        { id: randomUUID(), expiry_date: date(2), ledger_tracked: true, delta: 0 },
      ];
      await tx.batch.createMany({ data: excluded.map(row => ({
        id: row.id, expiry_date: row.expiry_date, ledger_tracked: row.ledger_tracked, quantity: 20,
        shop_id: fixture.shop, product_id: fixture.product,
      })) });
      await tx.stockMovement.createMany({ data: excluded.filter(row => row.delta > 0).map(row => ({
        id: randomUUID(), shop_id: fixture.shop, product_id: fixture.product, user_id: fixture.owner,
        batch_id: row.id, type: "receive", qty_delta: row.delta, created_at: new Date(now - 1000),
      })) });
    }, SYNC_TRANSACTION_OPTIONS);
    const view = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/expiry-notifications?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const response = await view(fixture.shop, fixture.sessions[0]);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.events.map((row: { id: string; expiryDate: string; quantity: number }) => [row.id, row.expiryDate, row.quantity]))
      .toEqual([[fixture.lotIds[0], day(0), 2], [fixture.lotIds[1], day(30), 3]]);
    expect((await (await view(fixture.shop, fixture.sessions[1])).json()).events).toEqual(result.events);
    expect((await (await view(fixture.source, fixture.sessions[0])).json()).events).toEqual([]);
    expect((await view(fixture.control.shop, fixture.sessions[0])).status).toBe(404);
    expect((await view(fixture.shop)).status).toBe(401);
  } finally { await db.$disconnect(); }
}, 180000);
