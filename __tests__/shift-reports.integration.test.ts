import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/platform/shift-reports/route";
import { POST as sync } from "../src/app/api/sync/route";

it.skipIf(process.env.KAN_SHIFT_REPORTS_INTEGRATION !== "1")("publishes one close notification and the reconciled shift report after sync", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const shift = randomUUID(), token = randomUUID();
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.device.create({ data: { id: randomUUID(), shop_id: fixture.shop, token, name: "Synthetic close till" } });
    const view = (shop: string, session?: string, id?: string) => GET(new Request("http://localhost/api/platform/shift-reports?" +
      new URLSearchParams({ shop, ...(id && { shift: id }) }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const session = fixture.sessions[1];
    const opened = { shop_id: fixture.shop, user_id: fixture.owner, status: "open",
      opened_at: new Date().toISOString(), opening_float: 2000 };
    const send = (id: string, op: string, payload: object) => sync(new Request("http://localhost/api/sync", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ actor: { id: fixture.owner, pin: fixture.ownerPin },
        mutations: [{ id, table: "shifts", row_id: shift, op, payload }] }),
    }));
    expect((await send(randomUUID(), "insert", opened)).status).toBe(200);
    expect((await (await view(fixture.shop, session)).json()).reports).toEqual([]);
    expect((await view(fixture.shop, session, shift)).status).toBe(404);
    const closed = { ...opened, status: "closed", closed_at: new Date().toISOString(),
      counted_cash: 1750, expected_cash: 0, variance: 1750 };
    const mutation = randomUUID();
    expect((await send(mutation, "update", closed)).status).toBe(200);
    expect((await send(mutation, "update", closed)).status).toBe(200);
    const listed = (await (await view(fixture.shop, session)).json()).reports;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: shift, opening_float: 2000, expected_cash: 2000, counted_cash: 1750, variance: -250 });
    expect((await (await view(fixture.shop, fixture.sessions[0], shift)).json()).reports).toEqual(listed);
    expect((await view(fixture.source, session, shift)).status).toBe(404);
    expect((await view(fixture.control.shop, session)).status).toBe(404);
    expect((await view(fixture.shop)).status).toBe(401);
  } finally { await db.$disconnect(); }
}, 180000);
