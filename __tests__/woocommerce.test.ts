import { describe, expect, it } from "vitest";
import { wooConnection, wooOrder } from "../src/lib/platform/woocommerce";

const config = {
  shopId: "shop-test", url: "https://store.example/wordpress",
  key: "ck_" + "c".repeat(40), secret: "cs_" + "a".repeat(40), products: { soap: 8 },
};
const order = {
  id: 90, number: "90", currency: "UGX", status: "processing", total: "7500.00",
  date_created_gmt: "2026-12-07T09:10:11", date_modified_gmt: "2026-12-07T09:11:12",
  billing: { email: "buyer@example.test" }, line_items: [{ name: "Soap", quantity: 3, product_id: 8 }],
};

describe("WooCommerce channel", () => {
  it("scopes the configured store and validates transport and unique mappings", () => {
    expect(wooConnection(JSON.stringify(config), "another-shop")).toBeNull();
    expect(wooConnection(JSON.stringify(config), config.shopId)?.base.href).toBe("https://store.example/wordpress/");
    for (const url of ["http://store.example", "https://user:pass@store.example", "https://store.example/?url=x"]) {
      expect(() => wooConnection(JSON.stringify({ ...config, url }), config.shopId)).toThrow();
    }
    expect(() => wooConnection(JSON.stringify({ ...config, products: { soap: 8, salt: 8 } }), config.shopId)).toThrow();
  });

  it("imports whole UGX and only the order display fields", () => {
    expect(wooOrder(order)).toEqual({
      external_id: "90", order_number: "90", status: "processing", total: 7500,
      ordered_at: new Date("2026-12-07T09:10:11Z"), modified_at: new Date("2026-12-07T09:11:12Z"),
      lines: [{ name: "Soap", quantity: 3 }],
    });
    expect(wooOrder({ ...order, total: "7500.01" })).toBeNull();
    expect(wooOrder({ ...order, total: "2147483648" })).toBeNull();
    expect(wooOrder({ ...order, currency: "USD" })).toBeNull();
    expect(wooOrder({ ...order, line_items: [{ name: "Soap", quantity: 0.5 }] })).toBeNull();
  });
});
