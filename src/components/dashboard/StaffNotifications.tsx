"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { ugandaDate } from "../../lib/commerce/batch-ledger";

type Event = { id: string; kind: "login" | "logout"; name: string; created_at: string };

export function StaffNotifications() {
  const [scope, setScope] = useState<{ shopId: string; businessId: string } | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [remote, setRemote] = useState<Event[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(actor => {
      if (!mounted) return;
      setEnabled(localStorage.getItem("kan:staff-alerts:" + actor.shopId) !== "off");
      setScope(actor);
    }).catch(() => { if (mounted) setStatus("failed"); });
    return () => { mounted = false; };
  }, []);

  const local = useLiveQuery(async () => {
    if (!scope || !enabled) return [];
    const { shopId, businessId } = scope;
    const [users, activity] = await Promise.all([
      db.users.where("business_id").equals(businessId).toArray(),
      db.staff_sign_ins.where("[shop_id+created_at]")
        .between([shopId, ""], [shopId, "\uffff"], true, true).reverse().limit(50).toArray(),
    ]);
    const staff = new Map(users.filter(row => row.shop_id === shopId && row.role !== "owner").map(row => [row.id, row.name]));
    return activity.flatMap((row): Event[] => {
      const name = staff.get(row.user_id);
      return name ? [{ id: row.id, kind: row.kind === "logout" ? "logout" : "login", name, created_at: row.created_at }] : [];
    });
  }, [scope, enabled], []);

  useEffect(() => {
    if (!scope || !enabled) return;
    const { shopId } = scope;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch("/api/platform/staff-notifications?shop=" + encodeURIComponent(shopId), {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (!response.ok) throw new Error("Verified activity unavailable");
        const result: { events: Event[] } = await response.json();
        if (!controller.signal.aborted) { setRemote(result.events); setStatus("ready"); }
      } catch {
        if (!controller.signal.aborted) setStatus("failed");
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [scope, enabled, attempt]);

  const verified = new Set(remote.map(row => row.id));
  const events = [...remote, ...local.filter(row => !verified.has(row.id))]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)).slice(0, 25);

  return (
    <section className="card space-y-3" aria-labelledby="staff-alerts-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="staff-alerts-heading" className="font-bold">Staff sign-ins and sign-outs</h2>
        {scope && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const value = event.target.checked;
            localStorage.setItem("kan:staff-alerts:" + scope.shopId, value ? "on" : "off");
            setEnabled(value);
          }} />
          Show staff activity on this device
        </label>}
      </div>
      {enabled && status === "failed" && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">Verified activity unavailable. Connect and sign in as owner to refresh.</p>
        {scope && <button className="btn-secondary min-h-11" onClick={() => setAttempt(value => value + 1)}>Retry</button>}
      </div>}
      {enabled && status === "loading" && <p role="status" className="text-sm">Checking staff activity…</p>}
      {enabled && status === "ready" && events.length === 0 && <p className="text-sm">No recent staff activity for this branch.</p>}
      {enabled && events.length > 0 && <ul className="divide-y divide-navy/10">
        {events.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
          <span>{row.name} {row.kind === "logout" ? "signed out" : "signed in"}</span>
          <span>{ugandaDate(row.created_at)} · {verified.has(row.id) ? "Server verified" : "This till only"}</span>
        </li>)}
      </ul>}
    </section>
  );
}
