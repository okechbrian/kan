"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { db } from "../../lib/db";
import { getCurrentUser } from "../../lib/session";
import { KanLogo } from "../../components/brand/KanLogo";

// This is the former `/` entry point. Marketing now lives at `/`.
export default function PosEntry() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    async function load() {
      const shops = await db.shops.toArray();
      if (!shops.length) {
        router.replace("/setup");
        return;
      }
      const session = await getCurrentUser();
      if (!session) {
        router.replace("/pin");
        return;
      }
      if (session.role === "owner" && shops.length >= 2) {
        router.replace("/home");
        return;
      }
      const openShift = await db.shifts
        .where("[shop_id+status]")
        .equals([session.shopId, "open"])
        .first();
      if (openShift) {
        router.replace("/sell");
      } else {
        router.replace("/shift/open");
      }
    }
    void load().catch(() => setFailed(true));
  }, [router]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-kan-white">
      <KanLogo variant="navy" className="h-9 w-auto min-w-[80px]" />
      {failed ? (
        <div role="alert" className="max-w-sm space-y-4 px-5 text-center text-navy">
          <p>Kan couldn’t read this till. Allow site storage in your browser and try again. Keep your browser data to protect unsynced sales.</p>
          <button className="btn-primary" onClick={() => window.location.reload()}>Try again</button>
        </div>
      ) : <p role="status" className="text-sm font-medium text-kan-navy/65">Opening the till…</p>}
    </main>
  );
}
