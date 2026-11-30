"use client";
import { useEffect } from "react";
import { liveQuery } from "dexie";
import { db } from "../../lib/db";
import { getDeviceToken, isOnline, syncNow } from "../../lib/sync";
import { getCurrentUser } from "../../lib/session";
import { signOutCloudOwner, getSyncProof } from "../../lib/sync-proof";

/** Outbox persistence is synchronous with local writes; network work starts afterwards. */
export function SyncLifecycle() {
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = 1000;
    let signedOutFor = "";
    async function run() {
      if (stopped || !isOnline()) return;
      const user=await getCurrentUser();
      if(user&&user.role!=="owner") { if(signedOutFor!==user.userId&&await signOutCloudOwner()) signedOutFor=user.userId; }
      else signedOutFor="";
      if (!getDeviceToken()) return;
      const result = await syncNow();
      if (stopped) return;
      if (result.failed) { retryMs = Math.min(retryMs * 2, 60000); timer = setTimeout(run, retryMs); }
      else {
        retryMs = 1000;
        if (await db.outbox.filter((row) => row.synced_at === null).count()) timer = setTimeout(run, 250);
      }
    }
    function schedule() { clearTimeout(timer); if (document.visibilityState === "visible") timer = setTimeout(run, 250); }
    function changedInAnotherTab(event: StorageEvent) {
      if (!["duuka_user_id", "duuka_shop_id"].includes(event.key ?? "")) return;
      getSyncProof(); // Discard a different user's in-memory credential immediately.
      if (/^\/(sell|stock|customers|more|settings|shift)(\/|$)/.test(window.location.pathname)) window.location.reload();
      else schedule();
    }
    const subscription = liveQuery(() => db.outbox.filter((item) => item.synced_at === null).count()).subscribe({ next: (count) => { if (count) schedule(); } });
    window.addEventListener("online", schedule);
    window.addEventListener("kan-session", schedule);
    window.addEventListener("storage", changedInAnotherTab);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => { stopped = true; clearTimeout(timer); subscription.unsubscribe(); window.removeEventListener("online", schedule); window.removeEventListener("kan-session", schedule); window.removeEventListener("storage", changedInAnotherTab); document.removeEventListener("visibilitychange", schedule); };
  }, []);
  return null;
}
