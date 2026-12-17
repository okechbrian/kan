"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken } from "../../lib/sync";
import { ugx } from "../../lib/money";
import { StoreOrderInbox } from "./StoreOrderInbox";
import { StoreReviewsPanel } from "./StoreReviewsPanel";
import { MarketplacePanel } from "./MarketplacePanel";
import { MerchantDirectoryPanel } from "./MerchantDirectoryPanel";
import { DEFAULT_STORE_BRANDING, STORE_ACCENTS, isStoreAccent, type StoreBranding } from "../../lib/store/branding";
import { validDocumentLogo } from "../../lib/commerce/customer-document";
import { sharedStorePath } from "../../lib/channels/social";
import { ShareStoreLink } from "../store/ShareStoreLink";

type Publication = StoreBranding & { slug: string; active: boolean; product_ids: string[]; revision: number };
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
  const [branding, setBranding] = useState<StoreBranding>(DEFAULT_STORE_BRANDING);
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
        setBranding(result.publication ?? DEFAULT_STORE_BRANDING);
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
          ...(active ? { branding: {
            brand_name: branding.brand_name, description: branding.description, logo: branding.logo,
            accent: branding.accent, custom_slug: branding.custom_slug,
          } } : {}),
          actor: { id: actor.userId, pin },
        }),
      });
      setPublication(result);
      setBranding(result);
      setSelected(new Set(result.product_ids));
      setMessage(active ? "Catalogue published. Your buyer link is ready." : "Catalogue taken offline.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the catalogue.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const buyerPath = publication?.active ? "/shop/" + (publication.custom_slug ?? publication.slug) : "";
  const canSave = !busy && /^\d{4,6}$/.test(pin);
  const accent = STORE_ACCENTS[branding.accent] ?? STORE_ACCENTS.kan;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-navy">Online store</h1>
        <p className="mt-2 text-sm text-navy/75">
          Choose which products buyers can browse. The link shows available stock from this branch after the till syncs.
        </p>
        {data && <a className="mt-2 inline-flex min-h-[44px] items-center underline" href="#store-reviews">Moderate customer feedback</a>}
      </header>
      {message && <p className="card break-words p-4 text-sm" role="status">{message}</p>}
      <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void load(search, true)}>
        Reload published settings
      </button>
      <div id="store-orders" className="scroll-mt-6 empty:hidden">
        {data && <StoreOrderInbox key={shopId} shopId={shopId} />}
      </div>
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
                <ShareStoreLink path={sharedStorePath(publication!.slug)} label="Copy buyer link" />
              </div>
            )}
          </section>
          <section className="card space-y-4 p-4">
            <h2 className="text-xl font-bold text-navy">Storefront appearance</h2>
            <div className={`flex items-center gap-3 rounded-xl border-l-4 p-3 ${accent.background} ${accent.border}`}>
              {branding.logo && <Image unoptimized src={branding.logo} alt="Storefront logo preview" width={56} height={56} className="h-14 w-14 shrink-0 rounded-lg object-contain" />}
              <div className="min-w-0">
                <p className="break-words font-bold">{branding.brand_name || data.shopName}</p>
                {branding.description && <p className="break-words text-sm text-navy/75">{branding.description}</p>}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Public shop name
                <input className="input mt-1 min-h-[44px] w-full" value={branding.brand_name} maxLength={80} placeholder={data.shopName}
                  disabled={busy} onChange={event => setBranding(old => ({ ...old, brand_name: event.target.value }))} />
              </label>
              <label className="block text-sm font-bold">
                Accent colour
                <select className="input mt-1 min-h-[44px] w-full" value={branding.accent} disabled={busy} onChange={event => {
                  const accent = event.target.value;
                  if (isStoreAccent(accent)) setBranding(old => ({ ...old, accent }));
                }}>
                  {Object.entries(STORE_ACCENTS).map(([value, style]) => <option key={value} value={value}>{style.label}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-sm font-bold">
              Shop description
              <textarea rows={3} className="input mt-1 w-full" value={branding.description} maxLength={300} disabled={busy}
                onChange={event => setBranding(old => ({ ...old, description: event.target.value }))} />
            </label>
            <label className="block break-words text-sm font-bold">
              Storefront logo
              <input type="file" accept="image/png,image/jpeg,image/webp" className="mt-2 block min-h-[44px] w-full text-sm"
                disabled={busy} onChange={event => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  input.value = "";
                  if (!file) return;
                  if (file.size > 74000) { setMessage("Choose a logo under 74 KB."); return; }
                  const reader = new FileReader();
                  reader.onload = async () => {
                    const logo = reader.result;
                    if (typeof logo !== "string" || !validDocumentLogo(logo)) {
                      setMessage("Choose a PNG, JPEG or WebP logo.");
                      return;
                    }
                    const preview = new window.Image();
                    preview.src = logo;
                    try {
                      await preview.decode();
                      setBranding(old => ({ ...old, logo }));
                    } catch { setMessage("Could not display that logo. Choose another image."); }
                  };
                  reader.onerror = () => setMessage("Could not open that logo.");
                  reader.readAsDataURL(file);
                }} />
            </label>
            {branding.logo && <button type="button" className="btn-secondary min-h-[44px]" disabled={busy}
              onClick={() => setBranding(old => ({ ...old, logo: "" }))}>Remove storefront logo</button>}
            <label className="block text-sm font-bold">
              Custom shop link
              <span className="mt-1 flex items-center gap-2">
                <span className="text-navy/75">/shop/</span>
                <input className="input min-h-[44px] min-w-0 flex-1" value={branding.custom_slug ?? ""}
                  maxLength={36} disabled={busy} autoCapitalize="none" spellCheck={false} placeholder="my-shop"
                  onChange={event => {
                    const value = event.target.value.toLowerCase();
                    setBranding(old => ({ ...old, custom_slug: value || null }));
                  }} />
              </span>
            </label>
            <p className="text-sm text-navy/75">Use lowercase letters, numbers and hyphens. Previous links keep opening this shop.</p>
            <details className="text-sm text-navy/75">
              <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">Custom domain setup</summary>
              <p>Buyer links use the domain this Kan deployment is served on. Using your own domain requires ownership, DNS setup in Vercel and an active HTTPS certificate.</p>
            </details>
            <a className="btn-secondary min-h-[44px]" href="#store-publish">Go to publish controls</a>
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
            <label id="store-publish" className="block max-w-xs scroll-mt-6 text-sm font-bold">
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
      {data && <MerchantDirectoryPanel key={"directory:" + shopId} shopId={shopId} storefrontOnline={!!buyerPath} />}
      {data && <MarketplacePanel key={"marketplace:" + shopId} shopId={shopId} />}
      {data && <StoreReviewsPanel key={"reviews:" + shopId} shopId={shopId} />}
    </div>
  );
}
