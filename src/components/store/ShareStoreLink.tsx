"use client";

import { useState } from "react";

export function ShareStoreLink({ path, label }: { path: string; label: string }) {
  const [status, setStatus] = useState<"copied" | "manual" | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }

  return (
    <div className="min-w-0 space-y-1">
      <button type="button" className="btn-secondary min-h-[44px]" onClick={() => void copy()}>
        {label}
      </button>
      {status === "copied" && <p className="text-sm" role="status">Link copied.</p>}
      {status === "manual" && <input aria-label="Buyer link" className="input w-full"
        readOnly value={new URL(path, window.location.origin).href} onFocus={event => event.currentTarget.select()} />}
    </div>
  );
}
