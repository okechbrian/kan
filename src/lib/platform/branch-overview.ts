import { Prisma, type PrismaClient } from "@prisma/client";
import { checkedInteger, emptyBranchTotals, totalBranches, ugandaBusinessDay, type BranchOverview } from "../branch-overview";
import { PlatformError, PlatformService } from "./service";
import { createPlatformStore } from "./store";

/** Read-only owner view. Never installs a snapshot or changes a till's identity. */
export async function readBranchOverview(db: PrismaClient, token: string | undefined, shopId: string | null, now = new Date()): Promise<BranchOverview> {
  if (!token) throw new PlatformError("unauthorized", 401);
  const range = ugandaBusinessDay(now);
  return db.$transaction(async tx => {
    const ctx = await new PlatformService(createPlatformStore(tx)).requireSession(token);
    if (ctx.role !== "owner") throw new PlatformError("forbidden", 403);
    const business = await tx.business.findUnique({ where: { id: ctx.businessId }, select: { id: true, name: true } });
    if (!business) throw new PlatformError("unauthorized", 401);
    const shops = await tx.shop.findMany({ where: { business_id: ctx.businessId, active: true }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
    if (shopId !== null && !shops.some(shop => shop.id === shopId)) throw new PlatformError("branch_not_found", 404);
    const selected = shopId === null ? shops : shops.filter(shop => shop.id === shopId);
    const ids = selected.map(shop => shop.id);
    const branches = selected.map(shop => ({ ...shop, ...emptyBranchTotals() }));
    if (ids.length) {
      const [sales, tenders, shifts] = await Promise.all([
        tx.sale.groupBy({ by: ["shop_id"], where: { shop_id: { in: ids }, status: "completed", created_at: { gte: range.start, lt: range.end } }, _sum: { total: true }, _count: { _all: true } }),
        tx.$queryRaw<{ shop_id: string; method: string; amount: bigint }[]>(Prisma.sql`
          SELECT s.shop_id, t.method, SUM(t.amount)::bigint AS amount
          FROM "Tender" t JOIN "Sale" s ON s.id = t.sale_id
          WHERE s.shop_id IN (${Prisma.join(ids)}) AND s.status = 'completed'
            AND s.created_at >= ${range.start} AND s.created_at < ${range.end}
          GROUP BY s.shop_id, t.method`),
        tx.shift.groupBy({ by: ["shop_id"], where: { shop_id: { in: ids }, status: "open" }, _count: { _all: true } }),
      ]);
      for (const branch of branches) {
        const sale = sales.find(row => row.shop_id === branch.id);
        branch.sales_total = checkedInteger(sale?._sum.total ?? 0);
        branch.sale_count = checkedInteger(sale?._count._all ?? 0);
        branch.open_shifts = checkedInteger(shifts.find(row => row.shop_id === branch.id)?._count._all ?? 0);
        for (const row of tenders.filter(row => row.shop_id === branch.id)) {
          if (!["cash", "mtn_momo", "airtel_money", "credit"].includes(row.method)) throw new Error("Unsupported tender aggregate");
          branch[row.method as "cash" | "mtn_momo" | "airtel_money" | "credit"] = checkedInteger(row.amount);
        }
      }
    }
    return { business, business_day: range.day, as_of: now.toISOString(), selected_shop_id: shopId, shops, branches, totals: totalBranches(branches) };
  }, { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 30000 });
}
