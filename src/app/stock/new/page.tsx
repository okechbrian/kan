"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UNITS } from "../../../lib/commerce/catalogue";
import { saveCatalogueProduct } from "../../../lib/commerce/catalogue-service";
import { getCurrentUser } from "../../../lib/session";

export default function NewProductPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("pc");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [buyingPrice, setBuyingPrice] = useState("0");
  const [openingStock, setOpeningStock] = useState("0");
  const [isFastMover, setIsFastMover] = useState(false);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");

  const handleSave = async () => {
    const user = await getCurrentUser();
    if (!user || busy.current) return;
    if (user.role !== "owner" && user.role !== "manager") return;
    busy.current = true;
    setSaving(true);
    try {
      if (![sellingPrice,buyingPrice,openingStock].every(value=>/^\d+$/.test(value))) throw new Error("Prices and opening stock must be whole numbers");
      await saveCatalogueProduct({shopId:user.shopId,input:{name,unit,sellingPrice:Number(sellingPrice),buyingPrice:Number(buyingPrice),fastMover:isFastMover},openingQty:Number(openingStock)});

      setToast("Product added");
      setTimeout(() => setToast(""), 2000);
      router.push("/stock");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed");
      setTimeout(() => setToast(""), 2500);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-[420px] bg-kan-white pb-8">
      <header className="sticky top-0 z-20 bg-kan-navy px-4 py-3 text-kan-white shadow-sm">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            className="text-sm font-semibold text-kan-teal"
          >
            Cancel
          </button>
          <h1 className="text-lg font-bold">Add product</h1>
          <div className="w-12" />
        </div>
      </header>

      <div className="space-y-4 p-4">
        <div>
          <label htmlFor="catalogue-stock-name" className="mb-1 block text-sm font-semibold text-kan-navy">
            Name *
          </label>
          <input id="catalogue-stock-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sugar 1kg"
            className="w-full rounded-xl border border-kan-navy/20 bg-white px-4 py-2.5 text-sm text-kan-navy outline-none focus:border-kan-navy"
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold text-kan-navy">
            Unit
          </label>
          <div className="flex flex-wrap gap-2">
            {UNITS.map((u) => (
              <button
                type="button"
                key={u}
                onClick={() => setUnit(u)}
                className={`min-h-[44px] rounded-xl border px-3 py-1.5 text-sm font-bold ${
                  unit === u
                    ? "border-kan-navy bg-kan-navy text-kan-white"
                    : "border-kan-navy/20 bg-white text-kan-navy"
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="catalogue-stock-selling" className="mb-1 block text-sm font-semibold text-kan-navy">
              Selling price (UGX) *
            </label>
            <input id="catalogue-stock-selling"
              type="text"
              inputMode="numeric"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="ugx-amount w-full rounded-xl border border-kan-navy/20 bg-white px-4 py-2.5 font-bold text-kan-navy outline-none focus:border-kan-navy"
            />
          </div>
          <div>
            <label htmlFor="catalogue-stock-buying" className="mb-1 block text-sm font-semibold text-kan-navy">
              Buying price (UGX)
            </label>
            <input id="catalogue-stock-buying"
              type="text"
              inputMode="numeric"
              value={buyingPrice}
              onChange={(e) => setBuyingPrice(e.target.value)}
              className="ugx-amount w-full rounded-xl border border-kan-navy/20 bg-white px-4 py-2.5 font-bold text-kan-navy outline-none focus:border-kan-navy"
            />
          </div>
        </div>

        <div>
          <label htmlFor="catalogue-stock-opening" className="mb-1 block text-sm font-semibold text-kan-navy">
            Opening stock
          </label>
          <input id="catalogue-stock-opening"
            type="text"
            inputMode="numeric"
            value={openingStock}
            onChange={(e) => setOpeningStock(e.target.value)}
            className="ugx-amount w-full rounded-xl border border-kan-navy/20 bg-white px-4 py-2.5 font-bold text-kan-navy outline-none focus:border-kan-navy"
          />
        </div>

        <label className="flex items-center gap-3 rounded-xl border border-kan-navy/10 bg-white px-4 py-3">
          <input
            type="checkbox"
            checked={isFastMover}
            onChange={(e) => setIsFastMover(e.target.checked)}
            className="h-5 w-5 rounded accent-kan-navy"
          />
          <div>
            <p className="text-sm font-bold text-kan-navy">Fast mover</p>
            <p className="text-xs text-kan-navy/60">
              Shows on the sell grid for quick access
            </p>
          </div>
        </label>

        <button
          type="button"
          onClick={handleSave}
          disabled={!name.trim() || saving}
          className="min-h-[48px] w-full rounded-xl bg-kan-navy py-3 text-base font-bold text-kan-white disabled:bg-kan-navy/25"
        >
          {saving ? "Saving..." : "Add product"}
        </button>
      </div>

      {toast && (
        <div className="fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-kan-navy px-4 py-2 text-sm font-bold text-kan-teal shadow-lg">
          {toast}
        </div>
      )}
    </main>
  );
}
