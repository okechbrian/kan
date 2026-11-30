export type BranchTotals = {
  sales_total: number; sale_count: number; cash: number;
  mtn_momo: number; airtel_money: number; credit: number; open_shifts: number;
};
export type BranchSummary = BranchTotals & { id: string; name: string };
export type BranchOverview = {
  business: { id: string; name: string }; business_day: string;
  as_of: string; selected_shop_id: string | null;
  shops: { id: string; name: string }[]; branches: BranchSummary[]; totals: BranchTotals;
};
export function ugandaBusinessDay(now = new Date()) {
  const day = new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const start = new Date(`${day}T00:00:00+03:00`);
  return { day, start, end: new Date(start.getTime() + 86400000) };
}
export function emptyBranchTotals(): BranchTotals {
  return { sales_total: 0, sale_count: 0, cash: 0, mtn_momo: 0, airtel_money: 0, credit: 0, open_shifts: 0 };
}
export function checkedInteger(value: number | bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("Invalid branch aggregate");
  return result;
}
export function totalBranches(branches: BranchSummary[]): BranchTotals {
  const totals = emptyBranchTotals();
  for (const branch of branches) {
    if (branch.sales_total !== checkedInteger(branch.cash + branch.mtn_momo + branch.airtel_money + branch.credit)) throw new Error("Branch tenders do not balance");
    for (const key of Object.keys(totals) as (keyof BranchTotals)[]) totals[key] = checkedInteger(totals[key] + checkedInteger(branch[key]));
  }
  return totals;
}
