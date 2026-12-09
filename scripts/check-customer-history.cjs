const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, fixturePath] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the local app");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  const customerId = randomUUID();
  const bookingId = randomUUID();
  const ledgerId = randomUUID();
  const orderId = randomUUID();
  try {
    const business = await db.business.findUnique({ where: { id: fixture.business } });
    assert.equal(business?.name, "Step25 fixture " + fixture.run);
    await db.customer.create({ data: { id: customerId, shop_id: fixture.shop, name: "History fixture", balance: 0 } });
    await db.booking.create({ data: { id: bookingId, shop_id: fixture.shop, customer_name: "History fixture",
      service_name: "Fixture service", scheduled_at: new Date() } });
    await db.storeOrder.create({ data: { id: orderId, shop_id: fixture.shop, slug: "history-fixture",
      customer_phone: "+256700000000", delivery_band: "fixture", subtotal: 2500, delivery_fee: 0, total: 2500 } });
    await db.deniLedger.create({ data: { id: ledgerId, customer_id: customerId, shop_id: fixture.shop,
      user_id: fixture.owner, type: "sale_credit", amount: 2500 } });
    const send = async (data, device = fixture.token, session = fixture.session) => {
      const response = await fetch(base + "/api/platform/customer-history", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device,
          Cookie: "kan_session=" + session },
        body: JSON.stringify({ shopId: fixture.shop, customerId, actor: { id: fixture.owner, pin: fixture.pin }, ...data }),
        signal: AbortSignal.timeout(60000),
      });
      return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
    };
    assert.equal((await send({ action: "export" }, fixture.token, "invalid")).status, 401);
    assert.equal((await send({ action: "export" }, fixture.otherToken)).status, 403);
    assert.equal((await send({ action: "booking", recordId: bookingId })).status, 400);
    const linkedOrder = await send({ action: "store", recordId: orderId, consent: true });
    assert.equal(linkedOrder.status, 200, linkedOrder.body.error);
    assert.equal(linkedOrder.body.history.orders[0].id, orderId);
    for (let i = 0; i < 2; i++) {
      const linked = await send({ action: "booking", recordId: bookingId, consent: true });
      assert.equal(linked.status, 200, linked.body.error);
      assert.equal(linked.body.history.bookings.length, 1);
    }
    assert.equal((await send({ action: "request_deletion" })).status, 200);
    assert.equal((await send({ action: "review" })).status, 409);
    assert.equal((await send({ action: "retain" })).status, 200);
    assert.equal((await send({ action: "consent", consent: false })).status, 200);
    const exported = await send({ action: "export" });
    assert.equal(exported.status, 200);
    assert.match(exported.cache, /no-store/);
    assert.equal(exported.body.history.balance, 2500);
    assert.equal(exported.body.history.marketingConsent.metadata, "withdrawn");
    assert.equal(exported.body.history.deletionReview.metadata, "outstanding_deni");
    assert.equal(await db.deniLedger.count({ where: { id: ledgerId, shop_id: fixture.shop } }), 1);
    console.info("Customer history acceptance passed for consent, owner permissions, link replay, export and deni retention.");
  } finally {
    await db.storeOrder.deleteMany({ where: { id: orderId, shop_id: fixture.shop } });
    await db.deniLedger.deleteMany({ where: { id: ledgerId, shop_id: fixture.shop } });
    await db.booking.deleteMany({ where: { id: bookingId, shop_id: fixture.shop } });
    await db.customer.deleteMany({ where: { id: customerId, shop_id: fixture.shop } });
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
