import { DELIVERY_BANDS } from "./cart";
import type { SharedStoreSource } from "../channels/social";

export const MAX_CART_LINES = 40;
export const MAX_CART_QUANTITY = 99;
const MAX_UGX = 2147483647;

export type CheckoutLine = { productId: string; quantity: number; expectedPrice: number };
export type CheckoutProduct = { id: string; name: string; unit: string; variant: string; price: number };
export type CheckoutRequest = { slug: string; key: string; phone: string; band: string; lines: CheckoutLine[]; source?: SharedStoreSource };
export type CheckoutReceipt = { orderId: string; subtotal: number; delivery: number; total: number; trackingPath: string; reviewPath?: string };

export class CheckoutError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function parseCheckout(input: unknown): CheckoutRequest {
  const { slug, key, phone, band, lines, source } = (input ?? {}) as Record<string, unknown>;
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug) ||
      typeof key !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key) ||
      typeof band !== "string" || !DELIVERY_BANDS.some(option => option.name === band) ||
      !Array.isArray(lines) || !lines.length || lines.length > MAX_CART_LINES) {
    throw new CheckoutError("Check your cart and delivery option.");
  }
  const digits = typeof phone === "string" && phone.length <= 30 ? phone.replace(/[ ()-]/g, "") : "";
  if (!/^(?:\+?256|0)7\d{8}$/.test(digits)) throw new CheckoutError("Enter a valid Uganda mobile number.");
  const seen = new Set<string>();
  const checked = lines.map((line: unknown): CheckoutLine => {
    const { productId, quantity, expectedPrice } = (line ?? {}) as Record<string, unknown>;
    if (typeof productId !== "string" || !/^[a-zA-Z0-9:_-]{1,128}$/.test(productId) || seen.has(productId) ||
        typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY ||
        typeof expectedPrice !== "number" || !Number.isInteger(expectedPrice) || expectedPrice < 0 || expectedPrice > MAX_UGX) {
      throw new CheckoutError("Check the products and quantities in your cart.");
    }
    seen.add(productId);
    return { productId, quantity, expectedPrice };
  });
  if (source !== undefined && source !== "shared_catalogue" && source !== "shared_product") {
    throw new CheckoutError("Invalid order source.");
  }
  return { slug, key, phone: "+256" + digits.slice(-9), band,
    lines: checked.sort((a, b) => a.productId.localeCompare(b.productId)), ...(source && { source }) };
}

export function priceCheckout(request: CheckoutRequest, catalogue: (CheckoutProduct & { available: number })[]) {
  const products = new Map(catalogue.map(product => [product.id, product]));
  const items = request.lines.map(line => {
    const product = products.get(line.productId);
    if (!product || product.available < line.quantity) {
      throw new CheckoutError("A requested quantity is unavailable. Reload the catalogue and review your cart.", 409);
    }
    if (product.price !== line.expectedPrice) {
      throw new CheckoutError("A price changed. Reload the catalogue and review your cart.", 409);
    }
    const name = product.variant ? product.name + " · " + product.variant : product.name;
    return { product_id: product.id, name, quantity: line.quantity, line_total: product.price * line.quantity };
  });
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const delivery = DELIVERY_BANDS.find(band => band.name === request.band)!.fee;
  const total = subtotal + delivery;
  if (!Number.isInteger(total) || total < 0 || total > MAX_UGX) {
    throw new CheckoutError("The order total is too large. Reduce the quantities and try again.");
  }
  return { items, subtotal, delivery, total };
}
