"use client";

import { useCallback, useEffect, useState } from "react";
import { ugx } from "../../lib/money";

type StoreOrder = {
  id: string;
  created_at: string;
  customer_phone: string;
  delivery_band: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  items: { id: string; name: string; quantity: number; line_total: number }[];
};
type Inbox = { orders: StoreOrder[]; next: string | null };

export function StoreOrderInbox({ shopId }: { shopId: string }) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const load = useCallback(async (cursor?: string, signal?: AbortSignal) => {
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ shop: shopId, ...(cursor ? { cursor } : {}) });
      const response = await fetch("/api/platform/store-orders?" + query, {
        cache: "no-store", signal: signal ?? AbortSignal.timeout(50000),
      });
      if (!response.ok) throw new Error("Order inbox unavailable. Check your connection and owner sign-in.");
      const result: Inbox = await response.json();
      setInbox(previous => cursor && previous
        ? { orders: previous.orders.concat(result.orders.filter(order => !previous.orders.some(old => old.id === order.id))), next: result.next }
        : result);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "Order inbox unavailable.");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [shopId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  return <section className="space-y-3" aria-label="Online order inbox">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold text-navy">Online order inbox</h2>
      <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void load()}>Refresh orders</button>
    </div>
    <p className="text-sm">Check stock, then contact the buyer to arrange delivery and payment.</p>
    {error && <p role="status" className="text-sm">{error}</p>}
    {!inbox && busy && <p className="text-sm">Loading orders…</p>}
    {inbox && !inbox.orders.length && <p className="card p-4 text-sm">Buyer requests for this branch appear here.</p>}
    {inbox?.orders.map(order => <details className="card px-4" key={order.id}>
      <summary className="min-h-[44px] cursor-pointer py-3 font-bold">
        {ugx(order.total)} · {new Date(order.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}
      </summary>
      <div className="space-y-2 pb-4 text-sm">
        <p className="break-all">Reference {order.id}</p>
        <a className="inline-flex min-h-[44px] items-center underline" href={"tel:" + order.customer_phone}>{order.customer_phone}</a>
        <p>{order.delivery_band}</p>
        <ul className="divide-y divide-navy/15">
          {order.items.map(item => <li className="flex flex-wrap justify-between gap-2 py-2" key={item.id}>
            <span className="min-w-0 break-words">{item.quantity} × {item.name}</span><span>{ugx(item.line_total)}</span>
          </li>)}
        </ul>
        <p>Items {ugx(order.subtotal)} · Delivery {ugx(order.delivery_fee)}</p>
        <p className="font-bold">Total {ugx(order.total)}</p>
      </div>
    </details>)}
    {inbox?.next && <button type="button" className="btn-secondary min-h-[44px]" disabled={busy}
      onClick={() => void load(inbox.next!)}>Load older requests</button>}
  </section>;
}
