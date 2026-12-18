"use client";

import { useEffect, useState } from "react";
import { ownerContext } from "../../lib/dashboard/access";

type Ranking = { from: string; to: string; products: { id: string; name: string; unit: string; net: number }[] };

export function LeastPurchasedNotification() {
  const [shopId, setShopId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(actor => {
      if (!mounted) return;
      setEnabled(localStorage.getItem("kan:least-purchased:" + actor.shopId) !== "off");
      setShopId(actor.shopId);
    }).catch(() => { if (mounted) setError(true); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!shopId || !enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch("/api/platform/least-purchased?shop=" + encodeURIComponent(shopId), {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (!response.ok) throw new Error("Ranking unavailable");
        const result: Ranking = await response.json();
        if (!controller.signal.aborted) { setRanking(result); setError(false); }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [shopId, enabled, attempt]);

  return (
    <section className="card space-y-3" aria-labelledby="least-purchased-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="least-purchased-heading" className="font-bold">Least purchased</h2>
        {shopId && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const value = event.target.checked;
            localStorage.setItem("kan:least-purchased:" + shopId, value ? "on" : "off");
            setEnabled(value);
          }} />
          Show least purchased on this device
        </label>}
      </div>
      {enabled && !ranking && !error && <p role="status" className="text-sm">Checking product sales…</p>}
      {enabled && error && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">Product ranking unavailable. Connect and sign in as owner to refresh.</p>
        {shopId && <button type="button" className="btn-secondary min-h-11" onClick={() => setAttempt(value => value + 1)}>Retry</button>}
      </div>}
      {enabled && ranking && <>
        <p className="text-sm">Uganda dates {ranking.from} to {ranking.to} · Net units sold for in-stock products</p>
        {ranking.products.length === 0 && <p className="text-sm">No active products with positive branch stock.</p>}
        <ul className="divide-y divide-navy/10">
          {ranking.products.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <strong>{row.name}</strong><span>{row.net} {row.unit}</span>
          </li>)}
        </ul>
      </>}
    </section>
  );
}
