"use client";

import Link from "next/link";
import { PencilIcon } from "@/components/timeline/ActionIcons";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Skill = { id: string; profile_id: string; name: string; description: string | null; rating: number | null; is_published: boolean };
type Portfolio = { detailed_description: string | null; offers_mentorship: boolean; offers_service: boolean; offers_product: boolean; service_pricing: "fixed" | "hourly" | "quote"; service_price: number | null; product_pricing: "fixed" | "quote"; product_price: number | null };
type Media = { name: string; url: string; type: "image" | "video" | "pdf" };
const DEFAULT: Portfolio = { detailed_description: null, offers_mentorship: false, offers_service: false, offers_product: false, service_pricing: "quote", service_price: null, product_pricing: "quote", product_price: null };
const BUCKET = "skill-portfolios";
const PAGE_SIZE = 10;
const MAX_BYTES = 20 * 1024 * 1024;
const EXTENSIONS: Record<string,string> = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "video/mp4":"mp4", "video/webm":"webm", "application/pdf":"pdf" };
const money = (value: number) => new Intl.NumberFormat("en-ZA",{style:"currency",currency:"ZAR"}).format(value);
const errorText = (error: unknown) => error && typeof error === "object" && "message" in error ? String(error.message) : "Something went wrong. Please try again.";
const inputClass = "min-w-0 w-full rounded-xl border px-3 py-2 text-sm";
const buttonClass = "min-h-10 rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";

export function SkillPortfolio({skillId,fromProfile,startEditing=false}: {skillId: string; fromProfile: boolean; startEditing?: boolean}) {
  const [skill,setSkill] = useState<Skill|null>(null);
  const [ownerName,setOwnerName] = useState("");
  const [isOwner,setIsOwner] = useState(false);
  const [portfolio,setPortfolio] = useState<Portfolio>(DEFAULT);
  const [draft,setDraft] = useState<Portfolio>(DEFAULT);
  const [viewCount,setViewCount] = useState<number|null>(null);
  const [media,setMedia] = useState<Media[]>([]);
  const [page,setPage] = useState(1);
  const [hasMore,setHasMore] = useState(false);
  const [loading,setLoading] = useState(true);
  const [galleryLoading,setGalleryLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [editing,setEditing] = useState(false);
  const [skillDraft,setSkillDraft] = useState({name:"",description:"",rating:"3",published:false});
  const [message,setMessage] = useState<string|null>(null);
  const [galleryMessage,setGalleryMessage] = useState<string|null>(null);
  const [replacement,setReplacement] = useState<string|null>(null);
  const [removeConfirm,setRemoveConfirm] = useState<string|null>(null);
  const [file,setFile] = useState<File|null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true); setMessage(null); setSkill(null);
      try {
        if (!isSupabaseConfigured()) throw new Error("Supabase is not configured yet.");
        const client = getSupabaseBrowserClient();
        const {data:auth,error:authError} = await client.auth.getUser();
        if (authError || !auth.user) throw new Error("Please log in to view this skill.");
        const {data:row,error} = await client.from("skills").select("id,profile_id,name,description,rating,is_published").eq("id",skillId).is("deleted_at",null).maybeSingle();
        if (error) throw error;
        if (!row) throw new Error("This skill is not available to you.");
        const selected = row as Skill;
        const {data:count,error:countError} = await client.rpc("record_skill_portfolio_view",{target_skill_id:skillId});
        if (countError) throw countError;
        const [settings,profile] = await Promise.all([
          client.from("skill_portfolios").select("detailed_description,offers_mentorship,offers_service,offers_product,service_pricing,service_price,product_pricing,product_price").eq("skill_id",skillId).maybeSingle(),
          client.from("profiles").select("display_name").eq("id",selected.profile_id).maybeSingle(),
        ]);
        if (settings.error) throw settings.error;
        if (profile.error) throw profile.error;
        if (cancelled) return;
        const values = settings.data ? settings.data as Portfolio : DEFAULT;
        setSkill(selected); setOwnerName(profile.data?.display_name ?? "Member"); setIsOwner(auth.user.id === selected.profile_id);
        setPortfolio(values); setDraft(values); setViewCount(Number(count));
        setSkillDraft({name:selected.name,description:selected.description??"",rating:String(selected.rating??3),published:selected.is_published});
        setEditing(startEditing && auth.user.id === selected.profile_id);
      } catch (error) { if (!cancelled) setMessage(errorText(error)); }
      finally { if (!cancelled) setLoading(false); }
    }
    void load(); return () => { cancelled = true; };
  },[skillId,startEditing]);

  const folder = skill ? skill.profile_id + "/" + skill.id : "";
  const loadGallery = useCallback(async () => {
    if (!folder) return;
    const request = ++requestRef.current;
    setGalleryLoading(true); setGalleryMessage(null);
    try {
      const bucket = getSupabaseBrowserClient().storage.from(BUCKET);
      const {data,error} = await bucket.list(folder,{limit:PAGE_SIZE+1,offset:(page-1)*PAGE_SIZE,sortBy:{column:"name",order:"desc"}});
      if (error) throw error;
      const objects = (data ?? []).filter(item => item.id);
      if (request !== requestRef.current) return;
      if (!objects.length && page > 1) { setPage(page-1); return; }
      const visible = objects.slice(0,PAGE_SIZE);
      const signed = visible.length ? await bucket.createSignedUrls(visible.map(item => folder+"/"+item.name),300) : null;
      if (signed?.error) throw signed.error;
      if (request !== requestRef.current) return;
      const urls = new Map((signed?.data ?? []).map(item => [item.path,item.signedUrl]));
      setMedia(visible.map(item => {
        const name = item.name;
        const type = /\.(mp4|webm)$/i.test(name) ? "video" : /\.pdf$/i.test(name) ? "pdf" : "image";
        return {name,type,url:urls.get(folder+"/"+name) ?? ""};
      }));
      setHasMore(objects.length>PAGE_SIZE);
    } catch (error) { if (request===requestRef.current) { setMedia([]); setGalleryMessage(errorText(error)); } }
    finally { if (request===requestRef.current) setGalleryLoading(false); }
  },[folder,page]);

  useEffect(() => { void loadGallery(); return () => { requestRef.current += 1; }; },[loadGallery]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!skill || !isOwner) return;
    if (!skillDraft.name.trim()) { setMessage("Enter a skill name."); return; }
    const serviceMode = draft.offers_service ? draft.service_pricing : "quote";
    const productMode = draft.offers_product ? draft.product_pricing : "quote";
    const servicePrice = serviceMode === "quote" ? null : draft.service_price;
    const productPrice = productMode === "quote" ? null : draft.product_price;
    if ((serviceMode !== "quote" && (!servicePrice || servicePrice <= 0)) || (productMode !== "quote" && (!productPrice || productPrice <= 0))) { setMessage("Enter a valid positive price or choose Quote on request."); return; }
    setBusy(true); setMessage(null);
    try {
      const values: Portfolio = {...draft, detailed_description: draft.detailed_description?.trim() || null, service_pricing:serviceMode,service_price:servicePrice,product_pricing:productMode,product_price:productPrice};
      const {error} = await getSupabaseBrowserClient().from("skill_portfolios").upsert({skill_id:skill.id,...values,updated_at:new Date().toISOString()},{onConflict:"skill_id"});
      if (error) throw error;
      setPortfolio(values); setDraft(values);
      const changed = skillDraft.name.trim() !== skill.name || (skillDraft.description.trim() || null) !== skill.description || Number(skillDraft.rating) !== (skill.rating ?? 3) || skillDraft.published !== skill.is_published;
      if (changed) {
        const result = await getSupabaseBrowserClient().rpc("update_own_skill", {
          skill_id:skill.id,skill_name:skillDraft.name.trim(),skill_description:skillDraft.description.trim()||null,skill_rating:Number(skillDraft.rating),publish_skill:skillDraft.published
        });
        if (result.error) { setMessage("Portfolio details saved, but the skill details could not be updated: "+errorText(result.error)); return; }
        setSkill({...skill,name:skillDraft.name.trim(),description:skillDraft.description.trim()||null,rating:Number(skillDraft.rating),is_published:skillDraft.published});
      }
      setEditing(false); setMessage("Skill and portfolio updated.");
    } catch(error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!isOwner || !folder || !file) return;
    const ext=EXTENSIONS[file.type];
    if (!ext || file.size > MAX_BYTES || file.size === 0) { setGalleryMessage("Choose a supported image, MP4/WebM video or PDF up to 20 MB."); return; }
    setBusy(true); setGalleryMessage(null);
    try {
      const bucket=getSupabaseBrowserClient().storage.from(BUCKET);
      const name=String(Date.now())+"-"+crypto.randomUUID()+"."+ext;
      const {error}=await bucket.upload(folder+"/"+name,file,{contentType:file.type,upsert:false});
      if (error) throw error;
      if (replacement) {
        const result=await bucket.remove([folder+"/"+replacement]);
        if (result.error) { setGalleryMessage("New media uploaded, but the previous file could not be removed. Remove it separately."); }
      }
      setReplacement(null); setFile(null); if(fileRef.current) fileRef.current.value="";
      if(page===1) await loadGallery(); else setPage(1);
    } catch(error) { setGalleryMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  async function remove(name:string) {
    if (!isOwner || !folder) return;
    setBusy(true); setGalleryMessage(null);
    try {
      const {error}=await getSupabaseBrowserClient().storage.from(BUCKET).remove([folder+"/"+name]);
      if(error) throw error;
      setRemoveConfirm(null); if(replacement===name) setReplacement(null);
      await loadGallery();
    } catch(error) { setGalleryMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  const backHref=fromProfile&&skill ? "/profile/"+skill.profile_id : "/skills";
  if(loading) return <section className="mx-auto max-w-4xl px-4 py-8 text-sm text-gray-600">Loading portfolio...</section>;
  if(!skill) return <section className="mx-auto max-w-4xl space-y-4 px-4 py-8"><Link href="/skills" className="text-sm underline">← Back to skills</Link><p role="alert" className="rounded-xl border p-4 text-sm">{message ?? "Skill unavailable."}</p></section>;

  return (
    <section className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 px-4 py-5 sm:px-6">
      <Link href={backHref} className="w-fit text-sm font-medium text-gray-600 hover:underline">← Back to {fromProfile ? "profile" : "skills"}</Link>
      <header className="rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold">{skill.name}</h1>
            <Link href={"/profile/"+skill.profile_id} className="mt-1 block break-words text-sm text-gray-600 hover:underline">{ownerName}</Link>
          </div>
          <span aria-label={String(viewCount??0)+" portfolio views"} title="Unique visitor views per day, excluding the owner" className="flex shrink-0 items-center gap-1.5 text-sm text-gray-600">
            <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
            {(viewCount??0).toLocaleString("en-ZA")}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border px-2.5 py-1">Proficiency: {skill.rating??"Not rated"}</span>
          {isOwner && <span className="rounded-full border px-2.5 py-1">{skill.is_published?"Published":"Unpublished"}</span>}
        </div>
      </header>
      {message && <p role="status" className="rounded-xl border p-3 text-sm">{message}</p>}
      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">About this skill</h2>{isOwner&&!editing&&<button type="button" aria-label="Edit skill" title="Edit skill" onClick={()=>{setDraft(portfolio);setSkillDraft({name:skill.name,description:skill.description??"",rating:String(skill.rating??3),published:skill.is_published});setEditing(true);}} className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-50"><PencilIcon className="h-5 w-5"/></button>}</div>
        {!editing && skill.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-gray-700">{skill.description}</p>}
        {editing&&isOwner ? (
          <form onSubmit={save} className="mt-4 grid gap-4">
            <label className="grid gap-1 text-sm font-medium">Skill name<input className={inputClass} required value={skillDraft.name} onChange={e=>setSkillDraft(d=>({...d,name:e.target.value}))} disabled={busy}/></label>
            <label className="grid gap-1 text-sm font-medium">Description<textarea className={inputClass+" min-h-24 resize-y"} value={skillDraft.description} onChange={e=>setSkillDraft(d=>({...d,description:e.target.value}))} disabled={busy}/></label>
            <label className="grid gap-1 text-sm font-medium">Proficiency<select className={inputClass} value={skillDraft.rating} onChange={e=>setSkillDraft(d=>({...d,rating:e.target.value}))} disabled={busy}><option value="1">1 - Beginner</option><option value="2">2 - Basic</option><option value="3">3 - Intermediate</option><option value="4">4 - Advanced</option><option value="5">5 - Expert</option></select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={skillDraft.published} onChange={e=>setSkillDraft(d=>({...d,published:e.target.checked}))} disabled={busy}/> Publish this skill on my profile.</label>
            <label className="grid gap-1 text-sm font-medium">Detailed description<textarea className={inputClass+" min-h-32 resize-y"} maxLength={10000} value={draft.detailed_description??""} onChange={event=>setDraft(d=>({...d,detailed_description:event.target.value}))} placeholder="Experience, previous work, qualifications and what you offer." disabled={busy}/></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_mentorship} onChange={e=>setDraft(d=>({...d,offers_mentorship:e.target.checked}))} disabled={busy}/> Available to mentor on this skill</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_service} onChange={e=>setDraft(d=>({...d,offers_service:e.target.checked}))} disabled={busy}/> Offer a service</label>
            {draft.offers_service && <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-sm">Service pricing<select className={inputClass} value={draft.service_pricing} disabled={busy} onChange={e=>setDraft(d=>({...d,service_pricing:e.target.value as Portfolio["service_pricing"]}))}><option value="quote">Quote on request</option><option value="fixed">Fixed price</option><option value="hourly">Hourly rate</option></select></label>{draft.service_pricing!=="quote"&&<label className="grid gap-1 text-sm">Service price (ZAR)<input className={inputClass} type="number" min="0.01" max="9999999999.99" step="0.01" required disabled={busy} value={draft.service_price??""} onChange={e=>setDraft(d=>({...d,service_price:e.target.value===""?null:Number(e.target.value)}))}/></label>}</div>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_product} onChange={e=>setDraft(d=>({...d,offers_product:e.target.checked}))} disabled={busy}/> Sell a product</label>
            {draft.offers_product && <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-sm">Product pricing<select className={inputClass} value={draft.product_pricing} disabled={busy} onChange={e=>setDraft(d=>({...d,product_pricing:e.target.value as Portfolio["product_pricing"]}))}><option value="quote">Quote on request</option><option value="fixed">Fixed price</option></select></label>{draft.product_pricing==="fixed"&&<label className="grid gap-1 text-sm">Product price (ZAR)<input className={inputClass} type="number" min="0.01" max="9999999999.99" step="0.01" required disabled={busy} value={draft.product_price??""} onChange={e=>setDraft(d=>({...d,product_price:e.target.value===""?null:Number(e.target.value)}))}/></label>}</div>}
            <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className="min-h-10 rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save changes</button><button type="button" disabled={busy} className={buttonClass} onClick={()=>{setEditing(false);setDraft(portfolio);}}>Cancel</button></div>
          </form>
        ) : (
          <>
            {portfolio.detailed_description && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">{portfolio.detailed_description}</p>}
            {!skill.description&&!portfolio.detailed_description&&<p className="mt-3 text-sm text-gray-500">No description yet.</p>}
            {portfolio.offers_mentorship&&<p className="mt-3 w-fit rounded-full border px-3 py-1 text-xs font-medium">Available to mentor</p>}
            {(portfolio.offers_service||portfolio.offers_product)&&<div className="mt-4 grid gap-2 sm:grid-cols-2">
              {portfolio.offers_service&&<div className="rounded-xl border p-3"><p className="text-xs text-gray-600">Service</p><p className="mt-1 break-words font-semibold">{portfolio.service_pricing==="quote"?"Quote on request":money(Number(portfolio.service_price))+(portfolio.service_pricing==="hourly"?" / hour":"")}</p></div>}
              {portfolio.offers_product&&<div className="rounded-xl border p-3"><p className="text-xs text-gray-600">Product</p><p className="mt-1 break-words font-semibold">{portfolio.product_pricing==="quote"?"Quote on request":money(Number(portfolio.product_price))}</p></div>}
            </div>}
            {!isOwner&&(portfolio.offers_mentorship||portfolio.offers_service||portfolio.offers_product)&&<Link href={"/profile/"+skill.profile_id} className="mt-4 inline-flex rounded-xl border px-4 py-2 text-sm font-semibold">Contact through profile</Link>}
          </>
        )}
      </section>
      <section className="min-w-0 rounded-2xl border bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Visual portfolio</h2></div>
        {isOwner && (
          <form onSubmit={upload} className="mt-3 grid gap-2 rounded-xl border p-3">
            <label className="text-sm font-medium" htmlFor="portfolio-file">{replacement?"Replace selected media":"Add pictures, videos or evidence"}</label>
            <input id="portfolio-file" ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf" onChange={event=>setFile(event.target.files?.[0]??null)} disabled={busy} className="min-w-0 w-full text-sm"/>
            <p className="text-xs text-gray-500">Images, MP4/WebM videos and PDFs · Max 20 MB per file</p>
            <div className="flex flex-wrap gap-2"><button type="submit" disabled={!file||busy} className="min-h-10 rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy?"Working...":replacement?"Replace media":"Upload"}</button>{replacement&&<button type="button" className={buttonClass} onClick={()=>setReplacement(null)} disabled={busy}>Cancel replacement</button>}</div>
          </form>
        )}
        {galleryMessage && <div role="status" className="mt-3 rounded-lg border p-3 text-sm">{galleryMessage} <button type="button" onClick={()=>void loadGallery()} disabled={galleryLoading||busy} className="font-semibold underline">Retry</button></div>}
        {galleryLoading ? <p className="mt-4 text-sm text-gray-600">Loading media...</p> : media.length===0 ? <p className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-600">No portfolio media yet.</p> : (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3">
            {media.map((item,index)=><article key={item.name} className="min-w-0 overflow-hidden rounded-xl border">
              {item.url ? item.type==="image" ? <a href={item.url} target="_blank" rel="noreferrer" className="block"><img src={item.url} alt={"Portfolio image "+((page-1)*PAGE_SIZE+index+1)} loading="lazy" className="aspect-square w-full object-cover"/></a> : item.type==="video" ? <video src={item.url} controls playsInline preload="metadata" aria-label="Portfolio video" className="aspect-square w-full bg-black object-contain"/> : <a href={item.url} target="_blank" rel="noreferrer" className="flex aspect-square items-center justify-center bg-gray-50 p-3 text-center text-sm font-medium underline">View PDF evidence</a> : <p className="p-3 text-xs text-gray-600">Media unavailable. <button type="button" onClick={()=>void loadGallery()} className="font-semibold underline">Retry</button></p>}
              {isOwner && <div className="flex flex-wrap gap-1 p-2 text-xs">
                <button type="button" disabled={busy} onClick={()=>{setReplacement(item.name);setRemoveConfirm(null);fileRef.current?.focus();}} className="rounded-md px-2 py-1 font-medium hover:bg-gray-100 disabled:opacity-50">Replace</button>
                {removeConfirm===item.name ? <><button type="button" disabled={busy} onClick={()=>void remove(item.name)} className="rounded-md px-2 py-1 font-medium text-red-700">Confirm</button><button type="button" onClick={()=>setRemoveConfirm(null)} className="rounded-md px-2 py-1">Cancel</button></> : <button type="button" disabled={busy} onClick={()=>setRemoveConfirm(item.name)} className="rounded-md px-2 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Remove</button>}
              </div>}
            </article>)}
          </div>
        )}
        {(page>1||hasMore) && <nav aria-label="Portfolio media pages" className="mt-4 flex items-center justify-between gap-2"><button type="button" disabled={page===1||galleryLoading||busy} onClick={()=>setPage(p=>p-1)} className={buttonClass}>Previous</button><span className="text-xs text-gray-600">Page {page}</span><button type="button" disabled={!hasMore||galleryLoading||busy} onClick={()=>setPage(p=>p+1)} className={buttonClass}>Next</button></nav>}
      </section>
    </section>
  );
}
