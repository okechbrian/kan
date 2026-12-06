import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { CheckoutError, priceCheckout, type CheckoutRequest } from "../store/checkout";
import { SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { findPublishedStore, readStoreProducts } from "./storefront";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export async function placeStoreOrder(db: PrismaClient, request: CheckoutRequest) {
  const id = digest(request.slug + ":" + request.key).slice(0, 32);
  const fingerprint = digest(JSON.stringify(request));
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const previous = await tx.storeOrder.findUnique({
          where: { id }, select: { checkout_hash: true, subtotal: true, delivery_fee: true, total: true },
        });
        if (previous) {
          if (previous.checkout_hash !== fingerprint) throw new CheckoutError("This request was already used for another cart.", 409);
          return { orderId: id, subtotal: previous.subtotal, delivery: previous.delivery_fee, total: previous.total };
        }
        const store = await findPublishedStore(tx, request.slug);
        if (!store) throw new CheckoutError("This storefront is offline.", 404);
        const published = new Set(store.product_ids);
        const ids = request.lines.map(line => line.productId);
        if (!ids.every(productId => published.has(productId))) throw new CheckoutError("A cart product is no longer published.", 409);
        const recent = await tx.storeOrder.findMany({
          where: { shop_id: store.shop_id, created_at: { gte: new Date(Date.now() - 60000) } },
          select: { customer_phone: true }, take: 30,
        });
        if (recent.length >= 30 || recent.filter(order => order.customer_phone === request.phone).length >= 3) {
          throw new CheckoutError("Too many order requests. Try again in a minute.", 429);
        }
        const quote = priceCheckout(request, await readStoreProducts(tx, store.shop_id, ids));
        await tx.storeOrder.create({ data: {
          id, shop_id: store.shop_id, slug: request.slug, checkout_hash: fingerprint,
          customer_phone: request.phone, delivery_band: request.band,
          subtotal: quote.subtotal, delivery_fee: quote.delivery, total: quote.total,
          items: { create: quote.items.map(item => ({ id: randomUUID(), ...item })) },
        } });
        return { orderId: id, subtotal: quote.subtotal, delivery: quote.delivery, total: quote.total };
      }, SYNC_TRANSACTION_OPTIONS);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (attempt >= 2 || (code !== "P2034" && code !== "P2002")) throw error;
    }
  }
}

export async function readStoreOrders(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, cursor: string | null) {
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const scope = { shop_id: shopId, checkout_hash: { not: null } };
    if (cursor && !await tx.storeOrder.findFirst({ where: { ...scope, id: cursor }, select: { id: true } })) {
      throw new PlatformError("order_not_found", 404);
    }
    const orders = await tx.storeOrder.findMany({
      where: scope, take: 26, orderBy: [{ created_at: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, created_at: true, customer_phone: true, delivery_band: true,
        subtotal: true, delivery_fee: true, total: true, status: true,
        items: { select: { id: true, name: true, quantity: true, line_total: true }, orderBy: { id: "asc" } },
      },
    });
    return { orders: orders.slice(0, 25), next: orders.length > 25 ? orders[24].id : null };
  }, SYNC_TRANSACTION_OPTIONS);
}
