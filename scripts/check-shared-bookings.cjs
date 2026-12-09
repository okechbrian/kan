const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID, randomBytes } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, fixturePath] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the isolated local app");
  const f = JSON.parse(readFileSync(fixturePath, "utf8"));
  process.loadEnvFile(".env.local");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("connect_timeout", "15");
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const secondToken = randomBytes(32).toString("base64url");
  try {
    const fixture = await db.business.findUnique({ where: { id: f.business } });
    assert.equal(fixture?.name, "Step25 fixture " + f.run);
    await db.device.create({ data: { id: randomUUID(), shop_id: f.shop, token: secondToken, name: "Calendar second device" } });
    const day = "2090-06-12";
    const weekday = new Date(day + "T12:00:00Z").getUTCDay();
    const serviceId = randomUUID();
    const endpoint = base + "/api/platform/bookings";
    const command = (action, fields = {}) => ({ action, shopId: f.shop, requestId: randomUUID(), ...fields });
    const send = async (payload, token = f.token, actor = { id: f.owner, pin: f.pin }) => {
      const response = await fetch(endpoint, { method: "POST", headers: {
        "Content-Type": "application/json", Cookie: "kan_session=" + f.session, Authorization: "Bearer " + token,
      }, body: JSON.stringify({ ...payload, actor }), signal: AbortSignal.timeout(60000) });
      return { status: response.status, data: await response.json() };
    };
    const ok = async (payload, token) => {
      const result = await send(payload, token);
      assert.equal(result.status, 200, result.data.error);
      return result.data;
    };
    const addService = command("service", { serviceId, name: "Fixture haircut", duration: 30, active: true });
    assert.equal((await send(addService, f.otherToken)).status, 403);
    assert.equal((await send(addService, f.token, { id: f.attendant, pin: f.attendantPin })).status, 403);
    await ok(addService);
    await ok(command("hours", { staffId: f.attendant, weekday, opens: "09:00", closes: "17:00" }));
    const create = time => command("create", { bookingId: randomUUID(), serviceId, day, time,
      staffId: f.attendant, customerName: "Fixture buyer" });
    assert.equal((await send(create("08:59"))).status, 409);
    const both = [create("09:00"), create("09:15")];
    const race = await Promise.all([send(both[0]), send(both[1], secondToken)]);
    assert.deepEqual(race.map(row => row.status).sort(), [200, 409]);
    const winner = both[race.findIndex(row => row.status === 200)];
    assert.equal((await ok(winner, secondToken)).replayed, true);
    const move = command("move", { bookingId: winner.bookingId, revision: 1, day, time: "10:00", staffId: f.attendant });
    await ok(move, secondToken);
    assert.equal((await send(command("cancel", { bookingId: winner.bookingId, revision: 1 }))).status, 409);
    const following = create("10:30");
    await ok(following);
    await ok(command("cancel", { bookingId: winner.bookingId, revision: 2 }));
    await ok(create("10:00"), secondToken);
    const calendar = await fetch(endpoint + "?" + new URLSearchParams({ shop: f.shop, day }), {
      headers: { Cookie: "kan_session=" + f.session }, signal: AbortSignal.timeout(50000),
    });
    assert.equal(calendar.status, 200);
    assert.equal((await calendar.json()).bookings.length, 3);
    assert.equal(await db.sale.count({ where: { shop_id: f.shop } }), 0);
    console.info("Shared services, staff hours, concurrent booking exclusion, rescheduling and cancellation passed.");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
