import { describe, expect, it } from "vitest";
import { serialWarrantyEnd, serialWarrantyStatus } from "../src/lib/commerce/serial-warranty";

describe("serial warranty dates", () => {
  it("starts from the Uganda sale day and clamps short calendar months", () => {
    expect(serialWarrantyEnd(new Date("2027-01-30T21:30:00Z"), 1)?.toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(serialWarrantyEnd(new Date("2027-01-30T21:30:00Z"), 0)).toBeNull();
    expect(() => serialWarrantyEnd(new Date(), 1.5)).toThrow();
  });

  it("includes the warranty end day and flags voids and unassigned returns", () => {
    const until = new Date("2027-02-28");
    expect(serialWarrantyStatus("completed", 0, until, new Date("2027-02-28T20:59:59Z"))).toBe("Within recorded term");
    expect(serialWarrantyStatus("completed", 0, until, new Date("2027-02-28T21:00:00Z"))).toBe("Recorded term expired");
    expect(serialWarrantyStatus("completed", 1, until)).toBe("Review sale return");
    expect(serialWarrantyStatus("voided", 0, until)).toBe("Sale voided");
  });
});
