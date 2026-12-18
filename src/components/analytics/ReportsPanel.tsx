"use client";

import { ownerRows, permissionContext } from "../../lib/dashboard/access";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { db, type Batch, type StockMovement, type Customer, type DeniLedger, type ExpenseRecord, type Product, type CashMovement, type User, type Warehouse } from "../../lib/db";
import { ugx } from "../../lib/money";
import {
  averageBasket,
  methodTotals,
  productPerformance,
  profitEstimate,
  type SaleLike,
} from "../../lib/analytics/sales";
import { salesReportDays, salesReportCsv, inSalesPeriod, validSalesPeriod } from "../../lib/analytics/sales-report";
import { transactionRows, transactionCsv } from "../../lib/analytics/transactions-report";
import { customerDeniCsv, customerDeniRows } from "../../lib/analytics/customer-deni-report";
import { inventoryReport, inventoryReportCsv } from "../../lib/analytics/inventory-report";
import { purchaseReportCsv, type PurchaseReportRow } from "../../lib/analytics/purchases-report";
import { warehouseBalances, type LocationBalance } from "../../lib/commerce/warehouses";
import { ugandaDate } from "../../lib/commerce/batch-ledger";
import { transferReportCsv, type TransferReportRow } from "../../lib/analytics/transfers-report";
import { cashStatement, cashStatementCsv } from "../../lib/analytics/cash-statement";
import { returnReport } from "../../lib/analytics/returns";
import {

  expensesByCategory,
  REPORT_KEYS,
  toCsv,
  type ReportKey,
} from "../../lib/analytics/suite";
import { DataTable, StatCard } from "../ui";
import { StatusBadge } from "../site/StatusBadge";

export function ReportsPanel() {
  const [active, setActive] = useState<ReportKey>("sales-report");
  const [returns,setReturns] = useState<ReturnType<typeof returnReport>>([]);
  const [sales, setSales] = useState<(SaleLike & { userId: string })[]>([]);
  const [deniLedger, setDeniLedger] = useState<DeniLedger[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [inventoryLedger, setInventoryLedger] = useState<{shopId: string; batches: Batch[]; movements: StockMovement[]} | null>(null);
  const [inventoryDate, setInventoryDate] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [cashMoves, setCashMoves] = useState<CashMovement[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [branchName, setBranchName] = useState("");
  const [period, setPeriod] = useState({ from: "", to: "" });
  const [transactionPeriod, setTransactionPeriod] = useState({ from: "", to: "" });
  const transactionsActive = active === "transaction-overview";
  const [customerPeriod, setCustomerPeriod] = useState({ from: "", to: "" });
  const customersActive = active === "customer-overview";
  const [expensePeriod, setExpensePeriod] = useState({ from: "", to: "" });
  const expensesActive = active === "expense-overview";
  const inventoryActive = active === "inventory-overview";
  const [purchasePeriod, setPurchasePeriod] = useState({ from: "", to: "" });
  const [purchaseReport, setPurchaseReport] = useState<{ key: string; rows: PurchaseReportRow[]; error: string } | null>(null);
  const purchasesActive = active === "purchase-overview";
  const refundsActive = active === "refund-overview";
  const [refundPeriod, setRefundPeriod] = useState({ from: "", to: "" });
  const [voidDates, setVoidDates] = useState<Record<string, string>>({});
  const staffActive = active === "staff-overview";
  const [staffPeriod, setStaffPeriod] = useState({ from: "", to: "" });
  const warehousesActive = active === "warehouse-overview";
  const [warehouseDate, setWarehouseDate] = useState("");
  const restockActive = active === "warehouse-restock";
  const [restockDate, setRestockDate] = useState("");
  const transfersActive = active === "warehouse-transfers";
  const [transferPeriod, setTransferPeriod] = useState({ from: "", to: "" });
  const [transferReport, setTransferReport] = useState<{ key: string; rows: TransferReportRow[]; error: string } | null>(null);
  const statementActive = active === "view-statement";
  const [statementPeriod, setStatementPeriod] = useState({ from: "", to: "" });
  const datedReport = statementActive || transfersActive || restockActive || warehousesActive || staffActive || refundsActive || purchasesActive || inventoryActive || active === "sales-report" || transactionsActive || customersActive || expensesActive;
  const activePeriod = statementActive ? statementPeriod : transfersActive ? transferPeriod : staffActive ? staffPeriod : refundsActive ? refundPeriod : purchasesActive ? purchasePeriod : expensesActive ? expensePeriod : customersActive ? customerPeriod : transactionsActive ? transactionPeriod : period;
  const setActivePeriod = statementActive ? setStatementPeriod : transfersActive ? setTransferPeriod : staffActive ? setStaffPeriod : refundsActive ? setRefundPeriod : purchasesActive ? setPurchasePeriod : expensesActive ? setExpensePeriod : customersActive ? setCustomerPeriod : transactionsActive ? setTransactionPeriod : setPeriod;
  const validPeriod = validSalesPeriod(inventoryActive || warehousesActive || restockActive
    ? { from: "", to: restockActive ? restockDate : warehousesActive ? warehouseDate : inventoryDate } : activePeriod);

  useEffect(() => {
    async function load() {
      const actor = await permissionContext("view_reports");
      const [{ branch, saleRows, allTenders, allLines, stockMovements, prodRows, batchRows, whRows, cashMoves },
        [custRows, deniRows],
        expRows,
        userRows,
      ] = await Promise.all([
        db.transaction("r", [db.shops, db.sales, db.tenders, db.sale_lines, db.stock_movements, db.products, db.batches, db.warehouses, db.cash_movements], async () => {
          const [branch, saleRows, stockMovements, prodRows, batchRows, whRows, cashMoves] = await Promise.all([
            db.shops.get(actor.shopId),
            db.sales.where("shop_id").equals(actor.shopId).toArray(),
            db.stock_movements.where("shop_id").equals(actor.shopId).toArray(),
            db.products.where("shop_id").equals(actor.shopId).toArray(),
            db.batches.where("shop_id").equals(actor.shopId).toArray(),
            db.warehouses.where("shop_id").equals(actor.shopId).toArray(),
            db.cash_movements.where("shop_id").equals(actor.shopId).toArray(),
          ]);
          const ids = saleRows.map(row => row.id);
          const [allTenders, allLines] = await Promise.all([
            db.tenders.where("sale_id").anyOf(ids).toArray(),
            db.sale_lines.where("sale_id").anyOf(ids).toArray(),
          ]);
          return { branch, saleRows, allTenders, allLines, stockMovements, prodRows, batchRows, whRows, cashMoves };
        }),
        db.transaction("r", [db.customers, db.deni_ledger], () => Promise.all([
          db.customers.where("shop_id").equals(actor.shopId).toArray(),
          db.deni_ledger.where("shop_id").equals(actor.shopId).toArray(),
        ])),
        db.expenses.where("shop_id").equals(actor.shopId).toArray(),
        ownerRows(db.users, false, "view_reports"),
      ]);

      if (!branch) throw new Error("Branch unavailable.");
      setBranchName(branch.name);
      setReturns(returnReport(stockMovements, allLines));
      const postingDates: Record<string, string> = Object.create(null);
      for (const movement of stockMovements) {
        if (movement.type !== "void" || !Number.isFinite(Date.parse(movement.created_at))) continue;
        if (!postingDates[movement.ref_id] || movement.created_at > postingDates[movement.ref_id]) {
          postingDates[movement.ref_id] = movement.created_at;
        }
      }
      setVoidDates(postingDates);
      const prodMap = new Map(prodRows.map((p) => [p.id, p]));
      setSales(
        saleRows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          created_at: row.created_at,
          status: row.status,
          total: row.total,
          tenders: allTenders
            .filter((t) => t.sale_id === row.id)
            .map((t) => ({ method: t.method, amount: t.amount })),
          lines: allLines
            .filter((l) => l.sale_id === row.id)
            .map((l) => ({
              productId: l.product_id,
              name: prodMap.get(l.product_id)?.name ?? l.product_id,
              qty: l.qty,
              unitPrice: l.unit_price,
              buyingPriceSnapshot: l.buying_price_snapshot,
              lineTotal: l.line_total,
            })),
        })),
      );
      const expenseIds = new Set(expRows.map(expense => expense.id));
      const cashExpenses: ExpenseRecord[] = cashMoves
        .filter((m) => m.type === "expense" && !expenseIds.has(m.id))
        .map((m) => ({
          id: m.id,
          shop_id: m.shop_id,
          category: "Cash drawer",
          amount: m.amount,
          description: m.reason,
          user_id: m.user_id,
          incurred_at: m.created_at,
        }));
      setExpenses([...expRows, ...cashExpenses].filter(row => row.shop_id === actor.shopId));
      setCustomers(custRows);
      setDeniLedger(deniRows);
      setProducts(prodRows);
      setInventoryLedger({ shopId: actor.shopId, batches: batchRows, movements: stockMovements });
      setCashMoves(cashMoves);
      setUsers(userRows);
      setWarehouses(whRows);
      setLoading(false);
    }
    void load().catch(() => {
      setError("Unlock an authorized branch till to view its reports.");
      setLoading(false);
    });
  }, []);

  const computed = useMemo(() => {
    const periodSales = sales.filter(row => inSalesPeriod(row.created_at, period));
    const periodReturns = returns.filter(row => inSalesPeriod(row.created_at, period));
    const totalExp = expenses.filter(row => inSalesPeriod(row.incurred_at, period))
      .reduce((sum, row) => sum + row.amount, 0);
    const days = salesReportDays(periodSales, periodReturns);
    const grossSales = days.reduce((sum, row) => sum + row.gross, 0);
    const returnedValue = days.reduce((sum, row) => sum + row.refunds, 0);
    const returnedCost = periodReturns.reduce((sum, row) => sum + row.cost, 0);
    return {
      returnedValue,
      totalSales: grossSales,
      completedCount: days.reduce((sum, row) => sum + row.count, 0),
      basket: averageBasket(periodSales),
      methods: methodTotals(periodSales),
      topProducts: productPerformance(periodSales),
      profit: profitEstimate(periodSales, totalExp) - returnedValue + returnedCost,
      days,
      voided: sales.filter(row => row.status === "voided"),
    };
  }, [sales, expenses, returns, period]);

  const statement = useMemo(() => statementActive ? cashStatement(sales, cashMoves, voidDates, statementPeriod) : null,
    [statementActive, sales, cashMoves, voidDates, statementPeriod]);

  const transactions = useMemo(
    () => transactionRows(sales, returns, transactionPeriod),
    [sales, returns, transactionPeriod],
  );
  const customerRows = useMemo(() => customerDeniRows(customers, deniLedger, customerPeriod), [customers, deniLedger, customerPeriod]);
  const expenseCategories = useMemo(
    () => expensesByCategory(expenses.filter(row => inSalesPeriod(row.incurred_at, expensePeriod))),
    [expenses, expensePeriod],
  );
  const inventory = useMemo(() => {
    if (!inventoryActive || !inventoryLedger || !validPeriod) return { rows: [], error: "" };
    try {
      return { rows: inventoryReport(inventoryLedger.shopId, products, inventoryLedger.batches, warehouses,
        inventoryLedger.movements, inventoryDate), error: "" };
    } catch {
      return { rows: [], error: "Inventory ledger could not be reconciled. Review stock and lot references." };
    }
  }, [inventoryActive, inventoryLedger, products, warehouses, inventoryDate, validPeriod]);
  const purchaseKey = purchasePeriod.from + ":" + purchasePeriod.to;
  const currentPurchases = purchaseReport?.key === purchaseKey ? purchaseReport : null;
  useEffect(() => {
    if (!purchasesActive || !validPeriod) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function loadPurchaseReport() {
      try {
        const actor = await permissionContext("view_reports");
        const query = new URLSearchParams({ shop: actor.shopId, report: "purchases", ...purchasePeriod });
        const response = await fetch("/api/platform/purchases?" + query, { signal, cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(response.status === 422 ? body.error : "Connect and sign in as owner to load posted purchases.");
        if (!signal.aborted) setPurchaseReport({ key: purchaseKey, rows: body.rows, error: "" });
      } catch (error) {
        if (!signal.aborted) setPurchaseReport({ key: purchaseKey, rows: [],
          error: error instanceof Error ? error.message : "Purchases could not be loaded." });
      }
    }
    void loadPurchaseReport();
    return () => controller.abort();
  }, [purchasesActive, validPeriod, purchasePeriod, purchaseKey]);
  const warehouseReport = useMemo(() => {
    if (!warehousesActive || !inventoryLedger || !validPeriod) return { rows: [], totalValue: 0, error: "" };
    try {
      const movements = inventoryLedger.movements.filter(row => inSalesPeriod(row.created_at, { from: "", to: warehouseDate }));
      return { ...warehouseBalances(inventoryLedger.shopId, products, inventoryLedger.batches, warehouses, movements), error: "" };
    } catch {
      return { rows: [], totalValue: 0, error: "Warehouse balances could not be reconciled. Review stock and lot references." };
    }
  }, [warehousesActive, inventoryLedger, products, warehouses, warehouseDate, validPeriod]);
  const warehouseNames = useMemo(() => new Map(warehouses.map(row => [row.id, row.name])), [warehouses]);
  const locationName = (row: LocationBalance) => row.locationId ? warehouseNames.get(row.locationId) ?? "Unknown location" : "Till / unassigned";
  const restock = useMemo(() => {
    if (!restockActive || !validPeriod || !inventoryLedger) return [];
    const quantities = new Map<string, number>();
    for (const movement of inventoryLedger.movements) {
      if (inSalesPeriod(movement.created_at, { from: "", to: restockDate })) {
        quantities.set(movement.product_id, (quantities.get(movement.product_id) ?? 0) + movement.qty_delta);
      }
    }
    return products.filter(product => product.active).map(product => ({
      id: product.id, name: product.name, unit: product.unit, quantity: quantities.get(product.id) ?? 0,
      threshold: product.reorder_level ?? 5,
    })).filter(row => row.quantity <= row.threshold)
      .sort((a, b) => Number(b.quantity <= 0) - Number(a.quantity <= 0) ||
        (b.threshold - b.quantity) - (a.threshold - a.quantity) || a.name.localeCompare(b.name));
  }, [restockActive, validPeriod, inventoryLedger, products, restockDate]);
  const transferKey = transferPeriod.from + ":" + transferPeriod.to;
  const currentTransfers = transferReport?.key === transferKey ? transferReport : null;
  useEffect(() => {
    if (!transfersActive || !validPeriod) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function loadTransfers() {
      try {
        const actor = await permissionContext("view_reports", inventoryLedger?.shopId);
        const query = new URLSearchParams({ shop: actor.shopId, report: "transfers",
          dateFrom: transferPeriod.from, dateTo: transferPeriod.to });
        const response = await fetch("/api/platform/transfers?" + query, { signal, cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(response.status === 422 ? body.error : "Connect and sign in as owner to load transfers.");
        if (!signal.aborted) setTransferReport({ key: transferKey, rows: body.rows, error: "" });
      } catch (error) {
        if (!signal.aborted) setTransferReport({ key: transferKey, rows: [],
          error: error instanceof Error ? error.message : "Transfers could not be loaded." });
      }
    }
    void loadTransfers();
    return () => controller.abort();
  }, [transfersActive, validPeriod, transferPeriod, transferKey, inventoryLedger]);
  const reportUnavailable = transfersActive && (!currentTransfers || Boolean(currentTransfers.error)) || datedReport && !validPeriod || inventoryActive && Boolean(inventory.error) || warehousesActive && Boolean(warehouseReport.error) || purchasesActive && (!currentPurchases || Boolean(currentPurchases.error));
  const refunds = useMemo(() => [
    ...returns.map(row => ({ ...row, kind: "Return", posted: row.created_at })),
    ...computed.voided.map(row => ({ ...row, kind: "Void", posted: voidDates[row.id] ?? "" })),
  ].filter(row => row.posted ? inSalesPeriod(row.posted, refundPeriod) : !refundPeriod.from && !refundPeriod.to)
    .sort((a, b) => b.posted.localeCompare(a.posted) || a.id.localeCompare(b.id)), [returns, computed.voided, voidDates, refundPeriod]);
  const staffRows = useMemo(() => {
    const people = new Map(users.map(user => [user.id, user]));
    const rows = new Map<string, { id: string; name: string; completed: number; voided: number; gross: number }>();
    for (const sale of sales) {
      if (!inSalesPeriod(sale.created_at, staffPeriod)) continue;
      const user = people.get(sale.userId);
      const id = user?.id ?? "";
      const row = rows.get(id) ?? { id, name: user?.name ?? "Unattributed staff", completed: 0, voided: 0, gross: 0 };
      if (sale.status === "completed") {
        row.completed++;
        row.gross += sale.total;
      } else if (sale.status === "voided") row.voided++;
      rows.set(id, row);
    }
    return Array.from(rows.values()).sort((a, b) => b.gross - a.gross || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [sales, staffPeriod, users]);
  const dateControls = (
    <>
      <p className="text-sm">Branch: {branchName} · Uganda dates · {activePeriod.from || "Earliest"} to {activePeriod.to || "Latest"}</p>
      <div className="flex flex-wrap gap-3 print:hidden">
        <label className="text-sm font-bold">From date
          <input className="input mt-1 block min-h-11" type="date" value={activePeriod.from}
            onChange={event => setActivePeriod(old => ({ ...old, from: event.target.value }))} />
        </label>
        <label className="text-sm font-bold">To date
          <input className="input mt-1 block min-h-11" type="date" value={activePeriod.to}
            onChange={event => setActivePeriod(old => ({ ...old, to: event.target.value }))} />
        </label>
      </div>
      {!validPeriod && <p role="alert">Choose a valid date range with the end on or after the start.</p>}
    </>
  );

  function exportActiveCsv() {
    if (reportUnavailable) return;
    let csv = "";
    if (active === "sales-report") {
      csv = salesReportCsv(branchName, period, computed.days);
    } else if (transactionsActive) {
      csv = transactionCsv(branchName, transactionPeriod, transactions);
    } else if (customersActive) {
      csv = customerDeniCsv(branchName, customerPeriod, customerRows);
    } else if (transfersActive && currentTransfers) {
      csv = transferReportCsv(branchName, currentTransfers.rows);
    } else if (restockActive) {
      csv = toCsv(["Product", "Unit", "Quantity", "Reorder level", "Priority", "Branch", "As of Uganda date"],
        restock.map(row => ["Product: " + row.name, row.unit, row.quantity, row.threshold,
          row.quantity <= 0 ? "Out" : "Low", "Branch: " + branchName, restockDate]));
    } else if (warehousesActive) {
      csv = toCsv(["Location", "Product", "Unit", "Quantity", "Cost UGX", "Cost basis", "Branch", "As of Uganda date"],
        warehouseReport.rows.map(row => ["Location: " + locationName(row), "Product: " + row.name,
          row.unit, row.quantity, row.value, row.estimated ? "Estimate" : "Recorded lot",
          "Branch: " + branchName, warehouseDate]));
    } else if (staffActive) {
      csv = toCsv(["Staff", "Completed sales", "Voided sales", "Gross UGX", "Branch", "From Uganda date", "To Uganda date"],
        staffRows.map(row => ["Staff: " + row.name, row.completed, row.voided, row.gross,
          "Branch: " + branchName, staffPeriod.from, staffPeriod.to]));
    } else if (refundsActive) {
      csv = toCsv(["Uganda posting date", "Reference", "Type", "Reversed UGX", "Branch"],
        refunds.map(row => [row.posted ? ugandaDate(row.posted) : "Unknown", "Ref: " + row.id,
          row.kind, row.total, "Branch: " + branchName]));
    } else if (inventoryActive) {
      csv = inventoryReportCsv(branchName, inventoryDate, inventory.rows);
    } else if (purchasesActive && currentPurchases) {
      csv = purchaseReportCsv(branchName, currentPurchases.rows);
    } else if (expensesActive) {
      csv = toCsv(["Category", "Entries", "Total UGX", "Branch", "From Uganda date", "To Uganda date"],
        expenseCategories.map(row => ["Category: " + row.category, row.count, row.total,
          "Branch: " + branchName, expensePeriod.from, expensePeriod.to]));
    } else if (statement) {
      csv = cashStatementCsv(branchName, statementPeriod, statement);
    }

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kan-${active}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (error) return <p role="alert" className="py-8 text-sm">{error}</p>;

  if (loading) {
    return <p className="py-8 text-sm text-navy/60">Loading 12 analytics reports...</p>;
  }

  return (
    <div className="space-y-6" id={datedReport ? "ledger-report-print" : undefined}>
      <header className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-navy">
              Analytics & 12 reports
            </h1>
            <StatusBadge state="now" />
          </div>
          <p className="mt-1 text-sm text-navy/65">
            All 12 operational reports computed in integer UGX from your shop ledger.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/app/reports/scheduled" className="btn-secondary text-xs">Scheduled reports</Link>
          <button type="button" onClick={exportActiveCsv} disabled={reportUnavailable} className="btn-secondary gap-1.5 text-xs">
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={reportUnavailable}
            onClick={() => window.print()}
            className="btn-primary gap-1.5 text-xs"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print
          </button>
        </div>
      </header>

      <div className="flex flex-wrap gap-1.5 print:hidden" role="tablist" aria-label="Analytics reports">
        {REPORT_KEYS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            onClick={() => setActive(tab.id)}
            className={`min-h-10 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              active === tab.id
                ? "bg-navy text-softwhite"
                : "border border-navy/15 bg-white text-navy hover:bg-teal-soft"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {active === "sales-report" ? (
        <section className="space-y-4" aria-labelledby="sales-report-heading">
          <h2 id="sales-report-heading" className="text-xl font-bold">Sales report</h2>
          {dateControls}
          {validPeriod && <>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard label="Gross sales" value={ugx(computed.totalSales)} />
            <StatCard label="Returns" value={ugx(computed.returnedValue)} />
            <StatCard label="Net sales" value={ugx(computed.totalSales - computed.returnedValue)} />
            <StatCard label="Completed sales" value={String(computed.completedCount)} />
            <StatCard label="Average basket" value={ugx(computed.basket)} />
            <StatCard label="Profit estimate" value={ugx(computed.profit)} />
          </div>
          <p className="text-sm">Returns count on the day they were posted. Tender and product totals show completed sales before returns.</p>
          <DataTable
            rows={computed.days}
            rowKey={row => row.day}
            emptyMessage="No sales or returns in this date range."
            columns={[
              { key: "day", header: "Uganda date", render: row => row.day },
              { key: "count", header: "Sales", render: row => String(row.count) },
              { key: "gross", header: "Gross", render: row => ugx(row.gross) },
              { key: "refunds", header: "Returns", render: row => ugx(row.refunds) },
              { key: "net", header: "Net", render: row => ugx(row.net) },
            ]}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <DataTable
              rows={computed.methods}
              rowKey={(m) => m.method}
              emptyMessage="No tender totals recorded yet."
              columns={[
                { key: "method", header: "Payment method", render: (m) => m.method.replace(/_/g, " ") },
                { key: "amount", header: "Total", align: "right", numeric: true, render: (m) => ugx(m.amount) },
              ]}
            />
            <DataTable
              rows={computed.topProducts.slice(0, 8)}
              rowKey={(p) => p.productId}
              emptyMessage="No product sales yet."
              columns={[
                { key: "name", header: "Product", render: (p) => p.name },
                { key: "qty", header: "Qty", align: "right", numeric: true, render: (p) => String(p.qty) },
                { key: "rev", header: "Revenue", align: "right", numeric: true, render: (p) => ugx(p.revenue) },
              ]}
            />
          </div>
          </>}
        </section>
      ) : null}

      {transactionsActive && (
        <section aria-labelledby="transaction-report-heading" className="space-y-4">
          <h2 id="transaction-report-heading" className="text-xl font-bold">Transactions</h2>
          {dateControls}
          {validPeriod && <>
            <p className="text-sm">Voided sales show their original amount and contribute zero to net sales. Returns reduce net sales on their posting date.</p>
            <StatCard label="Net transaction value" value={ugx(transactions.reduce((sum, row) => sum + row.net, 0))} />
            <DataTable
              rows={transactions}
              rowKey={row => row.kind + ":" + row.reference}
              emptyMessage="No transactions in this date range."
              columns={[
                { key: "date", header: "Uganda date and time", render: row => row.when },
                { key: "reference", header: "Reference", render: row => <span className="break-all">{row.reference}</span> },
                { key: "kind", header: "Type", render: row => row.kind },
                { key: "amount", header: "Amount", align: "right", numeric: true, render: row => ugx(row.amount) },
                { key: "net", header: "Net sales", align: "right", numeric: true, render: row => ugx(row.net) },
              ]}
            />
          </>}
        </section>
      )}

      {customersActive && (
        <section className="space-y-4" aria-labelledby="customer-report-heading">
          <h2 id="customer-report-heading" className="text-xl font-bold">Customers &amp; deni</h2>
          {dateControls}
          {validPeriod && <>
            <StatCard label="Closing deni" value={ugx(customerRows.reduce((total, row) => total + row.closing, 0))} />
            <DataTable
              rows={customerRows}
              rowKey={row => row.id}
              emptyMessage="Add a customer at the till to start tracking deni."
              columns={[
                { key: "name", header: "Customer", render: row => row.name },
                { key: "opening", header: "Opening", align: "right", render: row => ugx(row.opening) },
                { key: "credit", header: "Credit sales", align: "right", render: row => ugx(row.credit) },
                { key: "collections", header: "Collections", align: "right", render: row => ugx(row.collections) },
                { key: "reversals", header: "Reversals", align: "right", render: row => ugx(row.reversals) },
                { key: "closing", header: "Closing", align: "right", render: row => ugx(row.closing) },
              ]}
            />
          </>}
        </section>
      )}

      {expensesActive && (
        <section className="space-y-4" aria-labelledby="expense-report-heading">
          <h2 id="expense-report-heading" className="text-xl font-bold">Expenses</h2>
          {dateControls}
          {validPeriod && <>
            <StatCard label="Total expenses" value={ugx(expenseCategories.reduce((sum, row) => sum + row.total, 0))} />
            <DataTable
              rows={expenseCategories}
              rowKey={row => row.category}
              emptyMessage="No expenses in this date range. Change the dates or record an expense at the till."
              columns={[
                { key: "cat", header: "Category", render: row => row.category },
                { key: "count", header: "Entries", align: "right", numeric: true, render: row => String(row.count) },
                { key: "total", header: "Total", align: "right", numeric: true, render: row => ugx(row.total) },
              ]}
            />
          </>}
        </section>
      )}

      {inventoryActive && (
        <section className="space-y-4" aria-labelledby="inventory-report-heading">
          <h2 id="inventory-report-heading" className="text-xl font-bold">Inventory valuation</h2>
          <p className="text-sm">Branch: {branchName} · Uganda date · {inventoryDate || "All recorded movements"}</p>
          <label className="block text-sm font-bold print:hidden">As of date
            <input type="date" className="input mt-1 block min-h-11" value={inventoryDate}
              onChange={event => setInventoryDate(event.target.value)} />
          </label>
          {!validPeriod && <p role="alert">Choose a valid Uganda date.</p>}
          {inventory.error && <p role="alert">{inventory.error}</p>}
          {!reportUnavailable && <>
            <p className="text-sm">Quantities include shortages. Unallocated stock uses estimated cost. Retail value uses current prices.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <StatCard label="Stock value (cost)" value={ugx(inventory.rows.reduce((sum, row) => sum + row.cost, 0))} />
              <StatCard label="Stock value (retail)" value={ugx(inventory.rows.reduce((sum, row) => sum + row.retail, 0))} />
            </div>
            <DataTable
              rows={inventory.rows}
              rowKey={row => row.id}
              emptyMessage="Add products and record stock movements at the till."
              columns={[
                { key: "name", header: "Product", render: row => row.name },
                { key: "qty", header: "Quantity", align: "right", render: row => row.quantity + " " + row.unit },
                { key: "cost", header: "Cost value", align: "right", render: row => ugx(row.cost) },
                { key: "retail", header: "Retail value", align: "right", render: row => ugx(row.retail) },
                { key: "basis", header: "Cost basis", render: row => row.estimated ? "Includes estimates" : "Recorded lots" },
              ]}
            />
          </>}
        </section>
      )}

      {purchasesActive && (
        <section className="space-y-4" aria-labelledby="purchase-report-heading">
          <h2 id="purchase-report-heading" className="text-xl font-bold">Purchases</h2>
          {dateControls}
          <p className="text-sm">Posted goods receipts and supplier returns at recorded costs. Payments are tracked in the supplier ledger.</p>
          {validPeriod && !currentPurchases && <p role="status">Loading posted purchases…</p>}
          {validPeriod && currentPurchases?.error && <p role="alert">{currentPurchases.error}</p>}
          {validPeriod && currentPurchases && !currentPurchases.error && <>
            <StatCard label="Net goods received" value={ugx(currentPurchases.rows.reduce((sum, row) => sum + row.amount, 0))} />
            <DataTable
              rows={currentPurchases.rows}
              rowKey={row => row.id}
              emptyMessage="No posted purchases in this date range. Change the dates or record a goods receipt."
              columns={[
                { key: "date", header: "Uganda date", render: row => row.day },
                { key: "supplier", header: "Supplier", render: row => row.supplier },
                { key: "reference", header: "Reference", render: row => <span className="break-all">{row.reference}</span> },
                { key: "kind", header: "Type", render: row => row.kind },
                { key: "amount", header: "Value", align: "right", render: row => ugx(row.amount) },
              ]}
            />
          </>}
        </section>
      )}

      {refundsActive && (
        <section className="space-y-4" aria-labelledby="refund-report-heading">
          <h2 id="refund-report-heading" className="text-xl font-bold">Refunds &amp; voids</h2>
          {dateControls}
          <p className="text-sm">Uses the reversal posting date. Voids with an unknown posting date appear when both date filters are blank.</p>
          {validPeriod && <>
            <StatCard label="Total reversed" value={ugx(refunds.reduce((sum, row) => sum + row.total, 0))} />
            <DataTable
              rows={refunds}
              rowKey={row => row.kind + ":" + row.id}
              emptyMessage="No returns or voids in this date range. Change the dates to see earlier reversals."
              columns={[
                { key: "date", header: "Uganda posting date", render: row => row.posted ? ugandaDate(row.posted) : "Unknown" },
                { key: "reference", header: "Reference", render: row => <span className="break-all">{row.id}</span> },
                { key: "kind", header: "Type", render: row => row.kind },
                { key: "total", header: "Reversed amount", align: "right", numeric: true, render: row => ugx(row.total) },
              ]}
            />
          </>}
        </section>
      )}

      {staffActive && (
        <section className="space-y-4" aria-labelledby="staff-report-heading">
          <h2 id="staff-report-heading" className="text-xl font-bold">Staff sales</h2>
          {dateControls}
          <p className="text-sm">Sales are attributed to the staff member who recorded them, using the original sale date.</p>
          {validPeriod && <>
            <StatCard label="Gross completed sales" value={ugx(staffRows.reduce((sum, row) => sum + row.gross, 0))} />
            <DataTable
              rows={staffRows}
              rowKey={row => row.id}
              emptyMessage="No staff sales in this date range. Change the dates or record sales at the till."
              columns={[
                { key: "staff", header: "Staff", render: row => row.name },
                { key: "count", header: "Completed sales", align: "right", render: row => row.completed },
                { key: "voided", header: "Voided sales", align: "right", render: row => row.voided },
                { key: "gross", header: "Gross sales", align: "right", numeric: true, render: row => ugx(row.gross) },
              ]}
            />
          </>}
        </section>
      )}

      {warehousesActive && (
        <section className="space-y-4" aria-labelledby="warehouse-report-heading">
          <h2 id="warehouse-report-heading" className="text-xl font-bold">Warehouses</h2>
          <p className="text-sm">Branch: {branchName} · Uganda date · {warehouseDate || "All recorded movements"}</p>
          <label className="block text-sm font-bold print:hidden">As of date
            <input type="date" className="input mt-1 block min-h-11" value={warehouseDate}
              onChange={event => setWarehouseDate(event.target.value)} />
          </label>
          {!validPeriod && <p role="alert">Choose a valid Uganda date.</p>}
          {warehouseReport.error && <p role="alert">{warehouseReport.error}</p>}
          {!reportUnavailable && <>
            <StatCard label="Total location stock value" value={ugx(warehouseReport.totalValue)} />
            <DataTable
              rows={warehouseReport.rows}
              rowKey={row => JSON.stringify([row.productId, row.locationId])}
              emptyMessage="No location balances through this date. Check the date or receive stock at the till."
              columns={[
                { key: "location", header: "Location", render: locationName },
                { key: "product", header: "Product", render: row => row.name },
                { key: "qty", header: "Quantity", align: "right", render: row => row.quantity + " " + row.unit },
                { key: "value", header: "Cost value", align: "right", numeric: true, render: row => ugx(row.value) },
                { key: "basis", header: "Cost basis", render: row => row.estimated ? "Estimate" : "Recorded lot" },
              ]}
            />
          </>}
        </section>
      )}

      {restockActive && (
        <section className="space-y-4" aria-labelledby="restock-report-heading">
          <h2 id="restock-report-heading" className="text-xl font-bold">Restock queue</h2>
          <p className="text-sm">Branch: {branchName} · Uganda date · {restockDate || "All recorded movements"}</p>
          <p className="text-sm">Ledger quantities are compared with current reorder levels for active products.</p>
          <label className="block text-sm font-bold print:hidden">As of date
            <input type="date" className="input mt-1 block min-h-11" value={restockDate}
              onChange={event => setRestockDate(event.target.value)} />
          </label>
          {!validPeriod ? <p role="alert">Choose a valid Uganda date.</p> : <DataTable
            rows={restock}
            rowKey={row => row.id}
            emptyMessage="No active products need restocking for this date. Change the date to review earlier stock."
            columns={[
              { key: "name", header: "Product", render: row => row.name },
              { key: "qty", header: "Remaining", align: "right", render: row => row.quantity + " " + row.unit },
              { key: "threshold", header: "Reorder level", align: "right", render: row => row.threshold },
              { key: "level", header: "Priority", render: row => row.quantity <= 0 ? "Out" : "Low" },
            ]}
          />}
        </section>
      )}

      {transfersActive && (
        <section className="space-y-4" aria-labelledby="transfer-report-heading">
          <h2 id="transfer-report-heading" className="text-xl font-bold">Stock transfers</h2>
          {dateControls}
          <p className="text-sm">Filters use the Uganda date the transfer was created. Status shows its latest recorded state.</p>
          {validPeriod && !currentTransfers && <p role="status">Loading stock transfers…</p>}
          {validPeriod && currentTransfers?.error && <p role="alert">{currentTransfers.error}</p>}
          {validPeriod && currentTransfers && !currentTransfers.error && <DataTable
            rows={currentTransfers.rows}
            rowKey={row => row.id}
            emptyMessage="No transfers for this branch and date range. Change the dates to see earlier transfers."
            columns={[
              { key: "day", header: "Created", render: row => row.day },
              { key: "reference", header: "Reference", render: row => <span className="break-all">{row.id}</span> },
              { key: "from", header: "Source", render: row => row.from },
              { key: "to", header: "Destination", render: row => row.to },
              { key: "state", header: "Status", render: row => row.status },
              { key: "lines", header: "Product lines", align: "right", render: row => row.items },
            ]}
          />}
        </section>
      )}

      {statement && (
        <section className="space-y-4" aria-labelledby="statement-report-heading">
          <h2 id="statement-report-heading" className="text-xl font-bold">Account statement</h2>
          {dateControls}
          <p className="text-sm">Branch till cash movements. Opening floats and cash counted at close are recorded on shifts.</p>
          {validPeriod && <>
            {statement.undatedVoids > 0 && (
              <p role="status" className="text-sm">{statement.undatedVoids} voided cash sales were omitted with their reversals because their posting dates are missing.</p>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="Cash in" value={ugx(statement.cashIn)} />
              <StatCard label="Cash out" value={ugx(statement.cashOut)} />
              <StatCard label="Net cash movement" value={ugx(statement.net)} />
            </div>
            <DataTable rows={statement.rows} rowKey={row => row.id}
              emptyMessage="No till cash movements in this date range. Change the dates to see other entries."
              columns={[
                { key: "day", header: "Uganda date", render: row => row.day },
                { key: "kind", header: "Type", render: row => row.kind },
                { key: "reference", header: "Reference", render: row => <span className="break-all">{row.reference}</span> },
                { key: "amount", header: "Cash movement", align: "right", render: row => ugx(row.amount) },
              ]}
            />
          </>}
        </section>
      )}
    </div>
  );
}
