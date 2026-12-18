"use client";

import { useEffect, useState } from "react";
import { VERTICALS, type VerticalProfile } from "../../lib/verticals/profiles";
import { starterProducts, WAVE_LABELS } from "../../lib/verticals/workflows";
import Link from "next/link";
import { StatusBadge } from "../site/StatusBadge";

export function VerticalsPanel() {
  const [selected, setSelected] = useState("groceries");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("kan_vertical");
      if (saved) setSelected(saved);
    } catch {
      // Local preference is optional.
    }
  }, []);

  function choose(id: string) {
    setSelected(id);
    try {
      window.localStorage.setItem("kan_vertical", id);
    } catch {
      // Ignore storage failures; this is only a helper.
    }
  }

  const starters = starterProducts(selected);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-black tracking-tight">Business type</h1>
        <p className="mt-2 text-sm text-ink/60">
          Pick the profile closest to your shop.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <Link href="/app/verticals/wave2" className="btn-secondary">
          Wave 2 preview
        </Link>
        <Link href="/app/verticals/wave3" className="btn-secondary">
          Wave 3 preview
        </Link>
      </div>

      <section className="card">
        <h2 className="text-base font-bold">Your profile</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {VERTICALS.filter((profile) => profile.state === "available").map((profile) => (
            <button
              key={profile.id}
              onClick={() => choose(profile.id)}
              className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold ${
                selected === profile.id
                  ? "bg-kan text-white"
                  : "bg-cream text-ink/60 hover:bg-kan-soft"
              }`}
            >
              {profile.name}
            </button>
          ))}
        </div>
        {selected === "pharmacy" && <Link href="/sell#dispensing" className="btn-secondary mt-4">Open pharmacy dispensing</Link>}
        {selected === "restaurants" && <Link href="/app/table-orders" className="btn-secondary mt-4">Open table orders</Link>}
        {selected === "spas_salons" && <Link href="/app/bookings" className="btn-secondary mt-4">Open spa and salon bookings</Link>}
        {selected === "laundries" && <Link href="/app/laundry" className="btn-secondary mt-4">Open laundry tickets</Link>}
        {selected === "superstores" && <Link href="/sell" className="btn-secondary mt-4">Open superstore till</Link>}
        {selected === "fashion" && <Link href="/app/fashion" className="btn-secondary mt-4">Open fashion jobs</Link>}
        {selected === "agro" && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-ink/70">Set a unit for each produce SKU and record dates when receiving lots.</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/app/products" className="btn-secondary">Open produce catalogue</Link>
              <Link href="/app/purchases/orders" className="btn-secondary">Open purchasing</Link>
              <Link href="/stock/batches" className="btn-secondary">Open produce batches</Link>
            </div>
          </div>
        )}
        {selected === "electrical" && <Link href="/app/serials" className="btn-secondary mt-4">Open serials and warranties</Link>}
        {selected === "furniture" && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-ink/70">Publish furniture for buyers to order. Confirm requests to reserve stock, then record handover and cash received in your open till.</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/app/store" className="btn-secondary">Publish furniture catalogue</Link>
              <Link href="/app/store#store-orders" className="btn-secondary">Open furniture deliveries</Link>
            </div>
          </div>
        )}
        {selected === "factories" && <Link href="/app/production" className="btn-secondary mt-4">Open factory production</Link>}
        {selected === "bakeries" && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-ink/70">Create a recipe for your finished product. In the paired branch, post the bake with actual yield, expiry and any waste.</p>
            <Link href="/app/production" className="btn-secondary">Open bakery production</Link>
          </div>
        )}
        {starters.length > 0 ? (
          <div className="mt-4 rounded-xl bg-cream p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/40">
              Suggested starter items
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {starters.map((name) => (
                <li key={name} className="rounded-full bg-white px-3 py-1 text-xs text-ink/60">
                  {name}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-ink/40">
              Saved on this device only. Add these on the till when you are ready.
            </p>
          </div>
        ) : null}
      </section>

      {([1, 2, 3] as const).map((wave) => (
        <section key={wave}>
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink/50">
            {WAVE_LABELS[wave]}
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {VERTICALS.filter((profile) => profile.wave === wave).map(
              (profile: VerticalProfile) => (
                <article key={profile.id} className="card">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold">{profile.name}</h3>
                    <StatusBadge state={profile.state === "available" ? "now" : "soon"} />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-ink/60">
                    {profile.summary}
                  </p>
                </article>
              )
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
