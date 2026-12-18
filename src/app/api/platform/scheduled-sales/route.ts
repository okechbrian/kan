import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { SALES_REPORT_CHANNEL, dailySalesScheduleId } from "../../../../lib/platform/scheduled-sales";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const query = new URL(request.url).searchParams;
    const shop = query.get("shop") ?? "";
    const result = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      const selected = await branch(tx, actor, shop);
      const [schedule, reports] = await Promise.all([
        tx.reportSchedule.findUnique({ where: { id: dailySalesScheduleId(shop) }, select: { enabled: true } }),
        tx.notification.findMany({ where: { business_id: actor.businessId, recipient: shop, channel: SALES_REPORT_CHANNEL },
          orderBy: [{ subject: "desc" }, { id: "desc" }], take: 25,
          select: { id: true, status: true, subject: true, body: true, sent_at: true } }),
      ]);
      return { branch: selected.name, enabled: schedule?.enabled === true, reports: reports.map(row => ({
        id: row.id, day: row.subject, status: row.status, sentAt: row.sent_at,
        totals: row.status === "sent" ? JSON.parse(row.body) : null,
      })) };
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json(result, { headers });
  } catch (error) { return platformErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const input = await request.json().catch(() => null);
    const { shop, enabled } = input ?? {};
    if (typeof shop !== "string" || shop.length > 128 || typeof enabled !== "boolean") {
      throw new PlatformError("invalid_sales_schedule", 400);
    }
    await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shop);
      const id = dailySalesScheduleId(shop);
      if (enabled) {
        await tx.reportSchedule.createMany({ skipDuplicates: true, data: {
          id, shop_id: shop, enabled: true, frequency: "daily", recipient: SALES_REPORT_CHANNEL,
        } });
        await tx.reportSchedule.updateMany({ where: { id, shop_id: shop, enabled: false },
          data: { enabled: true, created_at: new Date() } });
      } else {
        await tx.reportSchedule.updateMany({ where: { id, shop_id: shop }, data: { enabled: false } });
      }
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json({ enabled }, { headers });
  } catch (error) { return platformErrorResponse(error); }
}
