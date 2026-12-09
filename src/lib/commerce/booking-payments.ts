export function bookingAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}

export function bookingPaid(payments: readonly { amount_ugx: number }[]) {
  return payments.reduce((total, entry) => total + entry.amount_ugx, 0);
}
