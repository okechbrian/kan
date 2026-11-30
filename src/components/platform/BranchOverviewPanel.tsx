"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ugx } from "../../lib/money";
import type { BranchOverview, BranchTotals } from "../../lib/branch-overview";

function Totals({ totals }: { totals: BranchTotals }) {
  const values = [["Sales",ugx(totals.sales_total)],["Completed sales",String(totals.sale_count)],["Cash sales",ugx(totals.cash)],["MTN MoMo sales",ugx(totals.mtn_momo)],["Airtel Money sales",ugx(totals.airtel_money)],["New credit sales",ugx(totals.credit)]];
  return <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{values.map(([label,value])=><div key={label} className="min-w-0"><dt className="text-sm text-navy/75">{label}</dt><dd className="break-words text-xl font-bold tabular-nums text-navy">{value}</dd></div>)}</dl>;
}

export function BranchOverviewPanel() {
  const [shop, setShop] = useState("");
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<BranchOverview | null>(null);
  const [state, setState] = useState("loading");
  useEffect(() => {
    function refreshAccess() {
      if (document.visibilityState === "hidden") return;
      setData(null);setState("loading");setRevision(value=>value+1);
    }
    window.addEventListener("focus",refreshAccess);
    window.addEventListener("kan-session",refreshAccess);
    document.addEventListener("visibilitychange",refreshAccess);
    return () => {
      window.removeEventListener("focus",refreshAccess);
      window.removeEventListener("kan-session",refreshAccess);
      document.removeEventListener("visibilitychange",refreshAccess);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const deadline = setTimeout(()=>{controller.abort();setData(null);setState("error");},35000);
    setState("loading"); setData(null);
    async function load() {
      try {
        const response = await fetch(`/api/platform/overview${shop ? `?shop=${encodeURIComponent(shop)}` : ""}`, { cache:"no-store",signal:controller.signal });
        // Consume error bodies too: release the request before rendering its state.
        const next = await response.json() as BranchOverview;
        if (controller.signal.aborted) return;
        if (!response.ok) { setState(response.status===401?"signed-out":response.status===403?"forbidden":"error"); return; }
        if (!next.business || !next.totals || !Array.isArray(next.branches) || !Array.isArray(next.shops) || next.selected_shop_id !== (shop || null)) throw new Error("Invalid overview");
        setData(next);setState("ready");
      } catch { if (!controller.signal.aborted) setState("error"); }
      finally { clearTimeout(deadline); }
    }
    void load();
    return () => { clearTimeout(deadline);controller.abort(); };
  }, [shop,revision]);

  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-3xl font-bold tracking-tight text-navy">Branch overview</h1><p className="mt-2 text-navy/75">Today’s sales across your business.</p></div><Link href="/pos" className="btn-secondary">Open existing till</Link></header>
    <p className="rounded-xl bg-teal-soft p-4 text-sm text-navy">Cloud records only. Offline sales appear after their till uploads them. Viewing a branch keeps this till connected to its original branch.</p>
    {state==="loading"?<p role="status">Loading branch totals…</p>:null}
    {state==="signed-out"?<section className="card space-y-4"><h2 className="text-xl font-bold">Sign in to view your branches</h2><p>Use your owner account to see your business’s cloud records.</p><Link href="/app/sign-in" className="btn-primary">Sign in</Link></section>:null}
    {state==="forbidden"?<section className="card space-y-4"><h2 className="text-xl font-bold">Owner account required</h2><p>Only the business owner can view branches together.</p><Link href="/app/sign-in" className="btn-secondary">Owner sign in</Link></section>:null}
    {state==="error"?<section className="card space-y-4"><h2 className="text-xl font-bold">Could not load branch totals</h2><p role="alert">Check your connection and try again. Your till can keep selling offline.</p><button className="btn-primary" onClick={()=>setRevision(value=>value+1)}>Try again</button>{shop?<button className="btn-secondary" onClick={()=>setShop("")}>Back to all branches</button>:null}</section>:null}
    {state==="ready"&&data?<>
      <section className="space-y-4"><h2 className="break-words text-xl font-bold">{data.business.name}</h2><div className="flex flex-wrap items-end gap-4"><label className="min-w-0 flex-1 font-bold">View branch<select aria-label="View branch" className="mt-2 min-h-[44px] w-full rounded-xl border border-navy/25 bg-white px-3 py-3 font-normal" value={shop} onChange={event=>setShop(event.target.value)}><option value="">All branches</option>{data.shops.map(branch=><option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><button className="btn-secondary" onClick={()=>setRevision(value=>value+1)}>Refresh totals</button></div><p className="text-sm text-navy/75">Business day: {data.business_day} (Uganda). Retrieved {new Intl.DateTimeFormat("en-UG",{timeZone:"Africa/Kampala",dateStyle:"medium",timeStyle:"short"}).format(new Date(data.as_of))}.</p></section>
      {data.shops.length===0?<section className="card space-y-4"><h2 className="text-xl font-bold">No active branches</h2><p>Open branch settings to finish setting up a branch.</p><Link href="/app/business/branch" className="btn-primary">Branch settings</Link></section>:<>
        <section className="card space-y-4" aria-label="Selected branch totals"><h2 className="text-xl font-bold">{shop?data.branches[0]?.name:"All branches combined"}</h2><Totals totals={data.totals}/><p className="text-sm text-navy/75">Cash and MoMo amounts are recorded sale payments, not account or till balances. Credit is new credit sales today, not total deni owed.</p></section>
        <section className="space-y-4" aria-labelledby="branch-sales"><h2 id="branch-sales" className="text-xl font-bold">By branch</h2>{data.branches.map(branch=><article key={branch.id} className="card space-y-4" aria-label={`${branch.name} branch`}><div className="flex flex-wrap items-start justify-between gap-3"><h3 className="break-words text-xl font-bold">{branch.name}</h3>{!shop?<button className="btn-secondary" onClick={()=>setShop(branch.id)}>View {branch.name}</button>:null}</div><Totals totals={branch}/><p className="text-sm text-navy/75">{branch.open_shifts} open {branch.open_shifts===1?"shift":"shifts"}.{branch.sale_count===0?" No completed sales for this business day. Sell from the branch’s till and sync to see them here.":""}</p></article>)}</section>
      </>}
      <div className="flex flex-wrap gap-3"><Link href="/app/business/branch" className="btn-secondary">Branch settings</Link><Link href="/app/workspace" className="btn-secondary">Back to workspace</Link></div>
    </>:null}
  </div>;
}
