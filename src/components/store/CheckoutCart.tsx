"use client";

import { useRef, useState } from "react";
import { ugx } from "../../lib/money";
import { DELIVERY_BANDS } from "../../lib/store/cart";
import { sharedStorePath, type SharedStoreSource } from "../../lib/channels/social";
import { ShareStoreLink } from "./ShareStoreLink";
import { MAX_CART_LINES, MAX_CART_QUANTITY, type CheckoutProduct, type CheckoutReceipt, type CheckoutRequest } from "../../lib/store/checkout";

export function CheckoutCart({ slug, products, source }: { slug: string; products: CheckoutProduct[]; source?: SharedStoreSource }) {
  const [cart, setCart] = useState<Map<string, number>>(new Map());
  const [phone, setPhone] = useState("");
  const [band, setBand] = useState<string>(DELIVERY_BANDS[0].name);
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null);
  const [pending, setPending] = useState<CheckoutRequest | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const lines = products.filter(product => cart.has(product.id));
  const subtotal = lines.reduce((sum, product) => sum + product.price * cart.get(product.id)!, 0);
  const fee = DELIVERY_BANDS.find(option => option.name === band)!.fee;
  const locked = busy || pending !== null;

  async function send() {
    if (lock.current || !lines.length) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const order = pending ?? {
        slug, key: crypto.randomUUID(), phone, band, source,
        lines: lines.map(product => ({ productId: product.id, quantity: cart.get(product.id)!, expectedPrice: product.price })),
      };
      setPending(order);
      const response = await fetch("/api/store/orders", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(order),
        signal: AbortSignal.timeout(55000), cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status < 500) {
          if (!pending) setPending(null);
          setMessage(result.error || "The shop could not accept this request.");
          return;
        }
        throw new Error("Request outcome unknown");
      }
      if (!result.orderId) throw new Error("Missing receipt");
      setReceipt(result);
      setPending(null);
      setPhone("");
      setCart(new Map());
    } catch {
      setMessage("The shop has not confirmed receipt yet. Retry this same request to avoid a duplicate.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <>
      <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center justify-between gap-2 bg-cream py-2">
        <p className="text-sm font-semibold" aria-live="polite">
          {Array.from(cart.values()).reduce((sum, quantity) => sum + quantity, 0)} in cart
        </p>
        {!!lines.length && <a className="btn-primary min-h-[44px]" href="#checkout-cart">Review cart · {ugx(subtotal)}</a>}
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {products.map(product => (
          <li key={product.id} className="card flex flex-col gap-2 p-4">
            <h2 className="break-words text-lg font-bold text-navy">{product.name}</h2>
            {product.variant && <p className="break-words text-sm text-navy/75">{product.variant}</p>}
            <p className="mt-auto text-lg font-bold text-navy">{ugx(product.price)}</p>
            <p className="break-words text-sm text-navy/75">Per {product.unit}</p>
            <button type="button" className="btn-secondary min-h-[44px]" aria-label={"Add " + product.name + (product.variant ? " " + product.variant : "")}
              disabled={locked || (cart.get(product.id) ?? 0) >= MAX_CART_QUANTITY || (!cart.has(product.id) && lines.length >= MAX_CART_LINES)}
              onClick={() => { setReceipt(null); setCart(old => new Map(old).set(product.id, (old.get(product.id) ?? 0) + 1)); }}>
              Add to cart {cart.has(product.id) && `(${cart.get(product.id)})`}
            </button>
            <ShareStoreLink path={sharedStorePath(slug, product.id)} label="Copy product link" />
          </li>
        ))}
      </ul>
      {receipt && <section className="card mt-6 space-y-2 p-4" role="status">
        <h2 className="text-xl font-bold">Order request received</h2>
        <p className="break-all">Reference {receipt.orderId}</p>
        <a className="btn-secondary min-h-[44px]" href={receipt.trackingPath}>Track this order</a>
        {receipt.reviewPath && <div className="space-y-2">
          <a className="btn-secondary min-h-[44px]" href={receipt.reviewPath}>Private feedback link</a>
          <p className="text-sm">Save this link to leave feedback after delivery. Keep it private.</p>
        </div>}
        <p>Total {ugx(receipt.total)}. The shop will confirm availability and delivery by phone.</p>
      </section>}
      {!!lines.length && <form id="checkout-cart" className="card mt-6 scroll-mt-20 space-y-4 p-4" onSubmit={event => { event.preventDefault(); void send(); }}>
        <h2 className="text-xl font-bold">Your cart</h2>
        <ul className="space-y-2">
          {lines.map(product => <li key={product.id} className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              <span className="break-words">{product.name} {product.variant}</span>
              <select className="input min-h-[44px]" value={cart.get(product.id)} disabled={locked}
                onChange={event => {
                  const quantity = Number(event.target.value);
                  setCart(old => {
                    const next = new Map(old);
                    if (quantity) next.set(product.id, quantity);
                    else next.delete(product.id);
                    return next;
                  });
                }}>
                <option value={0}>Remove</option>
                {Array.from({ length: MAX_CART_QUANTITY }, (_, index) => index + 1).map(quantity =>
                  <option key={quantity} value={quantity}>{quantity}</option>)}
              </select>
            </label>
            <span className="font-bold">{ugx(product.price * cart.get(product.id)!)}</span>
          </li>)}
        </ul>
        <label className="block text-sm font-bold">Delivery area
          <select className="input mt-1 min-h-[44px] w-full" value={band} disabled={locked}
            onChange={event => setBand(event.target.value)}>
            {DELIVERY_BANDS.map(option => <option key={option.name} value={option.name}>{option.name} · {ugx(option.fee)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-bold">Uganda mobile number
          <input className="input mt-1 min-h-[44px] w-full" type="tel" autoComplete="tel" required maxLength={30}
            disabled={locked} value={phone} onChange={event => setPhone(event.target.value)} />
        </label>
        <p className="text-sm">Items {ugx(subtotal)} · Delivery {ugx(fee)}</p>
        <p className="font-bold">Total {ugx(subtotal + fee)}</p>
        <p className="text-sm">The shop uses your number to confirm stock and delivery. No payment is taken here.</p>
        {message && <p role="status" className="text-sm">{message}</p>}
        <button className="btn-primary min-h-[44px]" disabled={busy}>{busy ? "Sending…" : pending ? "Retry same request" : "Send order request"}</button>
      </form>}
    </>
  );
}
