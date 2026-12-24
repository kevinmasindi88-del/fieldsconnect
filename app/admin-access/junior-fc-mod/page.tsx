"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Candidate = { learner_id: string; display_name: string; guardian_record: boolean };
type Invite = { learner_id: string; status: string; expires_at: string; responded_at: string | null };

export default function JuniorModAdminPage() {
  const [candidates,setCandidates] = useState<Candidate[]>([]);
  const [invites,setInvites] = useState<Invite[]>([]);
  const [selected,setSelected] = useState("");
  const [approved,setApproved] = useState(false);
  const [guardian,setGuardian] = useState({name:"",dob:"",email:"",phone:""});
  const [message,setMessage] = useState("");
  const [loading,setLoading] = useState(true);
  const [working,setWorking] = useState(false);
  const candidate = candidates.find(item => item.learner_id === selected);
  const invite = invites.find(item => item.learner_id === selected);
  const pending = invite?.status === "pending" && new Date(invite.expires_at).getTime() > Date.now();
  const active = invite?.status === "accepted" && !!invite.responded_at && new Date(invite.responded_at).getTime()+30*86400000 > Date.now();

  async function load() {
    try {
      if (!isSupabaseConfigured()) throw new Error("Unavailable");
      const supabase = getSupabaseBrowserClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Unavailable");
      const {data:role,error:roleError} = await supabase.rpc("current_platform_role");
      if(roleError || role !== "admin") throw new Error("Unavailable");
      const [eligible,requests] = await Promise.all([
        supabase.rpc("junior_mod_candidates"),
        supabase.from("junior_fc_mod_invites").select("learner_id,status,expires_at,responded_at").eq("guardian_id",auth.user.id),
      ]);
      if(eligible.error || requests.error) throw new Error("Unavailable");
      const available = (eligible.data ?? []) as Candidate[];
      setCandidates(available);
      setInvites((requests.data ?? []) as Invite[]);
      setSelected(current => available.some(item=>item.learner_id===current) ? current : available[0]?.learner_id ?? "");
    } catch { setCandidates([]); setInvites([]); setMessage("Junior FC Mod recruitment is unavailable for this account."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!candidate || !approved || pending || active) return;
    setWorking(true); setMessage("");
    try {
      const {error}=await getSupabaseBrowserClient().rpc("junior_mod_send_invite",{
        learner:candidate.learner_id,approved:true,
        adult_name:candidate.guardian_record ? null : guardian.name,
        adult_dob:candidate.guardian_record ? null : guardian.dob,
        adult_email:candidate.guardian_record ? null : guardian.email || null,
        adult_phone:candidate.guardian_record ? null : guardian.phone || null
      });
      if(error) throw new Error("Invitation failed");
      setGuardian({name:"",dob:"",email:"",phone:""});setApproved(false);
      await load();setMessage("Private invitation sent.");
    } catch {setMessage("Unable to send. Confirm the guardian declaration and that no invitation is already active.");}
    finally {setWorking(false);}
  }
  async function revoke() {
    if(!candidate)return;
    setWorking(true);setMessage("");
    try {
      const {error}=await getSupabaseBrowserClient().rpc("junior_mod_revoke",{learner:candidate.learner_id});
      if(error)throw new Error("Unable to revoke");
      await load();setMessage("Invitation or access revoked.");
    }catch{setMessage("Unable to revoke. Try again.");}finally{setWorking(false);}
  }
  const fieldClass="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm";
  return (
    <main className="mx-auto min-h-screen max-w-xl space-y-4 p-4 sm:p-8">
      <h1 className="text-2xl font-semibold text-gray-950">Junior FC Mod recruitment</h1>
      {message && <p role="status" className="rounded-xl border p-3 text-sm text-gray-700">{message}</p>}
      {loading ? <p>Loading…</p> : !candidates.length ? <p className="text-sm text-gray-600">No reviewed guardian-linked learner is available for recruitment.</p> :
      <form onSubmit={send} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
        <label className="grid gap-2 text-sm font-medium">Candidate
          <select className={fieldClass} value={selected} onChange={e=>{setSelected(e.target.value);setApproved(false);setGuardian({name:"",dob:"",email:"",phone:""});}}>
            {candidates.map(person=><option key={person.learner_id} value={person.learner_id}>{person.display_name}</option>)}
          </select>
        </label>
        {invite && <p className="text-sm font-medium text-gray-700">Status: {pending ? "Awaiting response" : active ? "Accepted · 30-day pilot" : invite.status==="pending" || invite.status==="accepted" ? "Expired" : invite.status}</p>}
        {(pending || active) ? <button type="button" disabled={working} onClick={()=>void revoke()} className="rounded-xl border px-4 py-2 text-sm font-medium">Revoke {pending?"invitation":"access"}</button> : <>
          <p className="text-sm text-gray-600">Practice only. No real moderation cases, confidential records, or public badge. The learner may decline or leave.</p>
          {!candidate?.guardian_record && <fieldset className="grid gap-3 rounded-xl border border-gray-200 p-3">
            <legend className="px-1 text-sm font-semibold">Private guardian declaration</legend>
            <p className="text-xs text-gray-600">Required on the first invitation. These details are not shown to the learner or other members.</p>
            <label className="grid gap-1 text-sm">Your full name<input required className={fieldClass} value={guardian.name} onChange={e=>setGuardian({...guardian,name:e.target.value})} autoComplete="name"/></label>
            <label className="grid gap-1 text-sm">Your date of birth<input required type="date" className={fieldClass} value={guardian.dob} onChange={e=>setGuardian({...guardian,dob:e.target.value})} autoComplete="bday"/></label>
            <label className="grid gap-1 text-sm">Your email<input type="email" required={!guardian.phone} className={fieldClass} value={guardian.email} onChange={e=>setGuardian({...guardian,email:e.target.value})} autoComplete="email"/></label>
            <label className="grid gap-1 text-sm">Or your contact number<input type="tel" required={!guardian.email} className={fieldClass} value={guardian.phone} onChange={e=>setGuardian({...guardian,phone:e.target.value})} autoComplete="tel"/></label>
          </fieldset>}
          <label className="flex gap-3 text-sm"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} required className="mt-1"/>I am the parent or legal guardian and approve this supervised practice invitation. I will supervise participation.</label>
          <button type="submit" disabled={!approved||working} className="w-full rounded-xl bg-black px-4 py-3 text-sm font-medium text-white disabled:opacity-50">{working?"Sending…":"Send invitation"}</button>
        </>}
      </form>}
    </main>
  );
}
