"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";

type ShiftReport = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_float: number;
  expected_cash: number | null;
  counted_cash: number | null;
  variance: number | null;
};

const dateTime = new Intl.DateTimeFormat("en-UG", {
  timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) : "Unavailable";
const money = (value: number | null) => value === null ? "Unavailable" : ugx(value);

export function ShiftReportNotifications({ shiftId }: { shiftId?: string }) {
  const [branch, setBranch] = useState<{ id: string; name: string } | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [remote, setRemote] = useState<ShiftReport[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "missing">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(async actor => {
      const shop = await db.shops.get(actor.shopId);
      if (!mounted || !shop) return;
      setEnabled(!!shiftId || localStorage.getItem("kan:shift-reports:" + shop.id) !== "off");
      setBranch({ id: shop.id, name: shop.name });
    }).catch(() => { if (mounted) setStatus("failed"); });
    return () => { mounted = false; };
  }, [shiftId]);

  const local = useLiveQuery(async () => {
    if (!branch || !enabled) return [];
    const shifts = shiftId ? [await db.shifts.get(shiftId)] :
      await db.shifts.where("[shop_id+status]").equals([branch.id, "closed"]).toArray();
    return shifts.filter((row): row is NonNullable<typeof row> =>
      !!row && row.shop_id === branch.id && row.status === "closed" && !!row.closed_at);
  }, [branch, enabled, shiftId], []);

  useEffect(() => {
    if (!branch || !enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (!branch || pending) return;
      pending = true;
      try {
        const query = new URLSearchParams({ shop: branch.id });
        if (shiftId) query.set("shift", shiftId);
        const response = await fetch("/api/platform/shift-reports?" + query, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (response.status === 404) {
          if (!controller.signal.aborted) { setRemote([]); setStatus("missing"); }
          return;
        }
        if (!response.ok) throw new Error("Shift reports unavailable");
        const result: { reports: ShiftReport[] } = await response.json();
        if (!controller.signal.aborted) { setRemote(result.reports); setStatus("ready"); }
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
  }, [attempt, enabled, branch, shiftId]);

  const synced = new Set(remote.map(row => row.id));
  const reports = [...remote, ...local.filter(row => !synced.has(row.id))]
    .sort((a, b) => Date.parse(b.closed_at ?? "") - Date.parse(a.closed_at ?? "") || a.id.localeCompare(b.id)).slice(0, 25);
  const report = shiftId ? reports.find(row => row.id === shiftId) : undefined;
  const unavailable = status === "failed" || status === "missing";

  return (
    <section className="card space-y-3" aria-labelledby="shift-report-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {shiftId ? <h1 id="shift-report-heading" className="text-xl font-bold">Till close report</h1>
          : <h2 id="shift-report-heading" className="font-bold">Till close reports</h2>}
        {!shiftId && branch && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => {
            const value = event.target.checked;
            localStorage.setItem("kan:shift-reports:" + branch.id, value ? "on" : "off");
            setEnabled(value);
          }} />
          Show till close reports on this device
        </label>}
      </div>
      {enabled && status === "loading" && !reports.length && <p role="status" className="text-sm">Checking closed shifts…</p>}
      {enabled && unavailable && !report && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">{status === "missing" ? "Closed shift unavailable for this branch."
          : "Synced close reports unavailable. Connect and sign in as owner to refresh."}</p>
        {status === "failed" && branch && <button type="button" onClick={() => setAttempt(value => value + 1)}
          className="btn-secondary min-h-11">Retry</button>}
      </div>}
      {!shiftId && enabled && status === "ready" && !reports.length && <p className="text-sm">No shifts have closed for this branch.</p>}
      {!shiftId && enabled && reports.length > 0 && <ul className="divide-y divide-navy/10">
        {reports.map(row => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={row.id}>
          <span>{when(row.closed_at ?? "")} · {synced.has(row.id) ? "Synced" : "This till"}</span>
          <Link className="btn-secondary min-h-11" href={"/app/shift-reports/" + encodeURIComponent(row.id)}>View close report</Link>
        </li>)}
      </ul>}
      {report && <>
        <p className="text-sm">{branch?.name} · {synced.has(report.id) ? "Synced till close" : "Close recorded on this till"}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          {[
            ["Opened", when(report.opened_at)], ["Closed", when(report.closed_at ?? "")],
            ["Opening float", money(report.opening_float)], ["Expected cash", money(report.expected_cash)],
            ["Counted cash", money(report.counted_cash)], ["Variance", money(report.variance)],
          ].map(([label, value]) => <div key={label} className="rounded-lg bg-navy/5 px-3 py-2">
            <dt className="text-sm">{label}</dt><dd className="font-bold">{value}</dd>
          </div>)}
        </dl>
      </>}
      {shiftId && <Link href="/app/notifications" className="btn-secondary min-h-11">Back to notifications</Link>}
    </section>
  );
}
