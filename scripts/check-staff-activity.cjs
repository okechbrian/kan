const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, fixturePath] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the local app");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  process.loadEnvFile(".env.local");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("connect_timeout", "15");
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const orderId = randomUUID();
  const foreignOrder = randomUUID();
  try {
    const business = await db.business.findUnique({ where: { id: fixture.business } });
    assert.equal(business?.name, "Step25 fixture " + fixture.run);
    for (const [shop, id] of [[fixture.shop, orderId], [fixture.otherShop, foreignOrder]]) {
      await db.storeOrder.create({ data: { id, shop_id: shop, slug: "activity-fixture",
        customer_phone: "+256700000000", delivery_band: "fixture", subtotal: 2500, delivery_fee: 0, total: 2500 } });
      await db.auditEvent.create({ data: { id: randomUUID(), business_id: fixture.business, account_id: fixture.account,
        target_type: "store_order", target_id: id, action: "store-order.confirmed", metadata: JSON.stringify({ actorId: fixture.owner }) } });
    }
    const parts = new Intl.DateTimeFormat("en", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit" }).formatToParts();
    const month = parts.find(part => part.type === "year").value + "-" + parts.find(part => part.type === "month").value;
    const endpoint = base + "/api/platform/staff-activity";
    const ownerHeaders = { "Content-Type": "application/json", Cookie: "kan_session=" + fixture.session,
      Authorization: "Bearer " + fixture.token };
    const query = "?" + new URLSearchParams({ shop: fixture.shop, month });
    const call = (url, options) => fetch(url, { signal: AbortSignal.timeout(60000), ...options });
    const save = (input, headers = ownerHeaders) => call(endpoint, {
      method: "POST", headers, body: JSON.stringify({ shopId: fixture.shop, month,
        userId: fixture.attendant, amount: 320000, actor: { id: fixture.owner, pin: fixture.pin }, ...input }),
    });
    assert.equal((await call(endpoint + query)).status, 401);
    assert.equal((await save({}, { ...ownerHeaders, Authorization: "Bearer " + fixture.otherToken })).status, 403);
    assert.equal((await save({ actor: { id: fixture.attendant, pin: fixture.attendantPin } })).status, 403);
    assert.equal((await save({ amount: 2.5 })).status, 400);
    assert.equal((await save({})).status, 200);
    assert.equal((await save({ amount: 450000 })).status, 200);
    const response = await call(endpoint + query, { headers: ownerHeaders });
    assert.equal(response.status, 200);
    const report = await response.json();
    assert.deepEqual(report.targets, [{ userId: fixture.attendant, amount: 450000 }]);
    assert.equal(report.orders.length, 1);
    assert.equal(report.orders[0].orderId, orderId);
    assert.equal(report.orders[0].userId, fixture.owner);
    console.info("Staff targets, actor attribution, owner permissions and branch isolation passed.");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.code ?? error.message); process.exitCode = 1; });
