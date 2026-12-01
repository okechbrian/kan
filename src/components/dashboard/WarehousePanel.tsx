"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getCurrentUser } from "../../lib/session";
import { createWarehouse, readWarehouseBalances } from "../../lib/commerce/warehouses";
import { UNASSIGNED_LOCATION } from "../../lib/commerce/warehouse-name";
import { generateId } from "../../lib/uuid";
import { ugx } from "../../lib/money";
import { OnlinePill } from "../OnlinePill";

type Report = Awaited<ReturnType<typeof readWarehouseBalances>>;
export function WarehousePanel() {
  const [report, setReport] = useState<Report | null>(null);
  const [shopId, setShopId] = useState("");
  const [name, setName] = useState("");
  const [selection, setSelection] = useState("all");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const request = useRef(0), busy = useRef(false), draftId = useRef<string | null>(null);
  const load = useCallback(async () => {
    const revision = ++request.current;
    try {
      const actor = await getCurrentUser();
      if (!actor) throw new Error("Unlock this till with an owner or manager PIN");
      const books = await readWarehouseBalances(actor.shopId);
      if (revision !== request.current) return;
      setShopId(actor.shopId); setReport(books);
    } catch (error) {
      if (revision !== request.current) return;
      setReport(null); setFeedback(error instanceof Error ? error.message : "Could not read location books");
    } finally { if (revision === request.current) setLoading(false); }
  }, []);
  const invalidate = useCallback(() => { request.current++; }, []);
  useEffect(() => {
    void load(); const refresh = () => void load();
    window.addEventListener("kan-books", refresh); window.addEventListener("kan-session", refresh); window.addEventListener("focus", refresh);
    return () => { invalidate(); window.removeEventListener("kan-books", refresh); window.removeEventListener("kan-session", refresh); window.removeEventListener("focus", refresh); };
  }, [load, invalidate]);
  async function add(event: FormEvent) {
    event.preventDefault(); if (busy.current) return;
    busy.current = true; setSaving(true); setFeedback("");
    try {
      const actor = await getCurrentUser();
      if (!actor || actor.shopId !== shopId) throw new Error("Unlock this shop first");
      draftId.current ??= generateId();
      await createWarehouse({ shopId, userId: actor.userId, name, id: draftId.current });
      draftId.current = null; setName(""); setFeedback("Location added. Receive goods here to record stock."); await load();
    } catch (error) { setFeedback(error instanceof Error ? error.message : "Could not add location"); }
    finally { busy.current = false; setSaving(false); }
  }
  const label = (id: string | null) => id ? report?.warehouses.find(w => w.id === id)?.name ?? "Unknown location" : UNASSIGNED_LOCATION;
  const rows = report?.rows.filter(row => (selection === "all" || (row.locationId ? `location:${row.locationId}` : "counter") === selection) && row.name.toLowerCase().includes(search.toLowerCase())) ?? [];
  const value = rows.reduce((sum, row) => sum + BigInt(row.value), BigInt(0));
  const valueText = value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER) ? ugx(Number(value)) : "Value outside supported range; review books";
  return <div className="space-y-6 text-navy">
    <header className="space-y-3"><h1 className="text-3xl font-bold">Warehouses</h1><OnlinePill/><p className="max-w-prose text-sm">Stock by storage location in this till’s branch. The till allocates batches across the whole shop by earliest valid expiry.</p></header>
    <div className="flex flex-wrap gap-3"><Link href="/stock/receive" className="btn-primary">Receive goods</Link><Link href="/stock/batches" className="btn-secondary">Batches & expiry</Link></div>
    <p role="status" className="text-sm font-semibold">{feedback}</p>
    {loading ? <p>Reading stock movements…</p> : !report ? <Link href="/pin" className="btn-primary">Unlock till</Link> : <>
      <form onSubmit={add} className="flex flex-wrap items-end gap-3 border-b border-navy/15 pb-6">
        <label className="block w-full max-w-sm text-sm font-bold">Location name<input className="input mt-2 min-h-[44px] w-full" value={name} maxLength={80} required disabled={saving} onChange={event => setName(event.target.value)}/></label>
        <button className="btn-secondary" disabled={saving}>{saving ? "Adding…" : "Add location"}</button>
      </form>
      <section className="space-y-4">
        <h2 className="text-xl font-bold">Location balances</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0"><label htmlFor="warehouse-filter" className="block text-sm font-bold">Storage location</label><select id="warehouse-filter" className="input mt-2 min-h-[44px] w-full min-w-0 max-w-full" value={selection} onChange={event => setSelection(event.target.value)}><option value="all">All locations</option><option value="counter">{UNASSIGNED_LOCATION}</option>{report.warehouses.map(w => <option key={w.id} value={`location:${w.id}`}>{w.name}{w.active ? "" : " (inactive)"}</option>)}</select></div>
          <label className="block text-sm font-bold">Find product<input className="input mt-2 min-h-[44px] w-full" value={search} onChange={event => setSearch(event.target.value)}/></label>
        </div>
        <p className="text-xl font-bold" data-testid="location-value">Stock value: {valueText}</p>
        <p className="max-w-prose text-sm">Lot costs are fixed at receipt. Unassigned movements use the current SKU buying price as an estimate. Expired and negative stock remain included for review. Quantities are shown per SKU and unit.</p>
        {report.legacyBatches ? <p className="text-sm font-semibold text-amber-800">{report.legacyBatches} legacy batches lack receipt links. Their stored quantities are excluded; review the stock ledger.</p> : null}
        {!report.warehouses.length ? <p className="text-sm">Add a back store above, then select it when receiving goods. Existing stock stays in Till / unassigned.</p> : null}
        {!rows.length ? <p className="border-y border-dashed border-navy/20 py-6">No matching stock movements. Receive goods into this location to begin.</p> : null}
        <div className="divide-y divide-navy/15">{rows.map(row => <article key={JSON.stringify([row.productId,row.locationId])} className="space-y-2 py-4" data-testid="location-row">
          <h3 className="break-words font-bold">{row.name}</h3><p className="break-words text-sm">{label(row.locationId)}</p>
          <p className="text-sm">{row.quantity} {row.unit} · {ugx(row.value)}{row.estimated ? " · estimate" : " · batch cost"}</p>
          {row.quantity < 0 ? <p className="text-sm font-bold text-amber-800">Negative balance. Review receipts, sales and physical stock.</p> : null}
        </article>)}</div>
        <p className="text-sm">Changing this filter does not move stock or change the till’s branch. Use the owner transfer tool to dispatch, receive or return goods.</p><Link href="/stock/transfer" className="btn-secondary">Owner stock transfers</Link>
      </section>
    </>}
  </div>;
}
