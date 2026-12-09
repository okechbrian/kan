import { describe, expect, it } from "vitest";
import { heldFixture } from "./held-fixture";
import { loyaltyDiscount, loyaltyEarned } from "../src/lib/commerce/loyalty";
import { parseHeldCommand } from "../src/lib/commerce/held-orders";
import { returnAction } from "../src/lib/commerce/sale-returns";
import { loyaltyBalance, loyaltyRedemptionAction } from "../src/lib/platform/loyalty";

describe("branch loyalty", () => {
  it("earns on eligible net UGX and prices rewards in whole UGX", () => {
    expect(loyaltyEarned(8500, 500, 1250, true)).toBe(6);
    expect(loyaltyEarned(8500, 500, 1250, false)).toBe(0);
    expect(loyaltyDiscount(9, 3, 1000, 3000)).toBe(30);
    expect(loyaltyDiscount(1, 3, 1000, 3000)).toBeNull();
    expect(loyaltyDiscount(300, 3, 1000, 3000)).toBeNull();
  });

  it("derives returns, voids and restoration from the journal and scopes each branch", async () => {
    const fixture = heldFixture();
    fixture.put("sale", { id: "earned", shop_id: "shop", customer_id: "buyer", total: 9000, delivery_fee: 0, status: "completed" });
    fixture.put("sale", { id: "spent", shop_id: "shop", customer_id: "buyer", total: 3900, delivery_fee: 0, status: "completed" });
    fixture.put("sale", { id: "foreign", shop_id: "other", customer_id: "buyer", total: 999000, delivery_fee: 0, status: "completed" });
    fixture.put("auditEvent", { id: "redeem", business_id: "business", target_id: "spent", action: loyaltyRedemptionAction, metadata: '{"points":5}' });
    fixture.put("auditEvent", { id: "return", business_id: "business", target_id: "earned", action: returnAction, metadata: '{"total":2300}' });
    const read = () => loyaltyBalance(fixture.db, "business", "shop", "buyer");
    expect(await read()).toBe(4);
    fixture.put("auditEvent", { id: "full", business_id: "business", target_id: "spent", action: returnAction, metadata: '{"total":3900}' });
    expect(await read()).toBe(6);
    fixture.put("sale", { id: "earned", shop_id: "shop", customer_id: "buyer", total: 9000, delivery_fee: 0, status: "voided" });
    expect(await read()).toBe(0);
  });

  it("keeps reward redemption explicit and prevents combining it with manual prices", () => {
    const command = { id: "request", shopId: "shop", heldId: "held", revision: 1, action: "preview",
      loyalty: { productId: "milk", points: 5 } };
    expect(parseHeldCommand(command).loyalty).toEqual(command.loyalty);
    expect(() => parseHeldCommand({ ...command, overrides: [{ productId: "milk", unitPrice: 1, reason: "Owner adjustment" }] })).toThrow();
    expect(() => parseHeldCommand({ ...command, loyalty: { productId: "milk", points: 1.5 } })).toThrow();
  });
});
