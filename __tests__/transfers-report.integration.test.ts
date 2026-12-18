import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/platform/transfers/route";

it.skipIf(process.env.KAN_TRANSFER_REPORT_INTEGRATION !== "1")("reconciles the transfer report with a synthetic branch ledger", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const outbound = randomUUID();
  const internal = randomUUID();
  const created_at = new Date("2026-12-01T21:00:00Z");
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.stockTransfer.createMany({ data: [
      { id: outbound, business_id: fixture.business, from_shop_id: fixture.shop, to_shop_id: fixture.source,
        status: "completed", created_at, lines: [{ quantity: 1 }] },
      { id: internal, business_id: fixture.business, from_shop_id: fixture.source, to_shop_id: fixture.source,
        status: "pending", created_at, lines: [] },
    ] });
    const report = (shop: string, day: string) => {
      const query = new URLSearchParams({ shop, report: "transfers", dateFrom: day, dateTo: day });
      return GET(new Request("http://localhost/api/platform/transfers?" + query, {
        headers: { Cookie: "kan_session=" + fixture.sessions[0] },
      }));
    };
    const outgoing = await report(fixture.shop, "2026-12-02");
    expect(outgoing.status).toBe(200);
    expect((await outgoing.json()).rows).toEqual([
      expect.objectContaining({ id: outbound, day: "2026-12-02", items: 1 }),
    ]);
    const incoming = await report(fixture.source, "2026-12-02");
    expect(incoming.status).toBe(200);
    expect((await incoming.json()).rows.map((row: { id: string }) => row.id).sort()).toEqual([outbound, internal].sort());
    expect((await (await report(fixture.shop, "2026-12-01")).json()).rows).toEqual([]);
    expect((await report(fixture.control.shop, "2026-12-02")).status).toBe(404);
  } finally {
    await db.$disconnect();
  }
}, 120000);
