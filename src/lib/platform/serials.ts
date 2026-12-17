import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { serialWarrantyEnd, serialWarrantyStatus } from "../commerce/serial-warranty";
import { normaliseSerial, validateSerial } from "../verticals/wave3";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";

const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);

function parseSerial(value: unknown) {
  if (typeof value !== "string" || value.length > 100 || !validateSerial(value)) {
    throw new PlatformError("Enter a serial with 6 to 40 letters or numbers.", 400);
  }
  return normaliseSerial(value);
}

async function returnsForSale(tx: Prisma.TransactionClient, shopId: string, saleId: string) {
  const rows = await tx.stockMovement.groupBy({
    by: ["product_id"], where: { shop_id: shopId, ref_id: saleId, type: "sale_return" },
    _sum: { qty_delta: true },
  });
  return new Map(rows.map(row => [row.product_id, row._sum.qty_delta ?? 0]));
}

async function saleProducts(tx: Prisma.TransactionClient, shopId: string, saleId: string) {
  const sale = await tx.sale.findFirst({
    where: { id: saleId, shop_id: shopId },
    select: { id: true, created_at: true, status: true, total: true,
      sale_lines: { select: { qty: true, product_id: true, product: { select: { name: true } } } } },
  });
  if (!sale) throw new PlatformError("Sale not found in this branch. Sync the till and check the receipt ID.", 404);
  const [returns, registrations] = await Promise.all([
    returnsForSale(tx, shopId, saleId),
    tx.saleSerial.findMany({ where: { sale_id: saleId, shop_id: shopId }, orderBy: { serial: "asc" } }),
  ]);
  const products = new Map<string, { id: string; name: string; sold: number }>();
  for (const line of sale.sale_lines) {
    const product = products.get(line.product_id);
    products.set(line.product_id, { id: line.product_id, name: line.product.name, sold: (product?.sold ?? 0) + line.qty });
  }
  const items = Array.from(products.values()).map(item => {
    const returned = returns.get(item.id) ?? 0;
    const serials = registrations.filter(row => row.product_id === item.id)
      .map(row => ({ ...row, status: serialWarrantyStatus(sale.status, returned, row.warranty_until) }));
    return { ...item, returned, serials, available: sale.status === "completed" ? Math.max(0, item.sold - returned - serials.length) : 0 };
  });
  return { id: sale.id, date: sale.created_at, status: sale.status, total: sale.total, items };
}

export async function readSerials(db: PrismaClient, ctx: SessionContext, token: string, query: URLSearchParams) {
  const shopId = query.get("shop");
  const saleId = query.get("sale");
  const lookup = query.get("serial");
  if (!id(shopId) || (saleId !== null && !id(saleId)) || (saleId !== null && lookup !== null)) {
    throw new PlatformError("Choose a branch and one search.", 400);
  }
  const serial = lookup === null ? null : parseSerial(lookup);
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    if (serial) {
      const row = await tx.saleSerial.findFirst({ where: { business_id: ctx.businessId, shop_id: shopId, serial },
        include: { sale: { select: { status: true } } } });
      if (!row) throw new PlatformError("Serial not found in this branch.", 404);
      const returned = (await returnsForSale(tx, shopId, row.sale_id)).get(row.product_id) ?? 0;
      return { record: { ...row, status: serialWarrantyStatus(row.sale.status, returned, row.warranty_until) } };
    }
    if (saleId) {
      if (saleId.length !== 8) return { sale: await saleProducts(tx, shopId, saleId) };
      const matches = await tx.sale.findMany({ where: { shop_id: shopId,
        id: { startsWith: saleId, mode: "insensitive" } }, select: { id: true }, take: 2 });
      if (matches.length > 1) throw new PlatformError("Multiple sales match. Enter the full sale ID.", 409);
      return { sale: await saleProducts(tx, shopId, matches[0]?.id ?? saleId) };
    }
    return { recent: await tx.sale.findMany({ where: { shop_id: shopId, status: "completed" },
      orderBy: [{ created_at: "desc" }, { id: "desc" }], take: 30,
      select: { id: true, created_at: true, total: true } }) };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function registerSerial(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, saleId, productId, requestId, warrantyMonths, actor, serial: entered } = (input ?? {}) as Record<string, unknown>;
  if (!id(shopId) || !id(saleId) || !id(productId) || !id(requestId) ||
      typeof warrantyMonths !== "number" || !Number.isInteger(warrantyMonths) || warrantyMonths < 0 || warrantyMonths > 120) {
    throw new PlatformError("Choose a sale item and enter 0 to 120 whole warranty months.", 400);
  }
  const serial = parseSerial(entered);
  const auditId = "serial:" + requestId;
  const fingerprint = createHash("sha256").update(JSON.stringify([shopId, saleId, productId, serial, warrantyMonths])).digest("hex");
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("Use this branch’s paired till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("Owner PIN required.", 403);

    const prior = await tx.auditEvent.findUnique({ where: { id: auditId } });
    if (prior) {
      if (prior.business_id !== ctx.businessId || JSON.parse(prior.metadata).fingerprint !== fingerprint) {
        throw new PlatformError("Retry the original registration.", 409);
      }
      return { id: prior.target_id, replayed: true };
    }
    const sale = await saleProducts(tx, shopId, saleId);
    const item = sale.items.find(row => row.id === productId);
    if (!item || item.available <= 0) throw new PlatformError("No unregistered units on this completed sale item.", 409);
    if (await tx.saleSerial.findUnique({ where: { business_id_serial: { business_id: ctx.businessId, serial } } })) {
      throw new PlatformError("This serial is already registered in the business.", 409);
    }
    const record = await tx.saleSerial.create({ data: { id: auditId, business_id: ctx.businessId, shop_id: shopId,
      sale_id: saleId, product_id: productId, product_name: item.name, serial, warranty_months: warrantyMonths,
      warranty_until: serialWarrantyEnd(sale.date, warrantyMonths) } });
    await tx.auditEvent.create({ data: { id: auditId, business_id: ctx.businessId, account_id: ctx.accountId,
      action: "serial.register", target_type: "sale_serial", target_id: record.id,
      metadata: JSON.stringify({ fingerprint, shopId, saleId, productId, actorId: auth.actor.id }) } });
    return { id: record.id, replayed: false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2002" || error?.code === "P2034") throw new PlatformError("Retry the same serial registration.", 503);
    throw error;
  });
  if ("denied" in result) throw new PlatformError(result.denied!.error, result.denied!.status);
  return result;
}
