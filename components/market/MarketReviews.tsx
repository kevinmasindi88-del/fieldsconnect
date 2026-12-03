"use client";

import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export type RatingSummary = { average_rating: number; review_count: number };
type Review = { id: string; rating: number; review_text: string | null; created_at: string };
type Eligible = { transaction_id: string };
const outline = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium";

export function MarketReviews({ listingId, listingTitle, summary, onClose, onSaved }: {
  listingId: string; listingTitle: string; summary?: RatingSummary; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [rating, setRating] = useState(0);
  const [writeup, setWriteup] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function refresh() {
    const client = getSupabaseBrowserClient();
    const [list, completions] = await Promise.all([
      client.from("market_reviews").select("id,rating,review_text,created_at").eq("listing_id", listingId).order("created_at", { ascending: false }),
      client.from("market_reviewable_transactions").select("transaction_id").eq("listing_id", listingId).order("completed_at", { ascending: true }),
    ]);
    if (list.error || completions.error) throw list.error ?? completions.error;
    setReviews((list.data ?? []) as Review[]);
    setEligible((completions.data ?? []) as Eligible[]);
  }

  useEffect(() => {
    let live = true;
    setLoading(true);
    refresh().catch(() => { if (live) setMessage("Could not load reviews. Please reopen this panel."); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [listingId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !eligible.length || rating < 1 || rating > 5) return;
    setBusy(true); setMessage("");
    try {
      const { error } = await getSupabaseBrowserClient().from("market_reviews").insert({
        transaction_id: eligible[0].transaction_id, listing_id: listingId, rating, review_text: writeup.trim() || null,
      });
      if (error) throw error;
      setRating(0); setWriteup("");
      setMessage("Review submitted.");
      try { await Promise.all([refresh(), onSaved()]); } catch { setMessage("Review saved. Reopen the panel to refresh."); setEligible([]); }
    } catch { setMessage("Could not submit your review. Please try again."); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
    <header className="flex items-start justify-between gap-2"><div><h2 className="font-semibold">Reviews</h2><p className="text-sm text-gray-600">{listingTitle}</p></div><button type="button" className={outline} onClick={onClose}>Close</button></header>
    <p className="text-sm font-medium"><span className="text-amber-500" aria-hidden="true">★ </span>{summary?.review_count ? summary.average_rating.toFixed(1) + " (" + summary.review_count + ")" : "No reviews yet"}</p>
    {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
    {loading ? <p className="text-sm text-gray-500">Loading reviews...</p> : <>
      {eligible.length > 0 && <form className="space-y-3 border-t border-gray-100 pt-3" onSubmit={submit}>
        <h3 className="text-sm font-medium">Rate your experience</h3>
        <div role="group" aria-label="Star rating" className="flex gap-1">
          {[1,2,3,4,5].map(star => <button key={star} type="button" aria-label={star + (star === 1 ? " star" : " stars")} aria-pressed={star === rating} className={"min-h-11 min-w-11 rounded-md text-3xl focus-visible:outline " + (star <= rating ? "text-amber-500" : "text-gray-300")} onClick={() => setRating(star)}>{star <= rating ? "★" : "☆"}</button>)}
        </div>
        <AutoResizeTextarea aria-label="Write a review (optional)" placeholder="Write a review (optional)" rows={3} value={writeup} onChange={event => setWriteup(event.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        <button type="submit" disabled={!rating || busy} className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Submitting..." : "Submit review"}</button>
      </form>}
      {reviews.map(review => <article key={review.id} className="space-y-1 border-t border-gray-100 pt-3"><div className="flex items-center justify-between gap-2"><span aria-label={review.rating + " out of 5 stars"} className="text-amber-500">{"★".repeat(review.rating)}<span className="text-gray-300">{"☆".repeat(5-review.rating)}</span></span><time dateTime={review.created_at} className="text-xs text-gray-500">{new Date(review.created_at).toLocaleDateString("en-ZA")}</time></div>{review.review_text && <p className="whitespace-pre-wrap break-words text-sm text-gray-700">{review.review_text}</p>}</article>)}
    </>}
  </section>;
}
