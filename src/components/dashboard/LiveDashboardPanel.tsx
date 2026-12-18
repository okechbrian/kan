"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ownerContext } from "../../lib/dashboard/access";
import type { CloudDashboard, DashboardBranch } from "../../lib/dashboard/live-metrics";
import { readLocalDashboard } from "../../lib/dashboard/local-dashboard";
import { ugx } from "../../lib/money";
import { OnlinePill } from "../OnlinePill";
import { StatCard } from "../ui";

export function LiveDashboardPanel() {
  const [actor, setActor] = useState<Awaited<ReturnType<typeof ownerContext>> | null>(null);
  const [selected, setSelected] = useState("");
  const [branches, setBranches] = useState<DashboardBranch[]>([]);
  const [cloud, setCloud] = useState<CloudDashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [accessError, setAccessError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let mounted = true;
    void ownerContext().then(context => {
      if (mounted) {
        setSelected(context.shopId);
        setActor(context);
      }
    }).catch(() => { if (mounted) setAccessError(true); });
    return () => { mounted = false; };
  }, []);

  const local = useLiveQuery(async () => {
    if (!actor || selected !== actor.shopId) return null;
    return readLocalDashboard(actor.shopId, new Date()).catch(() => null);
  }, [actor, selected, revision]);

  useEffect(() => {
    if (!actor || !selected) return;
    const scope = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || !actor) return;
      pending = true;
      try {
        const params = new URLSearchParams({ business: actor.businessId, shop: selected });
        const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(20_000)]);
        const response = await fetch("/api/platform/dashboard?" + params, { signal, cache: "no-store" });
        if (!response.ok) throw new Error("Dashboard unavailable");
        const result: CloudDashboard = await response.json();
        if (!scope.signal.aborted) {
          setCloud(result);
          setBranches(result.branches);
          setFailed(false);
        }
      } catch {
        if (!scope.signal.aborted) {
          setCloud(null);
          setFailed(true);
        }
      } finally {
        pending = false;
        if (!scope.signal.aborted) setRevision(value => value + 1);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      scope.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [actor, selected]);

  const current = cloud?.branch.id === selected ? cloud : null;
  const paired = selected === actor?.shopId;
  const snapshot = current ?? (paired && local?.branch.id === selected ? local : null);
  const metrics = snapshot?.metrics;
  const options = branches.length > 0 ? branches : snapshot ? [snapshot.branch] : [];
  const delta = (value: number, money = true) => (value > 0 ? "+" : "") + (money ? ugx(value) : value);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-navy">Dashboard</h1>
          <p className="mt-1 text-sm">Branch sales, expenses and stock alerts</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {options.length > 0 && <label className="text-sm font-bold">Branch
            <select className="input mt-1 block min-h-11" value={selected} onChange={event => {
              setSelected(event.target.value);
              setFailed(false);
            }}>
              {options.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>}
          <Link href="/pos" className="btn-primary text-sm">Open counter till</Link>
        </div>
      </header>

      {accessError && <p role="alert">Unlock this branch with an owner PIN to see its dashboard.</p>}
      {!snapshot && !accessError && <p role="status">{failed ? "Cloud data unavailable for this branch. Reconnect or choose the paired branch." : "Loading branch dashboard…"}</p>}
      {metrics && <>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <p role="status">{current ? "Synced branch ledger" : "Local till ledger on this device"}</p>
          <p>Online store · {current ? current.channels.storefront ? "Published" : "Unpublished" : "Status unavailable offline"}</p>
          {current && <>
            <p>Merchant directory · {current.channels.directory ? "Listed" : "Unlisted"}</p>
            <p>WooCommerce · {current.channels.woo}</p>
          </>}
          {paired && <OnlinePill />}
        </div>
        <p className="text-sm">Uganda dates {metrics.dates.current.from} to {metrics.dates.current.to}, compared with the previous seven days</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Net sales" value={ugx(metrics.net)} delta={delta(metrics.delta.net)} />
          <StatCard label="Completed sales" value={String(metrics.count)} delta={delta(metrics.delta.count, false)} />
          <StatCard label="Expenses" value={ugx(metrics.expenses)} delta={delta(metrics.delta.expenses)} />
          <StatCard label="Customer deni" value={ugx(metrics.deni)} delta={delta(metrics.delta.deni)} />
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="card lg:col-span-7" aria-label="Daily net sales">
            <div className="flex justify-between gap-2">
              <h2 className="font-bold">Daily net sales</h2>
              {paired && <Link href="/app/reports" className="text-sm font-bold underline">Reports</Link>}
            </div>
            <ol className="mt-4 space-y-2">
              {metrics.daily.map(day => {
                const max = Math.max(1, ...metrics.daily.map(row => Math.abs(row.net)));
                return <li key={day.day} className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 text-sm">
                  <time dateTime={day.day}>{day.day.slice(5)}</time>
                  <div className="h-3 rounded bg-navy/10" aria-hidden="true">
                    <div className={day.net < 0 ? "h-full rounded bg-guava-dark" : "h-full rounded bg-navy"} style={{ width: Math.abs(day.net) / max * 100 + "%" }} />
                  </div>
                  <span>{ugx(day.net)}</span>
                </li>;
              })}
            </ol>
          </section>
          <section className="card space-y-4 lg:col-span-5">
            <h2 className="font-bold">Stock alerts</h2>
            <p className="text-sm">{metrics.alerts.lowCount} at reorder level or below · {metrics.alerts.expiryCount} expired or expiring lots</p>
            {metrics.alerts.lowStock.length > 0 && <ul className="space-y-2">
              {metrics.alerts.lowStock.map(item => <li key={item.id} className="flex justify-between gap-3 rounded-lg bg-navy/5 px-3 py-2 text-sm">
                <span>{item.name}</span><span>{item.quantity} left</span>
              </li>)}
            </ul>}
            {paired && <Link href="/app/alerts" className="text-sm font-bold underline">All alerts</Link>}
          </section>
        </div>
      </>}
    </div>
  );
}
