import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { SYNC_TRANSACTION_OPTIONS, deviceIdentity } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { owner, branch } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";
import { loyaltyBalance } from "./loyalty";

const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);

export async function customerHistory(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, customerId, action, recordId, actor, consent } = (input ?? {}) as Record<string, unknown>;
  if (!identifier(shopId) || !identifier(customerId) ||
      (action !== "view" && action !== "export" && action !== "store" && action !== "booking" &&
       action !== "request_deletion" && action !== "retain" && action !== "review" && action !== "consent")) {
    throw new PlatformError("Invalid customer history request.", 400);
  }

  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("paired_branch_required", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("owner_only", 403);

    const scope = { shop_id: shopId, customer_id: customerId };
    const customer = await tx.customer.findFirst({ where: { shop_id: shopId, id: customerId } });
    if (!customer) throw new PlatformError("Customer was not found in this branch. Sync the till first.", 404);
    const eventScope = { business_id: ctx.businessId, target_type: "customer_profile", target_id: customerId };
    const record = (action: string, metadata = "", id: string = randomUUID()) =>
      tx.auditEvent.create({ data: { ...eventScope, id, action, account_id: ctx.accountId, metadata } });
    const ledger = await tx.deniLedger.findMany({ where: scope, orderBy: [{ created_at: "desc" }, { id: "desc" }],
      select: { id: true, type: true, amount: true, sale_id: true, created_at: true } });
    const balance = ledger.reduce((total, entry) => total + entry.amount, 0);

    if (action === "store" || action === "booking") {
      if (consent !== true || !identifier(recordId)) throw new PlatformError("Confirm the customer agreed to link this record.", 400);
      const where = { id: recordId, shop_id: shopId };
      const target = action === "store"
        ? await tx.storeOrder.findFirst({ where, select: { id: true } })
        : await tx.booking.findFirst({ where, select: { id: true } });
      if (!target) throw new PlatformError("Record was not found in this branch.", 404);
      const key = createHash("sha256").update(JSON.stringify([shopId, action, recordId])).digest("hex");
      const existing = await tx.auditEvent.findUnique({ where: { id: key } });
      if (existing && existing.target_id !== customerId) throw new PlatformError("This record is already linked to another customer.", 409);
      if (!existing) await record("customer.link." + action, recordId, key);
    }

    if (action === "consent") {
      if (typeof consent !== "boolean") throw new PlatformError("Choose a consent setting.", 400);
      await record("customer.consent", consent ? "granted" : "withdrawn");
    }

    const latest = (actions: string[]) => tx.auditEvent.findFirst({
      where: { ...eventScope, action: { in: actions } },
      orderBy: [{ created_at: "desc" }, { id: "desc" }], select: { action: true, metadata: true, created_at: true },
    });
    const deletionActions = ["customer.deletion.request", "customer.deletion.retained", "customer.deletion.reviewed"];
    const deletion = await latest(deletionActions);
    if (action === "request_deletion" && deletion?.action !== deletionActions[0]) await record(deletionActions[0]);
    if (action === "retain" && deletion?.action === deletionActions[0]) {
      if (!balance) throw new PlatformError("This request needs a privacy review for personal data removal.", 409);
      await record(deletionActions[1], "outstanding_deni");
    }
    if (action === "review" && deletion?.action === deletionActions[0]) {
      if (balance !== 0) throw new PlatformError("Reconcile outstanding deni before clearing the request for privacy review.", 409);
      await record(deletionActions[2]);
    }
    if (action === "export") await record("customer.export");

    const links = await tx.auditEvent.findMany({
      where: { ...eventScope, action: { in: ["customer.link.store", "customer.link.booking"] } },
      select: { action: true, metadata: true },
    });
    const ids = (kind: string) => links.filter(link => link.action === "customer.link." + kind).map(link => link.metadata);
    const [sales, orders, bookings, marketingConsent, deletionReview, loyaltyPoints] = await Promise.all([
      tx.sale.findMany({ where: { ...scope, store_order: null }, orderBy: { created_at: "desc" },
        select: { id: true, total: true, status: true, created_at: true, sale_lines: { select: { product: { select: { name: true } }, qty: true, line_total: true } } } }),
      tx.storeOrder.findMany({ where: { shop_id: shopId, id: { in: ids("store") } }, orderBy: { created_at: "desc" },
        select: { id: true, total: true, status: true, created_at: true, sale_id: true } }),
      tx.booking.findMany({ where: { shop_id: shopId, id: { in: ids("booking") } }, orderBy: { scheduled_at: "desc" },
        select: { id: true, service_name: true, deposit_ugx: true, status: true, scheduled_at: true, price_ugx: true, completed_at: true,
          payments: { select: { id: true, amount_ugx: true, reference: true, created_at: true }, orderBy: [{ created_at: "asc" }, { id: "asc" }] } } }),
      latest(["customer.consent"]),
      latest(deletionActions),
      loyaltyBalance(tx, ctx.businessId, shopId, customerId),
    ]);
    return { history: { customer: { id: customer.id, name: customer.name, phone: customer.phone, notes: customer.notes },
      balance, ledger, sales, orders, bookings, marketingConsent, deletionReview, loyaltyPoints } };
  }, SYNC_TRANSACTION_OPTIONS);
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return result.history;
}
