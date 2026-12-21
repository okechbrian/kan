"use client";

import { useState } from "react";
import { AlertTriangle, BarChart3, Minus, Plus, Store } from "lucide-react";
import { ugx } from "../../lib/money";

const DEMO_BARS = [
  { day: "Mon", pct: 48, amount: "UGX 195,000" },
  { day: "Tue", pct: 62, amount: "UGX 254,000" },
  { day: "Wed", pct: 55, amount: "UGX 220,000" },
  { day: "Thu", pct: 74, amount: "UGX 298,000" },
  { day: "Fri", pct: 86, amount: "UGX 345,000" },
  { day: "Sat", pct: 95, amount: "UGX 382,000" },
  { day: "Sun", pct: 38, amount: "UGX 151,000" },
];

export function HeroPreview() {
  const [view, setView] = useState<"overview" | "till">("till");
  const [quantities, setQuantities] = useState([2, 1, 0]);
  const items = [
    { name: "Sugar · 1 kg", price: 5000 },
    { name: "Bar soap", price: 3500 },
    { name: "Cooking oil · 1 L", price: 8500 },
  ];
  const total = items.reduce((sum, item, i) => sum + item.price * quantities[i], 0);

  return (
    <div className="rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-navy/10 pb-3">
        <strong className="text-sm">Kan demo</strong>
        <div className="flex rounded-xl bg-softwhite p-1">
          {(["till", "overview"] as const).map((tab) => (
            <button key={tab} type="button" aria-pressed={view === tab}
              onClick={() => setView(tab)}
              className={`min-h-11 rounded-lg px-3 text-sm font-bold ${view === tab ? "bg-navy text-white" : "text-navy/75 hover:text-navy"}`}>
              {tab === "till" ? "Till" : "Dashboard"}
            </button>
          ))}
        </div>
      </div>

      {view === "overview" ? (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-navy/10 bg-softwhite p-3">
              <p className="text-[11px] font-bold uppercase text-navy/55">Revenue (7d)</p>
              <p className="ugx-amount mt-1 text-sm font-bold text-navy sm:text-base">
                UGX 1,845,000
              </p>
              <span className="mt-1 inline-block rounded-full bg-teal-soft px-1.5 py-0.5 text-[10px] font-bold text-navy">
                Demo data
              </span>
            </div>
            <div className="rounded-xl border border-navy/10 bg-softwhite p-3">
              <p className="text-[11px] font-bold uppercase text-navy/55">Sales</p>
              <p className="ugx-amount mt-1 text-sm font-bold text-navy sm:text-base">64</p>
              <span className="mt-1 inline-block text-[10px] font-semibold text-navy/60">
                Cash & MoMo
              </span>
            </div>
            <div className="rounded-xl border border-navy/10 bg-softwhite p-3">
              <p className="text-[11px] font-bold uppercase text-navy/55">Avg basket</p>
              <p className="ugx-amount mt-1 text-sm font-bold text-navy sm:text-base">
                UGX 28,828
              </p>
              <span className="mt-1 inline-block text-[10px] font-semibold text-navy/60">
                All branches
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-navy/10 bg-softwhite p-3">
            <div className="flex items-center justify-between text-xs font-bold text-navy">
              <span className="flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Daily sales (Demo · Kampala shop)
              </span>
              <span className="text-navy/55">Mon – Sun</span>
            </div>
            <div className="mt-3 grid grid-cols-7 items-end gap-2">
              {DEMO_BARS.map((bar) => (
                <div key={bar.day} className="flex flex-col items-center gap-1" title={bar.amount}>
                  <div className="flex h-16 w-full items-end rounded-md bg-navy/5 p-0.5">
                    <div
                      className="w-full rounded-sm bg-navy"
                      style={{ height: `${bar.pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold text-navy/60">{bar.day}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-guava/40 bg-guava-soft p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-navy">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Stock alerts (Demo)
              </div>
              <p className="mt-1 text-xs font-semibold text-navy">Sugar 1kg · 4 left</p>
              <p className="text-[11px] text-navy/70">Cooking oil 1L · 3 left</p>
            </div>
            <div className="rounded-xl border border-teal/40 bg-teal-soft p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-navy">
                <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Channels (Demo)
              </div>
              <p className="mt-1 text-xs font-semibold text-navy">Counter till · Ready</p>
              <p className="text-[11px] text-navy/70">Online storefront · Preview</p>
            </div>
          </div>
        </div>
      ) : (
        <div>
          <p className="mt-4 text-sm text-navy/75">Try a sale. Change the quantities to see the total.</p>
          <ul className="divide-y divide-dashed divide-navy/20">
            {items.map(({ name, price }, i) => (
              <li key={name} className="flex items-center justify-between gap-2 py-3">
                <div>
                  <p className="text-sm font-bold sm:text-base">{name}</p>
                  <p className="text-sm text-navy/70">{ugx(price)}</p>
                </div>
                <div className="flex items-center">
                  {([-1, 1] as const).map((step) => {
                    const Icon = step === 1 ? Plus : Minus;
                    return (
                      <div className="flex items-center" key={step}>
                        {step === 1 && <span className="w-9 text-center font-bold tabular-nums">{quantities[i]}</span>}
                        <button type="button" aria-label={`${step === 1 ? "Add" : "Remove"} ${name}`}
                          disabled={step === 1 ? quantities[i] >= 99 : !quantities[i]}
                          onClick={() => setQuantities(current => current.map((qty, j) => j === i ? qty + step : qty))}
                          className="grid h-11 w-11 place-items-center rounded-xl bg-teal-soft hover:bg-teal disabled:opacity-40">
                          <Icon size={18} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t-2 border-navy pt-4 font-bold">
            Total <output className="text-xl tabular-nums sm:text-2xl">{ugx(total)}</output>
          </div>
        </div>
      )}
    </div>
  );
}
