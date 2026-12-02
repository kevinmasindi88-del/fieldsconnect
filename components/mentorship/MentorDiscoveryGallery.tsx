"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { MentorRating, type MentorRatingSummary } from "@/components/mentorship/MentorRating";

type Member = {
  id: string;
  display_name: string;
  field: string | null;
  role_type: string;
  avatar_url: string | null;
  mentor_available: boolean;
  profile_visibility: string;
};
type Settings = {
  mentor_id: string;
  is_accepting_requests: boolean;
  accepts_3_month: boolean;
  accepts_6_month: boolean;
  accepts_1_year: boolean;
  accepts_ongoing: boolean;
};
type Offer = { mentor_id: string; duration: string; payment_mode: string; is_active: boolean; };
type Mentor = Member & { free: boolean; paid: boolean; rating: MentorRatingSummary | null };
const PAGE_SIZE = 50;
const GROUP_SIZE = 4;
const ROTATION_MS = 18000;
const DURATIONS = [
  ["accepts_3_month", "3_months"],
  ["accepts_6_month", "6_months"],
  ["accepts_1_year", "1_year"],
  ["accepts_ongoing", "ongoing"],
] as const;

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Use the same privacy-filtered discovery API as Find mentors. Add only
// public connected/pending identities returned by its restricted card API.
async function fetchMentors(viewerId: string, connectedIdsKey: string, offset: number, paidEnabled: boolean) {
  const supabase = getSupabaseBrowserClient();
  const ids = connectedIdsKey.split(",").filter(Boolean);
  const tasks = [];
  // Connected public mentors participate in the first page of each round.
  if (offset === 0) {
    for (let i = 0; i < ids.length; i += 100) {
      tasks.push(supabase.rpc("get_discoverable_member_cards", { target_ids: ids.slice(i, i + 100) }));
    }
  }
  const [search, ...connected] = await Promise.all([
    supabase.rpc("search_people_discoverable", {
      search_term: "", role_filter: "all", mentor_filter: "mentors",
      result_limit: PAGE_SIZE, result_offset: offset,
    }),
    ...tasks,
  ]);
  if (search.error) throw search.error;
  for (const result of connected) if (result.error) throw result.error;
  const members = new Map<string, Member>();
  for (const member of [...(search.data ?? []), ...connected.flatMap((r) => r.data ?? [])] as Member[]) {
    if (member.id !== viewerId && member.mentor_available && member.profile_visibility === "public") members.set(member.id, member);
  }
  const candidates = [...members.values()];
  const hasNext = (search.data ?? []).length === PAGE_SIZE && offset < 10000;
  const mentors: Mentor[] = [];
  // Existing rating RPC accepts at most 100 IDs; bound every data query.
  for (let i = 0; i < candidates.length; i += 50) {
    const batch = candidates.slice(i, i + 50);
    const targetIds = batch.map((p) => p.id);
    const [settingsResult, offersResult, ratingsResult] = await Promise.all([
      supabase.from("mentor_profiles").select("mentor_id,is_accepting_requests,accepts_3_month,accepts_6_month,accepts_1_year,accepts_ongoing").in("mentor_id", targetIds),
      supabase.from("mentorship_payment_offers").select("mentor_id,duration,payment_mode,is_active").in("mentor_id", targetIds),
      supabase.rpc("get_mentor_rating_summaries", { target_mentor_ids: targetIds }),
    ]);
    if (settingsResult.error) throw settingsResult.error;
    if (offersResult.error) throw offersResult.error;
    const settings = new Map(((settingsResult.data ?? []) as Settings[]).map((s) => [s.mentor_id,s]));
    const offers = (offersResult.data ?? []) as Offer[];
    const ratings = new Map(((ratingsResult.data ?? []) as MentorRatingSummary[]).map((r) => [r.mentor_id, r]));
    for (const member of batch) {
      const setting = settings.get(member.id);
      if (!setting?.is_accepting_requests) continue;
      const memberOffers = offers.filter((o) => o.mentor_id === member.id);
      let free = false;
      let paid = false;
      for (const [key, duration] of DURATIONS) {
        if (!setting[key]) continue;
        const offer = memberOffers.find((o) => o.duration === duration && o.is_active);
        // Match the profile request form: no offers means legacy free;
        // missing/inactive configured duration is not available.
        if (!offer) { if (memberOffers.length === 0) free = true; continue; }
        if (offer.payment_mode === "free") free = true;
        if (offer.payment_mode === "paid" && paidEnabled) paid = true;
      }
      if (free || paid) mentors.push({ ...member, free, paid, rating: ratings.get(member.id) ?? null });
    }
  }
  return { mentors: shuffle(mentors), hasNext };
}

export function MentorDiscoveryGallery({ viewerId, connectedIdsKey, paidEnabled, searchActive }: {
  viewerId: string; connectedIdsKey: string; paidEnabled: boolean; searchActive: boolean;
}) {
  const [deck, setDeck] = useState<Mentor[]>([]);
  const [index, setIndex] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reload, setReload] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const nextOffset = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true);
  }, []);

  useEffect(() => {
    setOffset(0);
    nextOffset.current = 0;
  }, [viewerId, connectedIdsKey, paidEnabled]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setDeck([]);
    setIndex(0);
    void fetchMentors(viewerId, connectedIdsKey, offset, paidEnabled).then((result) => {
      if (cancelled) return;
      setDeck(result.mentors);
      setHasNext(result.hasNext);
      nextOffset.current = result.hasNext ? offset + PAGE_SIZE : 0;
      // Empty page can occur when discovered mentors are no longer accepting.
      // Continue through later pages rather than showing an erroneous empty state.
      if (!result.mentors.length && result.hasNext) setOffset(offset + PAGE_SIZE);
    }).catch(() => {
      if (!cancelled) { setFailed(true); setHasNext(false); }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [viewerId, connectedIdsKey, paidEnabled, offset, reload]);

  const advance = useCallback(() => {
    if (loading || failed) return;
    scroller.current?.scrollTo({ left: 0, behavior: "auto" });
    if (index + GROUP_SIZE < deck.length) {
      setIndex(index + GROUP_SIZE);
      return;
    }
    if (hasNext || offset !== 0) {
      setOffset(nextOffset.current);
      return;
    }
    // New shuffled round; refresh live eligibility and ratings.
    setReload((n) => n + 1);
  }, [loading, failed, index, deck.length, hasNext, offset]);

  useEffect(() => {
    if (paused || hovered || focused || searchActive || loading || failed || (deck.length <= GROUP_SIZE && !hasNext && offset === 0)) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) advance();
    }, ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, searchActive, loading, failed, deck.length, hasNext, offset, advance]);

  const visible = deck.slice(index, index + GROUP_SIZE);
  const canShuffle = deck.length > 1 || hasNext || offset !== 0;

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-gradient-to-br from-sky-50 via-white to-blue-50 p-3 sm:p-4"
      aria-label="Discover mentors" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">Discover mentors</h3>
          <p className="text-xs text-slate-600">Explore people who can help you grow</p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" disabled={loading || !canShuffle} onClick={advance}
            aria-label="Shuffle mentors" title="Shuffle mentors"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-200 bg-white text-blue-700 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-40">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h3c4 0 6 12 11 12h4m-4-4 4 4-4 4M3 18h3c1.4 0 2.5-1.4 3.6-3.5m4.8-5C15.5 7.3 16.6 6 18 6h3m-4-4 4 4-4 4"/></svg>
          </button>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Resume mentor rotation" : "Pause mentor rotation"} title={paused ? "Resume rotation" : "Pause rotation"} aria-pressed={paused}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-600">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paused ? <path d="m8 5 12 7-12 7z"/> : <><path d="M9 5v14M15 5v14"/></>}</svg>
          </button>
        </div>
      </div>
      {loading ? <p className="py-5 text-sm text-slate-600">Finding mentors…</p>
        : failed ? <button type="button" onClick={() => setReload((n) => n + 1)} className="rounded-lg border bg-white px-3 py-2 text-sm">Retry mentor discovery</button>
        : visible.length === 0 ? <div className="grid gap-2"><p className="py-2 text-sm text-slate-600">No public mentors are currently available to show here.</p><button type="button" onClick={() => { if (offset !== 0) setOffset(0); else setReload((n) => n + 1); }} className="w-fit rounded-lg border bg-white px-3 py-2 text-sm">Refresh</button></div>
        : <div ref={scroller} className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain pb-2 sm:gap-3" onTouchStart={() => setPaused(true)} aria-label="Mentor profiles">
          {visible.map((mentor) => (
            <article key={mentor.id} className="flex w-[148px] shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:w-[176px] lg:w-[calc((100%-2.25rem)/4)]">
              <Link href={`/profile/${mentor.id}?from=mentorships`} className="flex min-h-[108px] items-center justify-center bg-gradient-to-br from-sky-100 via-blue-50 to-indigo-100 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600" aria-label={`View ${mentor.display_name}'s profile`}>
                <ProfileAvatar avatarPath={mentor.avatar_url} displayName={mentor.display_name} size={84}/>
              </Link>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <Link href={`/profile/${mentor.id}?from=mentorships`} className="line-clamp-2 min-h-[2.5rem] break-words text-sm font-semibold leading-5 text-slate-900 hover:underline">{mentor.display_name}</Link>
                <p className="line-clamp-2 min-h-[2rem] break-words text-xs leading-4 text-slate-600">{mentor.field || mentor.role_type}</p>
                <MentorRating summary={mentor.rating} mentorId={mentor.id} mentorName={mentor.display_name} className="text-xs"/>
                <div className="flex flex-wrap gap-1">
                  {mentor.free && <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">Free</span>}
                  {mentor.paid && <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-medium text-blue-700">Paid</span>}
                </div>
                <Link href={`/profile/${mentor.id}?from=mentorships#mentorship-request`} className="mt-auto flex min-h-9 items-center justify-center rounded-lg border border-blue-200 px-2 py-2 text-center text-xs font-semibold text-blue-700 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600">View mentor</Link>
              </div>
            </article>
          ))}
        </div>}
    </section>
  );
}
