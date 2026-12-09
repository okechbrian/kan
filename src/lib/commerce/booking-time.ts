const minuteMs = 60000;
export const maxBookingMinutes = 480;

export function ugandaDay(value: Date = new Date()) {
  return new Date(value.getTime() + 180 * minuteMs).toISOString().slice(0, 10);
}

export function bookingDay(day: string) {
  if (!/^20\d\d-\d{2}-\d{2}$/.test(day)) return null;
  const start = new Date(day + "T00:00:00+03:00");
  if (!Number.isFinite(start.getTime()) || ugandaDay(start) !== day) return null;
  return { start, end: new Date(start.getTime() + 1440 * minuteMs), weekday: new Date(day + "T00:00:00Z").getUTCDay() };
}

export function bookingMinute(value: unknown) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function bookingOverlap(start: number, duration: number, otherStart: number, otherDuration: number) {
  return start < otherStart + otherDuration * minuteMs && otherStart < start + duration * minuteMs;
}
