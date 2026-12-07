import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { publicStockQuantity } from "../store/public-stock";
import { slugifyShop } from "../store/catalogue";
import { authenticateTillActor } from "../till-auth";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { branch, owner } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";
import { DEFAULT_STORE_BRANDING, parseStoreBranding } from "../store/branding";
import { readPublishedReviews } from "./store-reviews";

const publicationFields = {
  slug: true, active: true, product_ids: true, revision: true,
  brand_name: true, description: true, logo: true, accent: true, custom_slug: true,
} satisfies Prisma.StorefrontSelect;
const readOptions = {
  ...SYNC_TRANSACTION_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
};

export async function readStoreSettings(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, search: string) {
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    const shop = await branch(tx, ctx, shopId);
    const [publication, products] = await Promise.all([
      tx.storefront.findUnique({ where: { shop_id: shopId }, select: publicationFields }),
      tx.product.findMany({
        where: { shop_id: shopId, active: true, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}) },
        select: { id: true, name: true, unit: true, selling_price: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 101,
      }),
    ]);
    return { shopName: shop.name, publication: publication?.revision ? publication : null,
      products: products.slice(0, 100), moreProducts: products.length > 100 };
  }, readOptions);
}

const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);

export async function saveStoreSettings(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, active, productIds, revision, actor, branding } = (input ?? {}) as Record<string, unknown>;
  if (!validId(shopId) || typeof active !== "boolean" ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
      !Array.isArray(productIds) || productIds.length > 5000 || !productIds.every(validId) ||
      (active && productIds.length === 0)) {
    throw new PlatformError("invalid_storefront_settings", 400);
  }
  const ids = Array.from(new Set<string>(productIds)).sort();
  let requested;
  try { requested = active && branding !== undefined ? parseStoreBranding(branding) : null; }
  catch (error) { throw new PlatformError(error instanceof Error ? error.message : "Invalid branding.", 400); }
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    const shop = await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) {
      throw new PlatformError("paired_branch_required", 403);
    }
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("owner_only", 403);

    const current = await tx.storefront.findUnique({ where: { shop_id: shopId } });
    if ((current?.revision ?? 0) !== revision) throw new PlatformError("storefront_changed_refresh", 409);
    let selected = current?.product_ids ?? [];
    if (active) {
      const products = await tx.product.findMany({
        where: { shop_id: shopId, id: { in: ids } }, select: { id: true, active: true },
      });
      if (products.length !== ids.length) throw new PlatformError("unknown_branch_product", 400);
      selected = products.filter(product => product.active).map(product => product.id).sort();
      if (!selected.length) throw new PlatformError("choose_an_active_product", 400);
    }
    const id = randomUUID();
    const slug = current?.revision ? current.slug : `${slugifyShop(shop.name).replace(/-$/, "")}-${id}`;
    const storeId = current?.id ?? id;
    if (requested?.custom_slug) {
      const [alias, canonical] = await Promise.all([
        tx.storefrontAlias.findUnique({ where: { slug: requested.custom_slug } }),
        tx.storefront.findUnique({ where: { slug: requested.custom_slug }, select: { id: true } }),
      ]);
      if ((alias && alias.storefront_id !== storeId) || (canonical && canonical.id !== storeId)) {
        throw new PlatformError("This storefront link is already taken.", 409);
      }
      if (!alias && await tx.storefrontAlias.count({ where: { storefront_id: storeId } }) >= 10) {
        throw new PlatformError("This storefront has used its 10 custom links. Reuse a previous link.", 409);
      }
    }
    const values = { slug, title: shop.name, active, product_ids: selected, revision: revision + 1 };
    const publication = await tx.storefront.upsert({
      where: { shop_id: shopId }, create: { id, shop_id: shopId, ...values, ...(requested ?? DEFAULT_STORE_BRANDING) },
      update: { ...values, ...(requested ?? {}) },
      select: publicationFields,
    });
    if (requested?.custom_slug) {
      const assigned = await tx.storefrontAlias.upsert({
        where: { slug: requested.custom_slug },
        create: { slug: requested.custom_slug, storefront_id: storeId }, update: {},
      });
      if (assigned.storefront_id !== storeId) throw new PlatformError("This storefront link is already taken.", 409);
    }
    await tx.auditEvent.create({
      data: {
        id: randomUUID(), business_id: ctx.businessId, account_id: ctx.accountId,
        action: active ? "storefront.publish" : "storefront.unpublish",
        target_type: "storefront", target_id: shopId,
        metadata: JSON.stringify({ slug, revision: publication.revision, selected: selected.length, customSlug: publication.custom_slug }),
      },
    });
    return { publication };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2002") throw new PlatformError("This storefront link is already taken. Refresh published settings.", 409);
    throw error;
  });
  if ("denied" in result && result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return result.publication!;
}

export async function readPublicStorefront(db: PrismaClient, slug: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  return db.$transaction(async tx => {
    const store = await tx.storefront.findFirst({
      where: { active: true, revision: { gt: 0 }, shop: { active: true },
        OR: [{ slug }, { aliases: { some: { slug } } }] },
      select: {
        slug: true, shop_id: true, shop: { select: { name: true } }, product_ids: true,
        brand_name: true, description: true, logo: true, accent: true,
      },
    });
    if (!store) return null;
    const [rows, reviews] = await Promise.all([
      readStoreProducts(tx, store.shop_id, store.product_ids),
      readPublishedReviews(tx, store.shop_id),
    ]);
    return {
      name: store.brand_name || store.shop.name,
      canonicalSlug: store.slug,
      description: store.description,
      logo: store.logo,
      accent: store.accent,
      reviews,
      products: rows.filter(product => product.available > 0)
        .map(({ id, name, unit, variant, price }) => ({ id, name, unit, variant, price })),
    };
  }, readOptions);
}

export function findPublishedStore(tx: Prisma.TransactionClient, slug: string) {
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
    return tx.storefront.findFirst({
      where: { slug, active: true, revision: { gt: 0 }, shop: { active: true } },
      select: { shop_id: true, shop: { select: { name: true } }, product_ids: true },
    });
}

export async function readStoreProducts(tx: Prisma.TransactionClient, shop_id: string, ids: string[], exceptOrder?: string) {
    const product_id = { in: ids };
    const [products, totals, lots, reserved] = await Promise.all([
      tx.product.findMany({
        where: { shop_id, active: true, id: product_id },
        select: { id: true, name: true, unit: true, variant_label: true, selling_price: true, expiry_tracked: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
      tx.stockMovement.groupBy({
        by: ["product_id"], where: { shop_id, product_id }, _sum: { qty_delta: true },
      }),
      tx.batch.findMany({
        where: { shop_id, product_id, quantity: { gt: 0 }, expiry_date: { not: null } },
        select: { product_id: true, quantity: true, expiry_date: true, ledger_tracked: true },
      }),
      tx.storeReservation.groupBy({
        by: ["product_id"], where: { product_id, order: { shop_id, status: { in: ["confirmed", "preparing", "in_transit"] },
          ...(exceptOrder ? { id: { not: exceptOrder } } : {}) } }, _sum: { quantity: true },
      }),
    ]);
    const stock = new Map(totals.map(total => [total.product_id, total._sum.qty_delta ?? 0]));
    const held = new Map(reserved.map(row => [row.product_id, row._sum.quantity ?? 0]));
    const lotsByProduct = new Map<string, typeof lots>();
    for (const lot of lots) {
      const existing = lotsByProduct.get(lot.product_id);
      if (existing) existing.push(lot);
      else lotsByProduct.set(lot.product_id, [lot]);
    }
    const at = new Date();
    return products.map(product => ({
      id: product.id, name: product.name, unit: product.unit, variant: product.variant_label, price: product.selling_price,
      available: Math.max(0, publicStockQuantity(stock.get(product.id) ?? 0, product.expiry_tracked,
        lotsByProduct.get(product.id) ?? [], at) - (held.get(product.id) ?? 0)),
    }));
}
