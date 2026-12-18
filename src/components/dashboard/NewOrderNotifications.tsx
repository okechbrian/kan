"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ugx } from "../../lib/money";
import { ugandaDate } from "../../lib/commerce/batch-ledger";
import { ownerContext } from "../../lib/dashboard/access";

type OrderEvent = { id: string; created_at: string; total: number };

export function NewOrderNotifications() {
  const [shop, setShop] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [orders, setOrders] = useState<OrderEvent[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(actor => {
      if (!mounted) return;
      setEnabled(localStorage.getItem("kan:new-orders:" + actor.shopId) !== "off");
      setShop(actor.shopId);
    }).catch(() => { if (mounted) setError("Unlock the till with an owner PIN to view new orders."); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!shop || !enabled) return;
    const scope = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch("/api/platform/order-notifications?shop=" + encodeURIComponent(shop), {
          cache: "no-store", signal: AbortSignal.any([scope.signal, AbortSignal.timeout(15_000)]),
        });
        if (!response.ok) {
          throw new Error(response.status === 401 || response.status === 403
            ? "Sign in as owner, then retry."
            : "New orders could not be refreshed. Retry when the connection is available.");
        }
        const result: { orders: OrderEvent[] } = await response.json();
        if (!scope.signal.aborted) {
          setOrders(result.orders);
          setError("");
        }
      } catch (failure) {
        if (!scope.signal.aborted) setError(failure instanceof Error && !(failure instanceof DOMException)
          ? failure.message : "New orders could not be refreshed. Retry when the connection is available.");
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      scope.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [attempt, enabled, shop]);

  return (
    <section className="card space-y-3" aria-labelledby="new-orders-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="new-orders-heading" className="font-bold">New store orders</h2>
        {shop && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const active = event.target.checked;
            localStorage.setItem("kan:new-orders:" + shop, active ? "on" : "off");
            setEnabled(active);
            setError("");
            setOrders(null);
          }} />
          Show on this device
        </label>}
      </div>
      {shop && !enabled && <p className="text-sm">New-order notifications are paused on this device.</p>}
      {enabled && error && <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm" role="status">{error}</p>
        {shop && <button className="btn-secondary min-h-11" onClick={() => setAttempt(value => value + 1)}>Retry</button>}
      </div>}
      {enabled && !error && !orders && <p role="status" className="text-sm">Checking for new orders…</p>}
      {enabled && orders && <>
        {orders.length === 0 && <p className="text-sm">No online orders received for this branch.</p>}
        {orders.length > 0 && <ul className="divide-y divide-navy/10">
          {orders.map(order => <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>Order {order.id.slice(0, 8)} · {ugandaDate(order.created_at)}</span>
            <strong>{ugx(order.total)}</strong>
          </li>)}
        </ul>}
        <Link href="/app/store" className="btn-secondary min-h-11">Open store orders</Link>
      </>}
    </section>
  );
}
