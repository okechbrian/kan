import { expiryAlerts, type BatchLike } from "../analytics/alerts";
import { inSalesPeriod, salesReportDays } from "../analytics/sales-report";
import { ugandaDate } from "../commerce/batch-ledger";

type Sale = { created_at: string; status: string; total: number };
type Refund = { created_at: string; total: number };
type Expense = { id: string; incurred_at: string; amount: number };
type CashExpense = { id: string; created_at: string; amount: number; type: string };

const dayMs = 86_400_000;

export function dashboardDates(now: Date) {
  const at = (days: number) => ugandaDate(new Date(now.getTime() + days * dayMs));
  return { previous: { from: at(-13), to: at(-7) }, current: { from: at(-6), to: at(0) } };
}

export function dashboardMetrics(input: {
  sales: readonly Sale[];
  returns: readonly Refund[];
  expenses: readonly Expense[];
  cashExpenses: readonly CashExpense[];
  deni: number;
  previousDeni: number;
  products: readonly { id: string; name: string; reorder_level?: number | null }[];
  quantities: ReadonlyMap<string, number>;
  batches: BatchLike[];
}, now: Date) {
  const dates = dashboardDates(now);
  const expenseIds = new Set(input.expenses.map(row => row.id));
  const expenses = [...input.expenses, ...input.cashExpenses
    .filter(row => row.type === "expense" && !expenseIds.has(row.id))
    .map(row => ({ ...row, incurred_at: row.created_at }))];
  function totals(period: typeof dates.current) {
    const days = salesReportDays(input.sales.filter(row => inSalesPeriod(row.created_at, period)),
      input.returns.filter(row => inSalesPeriod(row.created_at, period)));
    return {
      days,
      net: days.reduce((sum, row) => sum + row.net, 0),
      count: days.reduce((sum, row) => sum + row.count, 0),
      expenses: expenses.filter(row => inSalesPeriod(row.incurred_at, period)).reduce((sum, row) => sum + row.amount, 0),
    };
  }
  const current = totals(dates.current);
  const previous = totals(dates.previous);
  const days = new Map(current.days.map(row => [row.day, row]));
  const daily = Array.from({ length: 7 }, (_, index) => {
    const day = ugandaDate(new Date(now.getTime() + (index - 6) * dayMs));
    return days.get(day) ?? { day, gross: 0, refunds: 0, net: 0, count: 0 };
  });
  const lowStock = input.products.map(product => ({
    id: product.id, name: product.name, quantity: input.quantities.get(product.id) ?? 0, threshold: product.reorder_level ?? 5,
  })).filter(row => row.quantity <= row.threshold)
    .sort((a, b) => Number(b.quantity <= 0) - Number(a.quantity <= 0) ||
      (b.threshold - b.quantity) - (a.threshold - a.quantity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return {
    dates, daily,
    net: current.net, count: current.count, expenses: current.expenses, deni: input.deni,
    delta: { net: current.net - previous.net, count: current.count - previous.count,
      expenses: current.expenses - previous.expenses, deni: input.deni - input.previousDeni },
    alerts: { lowStock: lowStock.slice(0, 5), lowCount: lowStock.length, expiryCount: expiryAlerts(input.batches, now).length },
  };
}

export type DashboardMetrics = ReturnType<typeof dashboardMetrics>;
export type DashboardBranch = { id: string; name: string };
export type CloudDashboard = {
  branches: DashboardBranch[];
  branch: DashboardBranch;
  metrics: DashboardMetrics;
  channels: { storefront: boolean; directory: boolean; woo: string };
  updatedAt: string;
};
