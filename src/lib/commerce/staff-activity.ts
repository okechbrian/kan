const kampalaMonth = new Intl.DateTimeFormat("en", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit" });

export function staffMonth(date: Date | string = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) return "";
  const parts = kampalaMonth.formatToParts(value);
  return parts.find(part => part.type === "year")?.value + "-" + parts.find(part => part.type === "month")?.value;
}

export function staffMonthRange(month: string) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return null;
  const start = new Date(month + "-01T00:00:00+03:00");
  const next = new Date(start.getTime() + 3 * 3600000);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { gte: start, lt: new Date(next.getTime() - 3 * 3600000) };
}
