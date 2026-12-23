import { Prisma } from "@prisma/client";
import { returnReport } from "../analytics/returns";
import { dashboardDates, dashboardMetrics, type CloudDashboard } from "./live-metrics";
import { PlatformError, type SessionContext } from "../platform/service";
import { owner } from "../platform/suppliers";
import { wooConnection } from "../platform/woocommerce";
import { getServerDb } from "../server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../server-sync";

export async function readCloudDashboard(actor: SessionContext, token: string, selected: string | null) {
  const now = new Date();
  const { previous, current } = dashboardDates(now);
  const created_at = { gte: new Date(previous.from + "T00:00:00+03:00"), lte: new Date(current.to + "T23:59:59.999+03:00") };
  const previousEnd = new Date(previous.to + "T23:59:59.999+03:00");
  return getServerDb()!.$transaction(async (tx): Promise<CloudDashboard> => {
    await owner(tx, actor, token);
    const branches = await tx.shop.findMany({
      where: { business_id: actor.businessId, active: true },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    const branch = selected ? branches.find(row => row.id === selected) : branches[0];
    if (!branch) throw new PlatformError("branch_not_found", 404);
    const shop_id = branch.id;
    const expenseCash = { shop_id, type: "expense", created_at };
    const [
      sales, returnMoves, expenses, cashExpenses, currentDeni, priorDeni,
      products, stock, batches, storefront, merchant,
    ] = await Promise.all([
      tx.sale.findMany({ where: { shop_id, status: "completed", created_at }, select: { created_at: true, status: true, total: true } }),
      tx.stockMovement.findMany({ where: { shop_id, type: "sale_return", created_at } }),
      tx.expense.findMany({ where: { shop_id, incurred_at: created_at },
        select: { id: true, amount: true, incurred_at: true } }),
      tx.cashMovement.findMany({ where: expenseCash, select: { id: true, amount: true, created_at: true, type: true } }),
      tx.deniLedger.aggregate({ where: { shop_id, created_at: { lte: created_at.lte }, customer: { shop_id } }, _sum: { amount: true } }),
      tx.deniLedger.aggregate({ where: { shop_id, created_at: { lte: previousEnd }, customer: { shop_id } }, _sum: { amount: true } }),
      tx.product.findMany({ where: { shop_id, active: true }, select: { id: true, name: true, reorder_level: true } }),
      tx.stockMovement.groupBy({ by: ["product_id"], where: { shop_id, created_at: { lte: created_at.lte } }, _sum: { qty_delta: true } }),
      tx.batch.findMany({ where: { shop_id, ledger_tracked: true, quantity: { gt: 0 }, expiry_date: { not: null } },
        select: { id: true, product_id: true, quantity: true, expiry_date: true } }),
      tx.storefront.findUnique({ where: { shop_id }, select: { active: true } }),
      tx.merchantProfile.findUnique({ where: { shop_id }, select: { active: true } }),
    ]);
    const [returnLines, mirrored] = await Promise.all([
      returnMoves.length ? tx.saleLine.findMany({ where: { sale: { shop_id }, sale_id: { in: Array.from(new Set(returnMoves.map(move => move.ref_id))) } } }) : [],
      cashExpenses.length ? tx.expense.findMany({ where: { shop_id, id: { in: cashExpenses.map(row => row.id) }, NOT: { incurred_at: created_at } },
        select: { id: true, amount: true, incurred_at: true } }) : [],
    ]);
    let wooStatus = "Not configured";
    let storeKey: string | undefined;
    try { storeKey = wooConnection(process.env.KAN_WOO_CONNECTION, shop_id)?.storeKey; }
    catch { wooStatus = "Configuration needs review"; }
    if (storeKey) {
      const last = await tx.marketplaceSync.findFirst({
        where: { shop_id, store_key: storeKey }, orderBy: { attempted_at: "desc" }, select: { status: true },
      });
      wooStatus = last?.status === "failed" ? "Last sync failed" : last?.status === "success" ? "Last sync succeeded" : "Configured";
    }
    return {
      branches, branch, updatedAt: now.toISOString(),
      channels: { storefront: storefront?.active === true, directory: merchant?.active === true && storefront?.active === true, woo: wooStatus },
      metrics: dashboardMetrics({
        sales: sales.map(row => ({ ...row, created_at: row.created_at.toISOString() })),
        returns: returnReport(returnMoves.map(row => ({ ...row, created_at: row.created_at.toISOString() })), returnLines),
        expenses: [...expenses, ...mirrored].map(row => ({ ...row, incurred_at: row.incurred_at.toISOString() })),
        cashExpenses: cashExpenses.map(row => ({ ...row, created_at: row.created_at.toISOString() })),
        deni: currentDeni._sum.amount ?? 0, previousDeni: priorDeni._sum.amount ?? 0,
        products, quantities: new Map(stock.map(row => [row.product_id, row._sum.qty_delta ?? 0])),
        batches: batches.map(row => ({ id: row.id, productId: row.product_id, quantity: row.quantity,
          expiryDate: row.expiry_date?.toISOString().slice(0, 10) ?? null })),
      }, now),
    };
  }, { ...SYNC_TRANSACTION_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
