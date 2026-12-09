import { expect, it } from "vitest";
import { bookingDay, bookingMinute, bookingOverlap } from "../src/lib/commerce/booking-time";

it("normalizes Uganda dates and uses half-open appointment intervals", () => {
  expect(bookingDay("2026-12-09")?.start.toISOString()).toBe("2026-12-08T21:00:00.000Z");
  expect(bookingDay("2026-02-30")).toBeNull();
  expect(bookingMinute("09:15")).toBe(555);
  expect(bookingMinute("24:00")).toBeNull();
  expect(bookingOverlap(0, 30, 30 * 60000, 30)).toBe(false);
  expect(bookingOverlap(0, 30, 29 * 60000, 30)).toBe(true);
});
