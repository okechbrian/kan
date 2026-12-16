const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, manifest] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the isolated local app");
  const fixture = JSON.parse(readFileSync(manifest, "utf8"));
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    const business = await db.business.findUnique({ where: { id: fixture.business } });
    assert.equal(business?.name, "Step25 fixture " + fixture.run);
    const endpoint = base + "/api/platform/laundry";
    const headers = { Cookie: "kan_session=" + fixture.session, "Content-Type": "application/json" };
    const command = fields => ({ requestId: randomUUID(), shopId: fixture.shop, ...fields });
    const send = (body, token = fixture.token, actor = { id: fixture.owner, pin: fixture.pin }) =>
      fetch(endpoint, { method: "POST", headers: { ...headers, Authorization: "Bearer " + token },
        body: JSON.stringify({ ...body, actor }), signal: AbortSignal.timeout(60000) });
    const ok = async body => {
      for (let attempt = 0; attempt < 4; attempt++) {
        const response = await send(body);
        if (response.status === 503) continue;
        const data = await response.json();
        assert.equal(response.status, 200, data.error);
        return data;
      }
      throw new Error("Laundry service temporarily unavailable");
    };
    const list = async (shop, status) => {
      const response = await fetch(endpoint + "?" + new URLSearchParams({ shop, status }), { headers });
      assert.equal(response.status, 200);
      return (await response.json()).tickets;
    };
    const dropOff = command({ action: "receive", customerName: "Test customer", items: "Two shirts and a towel", pieceCount: 3 });
    assert.equal((await send(dropOff, fixture.otherToken)).status, 403);
    assert.equal((await send(dropOff, fixture.token, { id: fixture.attendant, pin: fixture.attendantPin })).status, 403);
    assert.equal((await send({ ...dropOff, pieceCount: 2.5 })).status, 400);
    const ticket = await ok(dropOff);
    assert.equal((await ok(dropOff)).replayed, true);
    assert.equal((await send({ ...dropOff, pieceCount: 4 })).status, 409);
    assert.equal((await list(fixture.otherShop, "open")).length, 0);
    const open = await list(fixture.shop, "open");
    assert.equal(open.length, 1);
    assert.equal(open[0].number, 1);
    assert.equal(open[0].piece_count, 3);
    assert.equal(open[0].status, "received");

    const advance = from => command({ action: "advance", ticketId: ticket.id, from });
    assert.equal((await send(advance("ready"))).status, 409);
    const race = [advance("received"), advance("received")];
    const responses = await Promise.all(race.map(body => send(body)));
    assert.equal(responses.filter(response => response.status === 200).length, 1);
    const winner = responses.findIndex(response => response.status === 200);
    assert.equal((await ok(race[winner])).replayed, true);
    assert.equal((await send(race[1 - winner])).status, 409);
    await ok(advance("washing"));
    await ok(advance("ready"));
    assert.equal((await list(fixture.shop, "open")).length, 0);
    assert.equal((await list(fixture.shop, "collected"))[0].status, "collected");
    assert.equal((await send(advance("collected"))).status, 400);
    assert.equal(await db.sale.count({ where: { shop_id: fixture.shop } }), 0);
    assert.equal(await db.cashMovement.count({ where: { shop_id: fixture.shop } }), 0);
    assert.equal(await db.deniLedger.count({ where: { shop_id: fixture.shop } }), 0);
    assert.equal(await db.auditEvent.count({ where: { target_id: ticket.id, target_type: "laundry_ticket" } }), 4);
    console.info("Laundry ticket stages, owner permissions, branch isolation, concurrent advance, replay and handover without payment passed.");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.code === "ERR_ASSERTION" ? error.stack : error.code ?? error.name); process.exitCode = 1; });
