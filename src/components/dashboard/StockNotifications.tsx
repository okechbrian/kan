"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ugandaDate } from "../../lib/commerce/batch-ledger";
import { ownerContext } from "../../lib/dashboard/access";

type Exhausted = { id: string; name: string; unit: string; after: number; posted: string };

export function StockNotifications() {
  const [shopId, setShopId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [events, setEvents] = useState<Exhausted[]>([]);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(actor => {
      if (!mounted) return;
      setEnabled(localStorage.getItem("kan:stock-exhausted:" + actor.shopId) !== "off");
      setShopId(actor.shopId);
    }).catch(() => { if (mounted) setStatus("failed"); });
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
        const query = new URLSearchParams({ shop: shopId });
        const response = await fetch("/api/platform/stock-notifications?" + query, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]), cache: "no-store",
        });
        if (!response.ok) throw new Error("Stock notifications unavailable");
        const result: { events: Exhausted[] } = await response.json();
        if (!controller.signal.aborted) { setEvents(result.events); setStatus("ready"); }
      } catch {
        if (!controller.signal.aborted) setStatus("failed");
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, retry, shopId]);

  return (
    <section className="card space-y-3" aria-labelledby="stock-exhausted-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stock-exhausted-heading" className="font-bold">Stock exhaustion</h2>
        {shopId && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const active = event.target.checked;
            localStorage.setItem("kan:stock-exhausted:" + shopId, active ? "on" : "off");
            setEnabled(active);
          }} />
          Show stock exhaustion on this device
        </label>}
      </div>
      {enabled && status === "loading" && <p role="status" className="text-sm">Checking branch stock events…</p>}
      {enabled && status === "failed" && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">Stock events unavailable. Connect and sign in as owner to refresh.</p>
        {shopId && <button type="button" className="btn-secondary min-h-11" onClick={() => setRetry(value => value + 1)}>Retry</button>}
      </div>}
      {enabled && status === "ready" && events.length === 0 && (
        <p className="text-sm">No products reached zero or below in the last 14 days.</p>
      )}
      {enabled && events.length > 0 && <>
        <p className="text-sm">Latest stock exhaustion events in the last 14 days</p>
        <ul className="divide-y divide-navy/10">
          {events.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <strong>{row.name}</strong><span>{ugandaDate(row.posted)} · {row.after} {row.unit} when posted</span>
          </li>)}
        </ul>
        <Link href="/app/reports" className="btn-secondary min-h-11">Open stock reports</Link>
      </>}
    </section>
  );
}
