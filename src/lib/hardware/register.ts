export function registerAmount(value: number, key: string, replace = false): number {
  if (key === "Clear") return 0;
  if (key === "Delete") return Math.trunc(value / 10);
  if (!/^[0-9]$/.test(key)) return value;
  const next = Number((replace ? "" : String(value)) + key);
  return Number.isSafeInteger(next) ? next : value;
}
