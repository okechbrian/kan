"use client";

import { useState } from "react";
import { db } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";
import { getDeviceToken, syncNow } from "../../lib/sync";
import { bookingPaid } from "../../lib/commerce/booking-payments";
import type { customerHistory } from "../../lib/platform/customer-history";

const dateLabel = (value: Date | string) => new Date(String(value)).toLocaleDateString("en-UG", { timeZone: "Africa/Kampala" });

type History = Awaited<ReturnType<typeof customerHistory>>;
type Action = "view" | "export" | "store" | "booking" | "request_deletion" | "retain" | "review" | "consent" | "local_booking";

export function CustomerHistoryPanel({ shopId, customerId }: { shopId: string; customerId: string }) {
  const [pin, setPin] = useState("");
  const [recordId, setRecordId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const [localBookings, setLocalBookings] = useState<{ id: string; service_name: string; scheduled_at: string; status: string; deposit_ugx: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function submit(action: Action, consent = confirmed) {
    setBusy(true);
    setFeedback("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch before opening private customer history.");
      await syncNow();
      const response = await fetch("/api/platform/customer-history", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ shopId, customerId, action: action === "local_booking" ? "view" : action,
          recordId: recordId.trim(), consent, actor: { id: actor.userId, pin } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(String(result.error ?? "Customer history could not be loaded.").replaceAll("_", " "));
      const next: History = result.history;
      if (action === "local_booking") {
        if (!consent) throw new Error("Confirm the customer agreed to link this booking.");
        await db.transaction("rw", db.bookings, async () => {
          const booking = await db.bookings.get(recordId.trim());
          if (!booking || booking.shop_id !== shopId) throw new Error("Booking was not found on this till.");
          if (booking.customer_id && booking.customer_id !== customerId) throw new Error("This booking already belongs to another customer.");
          await db.bookings.update(booking.id, { customer_id: customerId });
        });
      }
      const branchBookings = await db.bookings.where("shop_id").equals(shopId)
        .filter(booking => booking.customer_id === customerId).toArray();
      const local = branchBookings.map(({ id, service_name, scheduled_at, status, deposit_ugx }) => ({
        id, service_name, scheduled_at, status, deposit_ugx,
      }));
      setHistory(next);
      setLocalBookings(local);
      if (action === "export") {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...next, localBookings: local }, null, 2)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "kan-customer-history.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setFeedback("Customer history exported.");
      } else if (action !== "view") {
        setFeedback("Customer history updated.");
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Customer history could not be loaded.");
    } finally {
      setBusy(false);
      setPin("");
      setConfirmed(false);
    }
  }

  const ready = !busy && /^\d{4,6}$/.test(pin);
  const canLink = ready && confirmed && !!recordId.trim();
  const actions: { label: string; value: Action }[] = [
    { label: "Load history", value: "view" }, { label: "Export customer history", value: "export" },
    { label: "Record deletion request", value: "request_deletion" }, { label: "Record deni retention decision", value: "retain" },
    { label: "Clear for privacy review", value: "review" },
  ];
  return (
    <section className="card space-y-4 p-4" aria-label="Private customer profile">
      <h2 className="text-lg font-bold">Customer profile and history</h2>
      <label className="block text-sm font-bold">Owner PIN for customer history
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={6}
          className="input mt-1 block min-h-11 w-full max-w-xs" value={pin} onChange={event => setPin(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ label, value }) => <button key={value} type="button" disabled={!ready}
          className="btn-secondary min-h-11" onClick={() => void submit(value)}>{label}</button>)}
      </div>
      <label className="block text-sm font-bold">Storefront order or booking reference
        <input className="input mt-1 block min-h-11 w-full" maxLength={128} value={recordId}
          onChange={event => setRecordId(event.target.value)} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        Customer agreed to link this record
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary min-h-11" disabled={!canLink} onClick={() => void submit("store")}>Link storefront order</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!canLink} onClick={() => void submit("local_booking")}>Link booking on this till</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!canLink} onClick={() => void submit("booking")}>Link cloud booking</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary min-h-11" disabled={!ready} onClick={() => void submit("consent", true)}>Record marketing consent</button>
        <button type="button" className="btn-secondary min-h-11" disabled={!ready} onClick={() => void submit("consent", false)}>Withdraw marketing consent</button>
      </div>
      {feedback && <p role="status" className="break-words text-sm">{feedback}</p>}
      {history && <div className="space-y-3">
        <h3 className="break-words font-bold">{history.customer.name}</h3>
        <p className="font-bold">Loyalty balance {history.loyaltyPoints} points</p>
        <p className="font-bold">Deni owed {ugx(history.balance)}</p>
        {history.ledger.length > 0 && <details>
          <summary className="min-h-11 cursor-pointer font-bold">Deni activity</summary>
          {history.ledger.map(entry => <p key={entry.id} className="text-sm">
            {dateLabel(entry.created_at)} · {entry.type.replaceAll("_", " ")} · {ugx(entry.amount)}
          </p>)}
        </details>}
        <p className="text-sm">Marketing consent {history.marketingConsent?.metadata === "granted" ? "recorded" : "off"}</p>
        {history.deletionReview && <p className="text-sm">{history.deletionReview.action.endsWith(".retained")
          ? "Deletion review recorded. Outstanding deni requires retention."
          : history.deletionReview.action.endsWith(".reviewed")
            ? "Owner reviewed the request. Personal data removal is pending."
            : "Deletion request awaiting owner review."}</p>}
        <h3 className="font-bold">Counter sales</h3>
        {history.sales.length ? history.sales.map(sale => <p key={sale.id} className="text-sm">{dateLabel(sale.created_at)} · {ugx(sale.total)} · {sale.status}</p>)
          : <p className="text-sm">No counter sales linked.</p>}
        <h3 className="font-bold">Storefront orders</h3>
        {history.orders.length ? history.orders.map(order => <p key={order.id} className="break-words text-sm">{dateLabel(order.created_at)} · {ugx(order.total)} · {order.status} · {order.id}</p>)
          : <p className="text-sm">No storefront orders linked.</p>}
        <h3 className="font-bold">Service appointments</h3>
        {history.bookings.map(booking => <div key={booking.id} className="space-y-1 text-sm">
          <p>{booking.service_name} · {dateLabel(booking.scheduled_at)} · {booking.status}
            {booking.completed_at && <> · Completed {dateLabel(booking.completed_at)}</>}
            {booking.price_ugx !== null && <> · Price {ugx(booking.price_ugx)} · Net paid {ugx(bookingPaid(booking.payments))}</>}
          </p>
          {booking.payments.map(entry => <p className="break-words" key={entry.id}>
            {entry.amount_ugx < 0 ? "Refund" : "Payment"} {ugx(Math.abs(entry.amount_ugx))} · {entry.reference}
          </p>)}
        </div>)}
        {localBookings.map(booking => <p key={booking.id} className="text-sm">
          {booking.service_name} · {String(booking.scheduled_at).slice(0, 16).replace("T", " ")} · {booking.status}
        </p>)}
        {!history.bookings.length && !localBookings.length && <p className="text-sm">No appointments linked.</p>}
      </div>}
    </section>
  );
}
