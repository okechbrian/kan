"use client";

import { useEffect, useRef, useState } from "react";
import type { CustomerDocument } from "../lib/commerce/customer-document";
import { db } from "../lib/db";
import { getCurrentUser } from "../lib/session";
import { receiptBytes, thermalReceipt } from "../lib/hardware/escpos";
import { sendToPrinter, type PrinterUsb } from "../lib/hardware/usb-printer";

export function ThermalPrint({ receipt }: { receipt?: CustomerDocument }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function authorize() {
    if (!receipt) return active.current;
    const user = await getCurrentUser();
    const sale = await db.sales.get(receipt.id);
    return !!(active.current && user && sale && sale.shop_id === user.shopId &&
      (user.role === "owner" || sale.user_id === user.userId) &&
      sale.total === receipt.total && sale.status === (receipt.status ?? "completed"));
  }

  async function print() {
    setPending(true);
    setMessage("");
    try {
      const data = receipt ? thermalReceipt(receipt) : receiptBytes([
        "KAN - PRINTER TEST", "80 mm ESC/POS", "123456789012345678901234567890123456789012",
        "Sample total: UGX 5,000", "TEST ONLY - NO SALE"
      ]);
      const usb = (navigator as Navigator & {usb?: PrinterUsb}).usb;
      await sendToPrinter(usb, data, authorize);
      setMessage("Sent to the printer. Check the paper before printing again.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check the printer before trying again.");
    } finally {
      setPending(false);
    }
  }

  return <div className="mt-2 print:hidden">
    <button type="button" className="btn-secondary min-h-11" disabled={pending} onClick={() => void print()}>
      {pending ? "Waiting for printer…" : receipt ? "Print via USB" : "Print test slip"}
    </button>
    <p className="mt-1 text-xs text-ink/80">Choose an 80 mm ESC/POS printer only. USB prints text without images.</p>
    {message && <p role="status" className="mt-2 text-sm font-semibold">{message}</p>}
  </div>;
}
