import { ORDER_STATUSES, type OrderStatus } from "./orders";

export const ORDER_LABELS: Record<OrderStatus, string> = {
  pending: "Request received", confirmed: "Confirmed", preparing: "Preparing",
  in_transit: "Out for delivery", delivered: "Delivered", cancelled: "Cancelled",
};

export const isOrderStatus = (value: unknown): value is OrderStatus =>
  typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);

export function fulfilmentTransition(from: OrderStatus, to: OrderStatus) {
  const next: Partial<Record<OrderStatus, OrderStatus>> = {
    pending: "confirmed", confirmed: "preparing", preparing: "in_transit", in_transit: "delivered",
  };
  return next[from] === to || (to === "cancelled" && from !== "delivered" && from !== "cancelled");
}
