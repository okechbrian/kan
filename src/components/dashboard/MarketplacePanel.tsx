"use client";

import { useCallback, useEffect, useState } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";
import { getDeviceToken } from "../../lib/sync";

type View = {
  connected: boolean;
  products: { id: string; name: string }[];
  orders: {
    external_id: string; order_number: string; status: string; total: number; ordered_at: string;
    lines: { name: string; quantity: number }[];
  }[];
  runs: { task: string; status: string; message: string; attempted_at: string }[];
};

async function marketplaceRequest(path: string, options?: RequestInit) {
  const response = await fetch("/api/platform/marketplace" + path, {
    cache: "no-store", signal: AbortSignal.timeout(55000), ...options,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Could not connect to marketplace sync.");
  return body;
}

export function MarketplacePanel({ shopId }: { shopId: string }) {
  const [view, setView] = useState<View | null>(null);
  const [product, setProduct] = useState("");
  const [page, setPage] = useState("1");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const state: View = await marketplaceRequest("?" + new URLSearchParams({ shop: shopId }));
    setView(state);
    setProduct(old => state.products.some(item => item.id === old) ? old : state.products[0]?.id ?? "");
  }, [shopId]);
  useEffect(() => {
    void load().catch(error => setMessage(error.message));
  }, [load]);

  async function sync(action: "product" | "orders") {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this till before syncing WooCommerce.");
      const result = await marketplaceRequest("", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ shopId, action, productId: product, page: Number(page), actor: { id: actor.userId, pin } }),
      });
      setMessage(result.message);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sync failed. Try again.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const canSync = !busy && /^\d{4,6}$/.test(pin);
  const lastProduct = view?.runs.find(run => run.task === "product:" + product);
  const lastOrders = view?.runs.find(run => run.task === "orders");
  return (
    <section className="card space-y-4 p-4" id="marketplace-orders">
      <h2 className="text-xl font-bold">WooCommerce orders</h2>
      {message && <p className="break-words text-sm" role="status">{message}</p>}
      {view?.connected === false && <p className="text-sm">No WooCommerce store is connected to this branch.</p>}
      {view?.connected && <>
        <p className="text-sm">Sync mapped product names and regular prices. Review and fulfil imported orders in WooCommerce.</p>
        <label className="block text-sm font-bold">Owner PIN for marketplace sync
          <input type="password" inputMode="numeric" autoComplete="off" className="input mt-1 block min-h-[44px] w-full max-w-xs"
            value={pin} maxLength={6} disabled={busy} onChange={event => setPin(event.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <label className="block text-sm font-bold">Mapped product
              <select className="input mt-1 block min-h-[44px] w-full" value={product} disabled={busy || !view.products.length}
                onChange={event => setProduct(event.target.value)}>
                {!view.products.length && <option value="">No active products mapped</option>}
                {view.products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={!canSync || !product}
              onClick={() => void sync("product")}>Sync product</button>
            {lastProduct && <p className="text-sm">{lastProduct.message}</p>}
          </div>
          <div className="min-w-0 space-y-2">
            <label className="block text-sm font-bold">Order page
              <input type="number" min={1} max={500} className="input mt-1 block min-h-[44px] w-full"
                value={page} disabled={busy} onChange={event => setPage(event.target.value)} />
            </label>
            <button type="button" className="btn-secondary min-h-[44px]"
              disabled={!canSync || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 500}
              onClick={() => void sync("orders")}>Import orders</button>
            {lastOrders && <p className="text-sm">{lastOrders.message}</p>}
          </div>
        </div>
        {!view.orders.length && <p className="text-sm">Import the first order page to see recent WooCommerce orders.</p>}
        {view.orders.length > 0 && <ul className="space-y-2" aria-label="Imported WooCommerce orders">
          {view.orders.map(order => <li key={order.external_id} className="rounded-lg border p-3 text-sm">
            <p className="break-words font-bold">Order {order.order_number} · {ugx(order.total)} · {order.status}</p>
            <p>{new Date(order.ordered_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</p>
            {order.lines.map((line, index) => <p className="break-words" key={index}>{line.quantity} × {line.name}</p>)}
          </li>)}
        </ul>}
      </>}
    </section>
  );
}
