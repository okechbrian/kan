import { ugandaDay } from "./booking-time";

export function serialWarrantyEnd(soldAt: Date, months: number): Date | null {
  if (!Number.isInteger(months) || months < 0 || months > 120) throw new Error("Enter 0 to 120 whole warranty months.");
  if (months === 0) return null;
  const [year, month, day] = ugandaDay(soldAt).split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

export function serialWarrantyStatus(saleStatus: string, returned: number, until: Date | null, now = new Date()) {
  if (saleStatus !== "completed") return "Sale voided";
  if (returned > 0) return "Review sale return";
  if (!until) return "No warranty recorded";
  return until.toISOString().slice(0, 10) >= ugandaDay(now) ? "Within recorded term" : "Recorded term expired";
}
