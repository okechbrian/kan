const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const [, , base, path] = process.argv;
  if (new URL(base).hostname !== "localhost") throw new Error("Use the isolated local app");
  const f = JSON.parse(readFileSync(path, "utf8"));
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    assert.equal((await db.business.findUnique({ where: { id: f.business } }))?.name, "Step25 fixture " + f.run);
    const saleId = randomUUID();
    await db.sale.create({ data: { id: saleId, shop_id: f.shop, shift_id: f.shift, user_id: f.owner,
      created_at: new Date("2027-01-30T21:30:00Z"), total: 2500,
      sale_lines: { create: { id: randomUUID(), product_id: f.item, qty: 1, unit_price: 2500,
        line_total: 2500, buying_price_snapshot: 1017 } },
      tenders: { create: { id: randomUUID(), method: "cash", amount: 2500, amount_tendered: 2500, change: 0 } } } });
    const endpoint = base + "/api/platform/serials";
    const headers = { Cookie: "kan_session=" + f.session, "Content-Type": "application/json" };
    const get = async query => {
      const response = await fetch(endpoint + "?" + new URLSearchParams({ shop: f.shop, ...query }), { headers });
      return { status: response.status, body: await response.json() };
    };
    const post = (body, token = f.token, actor = { id: f.owner, pin: f.pin }) =>
      fetch(endpoint, { method: "POST", headers: { ...headers, Authorization: "Bearer " + token },
        body: JSON.stringify({ ...body, actor }), signal: AbortSignal.timeout(60000) });
    const command = { shopId: f.shop, saleId, productId: f.item, requestId: randomUUID(), serial: "test-0011", warrantyMonths: 1 };
    assert.equal((await get({ sale: saleId })).body.sale.items[0].available, 1);
    assert.equal((await get({ sale: saleId.slice(0, 8).toUpperCase() })).body.sale.id, saleId);
    assert.equal((await post(command, f.otherToken)).status, 403);
    assert.equal((await post(command, f.token, { id: f.attendant, pin: f.attendantPin })).status, 403);
    assert.equal((await post({ ...command, productId: f.foreign })).status, 409);
    const before = await db.stockMovement.count({ where: { shop_id: f.shop } });
    const commands = [command, { ...command, serial: "TEST0022", requestId: randomUUID() }];
    const outcomes = await Promise.all(commands.map(body => post(body)));
    assert.equal(outcomes.filter(response => response.status === 200).length, 1);
    const winner = outcomes.findIndex(response => response.status === 200);
    const saved = commands[winner];
    assert.equal((await (await post(saved)).json()).replayed, true);
    assert.equal((await post(commands[1 - winner])).status, 409);
    const record = (await get({ serial: saved.serial })).body.record;
    assert.equal(record.serial, saved.serial.toUpperCase().replace("-", ""));
    assert.equal(record.warranty_until.slice(0, 10), "2027-02-28");
    assert.equal((await get({ serial: saved.serial, shop: f.otherShop })).status, 404);
    await db.sale.update({ where: { id: saleId }, data: { status: "voided" } });
    assert.equal((await get({ serial: saved.serial })).body.record.status, "Sale voided");
    assert.equal((await get({ sale: saleId })).body.sale.items[0].available, 0);
    assert.equal(await db.saleSerial.count({ where: { sale_id: saleId } }), 1);
    assert.equal(await db.stockMovement.count({ where: { shop_id: f.shop } }), before);
    assert.equal(await db.tender.count({ where: { sale_id: saleId } }), 1);
    console.info("Serial registration, concurrent capacity, warranty date, owner access, branch isolation, replay and void lookup passed.");
  } finally { await db.$disconnect(); }
}
main().catch(error => { console.error(error.code === "ERR_ASSERTION" ? error.stack : error.code ?? error.name); process.exitCode = 1; });
