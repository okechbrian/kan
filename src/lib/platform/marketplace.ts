import type { PrismaClient } from "@prisma/client";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";
import { wooConnection, wooOrder, wooRequest } from "./woocommerce";

function connectionFor(shopId: string) {
  try { return wooConnection(process.env.KAN_WOO_CONNECTION, shopId); }
  catch { throw new PlatformError("WooCommerce connection settings need review.", 503); }
}

export async function readMarketplace(db: PrismaClient, ctx: SessionContext, token: string, shopId: string) {
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const connection = connectionFor(shopId);
    if (!connection) return { connected: false, products: [], orders: [], runs: [] };
    const scope = { shop_id: shopId, store_key: connection.storeKey };
    const [products, orders, runs] = await Promise.all([
      tx.product.findMany({
        where: { shop_id: shopId, id: { in: Array.from(connection.productIds.keys()) }, active: true },
        select: { id: true, name: true }, orderBy: { name: "asc" },
      }),
      tx.marketplaceOrder.findMany({
        where: scope, orderBy: [{ ordered_at: "desc" }, { external_id: "desc" }], take: 50,
        select: { external_id: true, order_number: true, status: true, total: true, ordered_at: true, lines: true },
      }),
      tx.marketplaceSync.findMany({
        where: scope, select: { task: true, status: true, message: true, attempted_at: true },
      }),
    ]);
    return { connected: true, products, orders, runs };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function syncMarketplace(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, action, productId, page, actor } = (input ?? {}) as Record<string, unknown>;
  if (typeof shopId !== "string" || (action !== "product" && action !== "orders") ||
      (action === "product" && typeof productId !== "string") ||
      (action === "orders" && (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > 500))) {
    throw new PlatformError("Invalid marketplace sync request.", 400);
  }
  const authorized = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("paired_branch_required", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("owner_only", 403);
    return {};
  }, SYNC_TRANSACTION_OPTIONS);
  if (authorized.denied) throw new PlatformError(authorized.denied.error, authorized.denied.status);
  const connection = connectionFor(shopId);
  if (!connection) throw new PlatformError("This branch has no WooCommerce connection.", 409);
  const localId = typeof productId === "string" ? productId : "";
  const remoteId = connection.productIds.get(localId);
  if (action === "product" && !remoteId) throw new PlatformError("Choose a mapped product.", 400);
  const scope = { shop_id: shopId, store_key: connection.storeKey, task: action === "product" ? "product:" + localId : "orders" };
  const attemptedAt = new Date();
  await db.marketplaceSync.createMany({ data: [{ ...scope, status: "ready", message: "", attempted_at: attemptedAt }], skipDuplicates: true });
  const claimed = await db.marketplaceSync.updateMany({
    where: { ...scope, OR: [
      { status: { not: "running" } }, { attempted_at: { lt: new Date(attemptedAt.getTime() - 90000) } },
    ] },
    data: { status: "running", message: "Sync in progress.", attempted_at: attemptedAt },
  });
  if (!claimed.count) throw new PlatformError("This sync is already running. Refresh and try again.", 409);

  let status = "success";
  let message: string;
  try {
    if (action === "product") {
      const product = await db.product.findFirst({ where: { id: localId, shop_id: shopId, active: true },
        select: { name: true, selling_price: true } });
      if (!product) throw new Error("The mapped Kan product is unavailable.");
      const currency = await wooRequest(connection, "settings/general/woocommerce_currency");
      if (currency.data?.value !== "UGX") throw new Error("Set the WooCommerce store currency to UGX before syncing prices.");
      const target = await wooRequest(connection, "products/" + remoteId);
      if (target.data?.id !== remoteId || target.data.type !== "simple") {
        throw new Error("The WooCommerce mapping must point to a simple product.");
      }
      const result = await wooRequest(connection, "products/" + remoteId, {
        name: product.name, regular_price: String(product.selling_price),
      });
      if (result.data?.id !== remoteId || Number(result.data.regular_price) !== product.selling_price) {
        throw new Error("WooCommerce did not confirm the expected product price. Retry sync.");
      }
      message = "Product name and regular price synced.";
    } else {
      const query = new URLSearchParams({ per_page: "25", page: String(page), orderby: "id", order: "desc",
        _fields: "id,number,status,currency,total,date_created_gmt,date_modified_gmt,line_items" });
      const { data, pages } = await wooRequest(connection, "orders?" + query);
      if (!Array.isArray(data) || data.length > 25) throw new Error("Unexpected WooCommerce orders response. Retry sync.");
      const orders = data.map(wooOrder).filter((row): row is NonNullable<ReturnType<typeof wooOrder>> => row !== null);
      await db.$transaction(async tx => {
        for (const order of orders) {
          const identity = { shop_id: shopId, store_key: connection.storeKey, external_id: order.external_id };
          await tx.marketplaceOrder.createMany({ data: [{ ...identity, ...order }], skipDuplicates: true });
          await tx.marketplaceOrder.updateMany({ where: { ...identity, modified_at: { lte: order.modified_at } }, data: order });
        }
      }, SYNC_TRANSACTION_OPTIONS);
      message = `WooCommerce order page ${page} of ${pages && /^\d+$/.test(pages) ? pages : "unknown"} synced. ${orders.length} orders read.`;
      if (orders.length !== data.length) {
        status = "review";
        message += ` ${data.length - orders.length} orders require review in WooCommerce.`;
      }
    }
  } catch (error) {
    status = "failed";
    const detail = error instanceof Error ? error.message : "";
    message = /^(WooCommerce |Set the WooCommerce |The mapped Kan |The WooCommerce |Unexpected WooCommerce )/.test(detail) ?
      detail : "Sync failed. Retry from this branch.";
  }
  await db.marketplaceSync.updateMany({ where: { ...scope, attempted_at: attemptedAt }, data: { status, message } });
  return { status, message };
}
