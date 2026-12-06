import { describe, expect, it } from "vitest";
import { parseCheckout, priceCheckout } from "../src/lib/store/checkout";
import { publicStockQuantity } from "../src/lib/store/public-stock";

const request = {
  slug: "test-shop", key: "04ae99c4-b09b-41a6-a2cb-4ada2696ed3b",
  phone: "0791 149 592", band: "Within Kampala",
  lines: [{ productId: "mango", quantity: 2, expectedPrice: 2500 }],
};
const mango = { id: "mango", name: "Mango", variant: "", unit: "pc", price: 2500, available: 2 };

describe("store checkout", () => {
  it("normalizes the phone and ignores buyer-supplied totals and fees", () => {
    const checked = parseCheckout({ ...request, total: 1, delivery: 0 });
    expect(checked.phone).toBe("+256791149592");
    expect(priceCheckout(checked, [mango])).toMatchObject({
      subtotal: 5000, delivery: 5000, total: 10000,
      items: [{ product_id: "mango", quantity: 2, line_total: 5000 }],
    });
  });

  it("rejects duplicate products, unknown delivery bands and fractional quantities", () => {
    expect(() => parseCheckout({ ...request, band: "Free please" })).toThrow();
    expect(() => parseCheckout({ ...request, lines: [...request.lines, ...request.lines] })).toThrow();
    expect(() => parseCheckout({ ...request, lines: [{ ...request.lines[0], quantity: 1.5 }] })).toThrow();
  });

  it("rejects a stale price, insufficient stock and totals outside the integer column range", () => {
    const checked = parseCheckout(request);
    expect(() => priceCheckout(checked, [{ ...mango, price: 2600 }])).toThrow("price changed");
    expect(() => priceCheckout(checked, [{ ...mango, available: 1 }])).toThrow("unavailable");
    const price = 2147483647;
    const oversized = parseCheckout({ ...request, lines: [{ ...request.lines[0], expectedPrice: price }] });
    expect(() => priceCheckout(oversized, [{ ...mango, price }])).toThrow("too large");
  });

  it("limits an expiry-tracked order to the remaining reconciled dated units", () => {
    const at = new Date("2026-12-06T18:00:00Z");
    const eligible = { quantity: 1, expiry_date: new Date("2026-12-06"), ledger_tracked: true };
    expect(publicStockQuantity(10, true, [eligible], at)).toBe(1);
    expect(publicStockQuantity(10, true, [eligible], new Date("2026-12-06T21:00:00Z"))).toBe(0);
  });
});
