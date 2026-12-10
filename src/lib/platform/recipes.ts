import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { estimateRecipe, recipeQuantity, type RecipeIngredient } from "../commerce/recipes";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { PlatformError, type SessionContext } from "./service";
import { ugandaDate } from "../commerce/batch-ledger";
import { branch, owner } from "./suppliers";

const id = (value: unknown): value is string => typeof value === "string" && /^[\w:-]{1,128}$/.test(value);
const productLabel = (item: { name: string; variant_label: string }) =>
  item.variant_label ? item.name + " · " + item.variant_label : item.name;

async function recipeStock(tx: Prisma.TransactionClient, shop_id: string, ids: string[]) {
  const product_id = { in: ids };
  const [products, movements, lots, reservations] = await Promise.all([
    tx.product.findMany({ where: { shop_id, active: true, id: product_id },
      select: { id: true, unit: true, expiry_tracked: true } }),
    tx.stockMovement.groupBy({ by: ["product_id", "batch_id"], where: { shop_id, product_id }, _sum: { qty_delta: true } }),
    tx.batch.findMany({ where: { shop_id, product_id }, select: { id: true, expiry_date: true, ledger_tracked: true } }),
    tx.storeReservation.groupBy({ by: ["product_id"], where: { product_id, order: { shop_id,
      status: { in: ["confirmed", "preparing", "in_transit"] } } }, _sum: { quantity: true } }),
  ]);
  const today = ugandaDate();
  const byBatch = new Map(lots.map(lot => [lot.id, lot]));
  const held = new Map(reservations.map(row => [row.product_id, row._sum.quantity ?? 0]));
  const totals = new Map<string, { total: number; expired: number; eligibleLots: number }>();
  for (const row of movements) {
    const tally = totals.get(row.product_id) ?? { total: 0, expired: 0, eligibleLots: 0 };
    const quantity = row._sum.qty_delta ?? 0;
    const lot = row.batch_id ? byBatch.get(row.batch_id) : undefined;
    const expired = lot?.expiry_date && lot.expiry_date.toISOString().slice(0, 10) < today;
    tally.total += quantity;
    if (expired) tally.expired += Math.max(0, quantity);
    else if (lot?.ledger_tracked) tally.eligibleLots += Math.max(0, quantity);
    totals.set(row.product_id, tally);
  }
  return products.map(product => {
    const tally = totals.get(product.id);
    const usable = tally ? tally.total - tally.expired : 0;
    const eligible = product.expiry_tracked ? Math.min(usable, tally?.eligibleLots ?? 0) : usable;
    return { id: product.id, unit: product.unit, available: Math.max(0, eligible - (held.get(product.id) ?? 0)) };
  });
}

export async function readRecipes(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, outputId: string) {
  if (!id(shopId) || (outputId && !id(outputId))) throw new PlatformError("Choose a valid branch and output product.", 400);
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const products = await tx.product.findMany({
      where: { shop_id: shopId }, select: { id: true, name: true, unit: true, variant_label: true, active: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    const versions = outputId ? await tx.recipeVersion.findMany({
      where: { shop_id: shopId, output_id: outputId }, orderBy: { version: "desc" },
    }) : [];
    const ingredientIds = Array.from(new Set(versions.flatMap(version => (version.ingredients as RecipeIngredient[]).map(line => line.productId))));
    const stock = ingredientIds.length ? await recipeStock(tx, shopId, ingredientIds) : [];
    return { products: products.map(row => ({ id: row.id, name: productLabel(row), unit: row.unit, active: row.active })), versions, stock };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function saveRecipe(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, outputId, requestId, version, yieldQty, ingredients, actor } = (input ?? {}) as Record<string, unknown>;
  if (!id(shopId) || !id(outputId) || !id(requestId) || typeof version !== "number" ||
      !Number.isInteger(version) || version < 0 || version >= 2_147_483_647 || !recipeQuantity(yieldQty) ||
      !Array.isArray(ingredients) || ingredients.length < 1 || ingredients.length > 50) {
    throw new PlatformError("Choose an output, whole yield and 1 to 50 ingredients.", 400);
  }
  const inputs = new Map<string, number>();
  for (const line of ingredients) {
    if (!id(line?.productId) || line.productId === outputId || inputs.has(line.productId) || !recipeQuantity(line.quantity)) {
      throw new PlatformError("Choose distinct input products and enter a positive whole quantity for each.", 400);
    }
    inputs.set(line.productId, line.quantity);
  }
  const eventId = "recipe:" + requestId;
  const fingerprint = createHash("sha256").update(JSON.stringify([shopId, outputId, version, yieldQty, Array.from(inputs)])).digest("hex");
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("Use this branch's paired till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("Owner PIN required.", 403);
    const prior = await tx.auditEvent.findUnique({ where: { id: eventId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        throw new PlatformError("Retry the original recipe request.", 409);
      }
      return { id: prior.target_id, replayed: true };
    }

    const latest = await tx.recipeVersion.findFirst({
      where: { shop_id: shopId, output_id: outputId }, orderBy: { version: "desc" }, select: { version: true },
    });
    if ((latest?.version ?? 0) !== version) throw new PlatformError("Recipe changed. Refresh and review the latest version.", 409);
    const products = await tx.product.findMany({
      where: { shop_id: shopId, id: { in: [outputId, ...Array.from(inputs.keys())] }, active: true },
      select: { id: true, name: true, variant_label: true, unit: true, buying_price: true },
    });
    const byId = new Map(products.map(row => [row.id, row]));
    const output = byId.get(outputId);
    if (!output || products.length !== inputs.size + 1) throw new PlatformError("Use active products from this branch.", 400);
    const rows: RecipeIngredient[] = [];
    for (const [productId, quantity] of Array.from(inputs)) {
      const product = byId.get(productId)!;
      rows.push({ productId, name: productLabel(product), unit: product.unit, quantity, unitCost: product.buying_price });
    }
    try { estimateRecipe(yieldQty, rows, 1, new Map()); }
    catch (error) { throw new PlatformError((error as Error).message, 400); }
    await tx.recipeVersion.create({ data: { id: eventId, shop_id: shopId, output_id: outputId, version: version + 1,
      output_name: productLabel(output), output_unit: output.unit, yield_qty: yieldQty, ingredients: rows } });
    await tx.auditEvent.create({ data: { id: eventId, business_id: ctx.businessId, account_id: ctx.accountId, action: "recipe.save",
      target_type: "recipe", target_id: eventId, metadata: JSON.stringify({ shopId, actorId: auth.actor.id, fingerprint }) } });
    return { id: eventId, replayed: false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2034" || error?.code === "P2002") throw new PlatformError("Recipe changed. Refresh or retry the same request.", 409);
    throw error;
  });
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { id: result.id, replayed: result.replayed };
}
