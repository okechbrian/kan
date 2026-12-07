"use client";

import { X } from "lucide-react";
import { KanLogo } from "./brand/KanLogo";
import { DocumentActions } from "./DocumentActions";
import { useEffect, useState } from "react";
import { db } from "../lib/db";
import { getCurrentUser } from "../lib/session";
import { validDocumentLogo } from "../lib/commerce/customer-document";
import { ugx } from "../lib/money";

export interface ReceiptLine {
  name: string;
  qty: number;
  unitPrice: number;
}

export interface ReceiptTender {
  method: string;
  amount: number;
}

export interface ReceiptData {
  saleId: string;
  shopName: string;
  createdAt: string;
  lines: ReceiptLine[];
  tenders: ReceiptTender[];
  total: number;
  status?: string;
}

const TENDER_LABELS: Record<string, string> = {
  cash: "Cash",
  mtn_momo: "MTN MoMo",
  airtel_money: "Airtel Money",
  credit: "Credit (Deni)",
};

/**
 * 80mm thermal-ready receipt preview & print modal.
 * Uses the solid black Kan wordmark per Brand Guidelines v1.0 (min 24mm print).
 */
export function ReceiptModal({
  receipt,
  onClose,
}: {
  receipt: ReceiptData;
  onClose: () => void;
}) {
  const [ready,setReady]=useState(false);
  const [details,setDetails]=useState<{logo?:string;note?:string;customer?:string;deliveryFee?:number}>({});
  useEffect(()=>{
    let active=true;
    async function read(){
      setReady(false);
      setDetails({});
      const session=await getCurrentUser();
      const sale=await db.sales.get(receipt.saleId);
      if(!session || !sale || sale.shop_id!==session.shopId || session.role==="attendant" && sale.user_id!==session.userId)return;
      const [shop,customer]=await Promise.all([db.shops.get(session.shopId),sale.customer_id?db.customers.get(sale.customer_id):undefined]);
      if(active)setDetails({logo:validDocumentLogo(shop?.document_logo)?shop.document_logo:undefined,note:shop?.document_note,customer:customer?.shop_id===session.shopId?customer.name:undefined,deliveryFee:sale.delivery_fee});
    }
    void read().catch(()=>{}).finally(()=>{if(active)setReady(true);});
    return ()=>{active=false;};
  },[receipt.saleId]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-kan-navy/60 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div className="max-h-[90dvh] w-full max-w-[340px] overflow-y-auto rounded-2xl bg-white p-5 text-black shadow-2xl print:max-w-[80mm] print:rounded-none print:p-2 print:shadow-none">
        <div className="mb-3 flex items-center justify-between print:hidden">
          <span className="text-xs font-bold uppercase tracking-wide text-kan-navy/60">
            Receipt preview (80mm)
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="rounded-lg p-1 text-kan-navy/70 hover:bg-kan-navy/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-y border-dashed border-black/40 py-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {details.logo ? <img className="mx-auto mb-2 max-h-16 max-w-full object-contain" src={details.logo} alt="Shop logo"/> : <KanLogo
            variant="black"
            className="mx-auto mb-1.5 h-6 w-auto min-w-[80px]"
          />}
          <p className="text-sm font-bold">{receipt.shopName || "Kan Shop"}</p>
          <p className="text-[11px] text-black/70">
            {receipt.createdAt.slice(0, 16).replace("T", " ")} · #
            {receipt.saleId.slice(0, 8).toUpperCase()}
          </p>
          {details.customer && <p className="break-words text-xs">Customer: {details.customer}</p>}
          {receipt.status === "voided" && (
            <p className="mt-1 text-xs font-bold uppercase">*** VOIDED ***</p>
          )}
        </div>

        <div className="my-3 space-y-1.5 text-xs">
          {receipt.lines.map((line, i) => (
            <div key={i} className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{line.name}</p>
                <p className="ugx-amount text-[11px] text-black/70">
                  {line.qty} × {ugx(line.unitPrice)}
                </p>
              </div>
              <span className="ugx-amount font-bold">
                {ugx(line.qty * line.unitPrice)}
              </span>
            </div>
          ))}
        </div>

        <div className="border-t border-dashed border-black/40 pt-2.5">
          {!!details.deliveryFee && <div className="mb-1 flex items-center justify-between text-sm">
            <span>Delivery fee</span><span>{ugx(details.deliveryFee)}</span>
          </div>}
          <div className="flex items-center justify-between text-sm font-bold">
            <span>TOTAL</span>
            <span className="ugx-amount">{ugx(receipt.total)}</span>
          </div>
          {receipt.tenders.length > 0 && (
            <div className="mt-1.5 space-y-0.5 text-[11px] text-black/80">
              {receipt.tenders.map((t, i) => (
                <div key={i} className="flex justify-between">
                  <span>{TENDER_LABELS[t.method] ?? t.method}</span>
                  <span className="ugx-amount">{ugx(t.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {details.note && <p className="mt-3 whitespace-pre-wrap break-words text-center text-xs">{details.note}</p>}
        <p className="mt-3 text-center text-xs">Powered by Kan (Pwata Inc)</p>
        <div className="mt-4">
          {ready && <DocumentActions key={receipt.saleId} document={{kind:"receipt",id:receipt.saleId,shop:receipt.shopName,date:receipt.createdAt,
            lines:receipt.lines,tenders:receipt.tenders,total:receipt.total,status:receipt.status,...details}}/>}
        </div>
      </div>
    </div>
  );
}
