import { Prisma, type PrismaClient } from "@prisma/client";
import { returnReport } from "../analytics/returns";
import { salesReportDays } from "../analytics/sales-report";
import { ugandaDate } from "../commerce/batch-ledger";
import { SYNC_TRANSACTION_OPTIONS } from "../server-sync";

export const SALES_REPORT_CHANNEL = "in_app_daily_sales";
export const dailySalesScheduleId = (shopId: string) => "daily-sales:" + shopId;
const deliveryId = (shopId: string, day: string) => dailySalesScheduleId(shopId) + ":" + day;
const DAY_MS = 86_400_000;

const adjacentDay = (day: string, offset: number) =>
  ugandaDate(new Date(new Date(day + "T12:00:00+03:00").getTime() + offset * DAY_MS));

async function dailySales(tx: Prisma.TransactionClient, shopId: string, day: string) {
  const created_at = { gte: new Date(day + "T00:00:00+03:00"), lt: new Date(adjacentDay(day, 1) + "T00:00:00+03:00") };
  const [sales, moves] = await Promise.all([
    tx.sale.findMany({ where: { shop_id: shopId, status: "completed", created_at },
      select: { id: true, created_at: true, total: true, status: true } }),
    tx.stockMovement.findMany({ where: { shop_id: shopId, type: "sale_return", created_at } }),
  ]);
  const lineIds = Array.from(new Set(moves.map(row => row.ref_id)));
  const lines = lineIds.length ? await tx.saleLine.findMany({
    where: { sale: { shop_id: shopId }, sale_id: { in: lineIds } },
  }) : [];
  return salesReportDays(sales.map(row => ({ ...row, created_at: row.created_at.toISOString() })),
    returnReport(moves.map(row => ({ ...row, created_at: row.created_at.toISOString() })), lines))[0] ??
    { day, count: 0, gross: 0, refunds: 0, net: 0 };
}

export async function deliverDailySalesReports(db: PrismaClient, scheduledAt: Date) {
  const today = ugandaDate(scheduledAt);
  const through = adjacentDay(today, -1);
  const candidates = await db.$queryRaw<{ id: string; shop_id: string; business_id: string }[]>`
    SELECT schedule.id, schedule.shop_id, shop.business_id
    FROM "ReportSchedule" schedule JOIN "Shop" shop ON shop.id = schedule.shop_id
    WHERE schedule.enabled AND shop.active AND schedule.frequency = 'daily'
      AND schedule.recipient = ${SALES_REPORT_CHANNEL}
      AND schedule.created_at <= ${scheduledAt}
      AND NOT EXISTS (
        SELECT 1 FROM "Notification" shipment
        WHERE shipment.id = 'daily-sales:' || schedule.shop_id || ':' || ${through}
          AND shipment.business_id = shop.business_id AND shipment.channel = ${SALES_REPORT_CHANNEL}
          AND shipment.recipient = shop.id AND shipment.status = 'sent'
      )
    ORDER BY schedule.last_sent_at ASC NULLS FIRST, schedule.id ASC
    LIMIT 12
  `;
  let delivered = 0, failed = 0;

  async function processSchedule(candidate: typeof candidates[number]) {
    let reportDay: string | undefined;
    try {
      const saved = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "ReportSchedule" WHERE id = ${candidate.id} FOR UPDATE`;
        const schedule = await tx.reportSchedule.findUnique({ where: { id: candidate.id },
          include: { shop: { select: { active: true, business_id: true } } } });
        if (!schedule?.enabled || !schedule.shop.active || schedule.shop.business_id !== candidate.business_id ||
            schedule.shop_id !== candidate.shop_id || schedule.frequency !== "daily" ||
            schedule.recipient !== SALES_REPORT_CHANNEL || schedule.created_at > scheduledAt) return false;
        const scope = { business_id: candidate.business_id, channel: SALES_REPORT_CHANNEL, recipient: schedule.shop_id };
        const previous = await tx.notification.findFirst({
          where: { ...scope, status: "sent" }, orderBy: [{ subject: "desc" }, { id: "desc" }], select: { subject: true },
        });
        const first = adjacentDay(ugandaDate(schedule.created_at), -1);
        const next = previous ? adjacentDay(previous.subject, 1) : first;
        reportDay = next > first ? next : first;
        if (reportDay > through) return false;
        const data = await dailySales(tx, schedule.shop_id, reportDay);
        const id = deliveryId(schedule.shop_id, reportDay);
        const posted = new Date();
        const fields = { status: "sent", sent_at: posted, error: null, body: JSON.stringify(data) };
        await tx.notification.upsert({ where: { id },
          create: { ...scope, ...fields, id, subject: reportDay }, update: fields });
        await tx.reportSchedule.update({ where: { id: schedule.id }, data: { last_sent_at: posted } });
        return true;
      }, { ...SYNC_TRANSACTION_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      if (saved) delivered++;
    } catch {
      failed++;
      if (reportDay) {
        await db.notification.createMany({ skipDuplicates: true, data: {
          id: deliveryId(candidate.shop_id, reportDay), business_id: candidate.business_id, channel: SALES_REPORT_CHANNEL,
          recipient: candidate.shop_id, subject: reportDay, body: "", status: "failed", error: "Generation failed; waiting for the next run.",
        } }).catch(() => undefined);
      }
    }
  }

  for (let index = 0; index < candidates.length; index += 3) {
    await Promise.all(candidates.slice(index, index + 3).map(processSchedule));
  }
  return { delivered, failed };
}
