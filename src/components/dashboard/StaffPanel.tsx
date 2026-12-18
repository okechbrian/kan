"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { db } from "../../lib/db";
import { ownerContext, ownerRows } from "../../lib/dashboard/access";
import { staffMonth } from "../../lib/commerce/staff-activity";
import { getDeviceToken } from "../../lib/sync";
import { ugx } from "../../lib/money";

type Activity = { id: string; userId: string | null; date: string; label: string; reference?: string; href?: string };
type StaffData = { users: { id: string; name: string; role: string; active: boolean }[];
  sales: { user_id: string; total: number }[]; events: Activity[]; shopId: string };
type CloudData = { targets: { userId: string; amount: number }[];
  production?: { id: string; userId: string; date: string; code: string; name: string }[];
  bookings?: { id: string; userId: string | null; date: string; bookingId: string; action: string }[];
  orders: { id: string; userId: string | null; date: string; orderId: string; action: string }[] };

async function staffRequest(query: string, options?: RequestInit): Promise<CloudData> {
  const response = await fetch("/api/platform/staff-activity" + query, {
    cache: "no-store", signal: AbortSignal.timeout(45000), ...options,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(String(body.error ?? "Staff activity is unavailable.").replaceAll("_", " "));
  return body;
}

export function StaffPanel() {
  const [month, setMonth] = useState(staffMonth());
  const [data, setData] = useState<StaffData | null>(null);
  const [cloud, setCloud] = useState<CloudData | null>(null);
  const [selection, setSelection] = useState("");
  const [amount, setAmount] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const [cloudError, setCloudError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setData(null);
      setCloud(null);
      setCloudError("");
      try {
        const actor = await ownerContext();
        const [users, allSales, shifts, signIns, bookings, runs] = await Promise.all([
          ownerRows(db.users), ownerRows(db.sales), ownerRows(db.shifts),
          ownerRows(db.staff_sign_ins), ownerRows(db.bookings), ownerRows(db.production_runs),
        ]);
        if (cancelled) return;
        const sales = allSales.filter(sale => sale.status === "completed" && staffMonth(sale.created_at) === month);
        const events: Activity[] = [
          ...signIns.map(row => ({ id: row.id, userId: row.user_id, date: row.created_at, label: row.kind === "logout" ? "Till sign-out" : "Till PIN sign-in" })),
          ...shifts.map(row => ({ id: row.id, userId: row.user_id, date: row.opened_at, label: "Opened shift", reference: row.id })),
          ...sales.map(row => ({ id: row.id, userId: row.user_id, date: row.created_at,
            label: "Completed sale · " + ugx(row.total), reference: row.id, href: "/more/sales" })),
          ...bookings.map(row => ({ id: row.id, userId: row.user_id ?? null, date: row.created_at,
            label: "Booked service · " + row.service_name, reference: row.id, href: "/app/bookings" })),
          ...bookings.flatMap(row => row.status_at && row.status_user_id ? [{ id: row.id + ":status",
            userId: row.status_user_id, date: row.status_at, label: "Booking " + row.status,
            reference: row.id, href: "/app/bookings" }] : []),
          ...runs.map(row => ({ id: row.id, userId: row.user_id ?? null, date: row.created_at,
            label: "Logged production · " + row.product_name, reference: row.batch_code, href: "/app/production" })),
        ];
        setData({ users, sales, events: events.filter(event => staffMonth(event.date) === month), shopId: actor.shopId });
        try {
          const remote = await staffRequest("?" + new URLSearchParams({ shop: actor.shopId, month }));
          if (!cancelled) setCloud(remote);
        } catch (error) {
          if (!cancelled) setCloudError(error instanceof Error ? error.message : "Cloud activity is unavailable.");
        }
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Staff activity is unavailable.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    const clear = () => {
      setData(null);
      setCloud(null);
      setPin("");
      setRevision(value => value + 1);
    };
    window.addEventListener("kan-session", clear);
    void load();
    return () => {
      cancelled = true;
      window.removeEventListener("kan-session", clear);
    };
  }, [month, revision]);

  async function saveTarget() {
    if (!data || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const actor = await ownerContext(data.shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch before setting sales targets.");
      await staffRequest("", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ shopId: data.shopId, month, userId: selection, amount: Number(amount),
          actor: { id: actor.userId, pin } }),
      });
      setMessage("Monthly sales target saved.");
      setRevision(value => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the sales target.");
    } finally {
      setPin("");
      setSaving(false);
    }
  }

  const orders: Activity[] = (cloud?.orders ?? []).map(row => ({
    id: row.id, userId: row.userId, date: row.date, label: "Storefront order · " + row.action.replaceAll("_", " "),
    reference: row.orderId, href: "/app/store",
  }));
  const appointments: Activity[] = (cloud?.bookings ?? []).map(row => ({
    id: row.id, userId: row.userId, date: row.date, label: "Shared appointment · " + row.action,
    reference: row.bookingId, href: "/app/bookings",
  }));
  const production: Activity[] = (cloud?.production ?? []).map(row => ({
    id: row.id, userId: row.userId, date: row.date, label: "Posted production · " + row.name,
    reference: row.code, href: "/app/production",
  }));
  const events = [...(data?.events ?? []), ...orders, ...appointments, ...production].sort((a, b) => b.date.localeCompare(a.date));
  const targetReady = !loading && !saving && !!cloud && !!selection && /^\d+$/.test(amount) && /^\d{4,6}$/.test(pin);

  return <div className="space-y-6">
    <header className="space-y-3">
      <h1 className="text-3xl font-bold text-navy">Staff & activity</h1>
      <Link href="/settings/users" className="btn-secondary min-h-11">Manage till PIN users</Link>
    </header>
    <label className="block text-sm font-bold">Reporting month
      <input type="month" className="input mt-1 block min-h-11" value={month} onChange={event => {
        if (event.target.value) { setMonth(event.target.value); setSelection(""); setAmount(""); setPin(""); setMessage(""); }
      }} />
    </label>
    {message && <p role="status" className="text-sm">{message}</p>}
    {cloudError && <p role="status" className="text-sm">Cloud activity and targets unavailable. {cloudError}</p>}
    {loading && <p role="status" className="text-sm">Loading staff activity…</p>}
    {data && <>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">Monthly sales targets</h2>
        <p className="text-sm">Progress is gross completed sales recorded on this till, including synced sales and excluding voids.</p>
        <ul className="space-y-2">{data.users.map(user => {
          const sales = data.sales.filter(sale => sale.user_id === user.id);
          const target = cloud?.targets.find(row => row.userId === user.id)?.amount ?? 0;
          return <li key={user.id} className="rounded-lg border p-3">
            <p className="break-words font-bold">{user.name} · {user.role}</p>
            <p className="text-sm">{sales.length} sales · {ugx(sales.reduce((sum, sale) => sum + sale.total, 0))}
              {target > 0 && " of " + ugx(target)}</p>
          </li>;
        })}</ul>
        {cloud && <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-bold">Staff member
            <select className="input mt-1 block min-h-11 w-full" value={selection} onChange={event => {
              const userId = event.target.value;
              setSelection(userId);
              const current = cloud.targets.find(row => row.userId === userId);
              setAmount(current ? String(current.amount) : "");
            }}>
              <option value="">Choose staff</option>
              {data.users.filter(user => user.active).map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Monthly target (UGX)
            <input className="input mt-1 block min-h-11 w-full" inputMode="numeric" value={amount}
              onChange={event => setAmount(event.target.value)} />
          </label>
          <label className="block text-sm font-bold">Owner PIN for target
            <input className="input mt-1 block min-h-11 w-full" type="password" inputMode="numeric" autoComplete="off"
              value={pin} maxLength={6} onChange={event => setPin(event.target.value)} />
          </label>
          <button type="button" className="btn-primary min-h-11 self-end" disabled={!targetReady}
            onClick={() => void saveTarget()}>Save sales target</button>
        </div>}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">Activity this month</h2>
        <p className="text-sm">PIN sign-ins, earlier till bookings and production are recorded on this till.</p>
        {!events.length && <p className="text-sm">No staff activity recorded for this month.</p>}
        <ul className="space-y-3">{events.slice(0, 100).map(event => <li key={event.id} className="border-b pb-2 text-sm">
          <p className="break-words font-bold">{event.label}</p>
          <p>{data.users.find(user => user.id === event.userId)?.name ?? "Staff member unrecorded"} · {
            new Date(event.date).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</p>
          {event.reference && <p className="break-all">{event.href
            ? <Link className="inline-flex min-h-11 items-center underline" href={event.href}>{event.reference}</Link>
            : event.reference}</p>}
        </li>)}</ul>
        {events.length > 100 && <p className="text-sm">Showing the latest 100 events.</p>}
      </section>
    </>}
  </div>;
}
