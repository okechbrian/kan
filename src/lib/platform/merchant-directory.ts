import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { directoryFilters, directoryTown, isMerchantCategory } from "../channels/directory";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { PlatformError, type SessionContext } from "./service";
import { branch, owner } from "./suppliers";

const publicStore = { active: true, revision: { gt: 0 } };
const profileFields = { category: true, town: true, active: true, revision: true };
const pageSize = 24;

export async function readMerchantDirectory(db: PrismaClient, filters: ReturnType<typeof directoryFilters>) {
  const contains = (value: string) => value.replace(/[\\%_]/g, character => "\\" + character);
  const where: Prisma.MerchantProfileWhereInput = {
    active: true, revision: { gt: 0 },
    ...(filters.category && { category: filters.category }),
    ...(filters.town && { town: { contains: contains(filters.town), mode: "insensitive" } }),
    shop: { active: true, storefronts: { some: publicStore } },
    ...(filters.q && { OR: [
      { shop: { name: { contains: contains(filters.q), mode: "insensitive" },
        storefronts: { some: { ...publicStore, brand_name: "" } } } },
      { shop: { storefronts: { some: { ...publicStore, brand_name: { contains: contains(filters.q), mode: "insensitive" } } } } },
    ] }),
  };
  const rows = await db.merchantProfile.findMany({
    where, skip: (filters.page - 1) * pageSize, take: pageSize + 1,
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: {
      category: true, town: true,
      shop: { select: { name: true, storefronts: { where: publicStore, take: 1, select: { slug: true, brand_name: true } } } },
    },
  });
  return {
    more: rows.length > pageSize && filters.page < 1000,
    merchants: rows.slice(0, pageSize).flatMap(row => {
      const storefront = row.shop.storefronts[0];
      if (!storefront || !isMerchantCategory(row.category)) return [];
      return [{ slug: storefront.slug, name: storefront.brand_name || row.shop.name, category: row.category, town: row.town }];
    }),
  };
}

export function readMerchantProfile(db: PrismaClient, ctx: SessionContext, token: string, shopId: string) {
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    return tx.merchantProfile.findFirst({ where: { shop_id: shopId, revision: { gt: 0 } }, select: profileFields });
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function saveMerchantProfile(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, active, category, town, revision, actor } = (input ?? {}) as Record<string, unknown>;
  if (typeof shopId !== "string" || !/^[a-zA-Z0-9:_-]{1,128}$/.test(shopId) ||
      typeof active !== "boolean" || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new PlatformError("Invalid directory settings.", 400);
  }
  const location = directoryTown(town);
  if (active && (!location || !isMerchantCategory(category))) {
    throw new PlatformError("Choose a category and enter a public town.", 400);
  }
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("paired_branch_required", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("owner_only", 403);
    const current = await tx.merchantProfile.findUnique({ where: { shop_id: shopId }, select: profileFields });
    if ((current?.revision ?? 0) !== revision) throw new PlatformError("The directory listing changed. Reload and try again.", 409);
    if (!active && !current?.revision) return { profile: null };
    let profile;
    if (active && location && isMerchantCategory(category)) {
      const storefront = await tx.storefront.findFirst({ where: { shop_id: shopId, ...publicStore }, select: { slug: true } });
      if (!storefront) throw new PlatformError("Publish the storefront before listing it in Discover merchants.", 409);
      const values = { slug: storefront.slug, category, town: location, active, revision: revision + 1 };
      profile = await tx.merchantProfile.upsert({
        where: { shop_id: shopId },
        create: { id: randomUUID(), shop_id: shopId, ...values },
        update: values, select: profileFields,
      });
    } else {
      profile = await tx.merchantProfile.update({
        where: { shop_id: shopId }, data: { active: false, revision: revision + 1 }, select: profileFields,
      });
    }
    await tx.auditEvent.create({ data: {
      id: randomUUID(), business_id: ctx.businessId, account_id: ctx.accountId,
      action: active ? "directory.publish" : "directory.unpublish",
      target_type: "merchant_profile", target_id: shopId, metadata: JSON.stringify({ revision: profile.revision }),
    } });
    return { profile };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error?.code === "P2034" || error?.code === "P2002") {
      throw new PlatformError("The directory listing changed. Reload and try again.", 409);
    }
    throw error;
  });
  if (result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return result.profile;
}
