"use client";

import { useEffect, useState } from "react";
import { CloudOff, LockKeyhole, RefreshCw, Wifi } from "lucide-react";
import { isOnline, syncNow, getDeviceToken } from "../lib/sync";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../lib/db";
import Link from "next/link";
import { getSyncProof } from "../lib/sync-proof";

export function OnlinePill({ onDark = false, compact = false }: { onDark?: boolean; compact?: boolean }) {
  const [online, setOnline] = useState(true);
  const [ready, setReady] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const pending = useLiveQuery(() => db.outbox.filter((row) => row.synced_at === null).count(), []);

  useEffect(() => {
    setOnline(isOnline());
    setHasToken(!!getDeviceToken());
    const checkProof = () => setUnlocked(!!getSyncProof());
    checkProof();
    setReady(true);
    window.addEventListener("kan-session", checkProof);

    const handleOnline = () => {
      setOnline(true);
      if (getDeviceToken()) void syncNow();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("kan-session", checkProof);
    };
  }, []);

  const handleSync = async () => {
    if (syncing || !hasToken) return;
    setSyncing(true);
    try {
      const result = await syncNow();
      if (result.failed > 0) {
        setLastSync("Sync incomplete — changes kept on this device");
      } else if (result.pushed > 0 || result.pulled > 0) {
        setLastSync(`Pushed ${result.pushed}, pulled ${result.pulled}`);
      } else if (result.failed > 0) {
        setLastSync(`${result.failed} failed`);
      } else {
        setLastSync("Up to date");
      }
      setTimeout(() => setLastSync(""), 3000);
    } catch {
      setLastSync("Sync failed");
      setTimeout(() => setLastSync(""), 3000);
    } finally {
      setSyncing(false);
    }
  };

  // The compact Sell header keeps state and actions independent, with room for the branch name.
  if (compact) {
    if (!ready || (hasToken && pending === undefined)) {
      return <span role="status" className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-kan-white/85">Checking…</span>;
    }
    if (!hasToken) {
      return (
        <span role="status" title="This till is not connected to a cloud shop" className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-kan-white/85">
          <CloudOff className="h-3 w-3" aria-hidden="true" />
          Local only
        </span>
      );
    }
    const status = syncing ? "Syncing" : !online ? "Offline" : pending ? "Pending sync" : "Online";
    return (
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
        <span role="status" className={"inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold text-kan-navy " + (online ? "bg-kan-teal" : "bg-kan-guava")}>
          {online ? <Wifi className="h-3 w-3" aria-hidden="true" /> : <CloudOff className="h-3 w-3" aria-hidden="true" />}
          {status}
        </span>
        {!unlocked && (
          <Link href="/pin" aria-label="Unlock to sync" title="Unlock to sync" className="inline-flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[10px] font-semibold text-kan-teal">
            <LockKeyhole className="h-4 w-4" aria-hidden="true" />
            Unlock
          </Link>
        )}
        <button type="button" aria-label={syncing ? "Syncing" : "Sync now"} title="Sync now" onClick={handleSync} disabled={syncing || !online} className="inline-flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[10px] font-semibold text-kan-teal disabled:opacity-50">
          <RefreshCw className={"h-4 w-4 " + (syncing ? "animate-spin motion-reduce:animate-none" : "")} aria-hidden="true" />
          Sync
        </button>
        {lastSync && <span role="status" className="basis-full min-w-0 break-words text-right text-xs text-kan-white/80">{lastSync}</span>}
      </div>
    );
  }

  if (!hasToken) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
          onDark
            ? "bg-white/15 text-kan-white/85"
            : "bg-kan-navy/10 text-kan-navy/70"
        }`}
      >
        <CloudOff className="h-3 w-3" />
        Offline local
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
          online
            ? "bg-kan-teal text-kan-navy"
            : "bg-kan-guava text-kan-navy"
        }`}
      >
        {online ? (
          <Wifi className="h-3 w-3" />
        ) : (
          <CloudOff className="h-3 w-3" />
        )}
        {syncing ? "Syncing" : !online ? "Offline" : pending ? "Pending sync" : "Online"}
      </span>
      {!unlocked ? <Link href="/pin" className={`text-xs underline ${onDark ? "text-kan-teal" : "text-kan-navy"}`}>Unlock to sync</Link> : null}
      <button
        type="button"
        onClick={handleSync}
        disabled={syncing || !online}
        className={`inline-flex min-h-[28px] items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold underline disabled:opacity-50 ${
          onDark ? "text-kan-teal" : "text-kan-navy"
        }`}
      >
        <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
        {syncing ? "Syncing..." : "Sync"}
      </button>
      {lastSync && (
        <span
          className={`text-[11px] ${
            onDark ? "text-kan-white/80" : "text-kan-navy/65"
          }`}
        >
          {lastSync}
        </span>
      )}
    </div>
  );
}
