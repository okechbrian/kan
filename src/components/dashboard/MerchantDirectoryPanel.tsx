"use client";

import { useCallback, useEffect, useState } from "react";
import { directoryTown, MERCHANT_CATEGORIES, type MerchantCategory } from "../../lib/channels/directory";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken } from "../../lib/sync";

type Profile = { category: MerchantCategory; town: string; active: boolean; revision: number };

async function profileRequest(query: string, options?: RequestInit) {
  const response = await fetch("/api/platform/merchant-directory" + query, {
    cache: "no-store", signal: AbortSignal.timeout(50000), ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(String(data.error ?? "Could not load the directory listing.").replaceAll("_", " "));
  return data.profile as Profile | null;
}

export function MerchantDirectoryPanel({ shopId, storefrontOnline }: { shopId: string; storefrontOnline: boolean }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [category, setCategory] = useState("");
  const [town, setTown] = useState("");
  const [pin, setPin] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setReady(false);
    setMessage("");
    try {
      const current = await profileRequest("?" + new URLSearchParams({ shop: shopId }));
      setProfile(current);
      setCategory(current?.category ?? "");
      setTown(current?.town ?? "");
      setReady(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load the directory listing.");
    }
  }, [shopId]);

  useEffect(() => { void load(); }, [load]);

  async function save(active: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this till before changing the directory listing.");
      const next = await profileRequest("", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ shopId, category, town, active, revision: profile?.revision ?? 0, actor: { id: actor.userId, pin } }),
      });
      setProfile(next);
      setTown(next?.town ?? "");
      setMessage(active ? "This shop is listed in Discover merchants." : "Listing removed from Discover merchants.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the directory listing.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const canSave = ready && !busy && /^\d{4,6}$/.test(pin);
  return (
    <section className="card scroll-mt-20 space-y-3 p-4" id="merchant-directory">
      <h2 className="text-xl font-bold">Discover merchants listing</h2>
      <p className="text-sm">When listed, your public shop name, category and town appear in Discover merchants.</p>
      {ready && !storefrontOnline && <p className="text-sm">Publish your storefront to make the listing visible.</p>}
      {ready && storefrontOnline && <p className="text-sm">{profile?.active ? "Listed in Discover merchants" : "Directory listing off"}</p>}
      {message && <p role="status" className="break-words text-sm">{message}</p>}
      {!ready && message && <button className="btn-secondary min-h-[44px]" type="button" onClick={() => void load()}>Reload listing</button>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-bold">Shop category
          <select className="input mt-1 min-h-[44px] w-full" value={category}
            disabled={!ready || busy} onChange={event => setCategory(event.target.value)}>
            <option value="">Choose a category</option>
            {Object.entries(MERCHANT_CATEGORIES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-bold">Public town
          <input className="input mt-1 min-h-[44px] w-full" value={town} maxLength={60}
            disabled={!ready || busy} onChange={event => setTown(event.target.value)} />
        </label>
      </div>
      <label className="block text-sm font-bold">Owner PIN for directory listing
        <input className="input mt-1 min-h-[44px] w-full max-w-xs" value={pin} maxLength={6} type="password"
          inputMode="numeric" autoComplete="off" disabled={!ready || busy} onChange={event => setPin(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-[44px]"
          disabled={!canSave || !storefrontOnline || !category || !directoryTown(town)} onClick={() => void save(true)}>
          {profile?.active ? "Update listing" : "Publish listing"}
        </button>
        {profile?.active && <button type="button" className="btn-secondary min-h-[44px]"
          disabled={!canSave} onClick={() => void save(false)}>Remove listing</button>}
        {ready && <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void load()}>Reload listing</button>}
      </div>
    </section>
  );
}
