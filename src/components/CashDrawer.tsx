"use client";

import { useEffect, useRef, useState } from "react";
import { authorizeDrawer } from "../lib/hardware/drawer";
import { pulseDrawer, type PrinterUsb } from "../lib/hardware/usb-printer";
import { getCurrentUser, getSession } from "../lib/session";

type Sale = { saleId: string; shopId: string; userId: string };

export function CashDrawer({ sale }: { sale?: Sale }) {
  const [owner, setOwner] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef(false);
  const consumed = useRef(false);

  useEffect(() => {
    active.current = true;
    const reset = () => {
      setPin("");
      setMessage("");
      setOwner(false);
      if (!sale) void getCurrentUser().then(user => setOwner(user?.role === "owner")).catch(() => setOwner(false));
    };
    reset();
    window.addEventListener("storage", reset);
    window.addEventListener("kan-session", reset);
    return () => {
      active.current = false;
      window.removeEventListener("kan-session", reset);
      window.removeEventListener("storage", reset);
    };
  }, [sale]);

  async function open() {
    const session = getSession();
    setPin("");
    if (!session) { setMessage("Sign in to the till as owner first."); return; }
    const request = sale ?? { ...session, pin };
    setBusy(true);
    setMessage("");
    try {
      const usb = (navigator as Navigator & {usb?: PrinterUsb}).usb;
      await pulseDrawer(usb, async () => {
        if (!await authorizeDrawer(request)) return false;
        const current = getSession();
        if (!active.current || consumed.current || current?.shopId !== request.shopId ||
            current.userId !== request.userId) return false;
        // Consume before writing. A disconnected printer may already have pulsed.
        if (sale) {
          consumed.current = true;
          setUsed(true);
        }
        return true;
      });
      setMessage("Signal sent. Check the drawer.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check the drawer.");
    } finally {
      setBusy(false);
    }
  }

  if (!sale && !owner) return <p className="mt-2 text-sm font-semibold">Owner sign-in required for no-sale opening.</p>;

  return <div className="my-3 space-y-2 rounded-xl border border-kan-navy/20 bg-white p-3 text-sm text-kan-navy print:hidden">
    {sale ? <p className="font-semibold">Cash sale #{sale.saleId.slice(0, 8).toUpperCase()}</p> :
      <label className="block font-semibold">Owner PIN
        <input className="input mt-1 min-h-11 w-full" type="password" inputMode="numeric"
          autoComplete="off" maxLength={6} value={pin} disabled={busy}
          onChange={e => setPin(e.target.value.replace(/\D/g, ""))} />
      </label>}
    {!used && <button type="button" className="btn-secondary min-h-11"
      disabled={busy || (!sale && pin.length < 4)} onClick={() => void open()}>
      {busy ? "Waiting for printer…" : sale ? "Open cash drawer" : "Open drawer without sale"}
    </button>}
    {message && <p role="status">{message}</p>}
  </div>;
}
