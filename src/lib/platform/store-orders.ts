import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { CheckoutError, priceCheckout, type CheckoutRequest } from "../store/checkout";
import { SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { findPublishedStore, readStoreProducts } from "./storefront";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";
import { buyerReviewHash, buyerReviewProof } from "./review-key";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const trackingProof = (hash: string) => digest("store-tracking:" + hash);
const trackingPath = (id: string, hash: string) => "/shop/track/" + id + "/" + trackingProof(hash);

export async function readOrderTracking(db: PrismaClient, id: string, proof: string) {
  if (!/^[a-f0-9]{32}$/.test(id) || !/^[a-f0-9]{64}$/.test(proof)) return null;
  const order = await db.storeOrder.findUnique({ where: { id }, select: {
    checkout_hash: true, status: true, tracking_number: true, updated_at: true,
    shop: { select: { name: true, storefronts: { select: { brand_name: true }, take: 1 } } },
  } });
  if (!order?.checkout_hash || !timingSafeEqual(Buffer.from(proof, "hex"), Buffer.from(trackingProof(order.checkout_hash), "hex"))) return null;
  return { status: order.status, tracking: order.tracking_number, updatedAt: order.updated_at,
    shopName: order.shop.storefronts[0]?.brand_name || order.shop.name };
}

export async function placeStoreOrder(db: PrismaClient, request: CheckoutRequest) {
  const id = digest(request.slug + ":" + request.key).slice(0, 32);
  const fingerprint = digest(JSON.stringify(request));
  const proof = buyerReviewProof(id, request.key);
  const reviewHash = buyerReviewHash(proof);
  const reviewPath = "/shop/review/" + id + "/" + proof;
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const previous = await tx.storeOrder.findUnique({
          where: { id }, select: { checkout_hash: true, review_key_hash: true, subtotal: true, delivery_fee: true, total: true, updated_at: true },
        });
        if (previous) {
          if (previous.checkout_hash !== fingerprint) throw new CheckoutError("This request was already used for another cart.", 409);
          if (!previous.review_key_hash) {
            await tx.storeOrder.update({ where: { id }, data: { review_key_hash: reviewHash, updated_at: previous.updated_at } });
          }
          return { orderId: id, subtotal: previous.subtotal, delivery: previous.delivery_fee, total: previous.total, trackingPath: trackingPath(id, fingerprint), reviewPath };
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
          review_key_hash: reviewHash, checkout_source: request.source,
          customer_phone: request.phone, delivery_band: request.band,
          subtotal: quote.subtotal, delivery_fee: quote.delivery, total: quote.total,
          items: { create: quote.items.map(item => ({ id: randomUUID(), ...item })) },
        } });
        return { orderId: id, subtotal: quote.subtotal, delivery: quote.delivery, total: quote.total, trackingPath: trackingPath(id, fingerprint), reviewPath };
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
        revision: true, tracking_number: true, checkout_hash: true, checkout_source: true,
        sale: { select: { id: true, status: true } },
        reservations: { select: { id: true, product_id: true, batch_id: true, quantity: true } },
        items: { select: { id: true, product_id: true, name: true, quantity: true, line_total: true }, orderBy: { id: "asc" } },
      },
    });
    const batchIds = orders.flatMap(order => order.reservations.flatMap(row => row.batch_id ? [row.batch_id] : []));
    const batches = batchIds.length ? await tx.batch.findMany({ where: { shop_id: shopId, id: { in: batchIds } },
      select: { id: true, batch_code: true, expiry_date: true, warehouse: { select: { name: true } } } }) : [];
    const byBatch = new Map(batches.map(batch => [batch.id, batch]));
    return { orders: orders.slice(0, 25).map(({ checkout_hash, reservations, ...order }) => ({
      ...order, trackingPath: trackingPath(order.id, checkout_hash!),
      reservations: reservations.map(({ batch_id, ...row }) => {
        const batch = batch_id ? byBatch.get(batch_id) : null;
        return { ...row, batchCode: batch?.batch_code ?? "", expiryDate: batch?.expiry_date?.toISOString().slice(0, 10), location: batch?.warehouse?.name };
      }),
    })), next: orders.length > 25 ? orders[24].id : null };
  }, SYNC_TRANSACTION_OPTIONS);
}
