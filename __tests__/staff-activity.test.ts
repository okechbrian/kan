import { expect, it } from "vitest";
import { staffMonth, staffMonthRange } from "../src/lib/commerce/staff-activity";

it("uses Uganda midnight to group attributed sales and staff targets", () => {
  expect(staffMonth("2026-11-30T20:59:59.999Z")).toBe("2026-11");
  expect(staffMonth("2026-11-30T21:00:00.000Z")).toBe("2026-12");
  expect(staffMonthRange("2026-12")).toEqual({
    gte: new Date("2026-11-30T21:00:00.000Z"),
    lt: new Date("2026-12-31T21:00:00.000Z"),
  });
  expect(staffMonthRange("2026-13")).toBeNull();
});
