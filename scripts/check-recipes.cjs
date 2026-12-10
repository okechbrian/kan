const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, fixturePath] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the isolated local app");
  const f = JSON.parse(readFileSync(fixturePath, "utf8"));
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    const business = await db.business.findUnique({ where: { id: f.business } });
    assert.equal(business?.name, "Step25 fixture " + f.run);
    const endpoint = base + "/api/platform/recipes";
    const command = (version, fields = {}) => ({
      shopId: f.shop, requestId: randomUUID(), outputId: f.selectedLater, version, yieldQty: 4,
      ingredients: [{ productId: f.item, quantity: 3 }], ...fields,
    });
    const session = { Cookie: "kan_session=" + f.session };
    const send = async (payload, token = f.token, actor = { id: f.owner, pin: f.pin }) => {
      const response = await fetch(endpoint, { method: "POST",
        headers: { ...session, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, actor }), signal: AbortSignal.timeout(55000) });
      return { status: response.status, data: await response.json() };
    };
    const get = async () => {
      const response = await fetch(endpoint + "?" + new URLSearchParams({ shop: f.shop, output: f.selectedLater }), {
        headers: session, signal: AbortSignal.timeout(55000),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const movementBefore = await db.stockMovement.count({ where: { shop_id: f.shop } });
    const first = command(0);
    assert.equal((await send(first, f.otherToken)).status, 403);
    assert.equal((await send(first, f.token, { id: f.attendant, pin: f.attendantPin })).status, 403);
    assert.equal((await send(command(0, { ingredients: [{ productId: f.foreign, quantity: 1 }] }))).status, 400);
    assert.equal((await send(command(0, { ingredients: [{ productId: f.item, quantity: 0.5 }] }))).status, 400);
    assert.equal((await send(first)).status, 200);
    assert.equal((await send(first)).data.replayed, true);
    const initial = await get();
    assert.equal(initial.versions[0].ingredients[0].unit, "pc");
    assert.equal(initial.versions[0].ingredients[0].unitCost * 3, 3051);
    assert.equal(initial.stock[0].available, 2);
    assert.equal(initial.versions[0].ingredients[0].quantity - initial.stock[0].available, 1);
    await db.batch.updateMany({ where: { shop_id: f.shop, product_id: f.item }, data: { expiry_date: new Date("2020-01-01") } });
    assert.equal((await get()).stock[0].available, 0);
    await db.batch.updateMany({ where: { shop_id: f.shop, product_id: f.item }, data: { expiry_date: null } });
    assert.equal((await get()).stock[0].available, 2);
    await db.product.update({ where: { id: f.item }, data: { buying_price: 1500 } });
    const race = await Promise.all([send(command(1)), send(command(1))]);
    assert.deepEqual(race.map(row => row.status).sort(), [200, 409]);
    const final = await get();
    assert.deepEqual(final.versions.map(row => row.version), [2, 1]);
    assert.deepEqual(final.versions.map(row => row.ingredients[0].unitCost), [1500, 1017]);
    assert.equal(await db.stockMovement.count({ where: { shop_id: f.shop } }), movementBefore);
    console.info("Recipe versions, stock shortfall, integer costs, replay, branch checks and unchanged stock passed.");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error(error.code === "ERR_ASSERTION" ? error.stack : (error.code ?? error.name));
  process.exitCode = 1;
});
