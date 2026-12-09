import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { orderSaleMutations } from "../commerce/held-orders";
import { ugandaDate } from "../commerce/batch-ledger";
import { applySyncBatch, deviceIdentity, SYNC_TRANSACTION_OPTIONS, SyncError } from "../server-sync";
import { fulfilmentTransition, isOrderStatus } from "../store/fulfilment";
import { authenticateTillActor } from "../till-auth";
import { PlatformError, type SessionContext } from "./service";
import { readStoreProducts } from "./storefront";
import { branch, owner } from "./suppliers";

const reserving = ["confirmed", "preparing", "in_transit"];
const fail = (message: string, status = 409): never => { throw new PlatformError(message, status); };
type Reservation = { product_id: string; batch_id: string | null; quantity: number };
type Order = Prisma.StoreOrderGetPayload<{ include: { items: true; reservations: true } }>;

async function stockFor(tx: Prisma.TransactionClient, order: Order, now: Date) {
  const ids = order.items.map(item => item.product_id);
  const [availability, products, batches, claims] = await Promise.all([
    readStoreProducts(tx, order.shop_id, ids, order.id),
    tx.product.findMany({ where: { shop_id: order.shop_id, id: { in: ids } }, select: { id: true, buying_price: true, expiry_tracked: true } }),
    tx.batch.findMany({
      where: { shop_id: order.shop_id, product_id: { in: ids }, ledger_tracked: true, quantity: { gt: 0 },
        expiry_date: { gte: new Date(ugandaDate(now)) } },
      orderBy: [{ expiry_date: "asc" }, { created_at: "asc" }, { id: "asc" }],
    }),
    tx.storeReservation.groupBy({
      by: ["batch_id"], where: { batch_id: { not: null }, product_id: { in: ids },
        order: { shop_id: order.shop_id, id: { not: order.id }, status: { in: reserving } } },
      _sum: { quantity: true },
    }),
  ]);
  const claimByBatch = new Map(claims.map(row => [row.batch_id, row._sum.quantity ?? 0]));
  const lots = batches.map(batch => ({ ...batch, available: Math.max(0, batch.quantity - (claimByBatch.get(batch.id) ?? 0)) }));
  for (const item of order.items) {
    const available = availability.find(row => row.id === item.product_id);
    if (!available || available.available < item.quantity) fail("Available stock changed. Reconcile the branch stock before proceeding.");
  }
  return { products, lots };
}

function reserve(order: Order, stock: Awaited<ReturnType<typeof stockFor>>) {
  const result: Reservation[] = [];
  for (const item of order.items) {
    if (!stock.products.find(product => product.id === item.product_id)?.expiry_tracked) {
      result.push({ product_id: item.product_id, batch_id: null, quantity: item.quantity });
      continue;
    }
    let remaining = item.quantity;
    for (const lot of stock.lots.filter(lot => lot.product_id === item.product_id)) {
      const quantity = Math.min(remaining, lot.available);
      if (quantity) result.push({ product_id: item.product_id, batch_id: lot.id, quantity });
      remaining -= quantity;
      if (!remaining) break;
    }
    if (remaining) fail("Not enough eligible dated stock for this request.");
  }
  return result;
}

function verifyReservations(order: Order, stock: Awaited<ReturnType<typeof stockFor>>) {
  const items = new Map(order.items.map(item => [item.product_id, item]));
  const quantities = new Map<string, number>();
  const lotIds = new Set<string>();
  for (const row of order.reservations) {
    const product = stock.products.find(product => product.id === row.product_id);
    if (!product || !items.has(row.product_id) || (product.expiry_tracked && !row.batch_id)) fail("Reservation requires review.");
    if (row.batch_id) {
      const lot = stock.lots.find(lot => lot.id === row.batch_id && lot.product_id === row.product_id);
      if (!lot || lotIds.has(row.batch_id) || lot.available < row.quantity) {
        fail("A reserved batch is expired or unavailable. Reconcile the shipment before continuing.");
      }
      lotIds.add(row.batch_id);
    }
    quantities.set(row.product_id, (quantities.get(row.product_id) ?? 0) + row.quantity);
  }
  if (order.items.some(item => quantities.get(item.product_id) !== item.quantity)) fail("Reservation requires review.");
}

export async function fulfilStoreOrder(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, orderId, key, revision, to, actor, cash, shiftId, handedOver, returned, reason, tracking } = (input ?? {}) as Record<string, unknown>;
  if (typeof shopId !== "string" || shopId.length > 128 || typeof orderId !== "string" || !/^[a-f0-9]{32}$/.test(orderId) ||
      typeof key !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key) ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || !isOrderStatus(to) || to === "pending") {
    return fail("Invalid fulfilment request.", 400);
  }
  const note = typeof reason === "string" ? reason.trim() : "";
  const reference = typeof tracking === "string" ? tracking.trim() : "";
  if (to === "cancelled" && (!note || note.length > 240)) return fail("Enter a cancellation reason.", 400);
  if (to === "in_transit" && !/^[a-zA-Z0-9][a-zA-Z0-9 ._/-]{0,79}$/.test(reference)) {
    return fail("Enter a tracking reference without phone or address details.", 400);
  }
  if (to === "delivered" && (handedOver !== true || typeof cash !== "number" || !Number.isSafeInteger(cash) || cash < 0 ||
      typeof shiftId !== "string" || !shiftId || shiftId.length > 128)) return fail("Confirm cash and the open till shift.", 400);

  const fingerprint = createHash("sha256").update(JSON.stringify([shopId, orderId, revision, to, cash, shiftId, handedOver, returned, note, reference])).digest("hex");
  const eventId = "store-fulfil:" + key;
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) return fail("Use the paired branch till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") return fail("Owner PIN required.", 403);
    const order = await tx.storeOrder.findFirst({
      where: { id: orderId, shop_id: shopId, checkout_hash: { not: null } },
      include: { items: true, reservations: true },
    });
    if (!order) return fail("Order not found.", 404);
    const prior = await tx.auditEvent.findUnique({ where: { id: eventId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || prior.target_id !== order.id || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        return fail("Retry the original fulfilment request.");
      }
      return { orderId, replayed: true };
    }
    if (order.revision !== revision || !isOrderStatus(order.status) || !fulfilmentTransition(order.status, to)) {
      return fail("Order changed. Refresh the inbox.");
    }
    if (to === "cancelled" && order.status === "in_transit" && returned !== true) {
      return fail("Confirm that the whole shipment returned before cancelling.");
    }
    if (to === "in_transit" && reference.replace(/\D/g, "").includes(order.customer_phone.slice(-9))) {
      return fail("Use a tracking reference without the buyer's phone number.", 400);
    }
    const now = new Date();
    let saleId: string | undefined;
    if (to === "confirmed" || to === "in_transit" || to === "delivered") {
      const stock = await stockFor(tx, order, now);
      if (to === "confirmed") {
        const rows = reserve(order, stock);
        await tx.storeReservation.createMany({ data: rows.map(row => ({ id: randomUUID(), order_id: order.id, ...row })) });
      } else {
        verifyReservations(order, stock);
        if (to === "delivered") {
          if (cash !== order.total) return fail("Cash received must equal the saved order total.");
          const shift = await tx.shift.findFirst({ where: { id: String(shiftId), shop_id: shopId, user_id: auth.actor.id, status: "open" } });
          if (!shift) return fail("Open and sync your owner till shift before recording delivery.");
          saleId = "online:" + order.id;
          const lines = order.reservations.map(row => {
            const item = order.items.find(item => item.product_id === row.product_id)!;
            const unitPrice = item.line_total / item.quantity;
            const product = stock.products.find(product => product.id === row.product_id)!;
            const cost = row.batch_id ? stock.lots.find(lot => lot.id === row.batch_id)!.unit_cost : product.buying_price;
            return { productId: row.product_id, qty: row.quantity, unitPrice, batchId: row.batch_id, cost,
              pricing: JSON.stringify({ version: 1, source: "override", listPrice: unitPrice, unitPrice, ruleId: "", reason: "Agreed online order price" }) };
          });
          const posting = orderSaleMutations({
            saleId, shopId, shiftId: shift.id, userId: auth.actor.id, customerId: null, total: order.total,
            deliveryFee: order.delivery_fee, when: now.toISOString(), note: "Online order " + order.id, lines,
            payments: order.total ? [{ method: "cash", amount: order.total, amount_tendered: order.total, change: 0 }] : [],
          });
          await applySyncBatch(tx, { ...device, actor: auth.actor, authorizedOnlineSaleId: saleId }, posting.rows);
        }
      }
    }
    await tx.storeOrder.update({ where: { id: order.id }, data: {
      status: to, revision: { increment: 1 }, ...(to === "in_transit" ? { tracking_number: reference } : {}),
      ...(saleId ? { sale_id: saleId } : {}),
    } });
    await tx.auditEvent.create({ data: {
      id: eventId, business_id: ctx.businessId, account_id: ctx.accountId, action: "store-order." + to,
      target_type: "store_order", target_id: order.id, metadata: JSON.stringify({ fingerprint, note, returned: returned === true, saleId, actorId: auth.actor.id }),
    } });
    return { orderId, replayed: false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error instanceof SyncError) throw new PlatformError(error.message, error.status);
    if (error?.code === "P2002") throw new PlatformError("Retry the same fulfilment request.", 503);
    throw error;
  });
  if ("denied" in result && result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { orderId: result.orderId, replayed: result.replayed };
}
