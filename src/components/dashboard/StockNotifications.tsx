"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../lib/db";
import { DEFAULT_EXPIRY_ALERT_DAYS, expiryStatus } from "../../lib/commerce/inventory";
import { ugandaDate } from "../../lib/commerce/batch-ledger";
import { ownerContext } from "../../lib/dashboard/access";

type Exhausted = { id: string; name: string; unit: string; after: number; posted: string };

type NearExpiry = { id: string; name: string; unit: string; quantity: number; expiryDate: string; batch: string };

export function StockNotifications({ kind = "exhausted" }: { kind?: "exhausted" | "expiry" }) {
  const expiry = kind === "expiry";
  const key = expiry ? "kan:near-expiry:" : "kan:stock-exhausted:";
  const endpoint = expiry ? "/api/platform/expiry-notifications" : "/api/platform/stock-notifications";
  const heading = kind + "-stock-notification-heading";
  const [shopId, setShopId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [events, setEvents] = useState<(Exhausted | NearExpiry)[]>([]);
  const [retry, setRetry] = useState(0);
  const [businessDay, setBusinessDay] = useState(() => ugandaDate());

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(actor => {
      if (!mounted) return;
      setEnabled(localStorage.getItem(key + actor.shopId) !== "off");
      setShopId(actor.shopId);
    }).catch(() => { if (mounted) setStatus("failed"); });
    return () => { mounted = false; };
  }, [key]);

  useEffect(() => {
    if (!shopId || !enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      if (expiry) setBusinessDay(ugandaDate());
      try {
        const query = new URLSearchParams({ shop: shopId });
        const response = await fetch(endpoint + "?" + query, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]), cache: "no-store",
        });
        if (!response.ok) throw new Error("Stock notifications unavailable");
        const result: { events: (Exhausted | NearExpiry)[] } = await response.json();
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
  }, [enabled, endpoint, expiry, retry, shopId]);

  const local = useLiveQuery(async () => {
    if (!expiry || !enabled || !shopId) return [];
    return db.transaction("r", [db.batches, db.products, db.stock_movements], async () => {
      const batches = await db.batches.where("shop_id").equals(shopId)
        .filter(row => row.ledger_tracked === true && expiryStatus(row.expiry_date, new Date(businessDay + "T12:00:00+03:00")) === "expiring").toArray();
      const productIds = Array.from(new Set(batches.map(row => row.product_id)));
      const [products, stock] = await Promise.all([
        db.products.bulkGet(productIds),
        db.stock_movements.where("shop_id").equals(shopId).toArray(),
      ]);
      const names = new Map(products.flatMap(row => row?.shop_id === shopId ? [[row.id, row] as const] : []));
      const remaining = new Map<string, number>();
      const now = Date.now();
      for (const row of stock) {
        if (row.batch_id && Date.parse(row.created_at) <= now) {
          remaining.set(row.batch_id, (remaining.get(row.batch_id) ?? 0) + row.qty_delta);
        }
      }
      return batches.flatMap((row): NearExpiry[] => {
        const product = names.get(row.product_id);
        const quantity = remaining.get(row.id) ?? 0;
        return product && quantity > 0 && row.expiry_date ? [{
          id: row.id, name: product.name, unit: product.unit, quantity, expiryDate: row.expiry_date, batch: row.batch_code ?? "",
        }] : [];
      });
    });
  }, [businessDay, enabled, expiry, shopId], []);
  const remoteIds = new Set(events.map(row => row.id));
  const entries = expiry
    ? [...events.filter((row): row is NearExpiry => "expiryDate" in row), ...local.filter(row => !remoteIds.has(row.id))]
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, 25)
    : events;

  return (
    <section className="card space-y-3" aria-labelledby={heading}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={heading} className="font-bold">{expiry ? "Near expiry" : "Stock exhaustion"}</h2>
        {shopId && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const active = event.target.checked;
            localStorage.setItem(key + shopId, active ? "on" : "off");
            setEnabled(active);
          }} />
          {expiry ? "Show near-expiry lots on this device" : "Show stock exhaustion on this device"}
        </label>}
      </div>
      {enabled && status === "loading" && <p role="status" className="text-sm">Checking branch stock events…</p>}
      {enabled && status === "failed" && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">Stock events unavailable. Connect and sign in as owner to refresh.</p>
        {shopId && <button type="button" className="btn-secondary min-h-11" onClick={() => setRetry(value => value + 1)}>Retry</button>}
      </div>}
      {enabled && status === "ready" && entries.length === 0 && (
        <p className="text-sm">{expiry ? "No tracked lots within the expiry window." : "No products reached zero or below in the last 14 days."}</p>
      )}
      {enabled && entries.length > 0 && <>
        <p className="text-sm">{expiry ? "Tracked lots expiring within " + DEFAULT_EXPIRY_ALERT_DAYS + " Uganda calendar days" : "Latest stock exhaustion events in the last 14 days"}</p>
        <ul className="divide-y divide-navy/10">
          {entries.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <strong>{row.name}</strong>
            {"expiryDate" in row
              ? <span>{row.batch || "Unlabelled lot"} · {row.expiryDate} · {row.quantity} {row.unit} remaining{remoteIds.has(row.id) ? "" : " · This till"}</span>
              : <span>{ugandaDate(row.posted)} · {row.after} {row.unit} when posted</span>}
          </li>)}
        </ul>
        <Link href={expiry ? "/stock/batches" : "/app/reports"} className="btn-secondary min-h-11">{expiry ? "Open stock batches" : "Open stock reports"}</Link>
      </>}
    </section>
  );
}
