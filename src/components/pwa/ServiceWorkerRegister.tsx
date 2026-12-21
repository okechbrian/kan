"use client";

import { useEffect, useState } from "react";

type InstallPrompt = Event & { prompt(): Promise<void> };
let promptEvent: InstallPrompt | null = null;
let status = "Checking offline availability…";
const changed = () => window.dispatchEvent(new Event("kan-install"));

function report(message: string) {
  status = message;
  changed();
}

let registration: ServiceWorkerRegistration | undefined;
async function register() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
    report("Offline installation needs a supported browser and a secure production site.");
    return;
  }
  try {
    const current = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    if (registration !== current) {
      registration = current;
      current.addEventListener("updatefound", () => observe(current));
    }
    observe(current);
  } catch {
    report("Could not check the till. Reconnect and retry. Keep your browser data.");
  }
}

function observe(current: ServiceWorkerRegistration) {
  const worker = current.installing ?? current.waiting ?? current.active;
  if (!worker) return report("Offline setup failed. Reconnect and retry.");
  const update = () => {
    if (worker.state === "redundant") {
      report(current.active ? "Update failed. Keep using the previous till and retry online." :
        "Offline setup failed. Check your connection and free storage, then retry.");
    } else if (worker.state === "installed" && current.active) {
      report("Update ready. Finish the sale, back up your books, then close all Kan tabs and reopen Kan.");
    } else if (worker.state === "activated") {
      report("Till pages ready offline. Connect your shop before going offline.");
    } else {
      report(current.active ? "Preparing an update…" : "Saving till pages for offline use…");
    }
  };
  update();
  if (worker.state !== "activated") worker.addEventListener("statechange", update);
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    function offer(event: Event) {
      event.preventDefault();
      promptEvent = event as InstallPrompt;
      changed();
    }
    function installed() {
      promptEvent = null;
      changed();
    }
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    void register();
    return () => {
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

export function InstallControls() {
  const [message, setMessage] = useState("Checking offline availability…");
  const [canInstall, setCanInstall] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    function refresh() {
      setMessage(status);
      setCanInstall(Boolean(promptEvent));
    }
    refresh();
    window.addEventListener("kan-install", refresh);
    return () => window.removeEventListener("kan-install", refresh);
  }, []);

  async function check() {
    setBusy(true);
    try {
      if (!registration) return await register();
      await registration.update();
      observe(registration);
    } catch {
      report("Update check unavailable. Reconnect and try again. Keep your browser data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <p role="status" className="text-sm font-semibold text-navy">{message}</p>
      {canInstall && <button className="btn-primary w-full" onClick={async () => {
        const event = promptEvent;
        promptEvent = null;
        changed();
        try { await event?.prompt(); } catch { report("Use the browser menu to install Kan."); }
      }}>Install Kan</button>}
      <button className="btn-secondary w-full" disabled={busy} onClick={check}>
        {busy ? "Checking…" : "Check for updates"}
      </button>
    </div>
  );
}
