import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { activeHandoverStates, nextHandoverState, type HandoverKind } from "../verticals/handover";
import { validBatchDate } from "../commerce/batch-ledger";
import { PlatformError, type SessionContext } from "./service";
import { branch, owner } from "./suppliers";

const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const readable = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);


export async function readLaundry(db: PrismaClient, ctx: SessionContext, token: string, query: URLSearchParams, kind: HandoverKind = "laundry") {
  const shopId = query.get("shop");
  const status = query.get("status") ?? "open";
  const before = Number(query.get("before") ?? "0");
  if (!id(shopId) || !["open", "collected"].includes(status) || !Number.isInteger(before) || before < 0 || before > 2147483647) {
    throw new PlatformError("Choose a branch and valid ticket page.", 400);
  }
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const rows = await tx.laundryTicket.findMany({
      where: { shop_id: shopId, kind, status: { in: status === "open" ? activeHandoverStates(kind) : ["collected"] },
        ...(before ? { number: { lt: before } } : {}) },
      orderBy: { number: "desc" }, take: 51,
    });
    return { tickets: rows.slice(0, 50), next: rows.length > 50 ? rows[49].number : null };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function saveLaundry(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown, kind: HandoverKind = "laundry") {
  const { shopId, requestId, actor, action, customerName, items, pieceCount, ticketId, from, dueOn, measurements } = (input ?? {}) as Record<string, unknown>;
  if (!id(shopId) || !id(requestId) || (kind === "fashion" && requestId.length > 120)) {
    throw new PlatformError("Invalid ticket request.", 400);
  }

  const eventId = kind + ":" + requestId;
  const dropOff = action === "receive" && readable(customerName, 100) && readable(items, 300) &&
    typeof pieceCount === "number" && Number.isInteger(pieceCount) && pieceCount >= 1 && pieceCount <= 9999
    ? { customer_name: customerName.trim(), items: items.trim(), piece_count: pieceCount } : null;
  const fashionDetails = kind === "fashion" && dropOff ? (() => {
    if (!validBatchDate(dueOn) || typeof measurements !== "string" || !measurements.trim() ||
        measurements.length > 1000 || /[\x00-\x09\x0b-\x1f\x7f]/.test(measurements)) {
      throw new PlatformError("Enter a valid due date and measurements, including units.", 400);
    }
    return { due_on: new Date(dueOn + "T00:00:00Z"), measurements: measurements.trim() };
  })() : null;
  const next = action === "advance" && id(ticketId) && typeof from === "string"
    ? nextHandoverState(kind, from) : null;
  if (!dropOff && !next) throw new PlatformError("Enter a customer, item description and valid piece count, or choose the next ticket stage.", 400);
  const fingerprint = createHash("sha256").update(JSON.stringify([shopId, action, fashionDetails ? { ...dropOff, ...fashionDetails } : dropOff, ticketId, from])).digest("hex");

  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) {
      throw new PlatformError("Use this branch’s paired till.", 403);
    }
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("Owner PIN required.", 403);

    const prior = await tx.auditEvent.findUnique({ where: { id: eventId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        throw new PlatformError("Retry the original ticket request.", 409);
      }
      return { id: prior.target_id, replayed: true };
    }

    let targetId: string;
    if (dropOff) {
      const last = await tx.laundryTicket.findFirst({ where: { shop_id: shopId },
        orderBy: { number: "desc" }, select: { number: true } });
      const number = (last?.number ?? 0) + 1;
      const created = await tx.laundryTicket.create({ data: { id: kind === "fashion" ? "fashion-" + requestId : requestId, shop_id: shopId, kind, number, ...dropOff, ...fashionDetails } });
      targetId = created.id;
    } else {
      if (!next || !id(ticketId) || typeof from !== "string") throw new PlatformError("Invalid ticket stage.", 400);
      const update = await tx.laundryTicket.updateMany({ where: { id: ticketId, shop_id: shopId, kind, status: from }, data: { status: next } });
      if (update.count !== 1) throw new PlatformError("Ticket missing or changed. Refresh before advancing it.", 409);
      targetId = ticketId;
    }
    await tx.auditEvent.create({ data: { id: eventId, business_id: ctx.businessId, account_id: ctx.accountId,
      action: kind + "." + action, target_type: kind === "fashion" ? "fashion_job" : "laundry_ticket", target_id: targetId,
      metadata: JSON.stringify({ fingerprint, shopId, from: dropOff ? null : from, to: dropOff ? "received" : next, actorId: auth.actor.id }),
    } });
    return { id: targetId, replayed: false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2002" || error?.code === "P2034") throw new PlatformError("Retry the same ticket action.", 503);
    throw error;
  });
  if ("denied" in result) throw new PlatformError(result.denied!.error, result.denied!.status);
  return result;
}
