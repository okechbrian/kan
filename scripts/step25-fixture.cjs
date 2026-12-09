// Opt-in fixture for storefront acceptance. Keep the credential manifest in TEMP.
const { PrismaClient } = require("@prisma/client");
const { createHash, randomBytes, randomInt, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const hash = value => createHash("sha256").update(value).digest("hex");
const txOptions = { timeout: 45000 };

async function main() {
  if (process.env.KAN_STOREFRONT_FIXTURE !== "1") throw new Error("Explicit fixture opt-in required");
  const [, , action, filename] = process.argv;
  const file = path.resolve(filename);
  if (path.dirname(file) !== path.resolve(os.tmpdir()) || !/^kan-step25-[a-f0-9-]+\.json$/.test(path.basename(file))) {
    throw new Error("Use a task-scoped TEMP manifest");
  }
  process.loadEnvFile(".env.local");
  const url = new URL(process.env.DATABASE_URL);
  for (const [key, value] of Object.entries({
    connection_limit: "2", connect_timeout: "10", pool_timeout: "10", socket_timeout: "15",
  })) url.searchParams.set(key, value);
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  try {
    if (action === "create") {
      const ids = Object.fromEntries(
        ["run", "business", "shop", "otherShop", "account", "owner", "attendant", "item", "selectedLater",
          "expired", "outOfStock", "unselected", "foreign", "device", "otherDevice", "shift"].map(key => [key, randomUUID()]),
      );
      const f = {
        ...ids, pin: String(randomInt(100000, 1000000)), attendantPin: String(randomInt(100000, 1000000)),
        token: randomBytes(32).toString("base64url"), otherToken: randomBytes(32).toString("base64url"), session: randomBytes(32).toString("base64url"),
      };
      fs.writeFileSync(file, JSON.stringify(f), { flag: "wx", mode: 0o600 });
      await db.$transaction(async tx => {
        await tx.business.create({ data: { id: f.business, name: "Step25 fixture " + f.run } });
        await tx.shop.createMany({ data: [
          { id: f.shop, business_id: f.business, name: "Catalogue acceptance shop", shop_code: "TEST-" + f.run },
          { id: f.otherShop, business_id: f.business, name: "Catalogue control branch", shop_code: "CONTROL-" + f.run },
        ] });
        await tx.account.create({ data: { id: f.account, business_id: f.business, email: f.run + "@example.invalid", role: "owner", password_hash: "fixture-disabled" } });
        await tx.session.create({ data: { id: randomUUID(), account_id: f.account, token_hash: hash(f.session), expires_at: new Date(Date.now() + 7200000) } });
        await tx.user.createMany({ data: [
          { id: f.owner, business_id: f.business, role: "owner", name: "Fixture owner", pin_hash: hash("duuka-v1:" + f.pin) },
          { id: f.attendant, business_id: f.business, shop_id: f.shop, role: "attendant", name: "Fixture attendant", pin_hash: hash("duuka-v1:" + f.attendantPin) },
        ] });
        await tx.device.create({ data: { id: f.device, shop_id: f.shop, name: "Storefront test", token: f.token } });
        await tx.device.create({ data: { id: f.otherDevice, shop_id: f.otherShop, name: "Control till", token: f.otherToken } });
        await tx.shift.create({ data: { id: f.shift, shop_id: f.shop, user_id: f.owner, opening_float: 10000 } });
        for (const [id, shop_id, name] of [
          [f.item, f.shop, "Fixture ripe mango"], [f.selectedLater, f.shop, "Fixture beans"],
          [f.expired, f.shop, "Fixture expired milk"], [f.outOfStock, f.shop, "Fixture sold out flour"],
          [f.unselected, f.shop, "Fixture private product"], [f.foreign, f.otherShop, "Fixture other branch"],
        ]) {
          await tx.product.create({ data: {
            id, shop_id, name, unit: "pc", selling_price: 2500, buying_price: 1017, expiry_tracked: id === f.expired || id === f.item,
          } });
          if (id === f.outOfStock) continue;
          const receipt = randomUUID();
          const at = new Date();
          const batch_id = id === f.expired || id === f.item ? randomUUID() : null;
          if (batch_id) await tx.batch.create({ data: {
            id: batch_id, shop_id, product_id: id, quantity: 2, ledger_tracked: true,
            expiry_date: id === f.expired ? new Date("2020-01-01T00:00:00Z") : new Date(Date.now() + 86400000 * 14),
            batch_code: "Fixture lot", receive_id: receipt, unit_cost: 1017, created_at: at,
          } });
          await tx.stockMovement.create({ data: {
            id: randomUUID(), shop_id, product_id: id, qty_delta: 2, type: "receive", user_id: f.owner,
            batch_id, unit_cost: 1017, ref_id: receipt, created_at: at,
          } });
        }
      }, txOptions);
      console.info("Storefront test fixture created");
      return;
    }
    const f = JSON.parse(fs.readFileSync(file, "utf8"));
    const business = await db.business.findUnique({ where: { id: f.business } });
    if (business?.name !== "Step25 fixture " + f.run) throw new Error("Fixture identity mismatch");
    const shops = await db.shop.findMany({ where: { business_id: f.business } });
    if (shops.length !== 2 || !shops.some(s => s.id === f.shop && s.shop_code === "TEST-" + f.run) ||
        !shops.some(s => s.id === f.otherShop && s.shop_code === "CONTROL-" + f.run)) {
      throw new Error("Fixture branch identity mismatch");
    }
    if (action === "change-price") {
      await db.product.update({ where: { id: f.item, shop_id: f.shop }, data: { selling_price: 3100 } });
      return;
    }
    if (action === "verify-checkout-books") {
      const where = { shop_id: f.shop };
      const [orders, moves, sales, deni, cash] = await Promise.all([
        db.storeOrder.count({ where }), db.stockMovement.count({ where }),
        db.sale.count({ where }), db.deniLedger.count({ where }), db.cashMovement.count({ where }),
      ]);
      if (orders !== 1 || moves !== 4 || sales || deni || cash) throw new Error("Unexpected checkout books");
      console.info("One request persisted; stock, sales, deni and cash books unchanged");
      return;
    }
    if (action === "verify-fulfilment-books") {
      const sale = await db.sale.findFirst({ where: { shop_id: f.shop }, include: { sale_lines: true, tenders: true, store_order: true } });
      const tillSales = await db.sale.count({ where: { shop_id: f.shop } });
      const movements = await db.stockMovement.findMany({ where: { shop_id: f.shop, type: "sale" } });
      const batch = movements[0]?.batch_id ? await db.batch.findUnique({ where: { id: movements[0].batch_id } }) : null;
      if (!sale || tillSales !== 1 || sale.total !== 7500 || sale.delivery_fee !== 5000 || sale.shift_id !== f.shift ||
          sale.store_order?.status !== "delivered" || sale.tenders.length !== 1 || sale.tenders[0].method !== "cash" ||
          sale.tenders[0].amount !== 7500 || sale.sale_lines.length !== 1 || sale.sale_lines[0].unit_price !== 2500 ||
          movements.length !== 1 || movements[0].qty_delta !== -1 || batch?.quantity !== 1 ||
          await db.deniLedger.count({ where: { shop_id: f.shop } })) throw new Error("Fulfilment books did not reconcile");
      console.info("One cash sale at the agreed price, delivery fee balanced, exact dated stock issued");
      return;
    }
    if (action !== "cleanup") throw new Error("Unknown fixture action");
    const scope = { shop_id: { in: [f.shop, f.otherShop] } };
    await db.$transaction(async tx => {
      await tx.storeOrder.deleteMany({ where: scope });
      await tx.storefront.deleteMany({ where: scope });
      await tx.merchantProfile.deleteMany({ where: scope });
      await tx.tender.deleteMany({ where: { sale: scope } });
      await tx.saleLine.deleteMany({ where: { sale: scope } });
      await tx.sale.deleteMany({ where: scope });
      await tx.shift.deleteMany({ where: scope });
      await tx.stockMovement.deleteMany({ where: scope });
      await tx.batch.deleteMany({ where: scope });
      await tx.product.deleteMany({ where: scope });
      await tx.device.deleteMany({ where: scope });
      await tx.auditEvent.deleteMany({ where: { business_id: f.business } });
      await tx.session.deleteMany({ where: { account_id: f.account } });
      await tx.account.delete({ where: { id: f.account } });
      await tx.user.deleteMany({ where: { business_id: f.business } });
      await tx.shop.deleteMany({ where: { business_id: f.business } });
      await tx.business.delete({ where: { id: f.business } });
    }, txOptions);
    if (await db.business.findUnique({ where: { id: f.business } })) throw new Error("Fixture cleanup incomplete");
    fs.unlinkSync(file);
    console.info("Storefront test fixture removed and absence verified");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Storefront fixture failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
