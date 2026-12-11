import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "@prisma/client";
import { staffMonthRange } from "../commerce/staff-activity";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { PlatformError, type SessionContext } from "./service";
import { branch, owner } from "./suppliers";

const targetAction = "staff.sales_target";
const ref = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);
const forbidden = () => new PlatformError("Owner access to the paired branch is required.", 403);

function staffQuery(shopId: unknown, month: unknown) {
  const range = typeof month === "string" && staffMonthRange(month);
  if (!ref(shopId) || !range) throw new PlatformError("Choose a branch and reporting month.", 400);
  return { shopId, range };
}

export async function readStaffActivity(db: PrismaClient, ctx: SessionContext, token: string, shop: string, month: string) {
  const { shopId, range } = staffQuery(shop, month);
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const [targets, events, bookingEvents, runs] = await Promise.all([
      tx.auditEvent.findMany({ where: { business_id: ctx.businessId, action: targetAction, target_id: shopId,
        target_type: "staff_target:" + month }, orderBy: [{ created_at: "asc" }, { id: "asc" }], select: { metadata: true } }),
      tx.auditEvent.findMany({
        where: { business_id: ctx.businessId, target_type: "store_order", action: { startsWith: "store-order." }, created_at: range },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        select: { id: true, action: true, target_id: true, metadata: true, created_at: true },
      }),
      tx.auditEvent.findMany({
        where: { business_id: ctx.businessId, target_type: "booking",
          action: { in: ["booking.create", "booking.move", "booking.cancel", "booking.complete"] }, created_at: range },
        select: { id: true, action: true, target_id: true, metadata: true, created_at: true },
      }),
      tx.productionRun.findMany({ where: { shop_id: shopId, posted_code: { not: null }, created_at: range },
        select: { id: true, batch_code: true, product_name: true, manifest: true, created_at: true } }),
    ]);
    const orderIds = events.flatMap(event => event.target_id ? [event.target_id] : []);
    const orders = await tx.storeOrder.findMany({ where: { shop_id: shopId, id: { in: orderIds } },
      select: { id: true, sale: { select: { user_id: true } } } });
    const byId = new Map(orders.map(order => [order.id, order]));
    const byUser = new Map<string, number>();
    for (const { metadata } of targets) {
      const target = JSON.parse(metadata);
      byUser.set(target.userId, target.amount);
    }
    return {
      targets: Array.from(byUser, ([userId, amount]) => ({ userId, amount })),
      production: runs.flatMap(row => {
        const manifest = row.manifest as { actorId?: string } | null;
        return manifest?.actorId ? [{ id: row.id, userId: manifest.actorId, code: row.batch_code,
          name: row.product_name, date: row.created_at }] : [];
      }),
      bookings: bookingEvents.flatMap(event => {
        const metadata = JSON.parse(event.metadata);
        if (metadata.shopId !== shopId || !event.target_id) return [];
        return [{ id: event.id, userId: metadata.actorId, bookingId: event.target_id,
          action: event.action.slice("booking.".length), date: event.created_at }];
      }),
      orders: events.flatMap(event => {
        if (!event.target_id) return [];
        const order = byId.get(event.target_id);
        if (!order) return [];
        const detail = JSON.parse(event.metadata);
        const actor = detail.actorId ?? (event.action === "store-order.delivered" ? order.sale?.user_id : null);
        return [{ id: event.id, userId: typeof actor === "string" ? actor : null, orderId: order.id,
          action: event.action.slice("store-order.".length), date: event.created_at }];
      }),
    };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function saveStaffTarget(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId: shop, month, userId, amount, actor } = (input ?? {}) as Record<string, unknown>;
  const { shopId } = staffQuery(shop, month);
  if (!ref(userId) || typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0 || amount > 2147483647) {
    throw new PlatformError("Enter a staff member and a whole UGX target.", 400);
  }
  const result = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw forbidden();
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw forbidden();
    const member = await tx.user.findFirst({ where: { id: userId, business_id: ctx.businessId, active: true,
      OR: [{ shop_id: shopId }, { role: "owner", shop_id: null }] } });
    if (!member) throw new PlatformError("Staff member was not found in this branch.", 404);
    const metadata = JSON.stringify({ userId, month, amount });
    await tx.auditEvent.create({ data: { id: randomUUID(), business_id: ctx.businessId, account_id: ctx.accountId,
      target_type: "staff_target:" + month, target_id: shopId, action: targetAction, metadata } });
    return { amount };
  }, SYNC_TRANSACTION_OPTIONS);
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { amount: result.amount };
}
