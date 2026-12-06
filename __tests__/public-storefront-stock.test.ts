import { describe, expect, it } from "vitest";
import { hasPublicStock } from "../src/lib/store/public-stock";

const beforeMidnight = new Date("2026-12-06T20:59:59Z");
const afterMidnight = new Date("2026-12-06T21:00:00Z");
const lot = { quantity: 2, expiry_date: new Date("2026-12-06T00:00:00Z"), ledger_tracked: true };

describe("public stock", () => {
  it("includes the expiry day in Uganda and hides expired stock at midnight", () => {
    expect(hasPublicStock(2, true, [lot], beforeMidnight)).toBe(true);
    expect(hasPublicStock(2, true, [lot], afterMidnight)).toBe(false);
    expect(hasPublicStock(2, false, [lot], afterMidnight)).toBe(false);
  });

  it("allows remaining eligible stock, but subtracts both expired stock and ledger shortfalls", () => {
    const later = { ...lot, expiry_date: new Date("2026-12-07T00:00:00Z") };
    expect(hasPublicStock(4, true, [lot, later], afterMidnight)).toBe(true);
    expect(hasPublicStock(2, true, [lot, later], afterMidnight)).toBe(false);
    expect(hasPublicStock(-1, false, [], afterMidnight)).toBe(false);
  });

  it("requires a reconciled dated lot for expiry-tracked goods", () => {
    expect(hasPublicStock(2, true, [{ ...lot, ledger_tracked: false }], beforeMidnight)).toBe(false);
    expect(hasPublicStock(2, true, [{ ...lot, expiry_date: null }], beforeMidnight)).toBe(false);
    expect(hasPublicStock(2, false, [], beforeMidnight)).toBe(true);
  });
});
