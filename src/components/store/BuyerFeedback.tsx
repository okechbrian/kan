"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_REVIEW_LENGTH } from "../../lib/store/reviews";

type Feedback = { rating: number; comment: string; publicConsent: boolean; withdrawn: boolean };

export function BuyerFeedback({ orderId, proof, eligible, closed, initial }: {
  orderId: string; proof: string; eligible: boolean; closed: boolean; initial: Feedback | null;
}) {
  const [review, setReview] = useState(initial);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [publicConsent, setPublicConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  useEffect(() => setReady(true), []);

  async function send(action: "submit" | "withdraw") {
    if (!ready || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/store/reviews", {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(55000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, proof, action, ...(action === "submit" ? { rating, comment, publicConsent } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save feedback.");
      setReview(action === "withdraw"
        ? { rating: 0, comment: "", publicConsent: false, withdrawn: true }
        : { rating, comment: comment.trim(), publicConsent, withdrawn: false });
      setComment("");
      setConfirm(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save feedback. Try again.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  if (review?.withdrawn) return <p role="status">Your feedback was withdrawn.</p>;
  if (review) return <div className="space-y-3">
    <p className="font-semibold" role="status">Your feedback was received.</p>
    <p>{review.rating} out of 5</p>
    {review.comment && <p className="whitespace-pre-line break-words">{review.comment}</p>}
    <p className="text-sm">{review.publicConsent
      ? "The shop can publish your review anonymously after checking it."
      : "Only the shop owner can see this feedback."}</p>
    {confirm ? <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary min-h-[44px]" disabled={!ready || busy} onClick={() => void send("withdraw")}>Confirm withdrawal</button>
      <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm(false)}>Keep feedback</button>
    </div> : <button type="button" className="btn-secondary min-h-[44px]" disabled={!ready} onClick={() => setConfirm(true)}>Withdraw feedback</button>}
    {message && <p role="alert" className="text-sm">{message}</p>}
  </div>;

  if (!eligible) return <div className="space-y-3">
    <p>{closed ? "This order is no longer eligible for feedback." : "Feedback opens after the shop completes delivery. Keep this link for later."}</p>
    {!closed && <a className="btn-secondary min-h-[44px]" href="">Check delivery status</a>}
  </div>;

  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void send("submit"); }}>
    <fieldset disabled={!ready || busy}>
      <legend className="mb-2 font-bold">How was your order?</legend>
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map(value => <label key={value} className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-navy/20 px-2 has-[:checked]:bg-teal-soft">
          <input className="mr-1" type="radio" name="rating" required value={value} checked={rating === value}
            onChange={() => setRating(value)} aria-label={value + " out of 5"} />{value}
        </label>)}
      </div>
    </fieldset>
    <label className="block text-sm font-bold">Comment (optional)
      <textarea className="input mt-1 w-full" rows={4} maxLength={MAX_REVIEW_LENGTH} value={comment} disabled={!ready || busy}
        onChange={event => setComment(event.target.value)} />
    </label>
    <label className="flex min-h-[44px] items-center gap-2 text-sm">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={publicConsent} disabled={!ready || busy}
        onChange={event => setPublicConsent(event.target.checked)} />
      Allow the shop to publish this review anonymously
    </label>
    <p className="text-sm text-navy/75">Leave out names, contact details and order numbers. Feedback is private unless you opt in and the shop approves it.</p>
    {message && <p role="alert" className="text-sm">{message}</p>}
    <button className="btn-primary min-h-[44px]" disabled={!ready || busy || !rating}>{busy ? "Sending…" : "Send feedback"}</button>
  </form>;
}
