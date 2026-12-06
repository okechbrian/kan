import { ugandaDate } from "../commerce/batch-ledger";

type Lot = { quantity: number; expiry_date: Date | null; ledger_tracked: boolean };

export function hasPublicStock(total: number, expiryTracked: boolean, lots: Lot[], at = new Date()) {
  const today = ugandaDate(at);
  let expired = 0;
  let datedEligible = 0;
  for (const lot of lots) {
    if (lot.quantity <= 0) continue;
    const expiry = lot.expiry_date?.toISOString().slice(0, 10);
    if (expiry && expiry < today) expired += lot.quantity;
    if (expiry && expiry >= today && lot.ledger_tracked) datedEligible += lot.quantity;
  }
  return total - expired > 0 && (!expiryTracked || datedEligible > 0);
}
