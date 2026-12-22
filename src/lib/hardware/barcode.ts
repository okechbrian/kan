export function normaliseScan(raw: string) {
  return raw.replace(/[\s-]/g, "").trim();
}

export function isLikelyBarcode(raw: string) {
  const value = normaliseScan(raw);
  return /^\d{8,14}$/.test(value);
}

export type ScanKind = "barcode" | "qr" | "unknown";

export function classifyScan(raw: string): ScanKind {
  const value = normaliseScan(raw);
  if (!value) return "unknown";
  if (isLikelyBarcode(value)) return "barcode";
  if (value.length >= 8) return "qr";
  return "unknown";
}

type CodedProduct = { sku_code?: string; barcode?: string };

export function resolveScan<T extends CodedProduct>(
  products: T[], scan: string
): { kind: "missing" } | { kind: "ambiguous" } | { kind: "match"; product: T } {
  const value = normaliseScan(scan).toUpperCase();
  if (!value) return { kind: "missing" };
  let match: T | undefined;
  for (const product of products) {
    if (normaliseScan(product.barcode ?? "").toUpperCase() !== value &&
        normaliseScan(product.sku_code ?? "").toUpperCase() !== value) continue;
    // A SKU can collide with another product's barcode after normalization.
    if (match) return { kind: "ambiguous" };
    match = product;
  }
  return match ? { kind: "match", product: match } : { kind: "missing" };
}

export function findByCode<T extends CodedProduct>(products: T[], scan: string) {
  const result = resolveScan(products, scan);
  return result.kind === "match" ? result.product : undefined;
}
