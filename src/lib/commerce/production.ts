export type ProductionSlice = {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitCost: number;
  batchId: string | null;
  batchCode: string | null;
  estimated: boolean;
};

export type ProductionManifest = {
  recipeId: string;
  recipeVersion: number;
  actorId: string;
  runs: number;
  wasteQty: number;
  lossUgx: number;
  day: string;
  expiry: string | null;
  warehouseId: string | null;
  inputs: ProductionSlice[];
  outputs: { batchId: string; quantity: number; unitCost: number }[];
};

const maxInt = 2_147_483_647;
export function productionInteger(value: number, field: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maxInt) throw new Error(field + " is outside the supported range.");
  return value;
}

export function splitProductionCost(total: number, usable: number) {
  productionInteger(total, "Ingredient value");
  productionInteger(usable, "Usable output");
  if (!usable) return { lossUgx: total, lots: [] };
  const base = Math.floor(total / usable);
  const remainder = total % usable;
  const lots = [{ quantity: usable - remainder, unitCost: base }];
  if (remainder) lots.push({ quantity: remainder, unitCost: base + 1 });
  return { lossUgx: 0, lots };
}

export function isProductionPosting(table: string, rowId: string, row: { type?: unknown; ref_id?: unknown; receive_id?: unknown }) {
  return (["batches", "stock_movements"].includes(table) && rowId.startsWith("prod:")) ||
    (table === "stock_movements" && (row.type === "production_input" || String(row.ref_id ?? "").startsWith("prod:"))) ||
    (table === "batches" && String(row.receive_id ?? "").startsWith("prod:"));
}
