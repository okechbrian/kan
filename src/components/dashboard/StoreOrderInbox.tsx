"use client";

import { useCallback, useEffect, useState } from "react";
import { ugx } from "../../lib/money";
import { db } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken, syncNow } from "../../lib/sync";
import { setSyncProof } from "../../lib/sync-proof";
import { ORDER_LABELS, fulfilmentTransition } from "../../lib/store/fulfilment";
import { nextStatus, type OrderStatus } from "../../lib/store/orders";

type StoreOrder = {
  id: string;
  created_at: string;
  customer_phone: string;
  delivery_band: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  status: OrderStatus;
  revision: number;
  tracking_number: string;
  trackingPath: string;
  checkout_source: string | null;
  sale: { id: string; status: string } | null;
  reservations: { id: string; product_id: string; quantity: number; batchCode: string; expiryDate?: string; location?: string }[];
  items: { id: string; product_id: string; name: string; quantity: number; line_total: number }[];
};
type Inbox = { orders: StoreOrder[]; next: string | null };

const actions: Partial<Record<OrderStatus, string>> = {
  confirmed: "Confirm and reserve stock", preparing: "Mark preparing", in_transit: "Dispatch shipment",
  delivered: "Record delivery and cash", cancelled: "Cancel order",
};

type Command = { shopId: string; orderId: string; key: string; revision: number; to: OrderStatus;
  tracking?: string; reason?: string; returned?: boolean; cash?: number; shiftId?: string; handedOver?: boolean };

function FulfilmentActions({ order, shopId, refresh }: { order: StoreOrder; shopId: string; refresh: () => Promise<void> }) {
  const [pin, setPin] = useState("");
  const [tracking, setTracking] = useState("");
  const [reason, setReason] = useState("");
  const [returned, setReturned] = useState(false);
  const [cash, setCash] = useState("");
  const [handedOver, setHandedOver] = useState(false);
  const [target, setTarget] = useState<OrderStatus | null>(null);
  const [pending, setPending] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const next = nextStatus(order.status);

  async function send(to: OrderStatus) {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch till first.");
      if (!/^\d{4,6}$/.test(pin)) throw new Error("Enter the current owner PIN.");
      let command = pending;
      if (!command) {
        command = { shopId, orderId: order.id, key: crypto.randomUUID(), revision: order.revision, to };
        if (to === "cancelled") Object.assign(command, { reason, returned });
        if (to === "in_transit") command.tracking = tracking;
        if (to === "delivered") {
          if (!/^\d{1,10}$/.test(cash) || Number(cash) !== order.total) throw new Error("Enter exactly the cash received into the till.");
          if (await db.outbox.filter(entry => entry.synced_at === null).count()) throw new Error("Sync pending till work before recording delivery.");
          const shifts = await db.shifts.where("[shop_id+status]").equals([shopId, "open"])
            .filter(shift => shift.user_id === actor.userId).toArray();
          if (shifts.length !== 1) throw new Error("Open and sync your owner till shift first.");
          Object.assign(command, { cash: Number(cash), shiftId: shifts[0].id, handedOver });
        }
        setPending(command);
      }
      const response = await fetch("/api/platform/store-orders", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ ...command, actor: { id: actor.userId, pin } }),
        signal: AbortSignal.timeout(55000), cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status < 500 && response.status !== 429) setPending(null);
        throw new Error(String(result.error ?? "Order update failed."));
      }
      setPending(null);
      setTarget(null);
      setMessage("Order updated.");
      if (command.to === "delivered") {
        setSyncProof({ id: actor.userId, shopId, pin });
        if ((await syncNow()).failed) setMessage("Delivery recorded. Sync the till to download the posted sale.");
      }
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Order update failed.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const stage = pending?.to ?? target;
  return <div className="space-y-3 border-t border-navy/15 pt-3">
    <div className="flex flex-wrap gap-2">
      {next && <button type="button" className="btn-primary min-h-[44px]" disabled={busy || !!pending}
        onClick={() => setTarget(next)}>{actions[next]}</button>}
      {fulfilmentTransition(order.status, "cancelled") && <button type="button" className="btn-secondary min-h-[44px]"
        disabled={busy || !!pending} onClick={() => setTarget("cancelled")}>Cancel order</button>}
    </div>
    {stage && <form className="max-w-md space-y-3" onSubmit={event => { event.preventDefault(); void send(stage); }}>
      {stage === "in_transit" && <label className="block font-bold">Tracking reference
        <input required maxLength={80} className="input mt-1 min-h-[44px] w-full" disabled={busy || !!pending}
          value={tracking} onChange={event => setTracking(event.target.value)} />
      </label>}
      {stage === "cancelled" && <>
        <label className="block font-bold">Cancellation reason
          <input required maxLength={240} className="input mt-1 min-h-[44px] w-full" disabled={busy || !!pending}
            value={reason} onChange={event => setReason(event.target.value)} />
        </label>
        {order.status === "in_transit" && <label className="flex min-h-[44px] items-center gap-2">
          <input type="checkbox" required checked={returned} disabled={busy || !!pending}
            onChange={event => setReturned(event.target.checked)} /> All dispatched goods have returned
        </label>}
      </>}
      {stage === "delivered" && <>
        <label className="flex min-h-[44px] items-center gap-2">
          <input type="checkbox" required checked={handedOver} disabled={busy || !!pending}
            onChange={event => setHandedOver(event.target.checked)} /> All goods handed over to the buyer
        </label>
        <label className="block font-bold">Cash received into the till (UGX)
          <input required inputMode="numeric" maxLength={10} className="input mt-1 min-h-[44px] w-full"
            disabled={busy || !!pending} value={cash} onChange={event => setCash(event.target.value)} />
        </label>
      </>}
      <label className="block font-bold">Fulfilment owner PIN
        <input type="password" required inputMode="numeric" autoComplete="off" maxLength={6}
          className="input mt-1 min-h-[44px] w-full" disabled={busy} value={pin} onChange={event => setPin(event.target.value)} />
      </label>
      <button className="btn-primary min-h-[44px]" disabled={busy}>{pending ? "Retry same update" : "Save " + ORDER_LABELS[stage].toLowerCase()}</button>
      {!pending && <button type="button" className="btn-secondary ml-2 min-h-[44px]" onClick={() => setTarget(null)}>Back</button>}
    </form>}
    {message && <p role="status">{message}</p>}
  </div>;
}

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
    <p className="text-sm">Set confirmed goods aside for delivery. Contact the buyer to arrange handover and cash payment.</p>
    {error && <p role="status" className="text-sm">{error}</p>}
    {!inbox && busy && <p className="text-sm">Loading orders…</p>}
    {inbox && !inbox.orders.length && <p className="card p-4 text-sm">Buyer requests for this branch appear here.</p>}
    {inbox?.orders.map(order => <details className="card px-4" key={order.id}>
      <summary className="min-h-[44px] cursor-pointer py-3 font-bold">
        {ugx(order.total)} · {new Date(order.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })} · {ORDER_LABELS[order.status]}
        {order.checkout_source === "shared_product" && " · Shared product link"}
        {order.checkout_source === "shared_catalogue" && " · Shared catalogue link"}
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
        {order.tracking_number && <p className="break-words">Tracking reference {order.tracking_number}</p>}
        {order.sale && <p className="break-all">Till sale {order.sale.id} · {order.sale.status}</p>}
        {!!order.reservations.length && ["confirmed", "preparing", "in_transit"].includes(order.status) && <ul className="space-y-1">
          {order.reservations.map(row => <li key={row.id} className="break-words">
            {row.quantity} × {order.items.find(item => item.product_id === row.product_id)?.name}
            {row.batchCode && ` · Batch ${row.batchCode} · ${row.location ?? "Unassigned"} · Expiry ${row.expiryDate}`}
          </li>)}
        </ul>}
        <a className="btn-secondary min-h-[44px]" href={order.trackingPath} target="_blank" rel="noreferrer">Open buyer tracking link</a>
        <button type="button" className="btn-secondary min-h-[44px]" onClick={async event => {
          const button = event.currentTarget;
          try {
            await navigator.clipboard.writeText(window.location.origin + order.trackingPath);
            button.textContent = "Tracking link copied";
          } catch { button.textContent = "Open the link to copy its address"; }
        }}>Copy buyer tracking link</button>
        <FulfilmentActions key={order.revision} order={order} shopId={shopId} refresh={() => load()} />
      </div>
    </details>)}
    {inbox?.next && <button type="button" className="btn-secondary min-h-[44px]" disabled={busy}
      onClick={() => void load(inbox.next!)}>Load older requests</button>}
  </section>;
}
