import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { allocateBatches, ugandaDate, validBatchDate } from "../commerce/batch-ledger";
import { productionInteger, splitProductionCost, type ProductionManifest, type ProductionSlice } from "../commerce/production";
import { recipeQuantity, type RecipeIngredient } from "../commerce/recipes";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { PlatformError, type SessionContext } from "./service";
import { branch, owner } from "./suppliers";

const id = (value: unknown): value is string => typeof value === "string" && /^[\w:-]{1,128}$/.test(value);
const fail = (message: string, status = 409): never => { throw new PlatformError(message, status); };
const reserving = ["confirmed", "preparing", "in_transit"];

function parse(input: unknown) {
  const { shopId, recipeId, requestId, warehouseId, runs, usable, code, reason, expiry, confirmed } = (input ?? {}) as Record<string, unknown>;
  if (!id(shopId) || !id(recipeId) || typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId) ||
      !recipeQuantity(runs) || typeof usable !== "number" || !Number.isInteger(usable) || usable < 0 || usable > 2_147_483_647 ||
      typeof code !== "string" || !/^[a-z0-9][a-z0-9 ._/-]{0,59}$/i.test(code.trim()) ||
      (warehouseId !== null && !id(warehouseId)) || (expiry !== null && !validBatchDate(expiry)) ||
      typeof reason !== "string" || reason.length > 240 || /[\x00-\x1f\x7f]/.test(reason) || confirmed !== true) {
    return fail("Enter a batch code, whole quantities and a valid expiry, then confirm actual production.", 400);
  }
  return { shopId, recipeId, requestId, warehouseId, runs, usable, code: code.trim().toUpperCase(), reason: reason.trim(), expiry };
}

async function productionInputs(tx: Prisma.TransactionClient, shop: string, ingredients: RecipeIngredient[], runs: number, now: Date) {
  const ids = ingredients.map(line => line.productId);
  const scope = { shop_id: shop, product_id: { in: ids } };
  const [products, balances, batches, reservations] = await Promise.all([
    tx.product.findMany({ where: { shop_id: shop, id: { in: ids }, active: true }, select: {
      id: true, unit: true, expiry_tracked: true, buying_price: true,
    } }),
    tx.stockMovement.groupBy({ by: ["product_id", "batch_id"], where: scope, _sum: { qty_delta: true } }),
    tx.batch.findMany({ where: scope }),
    tx.storeReservation.groupBy({ by: ["product_id", "batch_id"], where: { product_id: { in: ids }, order: {
      shop_id: shop, status: { in: reserving },
    } }, _sum: { quantity: true } }),
  ]);
  const today = ugandaDate(now);
  const inputs: ProductionSlice[] = [];
  for (const line of ingredients) {
    const product = products.find(row => row.id === line.productId);
    if (!product || product.unit !== line.unit) return fail(line.name + " is unavailable or its unit changed.");
    const required = productionInteger(line.quantity * runs, "Ingredient quantity");
    const rows = balances.filter(row => row.product_id === line.productId);
    const claims = reservations.filter(row => row.product_id === line.productId);
    const reserved = claims.reduce((sum, row) => sum + (row._sum.quantity ?? 0), 0);
    const lots = batches.filter(row => row.product_id === line.productId).map(lot => {
      const onHand = rows.find(row => row.batch_id === lot.id)?._sum.qty_delta ?? 0;
      const claimed = claims.find(row => row.batch_id === lot.id)?._sum.quantity ?? 0;
      return { ...lot, onHand, quantity: Math.max(0, onHand - claimed), expiry_date: lot.expiry_date?.toISOString().slice(0, 10) ?? null,
        manufactured_date: lot.manufactured_date?.toISOString().slice(0, 10) ?? null, created_at: lot.created_at.toISOString() };
    });
    const expired = lots.reduce((sum, lot) => sum + (lot.expiry_date && lot.expiry_date < today ? Math.max(0, lot.onHand) : 0), 0);
    const total = rows.reduce((sum, row) => sum + (row._sum.qty_delta ?? 0), 0);
    const unassigned = rows.find(row => row.batch_id === null)?._sum.qty_delta ?? 0;
    const unassignedClaims = claims.find(row => row.batch_id === null)?._sum.quantity ?? 0;
    const plan = allocateBatches(lots, required, product.buying_price, now);
    if (total - expired - reserved < required ||
        (plan.shortfall && (product.expiry_tracked || unassigned - unassignedClaims < plan.shortfall))) {
      return fail("Insufficient eligible synced stock for " + line.name + ".");
    }
    for (const slice of plan.slices) {
      const lot = lots.find(item => item.id === slice.batchId);
      inputs.push({ productId: line.productId, name: line.name, unit: line.unit, quantity: slice.qty, unitCost: slice.cost,
        batchId: slice.batchId, batchCode: lot?.batch_code ?? null, estimated: !lot || lot.cost_estimated });
    }
  }
  if (inputs.length > 250) return fail("Split this run into smaller batches.");
  return inputs;
}

export async function postProduction(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const command = parse(input);
  const { shopId, recipeId, requestId, runs, usable, code, reason, expiry, warehouseId } = command;
  const actor = (input as Record<string, unknown>).actor;
  const runId = "prod:" + requestId;
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");

  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) return fail("Use this branch's paired till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") return fail("Owner PIN required.", 403);
    const prior = await tx.auditEvent.findUnique({ where: { id: runId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        return fail("Retry with the original production details.");
      }
      return { id: runId, replayed: true };
    }
    if (await tx.productionRun.findUnique({ where: { shop_id_posted_code: { shop_id: shopId, posted_code: code } } })) {
      return fail("This batch code is already posted in this branch. Open its run history.");
    }
    const recipe = await tx.recipeVersion.findFirst({ where: { id: recipeId, shop_id: shopId } });
    if (!recipe) return fail("Recipe version was not found in this branch.", 404);
    const output = await tx.product.findFirst({ where: { id: recipe.output_id, shop_id: shopId, active: true } });
    if (!output || output.unit !== recipe.output_unit) return fail("The output product is unavailable or its unit changed.");
    const now = new Date();
    const day = ugandaDate(now);
    if (expiry && expiry < day) return fail("Expiry must be on or after the production day.", 400);
    if (warehouseId && !await tx.warehouse.findFirst({ where: { id: warehouseId, shop_id: shopId, active: true } })) {
      return fail("Choose an active branch location.", 400);
    }

    try {
      const expected = productionInteger(recipe.yield_qty * runs, "Expected output");
      if (usable > expected) return fail("Usable output exceeds the recipe yield.", 400);
      const wasteQty = expected - usable;
      if (wasteQty && !reason) return fail("Record a reason for waste or lost output.", 400);
      const inputs = await productionInputs(tx, shopId, recipe.ingredients as RecipeIngredient[], runs, now);
      const total = productionInteger(inputs.reduce((sum, line) => sum + line.quantity * line.unitCost, 0), "Run cost");
      const allocation = splitProductionCost(total, usable);
      const outputs = allocation.lots.map((lot, i) => ({ ...lot, batchId: runId + ":lot:" + (i + 1) }));
      const manifest: ProductionManifest = { recipeId, recipeVersion: recipe.version, actorId: auth.actor.id,
        runs, wasteQty, lossUgx: allocation.lossUgx, day, expiry, warehouseId, inputs, outputs };
      if (outputs.length) await tx.batch.createMany({ data: outputs.map((lot, i) => ({
        id: lot.batchId, shop_id: shopId, product_id: output.id, warehouse_id: warehouseId, quantity: lot.quantity,
        ledger_tracked: true, cost_estimated: inputs.some(line => line.estimated), receive_id: runId,
        batch_code: outputs.length === 1 ? code : code + " / " + (i + 1), unit_cost: lot.unitCost,
        expiry_date: expiry ? new Date(expiry) : null, manufactured_date: new Date(day), created_at: now,
      })) });
      const common = { shop_id: shopId, user_id: auth.actor.id, ref_id: runId, created_at: now };
      await tx.stockMovement.createMany({ data: [
        ...inputs.map((line, i) => ({ ...common, id: runId + ":input:" + i, product_id: line.productId,
          batch_id: line.batchId, type: "production_input", qty_delta: -line.quantity, unit_cost: line.unitCost, reason: "Production input" })),
        ...outputs.map((lot, i) => ({ ...common, id: runId + ":output:" + i, product_id: output.id,
          batch_id: lot.batchId, type: "receive", qty_delta: lot.quantity, unit_cost: lot.unitCost, reason: "Production output" })),
      ] });
      const products = [output.id, ...inputs.map(line => line.productId)];
      const inputBatches = inputs.flatMap(line => line.batchId ? [line.batchId] : []);
      const [productBalances, batchBalances] = await Promise.all([
        tx.stockMovement.groupBy({ by: ["product_id"], where: { shop_id: shopId, product_id: { in: products } }, _sum: { qty_delta: true } }),
        tx.stockMovement.groupBy({ by: ["batch_id"], where: { shop_id: shopId, batch_id: { in: inputBatches } }, _sum: { qty_delta: true } }),
      ]);
      for (const row of productBalances) {
        const quantity = row._sum.qty_delta ?? 0;
        productionInteger(Math.abs(quantity), "Stock balance");
        await tx.product.update({ where: { id: row.product_id }, data: { stock_qty: quantity,
          ...(row.product_id === output.id && usable ? { expiry_tracked: true, server_updated_at: now } : {}) } });
      }
      for (const row of batchBalances) if (row.batch_id) {
        await tx.batch.update({ where: { id: row.batch_id }, data: { quantity: productionInteger(row._sum.qty_delta ?? 0, "Lot balance") } });
      }
      await tx.productionRun.create({ data: { id: runId, shop_id: shopId, product_name: recipe.output_name, batch_code: code,
        posted_code: code, qty_produced: usable, unit: output.unit, cost_ugx: total, notes: reason, manifest, created_at: now } });
      await tx.auditEvent.create({ data: { id: runId, business_id: ctx.businessId, account_id: ctx.accountId,
        action: "production.post", target_type: "production", target_id: runId,
        metadata: JSON.stringify({ shopId, actorId: auth.actor.id, fingerprint }), created_at: now } });
      return { id: runId, replayed: false };
    } catch (error) {
      if (error instanceof Error && error.message.endsWith("is outside the supported range.")) return fail(error.message, 400);
      throw error;
    }
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2034" || error?.code === "P2002") return fail("Production stock changed. Refresh and retry the same batch.");
    throw error;
  });
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { id: result.id, replayed: result.replayed };
}

export async function readProduction(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, cursor: string) {
  if (!id(shopId) || (cursor && !id(cursor))) return fail("Choose a valid branch.", 400);
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const where = { shop_id: shopId, posted_code: { not: null } };
    if (cursor && !await tx.productionRun.findFirst({ where: { ...where, id: cursor }, select: { id: true } })) {
      return fail("Run history has changed. Refresh the list.", 404);
    }
    const [rows, warehouses] = await Promise.all([
      tx.productionRun.findMany({ where, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: 26,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      tx.warehouse.findMany({ where: { shop_id: shopId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return { rows: rows.slice(0, 25), next: rows.length > 25 ? rows[24].id : "", warehouses };
  }, SYNC_TRANSACTION_OPTIONS);
}
