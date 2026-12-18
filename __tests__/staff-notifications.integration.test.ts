import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET, POST } from "../src/app/api/platform/staff-notifications/route";

it.skipIf(process.env.KAN_STAFF_NOTIFICATIONS_INTEGRATION !== "1")("publishes deduplicated verified staff activity to an independent owner session", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const sessionId = randomUUID();
  const token = randomUUID();
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    await db.device.create({ data: { id: randomUUID(), shop_id: fixture.shop, token, name: "Synthetic staff till" } });
    const publish = (kind: "login" | "logout", pin = fixture.attendantPin, shopId = fixture.shop) =>
      POST(new Request("http://localhost/api/platform/staff-notifications", {
        method: "POST", headers: { Authorization: "Bearer " + token },
        body: JSON.stringify({ kind, sessionId, shopId, actor: { id: fixture.attendant, pin } }),
      }));
    expect((await publish("logout")).status).toBe(409);
    expect((await publish("login", "0000")).status).toBe(401);
    expect((await publish("login", fixture.attendantPin, fixture.control.shop)).status).toBe(403);
    expect((await publish("login")).status).toBe(200);
    expect((await publish("login")).status).toBe(200);
    expect((await publish("logout")).status).toBe(200);
    expect((await publish("logout")).status).toBe(200);
    const feed = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/staff-notifications?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const response = await feed(fixture.shop, fixture.sessions[1]);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.events.map((row: { kind: string }) => row.kind)).toEqual(["logout", "login"]);
    expect(Object.keys(result.events[0]).sort()).toEqual(["created_at", "id", "kind", "name"]);
    expect((await (await feed(fixture.source, fixture.sessions[1])).json()).events).toEqual([]);
    expect((await feed(fixture.control.shop, fixture.sessions[1])).status).toBe(404);
    expect((await feed(fixture.shop)).status).toBe(401);
  } finally { await db.$disconnect(); }
}, 180000);
