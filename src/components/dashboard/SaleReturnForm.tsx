"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { db } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken, syncNow } from "../../lib/sync";
import { setSyncProof } from "../../lib/sync-proof";
import { refundMethods } from "../../lib/commerce/sale-returns";
import { ugx } from "../../lib/money";
import { generateId } from "../../lib/uuid";

const labels = {
  cash:"Cash from original cash tender",
  mtn_momo:"MTN MoMo sent externally",
  airtel_money:"Airtel Money sent externally",
  credit:"Unpaid credit to reduce",
  collected_credit_cash:"Collected credit repaid in cash",
};

type ReturnView = {
  sale:{ status:string; customer:{ name:string;balance:number }|null; tenders:{method:string;amount:number}[];
    sale_lines:{ id:string;qty:number;unit_price:number;batch_id:string|null;product:{name:string} }[] };
  returns:{id:string;reason:string;createdAt:string;total:number;lines:{lineId:string;qty:number}[];refunds:Record<string,number>}[];
};

export function SaleReturnForm({ saleId, shopId, onPosted }: {saleId:string;shopId:string;onPosted:()=>Promise<void>}) {
  const [view,setView] = useState<ReturnView>();
  const [quantities,setQuantities] = useState<Record<string,string>>({});
  const [amounts,setAmounts] = useState<Record<string,string>>({});
  const [reason,setReason] = useState("");
  const [reference,setReference] = useState("");
  const [pin,setPin] = useState("");
  const [received,setReceived] = useState(false);
  const [externalConfirmed,setExternalConfirmed] = useState(false);
  const [creditReviewed,setCreditReviewed] = useState(false);
  const [pending,setPending] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const lock = useRef(false);
  const key = "kan-return:" + shopId + ":" + saleId;
  const load = useCallback(async () => {
    try {
      await ownerContext(shopId);
      const response = await fetch("/api/platform/sale-returns?" + new URLSearchParams({shop:shopId,sale:saleId}),{cache:"no-store"});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load original sale");
      setView(data);
      setPending(!!sessionStorage.getItem(key));
    } catch (error) {
      setView(undefined);
      setMessage(error instanceof Error ? error.message : "Could not load original sale");
    }
  },[shopId,saleId,key]);

  useEffect(()=>{void load();},[load]);
  const lines = view?.sale.sale_lines ?? [];
  const selected = lines.flatMap(line => Number(quantities[line.id]) > 0 ? [{lineId:line.id,qty:Number(quantities[line.id])}] : []);
  const total = lines.reduce((sum,line)=>sum + Number(quantities[line.id] || 0)*line.unit_price,0);

  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    let posted = false;
    try {
      const owner = await ownerContext(shopId);
      const token = getDeviceToken();
      if (!token || !navigator.onLine) throw new Error("Connect this branch's paired till first");
      if (!/^\d{4,6}$/.test(pin)) throw new Error("Enter the current owner PIN");
      if (await db.outbox.filter(row=>row.synced_at===null).count()) throw new Error("Sync pending till work before posting a return");
      const saved = sessionStorage.getItem(key);
      const refunds = Object.fromEntries(refundMethods.map(method=>[method,Number(amounts[method] || 0)]));
      const cashRefund = refunds.cash || refunds.collected_credit_cash;
      const shifts = !saved && cashRefund ? await db.shifts.where("[shop_id+status]").equals([shopId,"open"]).toArray() : [];
      const ownShifts = shifts.filter(shift=>shift.user_id===owner.userId);
      const shift = ownShifts.length===1 ? ownShifts[0] : shifts.length===1 ? shifts[0] : undefined;
      if (!saved && cashRefund && shifts.length>1 && !shift) throw new Error("Identify a single current till shift before refunding cash");
      if (!saved && (refunds.cash || refunds.collected_credit_cash) && !shift) throw new Error("Open and sync this till before refunding cash");
      const command = saved ? JSON.parse(saved) : {
        id:generateId(),shopId,saleId,shiftId:shift?.id,reason,lines:selected,refunds,received,
        externalConfirmed,externalReference:reference,creditReviewed,reviewedBalance:view?.sale.customer?.balance ?? 0,
      };
      sessionStorage.setItem(key,JSON.stringify(command));
      setPending(true);
      const response = await fetch("/api/platform/sale-returns",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer " + token},
        body:JSON.stringify({...command,actor:{id:owner.userId,pin}}),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 400 || response.status === 409) {
          sessionStorage.removeItem(key);
          setPending(false);
        }
        throw new Error(data.error ?? "Could not record return");
      }
      posted = true;
      sessionStorage.removeItem(key);
      setPending(false);
      setQuantities({});
      setAmounts({});
      setReason("");
      setReference("");
      setReceived(false);
      setExternalConfirmed(false);
      setCreditReviewed(false);
      const current = await ownerContext(shopId);
      if (current.userId !== owner.userId || getDeviceToken() !== token) throw new Error("Owner access changed");
      setSyncProof({id:owner.userId,shopId,pin});
      await syncNow();
      if (!await db.stock_movements.where("shop_id").equals(shopId).filter(row=>row.id.startsWith("ret:" + command.id + ":")).count()) {
        throw new Error("Sync this till to download the return");
      }
      await onPosted();
      setMessage("Return recorded. Refunded value " + ugx(data.total));
    } catch(error) {
      setMessage((posted ? "Return recorded on the server. " : "") + (error instanceof Error ? error.message : "Retry the saved return"));
    } finally {
      await load();
      setPin("");
      setBusy(false);
      lock.current = false;
    }
  }

  const disabled = busy || pending;
  return <section className="space-y-4 rounded-xl border border-navy/20 p-4">
    <h2 className="text-lg font-bold">Return items and record refund</h2>
    {message && <p role="status">{message}</p>}
    {!view && <button className="btn-secondary" onClick={()=>void load()}>Load original sale</button>}
    {view && <>
      <ul className="space-y-2">
        {view.returns.map(event=><li key={event.id} className="break-words text-sm">
          {event.createdAt.slice(0,10)} · {ugx(event.total)} · {event.reason}
          <ul>{refundMethods.filter(method=>event.refunds[method]>0).map(method=><li key={method}>{labels[method]} · {ugx(event.refunds[method])}</li>)}</ul>
        </li>)}
      </ul>
      {(view.sale.status === "completed" || pending) && <>
        <p className="text-sm">Choose the items physically received. Refunds use the original prices and tender limits. Cash refunds count against the current till shift.</p>
        <fieldset disabled={disabled} className="space-y-3">
          {lines.map((line,index)=>{
            const returned = view.returns.flatMap(event=>event.lines).filter(item=>item.lineId===line.id).reduce((sum,item)=>sum+item.qty,0);
            const remaining = line.qty-returned;
            return <label key={line.id} className="block break-words">
              {line.product.name} · Line {index+1} · {ugx(line.unit_price)} · {remaining} available
              {line.batch_id && <span className="block text-sm">Original batch {line.batch_id}</span>}
              <input className="input block min-h-11 w-full" aria-label={"Return quantity for " + line.product.name + " line " + (index+1)}
                type="number" min={0} max={remaining} step={1} disabled={!remaining} value={quantities[line.id] ?? ""}
                onChange={event=>setQuantities({...quantities,[line.id]:event.target.value})}/>
            </label>;
          })}
          <p className="font-bold">Returned value {ugx(total)}</p>
          {refundMethods.map(method=>{
            const originalMethod = method === "collected_credit_cash" ? "credit" : method;
            const original = view.sale.tenders.filter(tender=>tender.method===originalMethod).reduce((sum,tender)=>sum+tender.amount,0);
            if (!original) return null;
            const used = view.returns.reduce((sum,event)=>sum+event.refunds[originalMethod]+(originalMethod==="credit"?event.refunds.collected_credit_cash:0),0);
            return <label key={method} className="block">{labels[method]} (UGX) · {ugx(original-used)} remaining
              <input className="input block min-h-11 w-full" type="number" min={0} max={original-used} step={1}
                value={amounts[method] ?? ""} onChange={event=>setAmounts({...amounts,[method]:event.target.value})}/>
            </label>;
          })}
          {view.sale.customer && view.sale.tenders.some(t=>t.method==="credit") && <label className="flex gap-2">
            <input type="checkbox" checked={creditReviewed} onChange={event=>setCreditReviewed(event.target.checked)}/>
            I reviewed collections and confirmed how much of this sale is unpaid. Current customer deni: {ugx(view.sale.customer.balance)}.
          </label>}
          {(Number(amounts.mtn_momo)>0 || Number(amounts.airtel_money)>0) && <>
            <label className="block">External MoMo refund reference
              <input className="input block min-h-11 w-full" maxLength={160} value={reference} onChange={event=>setReference(event.target.value)}/>
            </label>
            <label className="flex gap-2"><input type="checkbox" checked={externalConfirmed} onChange={event=>setExternalConfirmed(event.target.checked)}/>I confirmed that the MoMo refund was sent externally.</label>
          </>}
          <label className="block">Reason<input className="input block min-h-11 w-full" maxLength={160} value={reason} onChange={event=>setReason(event.target.value)}/></label>
          <label className="flex gap-2"><input type="checkbox" checked={received} onChange={event=>setReceived(event.target.checked)}/>I have received these goods back into stock.</label>
        </fieldset>
        <label className="block">Current owner PIN<input className="input block min-h-11 w-full" value={pin} onChange={event=>setPin(event.target.value)} type="password" inputMode="numeric" autoComplete="off" maxLength={6}/></label>
        <button className="btn-primary" disabled={busy || (!pending && (!received || !selected.length || !reason.trim()))} onClick={()=>void submit()}>
          {pending ? "Retry saved return" : "Record return and refund"}
        </button>
      </>}
    </>}
  </section>;
}
