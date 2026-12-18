import { handleSchedule } from "@vercel/schedules";
import { getServerDb } from "../../../../lib/server-db";
import { deliverDailySalesReports } from "../../../../lib/platform/scheduled-sales";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export const POST = handleSchedule(async run => {
  if (process.env.VERCEL_ENV !== "production" || run.name !== "kan-daily-sales") return;
  const db = getServerDb();
  if (!db) throw new Error("Scheduled sales database unavailable");
  const result = await deliverDailySalesReports(db, run.scheduledAt);
  if (result.failed) throw new Error("Some branch reports will retry on the next scheduled run");
});
