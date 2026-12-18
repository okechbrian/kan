"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { salesReportCsv, type salesReportDays } from "../../lib/analytics/sales-report";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";

type Snapshot = {
  id: string;
  day: string;
  status: string;
  sentAt: string | null;
  totals: ReturnType<typeof salesReportDays>[number] | null;
};

type Inbox = { branch: string; enabled: boolean; reports: Snapshot[] };

export function ScheduledSalesInbox() {
  const [shop, setShop] = useState("");
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(async (shopId: string, signal: AbortSignal) => {
    try {
      const response = await fetch("/api/platform/scheduled-sales?shop=" + encodeURIComponent(shopId), {
        cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) throw new Error("Inbox unavailable");
      const result: Inbox = await response.json();
      if (!signal.aborted) { setInbox(result); setError(""); }
    } catch {
      if (!signal.aborted) setError("Connect and sign in as owner to open scheduled reports.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void ownerContext().then(actor => {
      if (controller.signal.aborted) return;
      setShop(actor.shopId);
      void refresh(actor.shopId, controller.signal);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Unlock the till with an owner PIN to view scheduled reports.");
    });
    return () => controller.abort();
  }, [attempt, refresh]);

  async function setSchedule(value: boolean) {
    if (saving || !shop || !inbox) return;
    setSaving(true);
    try {
      const result = await fetch("/api/platform/scheduled-sales", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shop, enabled: value }), signal: AbortSignal.timeout(15_000),
      });
      if (!result.ok) throw new Error("Could not save");
      setInbox(previous => previous ? { ...previous, enabled: value } : previous);
      setError("");
    } catch {
      setError("Could not confirm the schedule change. Refresh before trying again.");
    } finally { setSaving(false); }
  }

  function download(report: Snapshot) {
    if (!report.totals || !inbox) return;
    const csv = salesReportCsv(inbox.branch, { from: report.day, to: report.day }, [report.totals]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "kan-sales-" + report.day + ".csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Scheduled reports</h1>
        <Link href="/app/reports" className="btn-secondary min-h-11">Back to reports</Link>
      </header>
      {error && <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm">{error}</p>
        <button type="button" className="btn-secondary min-h-11" onClick={() => setAttempt(value => value + 1)}>Refresh</button>
      </div>}
      {!inbox && !error && <p role="status">Loading scheduled reports…</p>}
      {inbox && <>
        <section className="card space-y-3">
          <h2 className="font-bold">{inbox.branch} · Daily sales</h2>
          <p className="text-sm">Saves the previous Uganda business day’s synced sales and returns from 06:00. Each saved report preserves the figures at generation.</p>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={inbox.enabled} disabled={saving}
              onChange={event => void setSchedule(event.target.checked)} />
            Schedule daily sales
          </label>
        </section>
        <section className="card space-y-3" aria-label="Reports inbox">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">Reports inbox</h2>
            <button type="button" className="btn-secondary min-h-11" onClick={() => setAttempt(value => value + 1)}>Refresh inbox</button>
          </div>
          {!inbox.reports.length && <p className="text-sm">No scheduled reports have been saved yet.</p>}
          <ul className="divide-y divide-navy/10">
            {inbox.reports.map(report => <li key={report.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <div>
                <h3 className="font-bold">{report.day}</h3>
                {report.totals ? <p>{report.totals.count} completed sales · {ugx(report.totals.net)} net</p>
                  : <p>{inbox.enabled ? "Generation failed. Another scheduled run will retry." : "Generation failed. The schedule is paused."}</p>}
              </div>
              {report.totals && <button type="button" className="btn-secondary min-h-11" onClick={() => download(report)}>Download CSV</button>}
            </li>)}
          </ul>
        </section>
      </>}
    </div>
  );
}
