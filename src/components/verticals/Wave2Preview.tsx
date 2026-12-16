"use client";

import Link from "next/link";
import { nextLaundryState } from "../../lib/verticals/wave2";
import { StatusBadge } from "../site/StatusBadge";

export function Wave2Preview() {
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-black tracking-tight">Wave 2 preview</h1>
        <StatusBadge state="soon" />
      </header>
      <p className="text-sm text-ink/60">
        Open pharmacy dispensing, bakery production, or spa and salon bookings.
      </p>

      <section className="card">
        <h2 className="text-base font-bold">Pharmacy · batch dispensing</h2>
        <Link href="/sell#dispensing" className="btn-secondary mt-3">Open pharmacy dispensing</Link>
      </section>

      <section className="card">
        <h2 className="text-base font-bold">Bakery · production batches</h2>
        <Link href="/app/production" className="btn-secondary mt-3">Open bakery production</Link>
      </section>

      <section className="card">
        <h2 className="text-base font-bold">Spas and salons · appointments</h2>
        <Link href="/app/bookings" className="btn-secondary mt-3">Open spa and salon bookings</Link>
      </section>

      <section className="card">
        <h2 className="text-base font-bold">Laundry · ticket flow</h2>
        <p className="mt-3 text-sm text-ink/60">
          received → washing → ready → collected. Next after &ldquo;ready&rdquo; is{" "}
          {nextLaundryState("ready") ?? "none"}.
        </p>
      </section>

      <Link href="/app/verticals" className="btn-secondary">
        Back to business types
      </Link>
    </div>
  );
}
