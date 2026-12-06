"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken } from "../../lib/sync";
import { ugx } from "../../lib/money";
import { StoreOrderInbox } from "./StoreOrderInbox";

type Publication = { slug: string; active: boolean; product_ids: string[]; revision: number };
type Settings = {
  shopName: string;
  publication: Publication | null;
  products: { id: string; name: string; unit: string; selling_price: number }[];
  moreProducts: boolean;
};

async function storeRequest<T>(query: string, options?: RequestInit): Promise<T> {
  const response = await fetch("/api/platform/storefront" + query, {
    cache: "no-store", signal: AbortSignal.timeout(50000), ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(String(data.error ?? "Storefront request failed").replaceAll("_", " "));
  return data;
}

export function StorePanel() {
  const [data, setData] = useState<Settings | null>(null);
  const [shopId, setShopId] = useState("");
  const [publication, setPublication] = useState<Publication | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(async (query: string, reset: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext();
      if (!getDeviceToken()) throw new Error("Pair this till before managing its public catalogue.");
      const result = await storeRequest<Settings>("?" + new URLSearchParams({ shop: actor.shopId, q: query }));
      setData(result);
      setShopId(actor.shopId);
      if (reset || actor.shopId !== shopId) {
        setPublication(result.publication);
        setSelected(new Set(result.publication?.product_ids));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load the catalogue.");
    } finally {
      setBusy(false);
    }
  }, [shopId]);

  useEffect(() => { if (!shopId) void load("", true); }, [load, shopId]);

  async function save(active: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this till first.");
      const result = await storeRequest<Publication>("", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({
          shopId, active, productIds: Array.from(selected), revision: publication?.revision ?? 0,
          actor: { id: actor.userId, pin },
        }),
      });
      setPublication(result);
      setSelected(new Set(result.product_ids));
      setMessage(active ? "Catalogue published. Your buyer link is ready." : "Catalogue taken offline.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the catalogue.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const buyerPath = publication?.active ? "/shop/" + publication.slug : "";
  const canSave = !busy && /^\d{4,6}$/.test(pin);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-navy">Online store</h1>
        <p className="mt-2 text-sm text-navy/75">
          Choose which products buyers can browse. The link shows available stock from this branch after the till syncs.
        </p>
      </header>
      {message && <p className="card break-words p-4 text-sm" role="status">{message}</p>}
      <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void load(search, true)}>
        Reload published settings
      </button>
      {data && (
        <>
          <section className="card space-y-3 p-4">
            <h2 className="break-words text-xl font-bold text-navy">{data.shopName}</h2>
            <p className="text-sm">{buyerPath ? "Catalogue is public" : "Catalogue is offline"}</p>
            {buyerPath && (
              <div className="flex flex-wrap gap-3">
                <Link href={buyerPath} target="_blank" rel="noopener" className="btn-secondary min-h-[44px]">
                  Open buyer catalogue
                </Link>
                <button type="button" className="btn-secondary min-h-[44px]" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.origin + buyerPath);
                    setMessage("Buyer link copied.");
                  } catch { setMessage("Open the buyer catalogue and copy its address."); }
                }}>Copy buyer link</button>
              </div>
            )}
          </section>
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-navy">Products to publish</h2>
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault();
              void load(search, false);
            }}>
              <label className="min-w-0 flex-1 text-sm font-bold">
                Search product names
                <input className="input mt-1 min-h-[44px] w-full" value={search} maxLength={120}
                  onChange={event => setSearch(event.target.value)} disabled={busy} />
              </label>
              <button className="btn-secondary min-h-[44px]" disabled={busy}>Search</button>
            </form>
            <p className="text-sm">{selected.size} selected</p>
            {data.moreProducts && <p className="text-sm">Showing 100 products. Search to find more.</p>}
            {!data.products.length && <p className="text-sm">No matching products. Add and sync products from the till, or search for another name.</p>}
            <ul className="divide-y divide-navy/10">
              {data.products.map(product => (
                <li key={product.id}>
                  <label className="flex min-h-[44px] items-center gap-3 py-2">
                    <input type="checkbox" className="h-5 w-5 shrink-0" checked={selected.has(product.id)}
                      disabled={busy} onChange={event => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(product.id);
                        else next.delete(product.id);
                        setSelected(next);
                      }} />
                    <span className="min-w-0 break-words text-sm">
                      <strong>{product.name}</strong> · {ugx(product.selling_price)} per {product.unit}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="block max-w-xs text-sm font-bold">
              Current owner PIN
              <input className="input mt-1 min-h-[44px] w-full" type="password" inputMode="numeric"
                autoComplete="off" maxLength={6} value={pin} disabled={busy} onChange={event => setPin(event.target.value)} />
            </label>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn-primary min-h-[44px]" disabled={!canSave || !selected.size}
                onClick={() => void save(true)}>{buyerPath ? "Update public catalogue" : "Publish catalogue"}</button>
              {buyerPath && <button type="button" className="btn-secondary min-h-[44px]" disabled={!canSave}
                onClick={() => void save(false)}>Take catalogue offline</button>}
            </div>
          </section>
        </>
      )}
      {data && <StoreOrderInbox key={shopId} shopId={shopId} />}
    </div>
  );
}
