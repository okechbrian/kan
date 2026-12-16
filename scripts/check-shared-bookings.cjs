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
  let customerId;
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
      assert.equal(result.status, 200, payload.action + ": " + (result.data.error ?? "unexpected HTTP response"));
      return result.data;
    };
    const addService = command("service", { serviceId, name: "Fixture haircut", duration: 30, price: 10000, active: true });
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
    const settled = create("10:00");
    await ok(settled, secondToken);
    await ok(command("service", { serviceId, name: "Fixture haircut", duration: 45, price: 12000, active: true }));
    const agreement = await db.booking.findUniqueOrThrow({ where: { id: settled.bookingId } });
    assert.equal(agreement.duration_min, 30);
    assert.equal(agreement.price_ugx, 10000);
    const mutate = (action, revision, fields) => command(action, { bookingId: settled.bookingId, revision, ...fields });
    assert.equal((await send(mutate("complete", 1))).status, 409);
    const deposit = mutate("payment", 1, { amount: 4000, reference: "deposit-1", confirmed: true });
    await ok(deposit, secondToken);
    assert.equal((await ok(deposit)).replayed, true);
    assert.equal((await send(mutate("cancel", 2))).status, 409);
    assert.equal((await send(mutate("refund", 2, { amount: 4001, reference: "excess", confirmed: true }))).status, 409);
    assert.equal((await send(mutate("payment", 2, { amount: 6001, reference: "excess", confirmed: true }))).status, 409);
    const balances = ["balance-1", "balance-2"].map(reference =>
      mutate("payment", 2, { amount: 6000, reference, confirmed: true }));
    const paymentRace = await Promise.all([send(balances[0]), send(balances[1], secondToken)]);
    assert.deepEqual(paymentRace.map(row => row.status).sort(), [200, 409]);
    await ok(mutate("complete", 3));
    await ok(mutate("refund", 4, { amount: 1000, reference: "refund-1", confirmed: true }));
    const cancellation = (action, revision, fields) => command(action, { bookingId: following.bookingId, revision, ...fields });
    await ok(cancellation("payment", 1, { amount: 3500, reference: "cancel-payment", confirmed: true }));
    await ok(cancellation("refund", 2, { amount: 3500, reference: "cancel-refund", confirmed: true }));
    await ok(cancellation("cancel", 3));

    const soon = new Date(Date.now() + 3600000);
    const reminderId = randomUUID();
    await db.booking.create({ data: { id: reminderId, shop_id: f.shop, staff_id: f.attendant,
      service_id: serviceId, service_name: "Fixture haircut", customer_name: "Reminder buyer",
      revision: 1, price_ugx: 10000, scheduled_at: soon } });
    const calendar = await fetch(endpoint + "?" + new URLSearchParams({ shop: f.shop, day }), {
      headers: { Cookie: "kan_session=" + f.session }, signal: AbortSignal.timeout(50000),
    });
    assert.equal(calendar.status, 200);
    const view = await calendar.json();
    assert.equal(view.bookings.length, 3);
    assert.ok(view.reminders.some(row => row.id === reminderId));
    await ok(command("cancel", { bookingId: reminderId, revision: 1 }));
    const after = await fetch(endpoint + "?" + new URLSearchParams({ shop: f.shop, day }), {
      headers: { Cookie: "kan_session=" + f.session }, signal: AbortSignal.timeout(50000),
    });
    assert.equal(after.status, 200);
    assert.ok(!(await after.json()).reminders.some(row => row.id === reminderId));
    customerId = randomUUID();
    await db.customer.create({ data: { id: customerId, shop_id: f.shop, name: "Fixture buyer" } });
    const history = await fetch(base + "/api/platform/customer-history", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: "kan_session=" + f.session,
        Authorization: "Bearer " + secondToken },
      body: JSON.stringify({ action: "booking", consent: true, shopId: f.shop, customerId,
        recordId: settled.bookingId, actor: { id: f.owner, pin: f.pin } }), signal: AbortSignal.timeout(60000),
    });
    assert.equal(history.status, 200);
    const linked = (await history.json()).history.bookings[0];
    assert.equal(linked.status, "completed");
    assert.ok(linked.completed_at);
    assert.equal(linked.payments.reduce((total, row) => total + row.amount_ugx, 0), 9000);
    assert.equal(await db.sale.count({ where: { shop_id: f.shop } }), 0);
    assert.equal(await db.cashMovement.count({ where: { shop_id: f.shop } }), 0);
    console.info("Shared calendar, payment races and replay, refund caps, completion, reminders and linked customer history passed.");
  } finally {
    try {
      if (customerId) await db.customer.deleteMany({ where: { id: customerId, shop_id: f.shop } });
    } finally {
      await db.$disconnect();
    }
  }
}
main().catch(error => { console.error(error.code === "ERR_ASSERTION" ? [error.message, error.stack?.split("\n").filter(line => line.includes("check-shared-bookings.cjs")).join("\n")].join("\n") : error.code ?? error.message); process.exitCode = 1; });
