"use client";

import {useState} from "react";
import {parsePricing} from "../lib/commerce/pricing";
import { Minus, Plus, X } from "lucide-react";
import { ugx } from "../lib/money";

export interface CartLine {
  productId: string;
  name: string;
  unitPrice: number;
  qty: number;
  pricing?: string;
}

interface CartSheetProps {
  lines: CartLine[];
  onUpdateQty: (productId: string, qty: number) => void;
  onRemove: (productId: string) => void;
  onCharge: () => void;
  canOverride?:boolean;
  onPrice?:(id:string,price:number,reason:string)=>void;
  onResetPrice?:(id:string)=>void;
}

export function CartSheet({
  lines,
  onUpdateQty,
  onRemove,
  onCharge,canOverride,onPrice,onResetPrice,
}: CartSheetProps) {
  const [prices,setPrices]=useState<Record<string,string>>({}),[reasons,setReasons]=useState<Record<string,string>>({});
  if (lines.length === 0) return (
    <aside aria-label="Current sale" className="hidden rounded-2xl border border-kan-navy/15 bg-white p-5 lg:block print:hidden">
      <h2 className="text-lg font-bold text-kan-navy">Current sale</h2>
      <p className="mt-2 text-sm text-kan-navy/70">Choose an item to start a sale.</p>
    </aside>
  );

  const total = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);

  return (
    <aside aria-label="Current sale" className="fixed bottom-14 left-0 right-0 z-30 border-t border-kan-navy/15 bg-white shadow-xl lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-20 lg:z-10 lg:rounded-2xl lg:border lg:shadow-sm print:hidden">
      <div className="mx-auto max-w-[420px] p-3 lg:p-4">
        <h2 className="mb-2 hidden text-lg font-bold text-kan-navy lg:block">Current sale</h2>
        <div className="mb-2 max-h-48 overflow-y-auto lg:max-h-[clamp(8rem,calc(100dvh-19rem),32rem)] divide-y divide-kan-navy/10">
          {lines.map((line) => (
            <div
              key={line.productId}
              className="flex flex-wrap items-center justify-between gap-y-2 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-kan-navy">
                  {line.name}
                </p>
                <p className="ugx-amount text-xs text-kan-navy/60">
                  {ugx(line.unitPrice)}
                </p>
              </div>
              <div className="ml-2 flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Decrease ${line.name}`}
                  onClick={() => onUpdateQty(line.productId, line.qty - 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-kan-navy/10 text-kan-navy active:bg-kan-navy/20"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="ugx-amount w-7 text-center text-sm font-bold text-kan-navy">
                  {line.qty}
                </span>
                <button
                  type="button"
                  aria-label={`Increase ${line.name}`}
                  onClick={() => onUpdateQty(line.productId, line.qty + 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-kan-navy/10 text-kan-navy active:bg-kan-navy/20"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${line.name}`}
                  onClick={() => onRemove(line.productId)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-kan-guava/20 text-kan-navy active:bg-kan-guava/40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {line.pricing&&parsePricing(line.pricing).source!=="catalogue"?<p className="w-full break-words text-sm text-kan-navy">List {ugx(parsePricing(line.pricing).listPrice)} · {parsePricing(line.pricing).source==="promotion"?"Promotion":`Owner price: ${parsePricing(line.pricing).reason}`}</p>:null}
              {canOverride?<details className="w-full text-sm"><summary className="min-h-[44px] cursor-pointer py-3 font-bold">Change price for {line.name}</summary><div className="space-y-2 pb-2"><label className="block">Unit price for {line.name}<input className="input min-h-[44px] w-full" inputMode="numeric" value={prices[line.productId]??String(line.unitPrice)} onChange={e=>setPrices({...prices,[line.productId]:e.target.value})}/></label><label className="block">Reason for {line.name}<input className="input min-h-[44px] w-full" maxLength={160} value={reasons[line.productId]??""} onChange={e=>setReasons({...reasons,[line.productId]:e.target.value})}/></label><div className="flex flex-wrap gap-2"><button className="btn-primary min-h-[44px]" type="button" onClick={()=>onPrice?.(line.productId,Number(prices[line.productId]??line.unitPrice),reasons[line.productId]??"")}>Apply owner price for {line.name}</button><button className="btn-secondary min-h-[44px]" type="button" onClick={()=>onResetPrice?.(line.productId)}>Use list / promotion for {line.name}</button></div></div></details>:null}
            </div>
          ))}
        </div>

        <div className="mb-2.5 flex items-center justify-between border-t border-kan-navy/10 pt-2">
          <span className="text-sm font-semibold text-kan-navy/70">Total</span>
          <span className="ugx-amount text-lg font-bold text-kan-navy">
            {ugx(total)}
          </span>
        </div>

        <button
          type="button"
          onClick={onCharge}
          className="ugx-amount min-h-[48px] w-full rounded-xl bg-kan-navy py-3 text-base font-bold text-kan-white shadow-sm active:opacity-90"
        >
          Charge <span className="text-kan-teal">{ugx(total)}</span>
        </button>
      </div>
    </aside>
  );
}
