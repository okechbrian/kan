"use client";

import Link from "next/link";
import { db } from "../lib/db";
import { useEffect, useState } from "react";
import { Download, Upload } from "lucide-react";
import { ownerContext } from "../lib/dashboard/access";
import {
  exportBackup,
  downloadBackup,
  uploadBackup,
  importBackup,
  validateBackup,
  type BackupData,
} from "../lib/backup";

export function BackupButton({ canRestore = true, emptyOnly = false }: { canRestore?: boolean; emptyOnly?: boolean }) {
  const [ready,setReady]=useState(false);
  useEffect(()=>setReady(true),[]);
  const [status, setStatus] = useState<
    "idle" | "exporting" | "importing" | "error"
  >("idle");
  const [preview, setPreview] = useState<BackupData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    try {
      setStatus("exporting");
      setError(null);
      const data = await exportBackup();
      downloadBackup(data);
      setStatus("idle");
      if(data.uncached_photos)setError(`Backup saved. ${data.uncached_photos} product images are not cached yet; reconnect and open Products to load them.`);
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Export failed");
    }
  };

  async function authorizeDestination() {
    if (emptyOnly) {
      if ((await Promise.all(db.tables.map((table) => table.count()))).some(Boolean)) throw new Error("This browser already holds books. Unlock as owner and download a backup before replacing them.");
    } else await ownerContext();
  }
  const handleImport = async () => {
    try {
      setStatus("importing");setError(null);setPreview(null);
      await authorizeDestination();
      const data=validateBackup(await uploadBackup());
      await authorizeDestination();
      setPreview(data);setStatus("idle");
    } catch (err) { setStatus("error");setError(err instanceof Error ? err.message : "Import failed"); }
  };
  async function confirmImport() {
    if (!preview || status === "importing") return;
    try {
      setStatus("importing");setError(null);
      await authorizeDestination();
      await importBackup(preview, { requireEmpty: emptyOnly });
      window.location.assign("/pin");
    } catch (err) { setStatus("error");setError(err instanceof Error ? err.message : "Import failed"); }
  }

  return (
    <div className="space-y-2 rounded-xl border border-kan-navy/10 bg-white p-3.5">
      <p className="text-xs font-medium text-kan-navy/65">
        Clearing browser data deletes local shop books until synced or backed up.
      </p>
      {!emptyOnly && <button
        type="button"
        onClick={handleExport}
        disabled={!ready || status === "exporting" || status === "importing"}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-kan-navy px-4 py-2.5 text-sm font-bold text-kan-white disabled:opacity-50"
      >
        <Download className="h-4 w-4 text-kan-teal" />
        {status === "exporting" ? "Exporting..." : "Download backup"}
      </button>}
      {canRestore && (
        <button
          type="button"
          onClick={handleImport}
          disabled={!ready || status === "importing"}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-kan-navy/20 bg-kan-white px-4 py-2.5 text-sm font-bold text-kan-navy disabled:opacity-50"
        >
          <Upload className="h-4 w-4" />
          {status === "importing" ? "Importing..." : "Restore backup"}
        </button>
      )}
      {preview ? <section role="alertdialog" aria-label="Confirm backup restore" className="space-y-3 rounded-xl border border-kan-navy/20 p-3">
        <h2 className="font-bold">Restore these books?</h2>
        <p className="break-words text-sm">{preview.shops.map((shop) => shop.name).join(", ")} · {preview.sales.length} sales · Exported {new Date(preview.exported_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</p>
        {preview.uncached_photos?<p className="text-sm">{preview.uncached_photos} product images still need a connection after restore. The shop books are included.</p>:null}
        <p className="text-sm">This replaces this device’s local books. Download your current backup first. Keep this file private: it contains customer records and offline PIN verifiers. Changes after its export cannot be recovered from this file.</p>
        <p className="text-sm">After restore, unlock with the saved owner PIN. To sync a cloud branch, sign in to its owner workspace and reconnect the same branch. Pending work stays saved until accepted.</p>
        {preview.version < 3 ? <p className="text-sm">This older file rebuilds pending work from saved rows. Cloud conflicts may need owner review; keep the original backup.</p> : null}
        <button type="button" className="btn-primary w-full" disabled={!ready || status === "importing"} onClick={confirmImport}>Restore these books</button>
        <button type="button" className="btn-secondary w-full" disabled={!ready || status === "importing"} onClick={() => setPreview(null)}>Cancel restore</button>
      </section> : null}
      {!emptyOnly ? <Link href="/app/workspace" className="inline-flex min-h-[44px] items-center text-sm underline">Reconnect restored cloud branch</Link> : null}
      {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
    </div>
  );
}
