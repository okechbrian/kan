import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { bookingDay, bookingMinute, bookingOverlap, maxBookingMinutes } from "../commerce/booking-time";
import { bookingAmount, bookingPaid } from "../commerce/booking-payments";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";

const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);
const fail = (message: string, status = 409): never => { throw new PlatformError(message, status); };
const inBranch = (businessId: string, shopId: string) => ({
  business_id: businessId, active: true, OR: [{ shop_id: shopId }, { role: "owner", shop_id: null }],
});

export async function readBookings(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, day: string) {
  const date = bookingDay(day);
  if (!id(shopId) || !date) return fail("Choose a branch and calendar day.", 400);
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const now = new Date();
    const [staff, services, hours, bookings, reminders] = await Promise.all([
      tx.user.findMany({ where: inBranch(ctx.businessId, shopId), select: { id: true, name: true }, orderBy: { name: "asc" } }),
      tx.bookingService.findMany({ where: { shop_id: shopId }, orderBy: { name: "asc" } }),
      tx.bookingHours.findMany({ where: { shop_id: shopId }, orderBy: { weekday: "asc" } }),
      tx.booking.findMany({ where: { shop_id: shopId, scheduled_at: { gte: date.start, lt: date.end } },
        include: { payments: { orderBy: [{ created_at: "asc" }, { id: "asc" }] } },
        orderBy: [{ scheduled_at: "asc" }, { id: "asc" }] }),
      tx.booking.findMany({ where: { shop_id: shopId, revision: { gt: 0 }, status: "scheduled",
        scheduled_at: { gte: now, lt: new Date(now.getTime() + 24 * 60 * 60 * 1000) } },
        select: { id: true, scheduled_at: true, customer_name: true, service_name: true }, orderBy: { scheduled_at: "asc" } }),
    ]);
    return { staff, services, hours, bookings, reminders };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function saveBooking(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const command = (input ?? {}) as Record<string, unknown>;
  const { shopId, requestId, action, actor, staffId, serviceId, bookingId } = command;
  if (!id(shopId) || !id(requestId) ||
      (action !== "service" && action !== "hours" && action !== "create" && action !== "move" &&
       action !== "cancel" && action !== "complete" && action !== "price" && action !== "payment" && action !== "refund")) return fail("Invalid booking request.", 400);
  const { actor: ignored, ...payload } = command;
  void ignored;
  const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const eventId = "booking:" + requestId;
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) return fail("Use this branch's paired till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") return fail("Owner PIN required.", 403);
    const prior = await tx.auditEvent.findUnique({ where: { id: eventId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        return fail("Retry the original booking request.");
      }
      return { id: prior.target_id, replayed: true };
    }

    let recordId: string;
    if (action === "service") {
      const { name, duration, active, price = 0 } = command;
      if (!id(serviceId) || typeof name !== "string" || !name.trim() || name.length > 100 || /[\x00-\x1f\x7f]/.test(name) ||
          typeof duration !== "number" || !Number.isInteger(duration) || duration < 5 ||
          duration > maxBookingMinutes || typeof active !== "boolean") return fail("Enter a service and a duration from 5 to 480 minutes.", 400);
      const existing = await tx.bookingService.findUnique({ where: { id: serviceId } });
      if (existing && existing.shop_id !== shopId) return fail("Service not found.", 404);
      if (!bookingAmount(price)) return fail("Enter a whole UGX service price.", 400);
      const values = { name: name.trim(), duration_min: duration, active, price_ugx: price };
      await tx.bookingService.upsert({ where: { id: serviceId }, update: values,
        create: { id: serviceId, shop_id: shopId, ...values } });
      recordId = serviceId;
    } else if (action === "hours") {
      const { weekday, closed } = command;
      if (!id(staffId) || typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
        return fail("Choose staff and a weekday.", 400);
      }
      if (!await tx.user.findFirst({ where: { id: staffId, ...inBranch(ctx.businessId, shopId) }, select: { id: true } })) {
        return fail("Staff member not found.", 404);
      }
      const key = { shop_id: shopId, user_id: staffId, weekday };
      if (closed === true) await tx.bookingHours.deleteMany({ where: key });
      else {
        const opens = bookingMinute(command.opens);
        const closes = command.closes === "24:00" ? 1440 : bookingMinute(command.closes);
        if (opens === null || closes === null || opens >= closes) return fail("Closing time must follow opening time.", 400);
        await tx.bookingHours.upsert({ where: { shop_id_user_id_weekday: key },
          create: { ...key, opens, closes }, update: { opens, closes } });
      }
      recordId = staffId;
    } else {
      if (!id(bookingId)) return fail("Choose an appointment.", 400);
      recordId = bookingId;
      const current = action === "create" ? null : await tx.booking.findFirst({ where: { id: bookingId, shop_id: shopId }, include: { payments: { select: { amount_ugx: true } } } });
      if (action !== "create" && (!current?.revision || !current.staff_id)) return fail("Shared appointment not found.", 404);
      if (current && ((current.status !== "scheduled" && !(action === "refund" && current.status === "completed")) || current.revision !== command.revision)) {
        return fail("Appointment changed. Refresh the calendar and try again.");
      }
      if (action === "price" || action === "payment" || action === "refund" || action === "cancel" || action === "complete") {
        if (!current) return fail("Shared appointment not found.", 404);
        const paid = bookingPaid(current.payments);
        if (action === "price") {
          if (current.price_ugx !== null || !bookingAmount(command.price)) return fail("Set the original agreed price once, in whole UGX.");
          await tx.booking.update({ where: { id: bookingId }, data: { price_ugx: command.price, revision: { increment: 1 } } });
        } else if (action === "payment" || action === "refund") {
          const { amount, reference } = command;
          if (current.price_ugx === null) return fail("Set the agreed price first.");
          if (!bookingAmount(amount) || amount === 0 || typeof reference !== "string" || !reference.trim() ||
              reference.length > 120 || /[\x00-\x1f\x7f]/.test(reference) || command.confirmed !== true) {
            return fail("Confirm the external transaction and enter its reference and a positive whole UGX amount.", 400);
          }
          const limit = action === "refund" ? paid : current.price_ugx - paid;
          if (amount > limit) return fail(action === "refund" ? "Refund exceeds recorded net payments." : "Payment exceeds the balance due.");
          await tx.bookingPayment.create({ data: { id: eventId, booking_id: bookingId,
            amount_ugx: action === "refund" ? -amount : amount, reference: reference.trim() } });
          await tx.booking.update({ where: { id: bookingId }, data: { revision: { increment: 1 } } });
        } else {
          if (action === "cancel" && paid !== 0) return fail("Record the remaining external refund before cancelling.");
          if (action === "complete" && (current.price_ugx === null || paid !== current.price_ugx)) {
            return fail("Settle the agreed service balance before completing the appointment.");
          }
          await tx.booking.update({ where: { id: bookingId }, data: {
            status: action === "cancel" ? "cancelled" : "completed",
            completed_at: action === "complete" ? new Date() : null, revision: { increment: 1 },
          } });
        }
      } else {
        const assigned = await tx.user.findFirst({ where: { id: typeof staffId === "string" ? staffId : "", ...inBranch(ctx.businessId, shopId) },
          select: { id: true, name: true } });
        const service = current ? null : await tx.bookingService.findFirst({ where: { id: typeof serviceId === "string" ? serviceId : "",
          shop_id: shopId, active: true } });
        if (!assigned || (!current && !service)) return fail("Choose an active service and staff member in this branch.", 400);
        const day = typeof command.day === "string" ? bookingDay(command.day) : null;
        const minute = bookingMinute(command.time);
        if (!day || minute === null) return fail("Choose a valid appointment date and time.", 400);
        const duration = current?.duration_min ?? service!.duration_min;
        const timestamp = day.start.getTime() + minute * 60000;
        const hours = await tx.bookingHours.findUnique({ where: { shop_id_user_id_weekday: {
          shop_id: shopId, user_id: assigned.id, weekday: day.weekday,
        } } });
        if (!hours || minute < hours.opens || minute + duration > hours.closes) return fail("This time is outside the staff member's hours.");
        const busy = await tx.booking.findMany({ where: { shop_id: shopId, staff_id: assigned.id, status: { in: ["scheduled", "completed"] },
          id: { not: bookingId }, scheduled_at: { gte: day.start, lt: day.end } },
          select: { scheduled_at: true, duration_min: true } });
        if (busy.some(row => bookingOverlap(timestamp, duration, row.scheduled_at.getTime(), row.duration_min))) {
          return fail("This staff member already has an appointment at that time.");
        }
        const values = { staff_id: assigned.id, staff_name: assigned.name, scheduled_at: new Date(timestamp) };
        if (current) await tx.booking.update({ where: { id: bookingId }, data: { ...values, revision: { increment: 1 } } });
        else {
          const name = command.customerName;
          const phone = command.customerPhone ?? "";
          if (typeof name !== "string" || !name.trim() || name.length > 100 || /[\x00-\x1f\x7f]/.test(name) || typeof phone !== "string" ||
              phone.length > 30 || !/^[+0-9 ()-]*$/.test(phone)) return fail("Check the customer's name and phone.", 400);
          await tx.booking.create({ data: { ...values, id: bookingId, shop_id: shopId, revision: 1,
            service_id: service!.id, service_name: service!.name, duration_min: duration,
            price_ugx: service!.price_ugx, customer_name: name.trim(), customer_phone: phone.trim() } });
        }
      }
    }
    await tx.auditEvent.create({ data: { id: eventId, business_id: ctx.businessId, account_id: ctx.accountId,
      action: "booking." + action, target_type: "booking", target_id: recordId,
      metadata: JSON.stringify({ shopId, actorId: auth.actor.id, fingerprint }) } });
    return { id: recordId, replayed: false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2034" || error?.code === "P2002") return fail("The calendar changed. Refresh or retry the same request.");
    throw error;
  });
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { id: result.id, replayed: result.replayed };
}
