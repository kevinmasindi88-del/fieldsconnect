"use client";

import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import Link from "next/link";
import { PencilIcon } from "@/components/timeline/ActionIcons";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Skill = { id: string; profile_id: string; name: string; description: string | null; rating: number | null; is_published: boolean };
type Portfolio = { detailed_description: string | null; offers_mentorship: boolean; offers_service: boolean; offers_product: boolean; service_pricing: "fixed" | "hourly" | "quote"; service_price: number | null; product_pricing: "fixed" | "quote"; product_price: number | null };
type Media = { name: string };
const DEFAULT: Portfolio = { detailed_description: null, offers_mentorship: false, offers_service: false, offers_product: false, service_pricing: "quote", service_price: null, product_pricing: "quote", product_price: null };
const BUCKET = "skill-portfolios";
const MAX_IMAGES = 6;
const MAX_BYTES = 1000000;
const TARGET_BYTES = 400000;
const INPUT_TYPES = ["image/jpeg","image/png","image/webp"];
const slotNames = Array.from({length:MAX_IMAGES},(_,i)=>"photo-"+String(i+1).padStart(2,"0")+".jpg");

async function compressImage(file:File): Promise<Blob> {
  if (!INPUT_TYPES.includes(file.type) || !file.size) throw new Error("Choose a JPEG, PNG or WebP image.");
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{
      image.onload=()=>resolve();
      image.onerror=()=>reject(new Error("This image could not be opened."));
      image.src=url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Invalid image dimensions.");
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("Image compression is unavailable on this device.");
    let scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    for(let attempt=0;attempt<6;attempt++){
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      ctx.fillStyle="#ffffff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const quality of [0.86,0.76,0.66,0.56]){
        const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
        if(!blob || blob.type!=="image/jpeg") throw new Error("Image compression failed.");
        if(blob.size<=TARGET_BYTES || (attempt===5 && blob.size<=MAX_BYTES)) return blob;
      }
      scale*=0.8;
    }
    throw new Error("This image could not be compressed below 1 MB.");
  } finally { URL.revokeObjectURL(url); }
}

const money = (value: number) => new Intl.NumberFormat("en-ZA",{style:"currency",currency:"ZAR"}).format(value);
const errorText = (error: unknown) => error && typeof error === "object" && "message" in error ? String(error.message) : "Something went wrong. Please try again.";
const inputClass = "min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100";
const buttonClass = "min-h-10 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50";

function PortfolioPicture({path,index,onOpen}: {path:string;index:number;onOpen:(url:string)=>void}) {
  const tileRef=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false);
  const [url,setUrl]=useState<string|null>(null);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const tile=tileRef.current;
    if(!tile) return;
    if(!("IntersectionObserver" in window)){setVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
    });
    observer.observe(tile);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!visible)return;
    let active=true;
    let localUrl:string|null=null;
    setUrl(null);setFailed(false);
    async function load(){
      try{
        const result=await getSupabaseBrowserClient().storage.from(BUCKET).download(path);
        if(result.error||!result.data)throw new Error("Picture unavailable");
        if(!active)return;
        localUrl=URL.createObjectURL(result.data);
        setUrl(localUrl);
      }catch{if(active)setFailed(true);}
    }
    void load();
    return ()=>{active=false;if(localUrl)URL.revokeObjectURL(localUrl);};
  },[path,visible,attempt]);
  return <div ref={tileRef} className="relative aspect-square w-full overflow-hidden bg-gray-50">
    {url?<button type="button" aria-label={"View portfolio picture "+index} onClick={()=>onOpen(url)} className="block h-full w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
      <img src={url} alt={"Portfolio picture "+index} draggable={false} decoding="async" className="h-full w-full object-cover"/>
    </button>:failed?<div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-gray-600"><span>Picture unavailable.</span><button type="button" onClick={()=>setAttempt(n=>n+1)} className="font-semibold underline">Retry</button></div>:<div className="flex h-full items-center justify-center text-xs text-gray-500">Loading picture...</div>}
  </div>;
}

function PortfolioViewer({url,onClose}:{url:string;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    if(element&&!element.open)element.showModal();
    return ()=>{if(element?.open)element.close();};
  },[]);
  return <dialog ref={dialog} aria-label="Portfolio picture viewer" onClose={onClose} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none border-0 bg-black p-0 text-white">
    <div className="relative flex h-full w-full items-center justify-center p-3 pt-16" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
      <button type="button" autoFocus aria-label="Close picture" onClick={onClose} className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-3xl leading-none text-white hover:bg-white/25">×</button>
      <img src={url} alt="Expanded portfolio picture" draggable={false} className="max-h-full max-w-full object-contain"/>
    </div>
  </dialog>;
}

export function SkillPortfolio({skillId,fromProfile,startEditing=false}: {skillId: string; fromProfile: boolean; startEditing?: boolean}) {
  const [skill,setSkill] = useState<Skill|null>(null);
  const [ownerName,setOwnerName] = useState("");
  const [isOwner,setIsOwner] = useState(false);
  const [portfolio,setPortfolio] = useState<Portfolio>(DEFAULT);
  const [draft,setDraft] = useState<Portfolio>(DEFAULT);
  const [viewCount,setViewCount] = useState<number|null>(null);
  const [media,setMedia] = useState<Media[]>([]);
  const [galleryVersion,setGalleryVersion] = useState(0);
  const [viewerUrl,setViewerUrl] = useState<string|null>(null);
  const [loading,setLoading] = useState(true);
  const [galleryLoading,setGalleryLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [editing,setEditing] = useState(false);
  const [skillDraft,setSkillDraft] = useState({name:"",description:"",rating:"3",published:false});
  const [message,setMessage] = useState<string|null>(null);
  const [galleryMessage,setGalleryMessage] = useState<string|null>(null);
  const [removeConfirm,setRemoveConfirm] = useState<string|null>(null);
  const [mediaBusy,setMediaBusy] = useState(false);
  const [uploadProgress,setUploadProgress] = useState<string|null>(null);
  const [uploadNotice,setUploadNotice] = useState<string|null>(null);
  const replacementRef = useRef<string|null>(null);
  const mediaLock = useRef(false);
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
    setGalleryLoading(true); setGalleryMessage(null); setViewerUrl(null);
    try {
      const bucket = getSupabaseBrowserClient().storage.from(BUCKET);
      const {data,error} = await bucket.list(folder,{limit:MAX_IMAGES,sortBy:{column:"name",order:"asc"}});
      if (error) throw error;
      const objects = (data ?? []).filter(item => item.id && slotNames.includes(item.name));
      if (request !== requestRef.current) return;
      setMedia(objects.map(item=>({name:item.name})));
      setGalleryVersion(n=>n+1);
    } catch { if (request===requestRef.current) { setMedia([]); setGalleryMessage("Unable to load portfolio pictures. Please try again."); } }
    finally { if (request===requestRef.current) setGalleryLoading(false); }
  },[folder]);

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

  function choosePicture(replaceName:string|null = null) {
    if (!isOwner || !folder || mediaLock.current) return;
    if (!replaceName && media.length>=MAX_IMAGES) {
      setGalleryMessage("Maximum 6 pictures per skill. Remove or replace a picture to continue.");
      return;
    }
    replacementRef.current=replaceName;
    setRemoveConfirm(null);
    setGalleryMessage(null);
    setUploadNotice(null);
    if(fileRef.current) {
      fileRef.current.value="";
      fileRef.current.click();
    } else {
      setGalleryMessage("The picture picker is unavailable. Reload this page and try again.");
    }
  }

  async function upload(file: File, replacement: string|null) {
    if (!isOwner || !folder || mediaLock.current) return;
    if (!INPUT_TYPES.includes(file.type) || !file.size) { setGalleryMessage("Choose a JPEG, PNG or WebP image."); return; }
    mediaLock.current=true; setMediaBusy(true); setGalleryMessage(null); setUploadNotice(null);
    try {
      setUploadProgress("Compressing picture...");
      const compressed=await compressImage(file);
      if(compressed.size>MAX_BYTES) throw new Error("The compressed picture exceeds 1 MB.");
      setUploadProgress("Uploading picture...");
      const bucket=getSupabaseBrowserClient().storage.from(BUCKET);
      const {data:existing,error:listError}=await bucket.list(folder,{limit:MAX_IMAGES,sortBy:{column:"name",order:"asc"}});
      if(listError) throw listError;
      const occupied=new Set((existing??[]).filter(item=>item.id).map(item=>item.name));
      if(replacement && !occupied.has(replacement)) throw new Error("That picture is no longer available. Try again.");
      const name=replacement??slotNames.find(slot=>!occupied.has(slot));
      if(!name) throw new Error("Maximum 6 pictures per skill. Remove or replace a picture to continue.");
      const options={contentType:"image/jpeg",cacheControl:"300",upsert:false};
      const result=replacement?await bucket.update(folder+"/"+name,compressed,options):await bucket.upload(folder+"/"+name,compressed,options);
      if(result.error) throw result.error;
      setUploadProgress("Updating gallery...");
      await loadGallery();
      setUploadNotice(replacement?"Picture replaced.":"Picture uploaded.");
    } catch(error) { const detail=errorText(error); setGalleryMessage(detail.startsWith("Maximum 6 pictures")||detail.startsWith("That picture")||detail.startsWith("This image")||detail.startsWith("Invalid image")||detail.startsWith("Image compression")||detail.startsWith("The compressed picture")?detail:"Unable to upload the picture. Please try again."); }
    finally { mediaLock.current=false; setMediaBusy(false); setUploadProgress(null); }
  }

  async function remove(name:string) {
    if (!isOwner || !folder || mediaLock.current) return;
    mediaLock.current=true; setMediaBusy(true); setGalleryMessage(null); setUploadNotice(null);
    try {
      const {error}=await getSupabaseBrowserClient().storage.from(BUCKET).remove([folder+"/"+name]);
      if(error) throw error;
      setRemoveConfirm(null);
      await loadGallery();
      setUploadNotice("Picture removed.");
    } catch { setGalleryMessage("Unable to remove the picture. Please try again."); }
    finally { mediaLock.current=false; setMediaBusy(false); }
  }

  const backHref=fromProfile&&skill ? "/profile/"+skill.profile_id : "/skills";
  if(loading) return <section className="mx-auto max-w-4xl px-4 py-8 text-sm text-gray-600">Loading portfolio...</section>;
  if(!skill) return <section className="mx-auto max-w-4xl space-y-4 px-4 py-8"><Link href="/skills" className="text-sm underline">← Back to skills</Link><p role="alert" className="rounded-xl border p-4 text-sm">{message ?? "Skill unavailable."}</p></section>;

  return (
    <section className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 px-4 py-5 sm:px-6">
      <Link href={backHref} className="w-fit text-sm font-medium text-gray-600 hover:underline">← Back to {fromProfile ? "profile" : "skills"}</Link>
      <header className="rounded-2xl border border-slate-200 bg-gradient-to-br from-sky-50 via-white to-blue-50 p-4 shadow-sm sm:p-5">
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
          <span className="rounded-full bg-blue-100 px-2.5 py-1 font-medium text-blue-700">Proficiency: {skill.rating??"Not rated"}</span>
          {isOwner && <span className={`rounded-full px-2.5 py-1 font-medium ${skill.is_published ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{skill.is_published?"Published":"Unpublished"}</span>}
        </div>
      </header>
      {message && <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">{message}</p>}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">About this skill</h2>{isOwner&&!editing&&<button type="button" aria-label="Edit skill" title="Edit skill" onClick={()=>{setDraft(portfolio);setSkillDraft({name:skill.name,description:skill.description??"",rating:String(skill.rating??3),published:skill.is_published});setEditing(true);}} className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100"><PencilIcon className="h-5 w-5"/></button>}</div>
        {!editing && skill.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-gray-700">{skill.description}</p>}
        {editing&&isOwner ? (
          <form onSubmit={save} className="mt-4 grid gap-4">
            <label className="grid gap-1 text-sm font-medium">Skill name<input className={inputClass} required value={skillDraft.name} onChange={e=>setSkillDraft(d=>({...d,name:e.target.value}))} disabled={busy}/></label>
            <label className="grid gap-1 text-sm font-medium">Description<AutoResizeTextarea className={inputClass+" min-h-24 resize-y"} value={skillDraft.description} onChange={e=>setSkillDraft(d=>({...d,description:e.target.value}))} disabled={busy}/></label>
            <label className="grid gap-1 text-sm font-medium">Proficiency<select className={inputClass} value={skillDraft.rating} onChange={e=>setSkillDraft(d=>({...d,rating:e.target.value}))} disabled={busy}><option value="1">1 - Beginner</option><option value="2">2 - Basic</option><option value="3">3 - Intermediate</option><option value="4">4 - Advanced</option><option value="5">5 - Expert</option></select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={skillDraft.published} onChange={e=>setSkillDraft(d=>({...d,published:e.target.checked}))} disabled={busy}/> Publish this skill on my profile.</label>
            <label className="grid gap-1 text-sm font-medium">Detailed description<AutoResizeTextarea className={inputClass+" min-h-32 resize-y"} maxLength={10000} value={draft.detailed_description??""} onChange={event=>setDraft(d=>({...d,detailed_description:event.target.value}))} placeholder="Experience, previous work, qualifications and what you offer." disabled={busy}/></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_mentorship} onChange={e=>setDraft(d=>({...d,offers_mentorship:e.target.checked}))} disabled={busy}/> Available to mentor on this skill</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_service} onChange={e=>setDraft(d=>({...d,offers_service:e.target.checked}))} disabled={busy}/> Offer a service</label>
            {draft.offers_service && <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-sm">Service pricing<select className={inputClass} value={draft.service_pricing} disabled={busy} onChange={e=>setDraft(d=>({...d,service_pricing:e.target.value as Portfolio["service_pricing"]}))}><option value="quote">Quote on request</option><option value="fixed">Fixed price</option><option value="hourly">Hourly rate</option></select></label>{draft.service_pricing!=="quote"&&<label className="grid gap-1 text-sm">Service price (ZAR)<input className={inputClass} type="number" min="0.01" max="9999999999.99" step="0.01" required disabled={busy} value={draft.service_price??""} onChange={e=>setDraft(d=>({...d,service_price:e.target.value===""?null:Number(e.target.value)}))}/></label>}</div>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.offers_product} onChange={e=>setDraft(d=>({...d,offers_product:e.target.checked}))} disabled={busy}/> Sell a product</label>
            {draft.offers_product && <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-sm">Product pricing<select className={inputClass} value={draft.product_pricing} disabled={busy} onChange={e=>setDraft(d=>({...d,product_pricing:e.target.value as Portfolio["product_pricing"]}))}><option value="quote">Quote on request</option><option value="fixed">Fixed price</option></select></label>{draft.product_pricing==="fixed"&&<label className="grid gap-1 text-sm">Product price (ZAR)<input className={inputClass} type="number" min="0.01" max="9999999999.99" step="0.01" required disabled={busy} value={draft.product_price??""} onChange={e=>setDraft(d=>({...d,product_price:e.target.value===""?null:Number(e.target.value)}))}/></label>}</div>}
            <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className="min-h-10 rounded-xl bg-black hover:bg-neutral-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save changes</button><button type="button" disabled={busy} className={buttonClass} onClick={()=>{setEditing(false);setDraft(portfolio);}}>Cancel</button></div>
          </form>
        ) : (
          <>
            {portfolio.detailed_description && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">{portfolio.detailed_description}</p>}
            {!skill.description&&!portfolio.detailed_description&&<p className="mt-3 text-sm text-gray-500">No description yet.</p>}
            {portfolio.offers_mentorship&&<p className="mt-3 w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">Available to mentor</p>}
            {(portfolio.offers_service||portfolio.offers_product)&&<div className="mt-4 grid gap-2 sm:grid-cols-2">
              {portfolio.offers_service&&<div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-gray-600">Service</p><p className="mt-1 break-words font-semibold">{portfolio.service_pricing==="quote"?"Quote on request":money(Number(portfolio.service_price))+(portfolio.service_pricing==="hourly"?" / hour":"")}</p></div>}
              {portfolio.offers_product&&<div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-gray-600">Product</p><p className="mt-1 break-words font-semibold">{portfolio.product_pricing==="quote"?"Quote on request":money(Number(portfolio.product_price))}</p></div>}
            </div>}
            {!isOwner&&(portfolio.offers_mentorship||portfolio.offers_service||portfolio.offers_product)&&<Link href={"/profile/"+skill.profile_id} className="mt-4 inline-flex rounded-xl border border-black bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800">Contact through profile</Link>}
          </>
        )}
      </section>
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Visual portfolio</h2></div>
        {isOwner && (
          <div className="mt-3 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input id="portfolio-file" ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event=>{
              const selected=event.currentTarget.files?.[0];
              const replaceName=replacementRef.current;
              replacementRef.current=null;
              event.currentTarget.value="";
              if(selected) void upload(selected,replaceName);
            }}/>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{media.length} / {MAX_IMAGES} pictures</p>
              <button type="button" disabled={mediaBusy||media.length>=MAX_IMAGES} onClick={()=>choosePicture()} className="min-h-10 rounded-xl bg-black hover:bg-neutral-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{uploadProgress??"Upload picture"}</button>
            </div>
            <p className="text-xs text-gray-500">JPEG, PNG or WebP · Automatically compressed to max 1 MB</p>
            {media.length>=MAX_IMAGES&&<p className="text-xs text-gray-600">Portfolio full. Remove or replace a picture.</p>}
            {uploadNotice&&<p role="status" className="text-sm text-green-700">{uploadNotice}</p>}
          </div>
        )}
        {galleryMessage && <div role="status" className="mt-3 rounded-lg border p-3 text-sm">{galleryMessage} <button type="button" onClick={()=>void loadGallery()} disabled={galleryLoading||mediaBusy} className="font-semibold underline">Retry</button></div>}
        {galleryLoading ? <p className="mt-4 text-sm text-gray-600">Loading media...</p> : media.length===0 ? <p className="mt-4 rounded-xl bg-gradient-to-r from-sky-50 via-blue-50 to-slate-50 p-4 text-sm text-gray-600">No portfolio pictures yet.</p> : (
          <div className="mt-4 min-w-0" style={{containerType:"inline-size"}}>
          <div role="region" aria-label="Portfolio pictures" tabIndex={media.length>4?0:undefined} className="grid grid-cols-2 items-start gap-2 overflow-y-auto" style={media.length>4?{maxHeight:isOwner?"calc(100cqw + 4.5rem)":"100cqw"}:undefined}>
            {media.map((item,index)=><article key={item.name+":"+galleryVersion} className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
              <PortfolioPicture path={folder+"/"+item.name} index={index+1} onOpen={setViewerUrl}/>
              {isOwner && <div className="flex h-9 items-center justify-center gap-1 px-1 text-xs">
                {removeConfirm!==item.name&&<button type="button" disabled={mediaBusy} onClick={()=>choosePicture(item.name)} className="rounded-md px-1.5 py-1 font-medium hover:bg-gray-100 disabled:opacity-50">Replace</button>}
                {removeConfirm===item.name ? <><button type="button" disabled={mediaBusy} onClick={()=>void remove(item.name)} className="rounded-md px-2 py-1 font-medium text-red-700">Confirm</button><button type="button" onClick={()=>setRemoveConfirm(null)} className="rounded-md px-2 py-1">Cancel</button></> : <button type="button" disabled={mediaBusy} onClick={()=>setRemoveConfirm(item.name)} className="rounded-md px-2 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Remove</button>}
              </div>}
            </article>)}
          </div>
          </div>
        )}
      </section>
      {viewerUrl&&<PortfolioViewer url={viewerUrl} onClose={()=>setViewerUrl(null)}/>}
    </section>
  );
}
