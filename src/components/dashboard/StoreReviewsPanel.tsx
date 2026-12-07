"use client";

import { useState } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken } from "../../lib/sync";

type Review = {
  id: string;
  rating: number;
  comment: string;
  approved: boolean;
  public_consent: boolean;
  reviewed_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
  revision: number;
  order_id: string;
  eligible: boolean;
};
type ReviewList = { reviews: Review[]; next: string | null };
type Action = { review: Review; value: "approve" | "hide" };

export function StoreReviewsPanel({ shopId }: { shopId: string }) {
  const [list, setList] = useState<ReviewList | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function request<T>(query: string, options?: RequestInit): Promise<T> {
    const response = await fetch("/api/platform/store-reviews" + query, {
      cache: "no-store", signal: AbortSignal.timeout(55000), ...options,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load or update customer feedback.");
    return data;
  }

  async function load(cursor?: string) {
    setBusy(true);
    setMessage("");
    try {
      await ownerContext(shopId);
      const query = "?" + new URLSearchParams({ shop: shopId, ...(cursor ? { cursor } : {}) });
      const loaded = await request<ReviewList>(query);
      setList(old => cursor && old ? { ...loaded, reviews: [...old.reviews, ...loaded.reviews] } : loaded);
    } catch (error) {
      setList(null);
      setAction(null);
      setMessage(error instanceof Error ? error.message : "Could not load customer feedback.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!action || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext(shopId);
      const device = getDeviceToken();
      if (!device) throw new Error("Use the paired branch till.");
      if (!/^\d{4,6}$/.test(pin)) throw new Error("Enter the current owner PIN.");
      const { approved } = await request<{ approved: boolean }>("", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ shopId, reviewId: action.review.id, revision: action.review.revision,
          action: action.value, actor: { id: actor.userId, pin } }),
      });
      setList(old => old ? { ...old, reviews: old.reviews.map(review => review.id === action.review.id
        ? { ...review, approved, reviewed_at: new Date().toISOString(), revision: review.revision + 1 } : review) } : old);
      setAction(null);
      setMessage(approved ? "Review published." : "Feedback kept private.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update customer feedback.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  return <section id="store-reviews" className="space-y-3 scroll-mt-6" aria-label="Customer feedback">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold text-navy">Customer feedback</h2>
      <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void load()}>
        {list ? "Refresh feedback" : "Load feedback"}
      </button>
    </div>
    <p className="text-sm">Approve only comments the buyer agreed to publish. Check for personal details first.</p>
    {message && <p className="text-sm" role="status">{message}</p>}
    {list && !list.reviews.length && <p className="card p-4 text-sm">Feedback for delivered online orders appears here.</p>}
    {list?.reviews.map(review => <article className="card space-y-3 p-4" key={review.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-bold">{review.withdrawn_at ? "Withdrawn by buyer" : review.rating + " out of 5"}</p>
        {!review.withdrawn_at && <p className="text-sm">
          {review.approved && review.eligible ? "Published" : !review.public_consent ? "Private feedback" : review.reviewed_at ? "Hidden" : "Awaiting moderation"}
        </p>}
      </header>
      <p className="break-all text-sm text-navy/75">Order {review.order_id}</p>
      {!review.withdrawn_at && <>
        {review.comment && <p className="whitespace-pre-line break-words text-sm">{review.comment}</p>}
        {!review.eligible && <p className="text-sm">This order is no longer eligible for publication.</p>}
        <div className="flex flex-wrap gap-2">
          {review.public_consent && review.eligible && !review.approved && <button type="button" className="btn-primary min-h-[44px]" disabled={busy}
            onClick={() => { setAction({ review, value: "approve" }); setPin(""); }}>Approve public review</button>}
          {(review.approved || !review.reviewed_at) && <button type="button" className="btn-secondary min-h-[44px]" disabled={busy}
            onClick={() => { setAction({ review, value: "hide" }); setPin(""); }}>
            {review.approved ? "Hide review" : "Keep feedback private"}
          </button>}
        </div>
        {action?.review.id === review.id && <form className="max-w-sm space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
          <label className="block text-sm font-bold">Review moderation PIN
            <input className="input mt-1 min-h-[44px] w-full" type="password" autoComplete="off" inputMode="numeric"
              required maxLength={6} value={pin} disabled={busy} onChange={event => setPin(event.target.value)} />
          </label>
          <button className="btn-primary min-h-[44px]" disabled={busy}>{action.value === "approve" ? "Publish review" : "Confirm private feedback"}</button>
          <button type="button" className="btn-secondary ml-2 min-h-[44px]" disabled={busy} onClick={() => { setAction(null); setPin(""); }}>Back</button>
        </form>}
      </>}
    </article>)}
    {list?.next && <button type="button" disabled={busy} className="btn-secondary min-h-[44px]"
      onClick={() => void load(list.next!)}>Load older feedback</button>}
  </section>;
}
