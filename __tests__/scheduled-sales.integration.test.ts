import { it, expect } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GET, POST } from "../src/app/api/platform/scheduled-sales/route";
import { deliverDailySalesReports, dailySalesScheduleId, SALES_REPORT_CHANNEL } from "../src/lib/platform/scheduled-sales";
import { SYNC_TRANSACTION_OPTIONS } from "../src/lib/server-sync";

it.skipIf(process.env.KAN_SCHEDULED_SALES_INTEGRATION !== "1")("recovers a failed branch report and saves one authorized dated snapshot", async () => {
  const fixture = JSON.parse(readFileSync(process.env.KAN_TRANSFER_MANIFEST!, "utf8"));
  const db = new PrismaClient();
  const shift = randomUUID();
  const reportDay = "2026-12-10";
  const reportId = dailySalesScheduleId(fixture.shop) + ":" + reportDay;
  const scheduledAt = new Date("2026-12-11T06:00:00+03:00");
  let verified = false;
  try {
    const business = await db.business.findUniqueOrThrow({ where: { id: fixture.business } });
    expect(business.name).toBe("Step14 catalogue " + fixture.run);
    verified = true;
    expect(await db.reportSchedule.count({ where: { enabled: true, recipient: SALES_REPORT_CHANNEL } })).toBe(0);
    const get = (shop: string, session?: string) => GET(new Request("http://localhost/api/platform/scheduled-sales?" +
      new URLSearchParams({ shop }), { headers: session ? { Cookie: "kan_session=" + session } : {} }));
    const set = (enabled: boolean) => POST(new Request("http://localhost/api/platform/scheduled-sales", {
      method: "POST", headers: { Cookie: "kan_session=" + fixture.sessions[0], "Content-Type": "application/json" },
      body: JSON.stringify({ shop: fixture.shop, enabled }),
    }));
    expect(await (await get(fixture.shop, fixture.sessions[0])).json()).toMatchObject({ enabled: false, reports: [] });
    expect((await set(true)).status).toBe(200);
    await db.$transaction(async tx => {
      await tx.reportSchedule.update({ where: { id: dailySalesScheduleId(fixture.shop) },
        data: { created_at: new Date("2026-12-11T00:00:00+03:00") } });
      await tx.shift.create({ data: { id: shift, shop_id: fixture.shop, user_id: fixture.owner } });
      await tx.sale.createMany({ data: [
        { id: randomUUID(), shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner, total: 12000,
          created_at: new Date("2026-12-09T21:00:00Z") },
        { id: randomUUID(), shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner, total: 5000,
          created_at: new Date("2026-12-10T20:59:59Z") },
        { id: randomUUID(), shop_id: fixture.shop, shift_id: shift, user_id: fixture.owner, total: 90000,
          created_at: new Date("2026-12-10T21:00:00Z") },
      ] });
      await tx.notification.create({ data: {
        id: reportId, business_id: fixture.business, channel: SALES_REPORT_CHANNEL, recipient: fixture.shop,
        subject: reportDay, body: "", status: "failed",
      } });
    }, SYNC_TRANSACTION_OPTIONS);
    const failed = await (await get(fixture.shop, fixture.sessions[1])).json();
    expect(failed.reports).toMatchObject([{ id: reportId, status: "failed", totals: null }]);
    expect(await deliverDailySalesReports(db, scheduledAt)).toEqual({ delivered: 1, failed: 0 });
    expect(await deliverDailySalesReports(db, scheduledAt)).toEqual({ delivered: 0, failed: 0 });
    const saved = await (await get(fixture.shop, fixture.sessions[1])).json();
    expect(saved.reports).toHaveLength(1);
    expect(saved.reports[0]).toMatchObject({ id: reportId, day: reportDay, status: "sent",
      totals: { day: reportDay, gross: 17000, count: 2, net: 17000, refunds: 0 } });
    expect(await (await get(fixture.source, fixture.sessions[1])).json()).toMatchObject({ enabled: false, reports: [] });
    expect((await get(fixture.control.shop, fixture.sessions[1])).status).toBe(404);
    expect((await get(fixture.shop)).status).toBe(401);
    expect((await set(false)).status).toBe(200);
    expect(await deliverDailySalesReports(db, new Date("2026-12-12T06:00:00+03:00"))).toEqual({ delivered: 0, failed: 0 });
    expect(await (await get(fixture.shop, fixture.sessions[1])).json()).toMatchObject({ enabled: false, reports: saved.reports });
  } finally {
    try {
      if (verified) await db.reportSchedule.deleteMany({ where: {
        id: dailySalesScheduleId(fixture.shop), shop_id: fixture.shop, recipient: SALES_REPORT_CHANNEL,
      } });
    } finally { await db.$disconnect(); }
  }
}, 180000);
