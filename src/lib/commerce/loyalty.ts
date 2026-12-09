export const LOYALTY_EARN_UGX = 1000;
export const LOYALTY_POINT_UGX = 10;

export function loyaltyEarned(total: number, delivery: number, refunded: number, completed: boolean) {
  return completed ? Math.floor(Math.max(0, total - delivery - refunded) / LOYALTY_EARN_UGX) : 0;
}

export function loyaltyDiscount(points: number, quantity: number, unitPrice: number, total: number) {
  const amount = points * LOYALTY_POINT_UGX;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount % quantity ||
      amount > quantity * unitPrice || amount >= total) return null;
  return amount / quantity;
}
