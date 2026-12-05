"use client";

import { usePrivateMediaUrl } from "@/lib/media/private-media";
import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { MarketReviews, type RatingSummary } from "@/components/market/MarketReviews";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Kind = "service" | "product";
type Listing = { id: string; owner_id: string; skill_id: string | null; kind: Kind; title: string; description: string; price_minor: number | null; image_path: string | null; created_at: string };
type Skill = { id: string; name: string };
type Filter = "all" | Kind;
const bucket = "market-listing-images";
const columns = "id,owner_id,skill_id,kind,title,description,price_minor,image_path,created_at";
const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const control = "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";
const secondary = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50";
const primary = "rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

export function MarketWorkflow() {
  const [access, setAccess] = useState<"loading" | "allowed" | "denied" | "error">("loading");
  const [userId, setUserId] = useState("");
  const [listings, setListings] = useState<Listing[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("service");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [skillId, setSkillId] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (photoPreview) return () => URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [demoStep, setDemoStep] = useState<"details" | "payment" | "complete" | null>(null);
  const [demoMethod, setDemoMethod] = useState("Card");
  const [demoNote, setDemoNote] = useState("");

  function resetDemo() { setDemoStep(null); setDemoMethod("Card"); setDemoNote(""); }
  const [ratings, setRatings] = useState<Record<string, RatingSummary>>({});
  const [reviewsFor, setReviewsFor] = useState<string | null>(null);

  async function loadRatings() {
    const { data, error } = await getSupabaseBrowserClient().from("market_listing_ratings").select("listing_id,average_rating,review_count");
    if (error) throw error;
    const next: Record<string, RatingSummary> = {};
    for (const row of data ?? []) next[row.listing_id] = { average_rating: Number(row.average_rating), review_count: Number(row.review_count) };
    setRatings(next);
  }

  async function loadListings() {
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.from("market_listings").select(columns).order("created_at", { ascending: false });
    if (error) throw error;
    const rows = (data ?? []) as Listing[];
    const owners = [...new Set(rows.map(row => row.owner_id))];
    const profileResult = owners.length ? await supabase.from("profiles").select("id,display_name").in("id", owners) : null;
    const people: Record<string, string> = {};
    for (const person of profileResult?.data ?? []) people[person.id] = person.display_name ?? "Member";
    setListings(rows);
    setNames(people);
    try { await loadRatings(); } catch { setRatings({}); }
  }

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) { setAccess("error"); return; }
    const supabase = getSupabaseBrowserClient();
    async function start() {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) { if (active) setAccess("denied"); return; }
        const id = auth.user.id;
        const { data: membership, error } = await supabase.from("market_preview_members").select("profile_id").eq("profile_id", id).maybeSingle();
        if (error) throw error;
        if (!active) return;
        if (!membership) { setAccess("denied"); return; }
        setUserId(id);
        const { data: skillRows } = await supabase.from("skills").select("id,name").eq("profile_id", id).is("deleted_at", null).order("name");
        if (!active) return;
        setSkills((skillRows ?? []) as Skill[]);
        await loadListings();
        if (active) setAccess("allowed");
      } catch { if (active) setAccess("error"); }
    }
    void start();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") { setAccess("denied"); setListings([]); setNames({}); setUserId(""); setRatings({}); setReviewsFor(null); setSelected(null); resetDemo(); }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  function openForm(row?: Listing) {
    setEditing(row ?? null);
    setKind(row?.kind ?? "service");
    setTitle(row?.title ?? "");
    setDescription(row?.description ?? "");
    setPrice(row?.price_minor == null ? "" : String(row.price_minor / 100));
    setSkillId(row?.skill_id ?? "");
    resetPhoto();
    setMessage("");
    setFormOpen(true);
  }

  function resetPhoto() {
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoRemoved(false);
    setPhotoError("");
    if (photoInput.current) photoInput.current.value = "";
  }

  function choosePhoto(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      setPhotoError("Choose a JPG, PNG or WebP image up to 10 MB.");
      return;
    }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoRemoved(false);
    setPhotoError("");
  }

  function deletePhoto() {
    resetPhoto();
    setPhotoRemoved(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || access !== "allowed") return;
    if (!title.trim()) { setMessage("Enter a listing title."); return; }
    const amount = price.trim() === "" ? null : Math.round(Number(price) * 100);
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0)) { setMessage("Enter a valid price."); return; }
    if (photo && (!["image/jpeg","image/png","image/webp"].includes(photo.type) || photo.size > 10 * 1024 * 1024)) {
      setMessage("Choose a JPG, PNG or WebP image up to 10 MB."); return;
    }
    setBusy(true); setMessage("");
    const supabase = getSupabaseBrowserClient();
    let uploaded: string | null = null;
    let saved = false;
    try {
      if (photo) {
        const ext = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
        const path = userId + "/" + crypto.randomUUID() + "." + ext;
        const { error } = await supabase.storage.from(bucket).upload(path, photo, { contentType: photo.type });
        if (error) throw error;
        uploaded = path;
      }
      const payload = { kind, title: title.trim(), description: description.trim(), price_minor: amount, skill_id: skillId || null, image_path: uploaded ?? (photoRemoved ? null : editing?.image_path ?? null), updated_at: new Date().toISOString() };
      const result = editing
        ? await supabase.from("market_listings").update(payload).eq("id", editing.id).eq("owner_id", userId).select("id").single()
        : await supabase.from("market_listings").insert(payload).select("id").single();
      if (result.error) throw result.error;
      saved = true;
      if ((uploaded || photoRemoved) && editing?.image_path) await supabase.storage.from(bucket).remove([editing.image_path]);
      setFormOpen(false); setEditing(null); resetPhoto();
      await loadListings();
      setMessage("Listing saved.");
    } catch {
      if (uploaded && !saved) await supabase.storage.from(bucket).remove([uploaded]);
      setMessage(saved ? "Listing saved, but the feed could not refresh. Reload the page." : "Could not save the listing. Please try again.");
    } finally { setBusy(false); }
  }

  async function remove(row: Listing) {
    if (busy || !window.confirm("Delete this listing?")) return;
    setBusy(true); setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.from("market_listings").delete().eq("id", row.id).eq("owner_id", userId);
      if (error) throw error;
      if (row.image_path) await supabase.storage.from(bucket).remove([row.image_path]);
      setSelected(null); setReviewsFor(null); resetDemo(); await loadListings();
    } catch { setMessage("Could not delete the listing. Please try again."); }
    finally { setBusy(false); }
  }

  const currentPhotoPath = photoRemoved ? null : editing?.image_path;
  const existingPhoto = usePrivateMediaUrl(bucket, formOpen && !photoPreview ? currentPhotoPath : null);
  const displayedPhoto = photoPreview ?? existingPhoto;
  const hasPhoto = Boolean(photo || currentPhotoPath);
  const visible = listings.filter(row => (filter === "all" || row.kind === filter) && (!mine || row.owner_id === userId) && (row.title + " " + row.description).toLowerCase().includes(query.trim().toLowerCase()));
  const detail = listings.find(row => row.id === selected);
  const reviewListing = listings.find(row => row.id === reviewsFor);
  if (access !== "allowed") return <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-gray-600">{access === "loading" ? "Loading Kiosk..." : access === "error" ? "Kiosk could not load. Please refresh." : <>Kiosk is not available for this account. <Link className="underline" href="/profile">Back to profile</Link></>}</div>;

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-950">Kiosk<span aria-hidden="true" className="mt-1 block h-1 w-9 rounded-full bg-blue-600" /></h1>
        <button type="button" className={primary} onClick={() => openForm()}>+ Create listing</button>
      </header>
      <input aria-label="Search Kiosk" className={control} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search products and services" />
      <div className="flex flex-wrap items-center gap-2">
        {([["all","All"],["service","Hire"],["product","Buy"]] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={filter === value ? primary : secondary}>{label}</button>)}
        <button type="button" aria-pressed={mine} onClick={() => setMine(!mine)} className={mine ? primary : secondary}>My listings</button>
      </div>
      {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
      {formOpen && <form onSubmit={save} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between"><h2 className="font-semibold">{editing ? "Edit listing" : "Create listing"}</h2><button type="button" className={secondary} disabled={busy} onClick={() => { setFormOpen(false); resetPhoto(); }}>Cancel</button></div>
        <div className="flex gap-2"><button type="button" aria-pressed={kind === "service"} className={kind === "service" ? primary : secondary} onClick={() => setKind("service")}>Offer a service</button><button type="button" aria-pressed={kind === "product"} className={kind === "product" ? primary : secondary} onClick={() => setKind("product")}>Sell a product</button></div>
        <label className="block text-sm font-medium">Title<input required maxLength={160} className={control} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label className="block text-sm font-medium">Description<AutoResizeTextarea rows={3} className={control} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label className="block text-sm font-medium">Price (R)<input type="number" min="0" step="0.01" className={control} value={price} onChange={e => setPrice(e.target.value)} placeholder="Optional" /></label>
        <label className="block text-sm font-medium">Related skill<select className={control} value={skillId} onChange={e => setSkillId(e.target.value)}><option value="">None</option>{skills.map(skill => <option key={skill.id} value={skill.id}>{skill.name}</option>)}</select></label>
        <div className="min-w-0 space-y-2">
          <p className="text-sm font-medium">Photo</p>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy} onChange={e => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            choosePhoto(file);
          }} />
          {hasPhoto ? (
            <div className="min-w-0 space-y-2 rounded-lg border border-gray-200 p-3">
              {displayedPhoto ? <img src={displayedPhoto} alt="Listing photo preview" className="max-h-48 w-full rounded-md bg-gray-50 object-contain" /> : <p className="text-sm text-gray-600">Current photo</p>}
              {photo && <p className="break-all text-xs text-gray-600">{photo.name}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={busy} className={secondary + " min-h-11 disabled:opacity-50"} onClick={() => photoInput.current?.click()}>Replace</button>
                <button type="button" disabled={busy} className={secondary + " min-h-11 disabled:opacity-50"} onClick={deletePhoto}>Delete</button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={busy} className={secondary + " flex min-h-11 w-full items-center justify-center gap-2 border-dashed disabled:opacity-50"} onClick={() => photoInput.current?.click()}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
              Choose photo
            </button>
          )}
          {photoError && <p role="alert" className="text-xs text-red-700">{photoError}</p>}
        </div>
        <button type="submit" className={primary} disabled={busy}>{busy ? "Saving..." : "Save listing"}</button>
      </form>}
      {detail && <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words text-lg font-semibold">{detail.title}</h2><button className={secondary} type="button" onClick={() => { setSelected(null); resetDemo(); }}>Close</button></div>
        {detail.image_path && <MarketPhoto path={detail.image_path} alt={detail.title} className="max-h-80 w-full rounded-lg object-contain" />}
        <p className="font-semibold">{detail.price_minor == null ? "Price on request" : money.format(detail.price_minor / 100)}</p>
        <p className="whitespace-pre-wrap text-sm text-gray-700">{detail.description}</p>
        <Link href={"/profile/" + detail.owner_id} className="text-sm underline">{names[detail.owner_id] ?? "View profile"}</Link>
        <button type="button" className="block text-sm text-gray-700 hover:underline" onClick={() => setReviewsFor(detail.id)}><span aria-hidden="true" className="text-amber-500">★</span> {ratings[detail.id]?.review_count ? ratings[detail.id].average_rating.toFixed(1) + " (" + ratings[detail.id].review_count + ")" : "No reviews yet"}</button>
        {detail.owner_id !== userId && <div className="space-y-3 border-t border-gray-200 pt-3">
          {!demoStep && <button type="button" className={primary + " w-full"} onClick={() => { resetDemo(); setDemoStep("details"); }}>{detail.price_minor == null ? "Request quote" : detail.kind === "service" ? "Hire" : "Buy"}</button>}
          {demoStep === "details" && <div className="space-y-3 rounded-lg border border-gray-200 p-3">
            <h3 className="font-semibold">{detail.price_minor == null ? "Request a quote" : detail.kind === "service" ? "Hire service" : "Order summary"}</h3>
            <p className="text-sm">{detail.title}</p>
            <p className="text-sm text-gray-600">Seller: {names[detail.owner_id] ?? "Member"}</p>
            <p className="font-semibold">{detail.price_minor == null ? "Price to be agreed" : money.format(detail.price_minor / 100)}</p>
            {(detail.kind === "service" || detail.price_minor == null) && <label className="block text-sm">Additional details (optional)<AutoResizeTextarea className={control} rows={3} value={demoNote} onChange={e => setDemoNote(e.target.value)} placeholder="Enter additional details" /></label>}
            <div className="flex gap-2"><button type="button" className={secondary} onClick={resetDemo}>Cancel</button><button type="button" className={primary} onClick={() => setDemoStep(detail.price_minor == null ? "complete" : "payment")}>{detail.price_minor == null ? "Review request" : "Continue to payment"}</button></div>
          </div>}
          {demoStep === "payment" && detail.price_minor != null && <div className="space-y-3 rounded-lg border border-gray-200 p-3">
            <h3 className="font-semibold">Payment</h3>
            <p className="text-sm">{detail.title}</p>
            <div className="flex justify-between font-semibold"><span>Total</span><span>{money.format(detail.price_minor / 100)}</span></div>
            <fieldset className="space-y-2"><legend className="text-sm font-medium">Payment method</legend>{["Card", "Instant EFT"].map(method => <label key={method} className="flex items-center gap-2 rounded-lg border border-gray-200 p-3 text-sm"><input type="radio" name="demo-payment-method" checked={demoMethod === method} onChange={() => setDemoMethod(method)} />{method}</label>)}</fieldset>
            <div className="flex gap-2"><button type="button" className={secondary} onClick={() => setDemoStep("details")}>Back</button><button type="button" className={primary} onClick={() => setDemoStep("complete")}>Continue</button></div>
          </div>}
          {demoStep === "complete" && <div role="status" className="space-y-2 rounded-lg border border-gray-200 p-3"><h3 className="font-semibold">{detail.price_minor == null ? "Quote request summary" : "Payment summary"}</h3><p className="text-sm">{detail.title}</p>{detail.price_minor == null ? <p className="text-sm text-gray-600">Price to be agreed</p> : <><p className="text-sm">{demoMethod}</p><p className="font-semibold">{money.format(detail.price_minor / 100)}</p><p className="text-sm text-gray-600">Payment not submitted</p></>}<button type="button" className={secondary} onClick={resetDemo}>Done</button></div>}
        </div>}
      </section>}
      {reviewListing && <MarketReviews key={reviewListing.id} listingId={reviewListing.id} listingTitle={reviewListing.title} summary={ratings[reviewListing.id]} onClose={() => setReviewsFor(null)} onSaved={loadRatings} />}
      {visible.length === 0 ? <p className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">{listings.length ? "No matching listings." : "No listings yet. Create your first product or service."}</p> :
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {visible.map(row => <article key={row.id} className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <button type="button" className="block w-full text-left" onClick={() => { setReviewsFor(null); resetDemo(); setSelected(row.id); }}>
              <div className="aspect-[4/3] bg-gradient-to-br from-sky-50 to-indigo-50"><MarketPhoto path={row.image_path} alt={row.title} className="h-full w-full object-cover" fallback={row.kind === "service" ? "Service" : "Product"} /></div>
              <div className="space-y-1 p-3"><p className="text-xs font-medium text-blue-700">{row.kind === "service" ? "Hire · Service" : "Buy · Product"}</p><h3 className="min-w-0 truncate font-medium" title={row.title}>{row.title}</h3><p className="text-sm font-semibold">{row.price_minor == null ? "Price on request" : money.format(row.price_minor / 100)}</p><p className="truncate text-xs text-gray-500">{names[row.owner_id] ?? "Member"}</p></div>
            </button>
            <button type="button" aria-label={"View reviews for " + row.title} className="mx-3 mb-3 flex items-center gap-1 text-xs text-gray-700 hover:underline" onClick={() => { setSelected(null); resetDemo(); setReviewsFor(row.id); }}>
              <span aria-hidden="true" className="text-amber-500">★</span>
              {ratings[row.id]?.review_count ? ratings[row.id].average_rating.toFixed(1) + " (" + ratings[row.id].review_count + ")" : "No reviews yet"}
            </button>
            {row.owner_id === userId && <div className="flex flex-wrap gap-2 px-3 pb-3"><button type="button" className="text-xs font-medium underline" disabled={busy} onClick={() => openForm(row)}>Edit</button><button type="button" className="text-xs text-gray-600 underline" disabled={busy} onClick={() => void remove(row)}>Delete</button></div>}
          </article>)}
        </div>}
    </div>
  );
}

function MarketPhoto({path, alt, className, fallback}: {path: string | null; alt: string; className: string; fallback?: string}) {
  const url = usePrivateMediaUrl(bucket, path);
  return url ? <img src={url} alt={alt} className={className} loading="lazy" /> : fallback ? <div className="flex h-full items-center justify-center text-sm text-gray-500">{fallback}</div> : null;
}
