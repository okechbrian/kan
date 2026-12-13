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
    const owner = { id: f.owner, pin: f.pin };
    const session = { Cookie: "kan_session=" + f.session };
    const request = async (path, payload, token = f.token) => {
      const response = await fetch(base + path, {
        headers: { ...session, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        ...(payload ? { method: "POST", body: JSON.stringify(payload) } : {}), signal: AbortSignal.timeout(55000),
      });
      return { status: response.status, data: await response.json() };
    };
    const recipe = await request("/api/platform/recipes", { shopId: f.shop, outputId: f.selectedLater,
      requestId: randomUUID(), version: 0, yieldQty: 5, ingredients: [{ productId: f.item, quantity: 1 }], actor: owner });
    assert.equal(recipe.status, 200, recipe.data.error);
    const path = "/api/platform/production";
    const expiry = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const command = (code, usable, reason) => ({ shopId: f.shop, recipeId: recipe.data.id, requestId: randomUUID(),
      runs: 1, usable, code, reason, expiry, warehouseId: null, confirmed: true, actor: owner });
    const first = command("TEST-WASTE", 4, "Yield loss");
    assert.equal((await request(path, first, f.otherToken)).status, 403);
    assert.equal((await request(path, { ...first, actor: { id: f.attendant, pin: f.attendantPin } })).status, 403);
    assert.equal((await request(path, { ...first, reason: "" })).status, 400);
    const secondToken = randomUUID();
    await db.device.create({ data: { id: randomUUID(), shop_id: f.shop, name: "Production race", token: secondToken } });
    const source = await db.batch.findFirst({ where: { shop_id: f.shop, product_id: f.item } });
    assert.ok(source);

    const competitor = { ...first, requestId: randomUUID() };
    const race = await Promise.all([request(path, first), request(path, competitor, secondToken)]);
    assert.equal(race.filter(row => row.status === 200).length, 1);
    const lost = race.findIndex(row => row.status !== 200);
    const rejected = race[lost].status === 503
      ? await request(path, lost === 0 ? first : competitor, lost === 0 ? f.token : secondToken)
      : race[lost];
    assert.equal(rejected.status, 409, rejected.data.error);
    const runId = race.find(row => row.status === 200).data.id;
    if (runId === "prod:" + first.requestId) assert.equal((await request(path, first)).data.replayed, true);
    const afterWaste = await db.productionRun.findUniqueOrThrow({ where: { id: runId } });
    assert.equal(afterWaste.cost_ugx, 1017);
    assert.equal(afterWaste.manifest.wasteQty, 1);
    assert.equal(afterWaste.manifest.inputs[0].batchId, source.id);
    assert.deepEqual(afterWaste.manifest.outputs.map(row => [row.quantity, row.unitCost]), [[3, 254], [1, 255]]);
    assert.equal(afterWaste.manifest.expiry, expiry);
    const outputLots = await db.batch.findMany({ where: { shop_id: f.shop, product_id: f.selectedLater, receive_id: runId } });
    assert.equal(outputLots.length, 2);
    assert.equal(outputLots.reduce((sum, lot) => sum + lot.quantity * lot.unit_cost, 0), 1017);
    assert.ok(outputLots.every(lot => lot.expiry_date?.toISOString().slice(0, 10) === expiry));
    assert.equal((await db.stockMovement.findMany({ where: { shop_id: f.shop, ref_id: runId } })).length, 3);
    assert.equal((await db.batch.findUniqueOrThrow({ where: { id: source.id } })).quantity, 1);

    const loss = command("TEST-LOSS", 0, "All output spoiled");
    const lossResponse = await request(path, loss, secondToken);
    assert.equal(lossResponse.status, 200, lossResponse.data.error);
    assert.equal((await request(path, loss, secondToken)).data.replayed, true);
    const failed = await request(path, command("TEST-SHORT", 5, ""), secondToken);
    assert.equal(failed.status, 409);
    assert.match(failed.data.error, /Insufficient eligible/);
    assert.equal(await db.productionRun.count({ where: { shop_id: f.shop } }), 2);
    const history = await request(path + "?" + new URLSearchParams({ shop: f.shop }), undefined, secondToken);
    assert.equal(history.status, 200);
    const posted = history.data.rows.find(row => row.batch_code === "TEST-LOSS");
    assert.equal(posted.manifest.lossUgx, 1017);
    assert.deepEqual(posted.manifest.outputs, []);
    const snapshot = await request("/api/sync", undefined, secondToken);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.data.rows.products.find(row => row.id === f.selectedLater).expiry_tracked, true);
    assert.equal(snapshot.data.rows.stock_movements.filter(row => row.product_id === f.selectedLater)
      .reduce((sum, row) => sum + row.qty_delta, 0), 6);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: f.selectedLater } })).stock_qty, 6);
    assert.equal(snapshot.data.rows.batches.find(row => row.id === source.id).quantity, 0);
    assert.equal(await db.sale.count({ where: { shop_id: f.shop } }), 0);
    assert.equal(await db.cashMovement.count({ where: { shop_id: f.shop } }), 0);

    const id = randomUUID();
    const forge = await request("/api/sync", { actor: owner, mutations: [{ id: randomUUID(), table: "stock_movements",
      row_id: id, op: "insert", payload: { id, shop_id: f.shop, product_id: f.item, user_id: f.owner,
        type: "production_input", qty_delta: -1, ref_id: runId, unit_cost: 1017, created_at: new Date().toISOString() } }] });
    assert.equal(forge.status, 403, forge.data.error);
    console.info("Production permissions, FEFO provenance, waste and loss valuation, replay, concurrent posting, sync and no sales or cash effects passed.");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error(error.code === "ERR_ASSERTION" ? error.stack : (error.code ?? error.name));
  process.exitCode = 1;
});
