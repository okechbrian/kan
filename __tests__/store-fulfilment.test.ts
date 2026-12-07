import { describe, expect, it } from "vitest";
import { fulfilmentTransition } from "../src/lib/store/fulfilment";
import { orderSaleMutations } from "../src/lib/commerce/held-orders";
import { documentText } from "../src/lib/commerce/customer-document";

describe("online fulfilment", () => {
  it("requires confirmation, preparation and dispatch before delivery", () => {
    expect(fulfilmentTransition("pending", "delivered")).toBe(false);
    expect(fulfilmentTransition("pending", "confirmed")).toBe(true);
    expect(fulfilmentTransition("confirmed", "preparing")).toBe(true);
    expect(fulfilmentTransition("preparing", "in_transit")).toBe(true);
    expect(fulfilmentTransition("in_transit", "delivered")).toBe(true);
    expect(fulfilmentTransition("delivered", "cancelled")).toBe(false);
    expect(fulfilmentTransition("in_transit", "cancelled")).toBe(true);
    expect(fulfilmentTransition("cancelled", "confirmed")).toBe(false);
  });

  it("keeps the delivery fee in the cash total without creating stock or a product line for it", () => {
    const sale = orderSaleMutations({
      saleId: "online:example", shopId: "shop", shiftId: "shift", userId: "owner", customerId: null,
      when: "2026-12-07T15:00:00Z", note: "Online order", total: 7500, deliveryFee: 5000,
      lines: [{ productId: "mango", qty: 1, unitPrice: 2500, batchId: "lot", cost: 1000, pricing: "" }],
      payments: [{ method: "cash", amount: 7500, amount_tendered: 7500, change: 0 }],
    });
    expect(sale.rows.filter(row => row.table === "sale_lines")).toHaveLength(1);
    expect(sale.rows.find(row => row.table === "sales").payload).toMatchObject({ total: 7500, delivery_fee: 5000 });
    expect(sale.rows.find(row => row.table === "stock_movements").payload).toMatchObject({ qty_delta: -1, batch_id: "lot" });
    expect(documentText({
      kind: "receipt", shop: "Shop", id: "online:example", date: "2026-12-07T15:00:00Z", deliveryFee: 5000, total: 7500,
      lines: [{ name: "Mango", qty: 1, unitPrice: 2500 }], tenders: [{ method: "cash", amount: 7500 }],
    })).toContain("Delivery fee: UGX 5,000");
  });
});
