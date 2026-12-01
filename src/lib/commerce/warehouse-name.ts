export const UNASSIGNED_LOCATION = "Till / unassigned";
export function warehouseName(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 80 || /[\x00-\x1f\x7f]/.test(value) || value.trim().toLowerCase() === UNASSIGNED_LOCATION.toLowerCase()) {
    throw new Error("Enter a location name of 1–80 characters");
  }
  return value.trim();
}
