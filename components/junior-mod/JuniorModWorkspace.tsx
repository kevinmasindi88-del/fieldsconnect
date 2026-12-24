"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

const tasks = [
  { key: "welcome", title: "Make a new learner feel welcome", prompt: "Imagine a new learner opens FC for the first time. What would make them feel comfortable?" },
  { key: "navigation", title: "Make navigation easier", prompt: "Imagine a learning app has Home, Skills and Help tabs. Are these labels easy to understand?" },
  { key: "friendly_example", title: "Practise kindness", prompt: 'Fictional example: a learner posts “I am proud of my first science project!” How could we encourage them?' },
  { key: "ideas", title: "Invent something useful", prompt: "Imagine a new feature that could help young learners discover their talents. What would it do?" },
] as const;

type Membership = { user_id: string; supervisor_id: string; revoked_at: string | null };
type Feedback = { id: string; user_id: string; task_key: string; outcome: string; notes: string; created_at: string };
type Workspace = { userId: string; admin: boolean; members: Membership[]; feedback: Feedback[] };

export function JuniorModWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [task, setTask] = useState<string>("welcome");
  const [outcome, setOutcome] = useState("idea");
  const [notes, setNotes] = useState("");
  const [profileId, setProfileId] = useState("");
  const [consentReviewed, setConsentReviewed] = useState(false);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) throw new Error("Workspace unavailable");
    const client = getSupabaseBrowserClient();
    const auth = await client.auth.getUser();
    if (auth.error || !auth.data.user) throw new Error("Please sign in");
    const [role, members, feedback] = await Promise.all([
      client.rpc("current_platform_role"),
      client.from("junior_fc_mod_members").select("user_id,supervisor_id,revoked_at"),
      client.from("junior_fc_mod_feedback").select("id,user_id,task_key,outcome,notes,created_at").order("created_at", { ascending: false }).limit(50),
    ]);
    if (role.error || members.error || feedback.error) throw new Error("Workspace unavailable");
    return { userId: auth.data.user.id, admin: role.data === "admin",
      members: (members.data ?? []) as Membership[], feedback: (feedback.data ?? []) as Feedback[] };
  }, []);

  useEffect(() => {
    let live = true;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      setWorkspace(null);
      setLoading(true);
      void load().then(data => {
        if (live && request === revision) setWorkspace(data);
      }).catch(() => {
        if (live && request === revision) setMessage("This workspace is unavailable.");
      }).finally(() => {
        if (live && request === revision) setLoading(false);
      });
    };
    refresh();
    if (!isSupabaseConfigured()) return () => { live = false; };
    const { data: { subscription } } = getSupabaseBrowserClient().auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "USER_UPDATED") {
        ++revision;
        setWorkspace(null);
        setNotes("");
        setProfileId("");
        setConsentReviewed(false);
        // Auth callback must return before performing further Supabase calls.
        window.setTimeout(() => { if (live) refresh(); }, 0);
      }
    });
    return () => { live = false; subscription.unsubscribe(); };
  }, [load]);

  const activeMember = workspace?.members.some(m => m.user_id === workspace.userId && !m.revoked_at) ?? false;
  const supervised = workspace?.members.filter(m => m.supervisor_id === workspace.userId) ?? [];
  const selected = tasks.find(t => t.key === task) ?? tasks[0];

  async function reloadForSameUser() {
    const data = await load();
    setWorkspace(current => current?.userId === data.userId ? data : current);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!workspace || !activeMember || busy) return;
    setBusy(true); setMessage("");
    try {
      const client = getSupabaseBrowserClient();
      const { error } = await client.from("junior_fc_mod_feedback").insert({ task_key: task, outcome, notes: notes.trim() });
      if (error) throw error;
      setNotes("");
      await reloadForSameUser();
      setMessage("Sent to your supervisor. Thank you!");
    } catch { setMessage("Could not send feedback. Ask your supervisor to check your access."); }
    finally { setBusy(false); }
  }

  async function enrol(event: FormEvent) {
    event.preventDefault();
    if (!workspace?.admin || !consentReviewed || busy) return;
    setBusy(true); setMessage("");
    try {
      const client = getSupabaseBrowserClient();
      const { error } = await client.from("junior_fc_mod_members").insert({
        user_id: profileId.trim(), supervisor_id: workspace.userId, consent_reviewed: true
      });
      if (error) throw error;
      setProfileId(""); setConsentReviewed(false);
      await reloadForSameUser(); setMessage("Junior FC Mod access enabled.");
    } catch { setMessage("Not enrolled. Verify the exact profile ID, private standard account, guardian declaration and approved consent before trying again."); }
    finally { setBusy(false); }
  }

  async function revoke(userId: string) {
    if (!workspace?.admin || busy || !window.confirm("Revoke this Junior FC Mod's access?")) return;
    setBusy(true); setMessage("");
    try {
      const { error } = await getSupabaseBrowserClient().from("junior_fc_mod_members")
        .update({ revoked_at: new Date().toISOString() }).eq("user_id", userId).is("revoked_at", null).select("user_id").single();
      if (error) throw error;
      await reloadForSameUser(); setMessage("Access revoked.");
    } catch { setMessage("Could not revoke access. Refresh and try again."); }
    finally { setBusy(false); }
  }

  const control = "min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-950";
  const action = "min-h-11 rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  const section = "space-y-3 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6";
  if (loading) return <main className="mx-auto max-w-3xl p-4 text-sm text-gray-600">Loading workspace…</main>;
  if (!workspace || (!workspace.admin && !activeMember)) {
    return <main className="mx-auto max-w-3xl p-4 text-sm text-gray-600">This private workspace is not available to your account.</main>;
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-3 py-5 sm:px-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-950">Junior FC Mod</h1>
        <p className="mt-1 text-sm text-gray-600">{activeMember ? "Practise with fictional examples and share your ideas with your supervisor." : "Supervised practice and feedback. No moderation privileges are granted."}</p>
      </header>
      {activeMember && <form className={section} onSubmit={submit}>
        <h2 className="text-base font-semibold text-gray-950">Choose a practice activity</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {tasks.map(t => <button key={t.key} type="button" aria-pressed={task === t.key}
            onClick={() => { setTask(t.key); setMessage(""); }}
            className={`min-h-16 rounded-xl border p-3 text-left text-sm font-medium ${task === t.key ? "border-gray-950 bg-gray-100 text-gray-950" : "border-gray-200 text-gray-700"}`}>{t.title}</button>)}
        </div>
        <div className="rounded-xl bg-gray-50 p-4 text-sm leading-relaxed text-gray-800">{selected.prompt}</div>
        <label className="block space-y-1 text-sm font-medium text-gray-900">Your feedback
          <select className={control} value={outcome} onChange={e => setOutcome(e.target.value)}>
            <option value="idea">I have an idea</option><option value="works">This works well</option><option value="improve">This could be better</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium text-gray-900">Your idea or suggestion
          <textarea className={control + " min-h-28"} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Share an idea. Do not include names, personal information, links or screenshots."/>
        </label>
        <button className={action} disabled={busy} type="submit">Send to my supervisor</button>
      </form>}
      {workspace.admin && <>
        <form className={section} onSubmit={enrol}>
          <h2 className="text-base font-semibold text-gray-950">Enrol a junior member</h2>
          <p className="text-sm text-gray-600">Use the verified profile ID only after the guardian declaration and consent have been properly reviewed. This does not create a real moderator.</p>
          <label className="block text-sm font-medium">Verified profile ID<input className={control} required value={profileId} onChange={e => setProfileId(e.target.value)} pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"/></label>
          <label className="flex items-start gap-2 text-sm text-gray-700"><input className="mt-1" type="checkbox" required checked={consentReviewed} onChange={e => setConsentReviewed(e.target.checked)}/>I have reviewed and recorded the guardian approval and verified the child's account and suitability for this supervised role.</label>
          <button className={action} type="submit" disabled={busy || !consentReviewed}>Enable supervised access</button>
        </form>
        <section className={section}>
          <h2 className="text-base font-semibold">My supervised members</h2>
          {!supervised.length && <p className="text-sm text-gray-600">No members enrolled.</p>}
          {supervised.map(m => <div key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2">
            <div className="min-w-0"><p className="break-all text-xs text-gray-600">{m.user_id}</p><p className="text-sm font-medium">{m.revoked_at ? "Revoked" : "Active"}</p></div>
            {!m.revoked_at && <button type="button" disabled={busy} onClick={() => void revoke(m.user_id)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Revoke access</button>}
          </div>)}
        </section>
      </>}
      {message && <p role="status" className="rounded-xl bg-gray-100 p-3 text-sm text-gray-800">{message}</p>}
      <section className={section}>
        <h2 className="text-base font-semibold">{activeMember ? "My submissions" : "Feedback from my junior members"}</h2>
        {workspace.feedback.length === 0 && <p className="text-sm text-gray-600">No submissions yet.</p>}
        {workspace.feedback.map(f => <article key={f.id} className="space-y-1 border-t border-gray-100 pt-3 text-sm">
          <div className="font-medium">{tasks.find(t => t.key === f.task_key)?.title ?? "Practice activity"}</div>
          <div className="text-xs text-gray-500">{new Date(f.created_at).toLocaleDateString()} · {f.outcome === "works" ? "Works well" : f.outcome === "improve" ? "Could be better" : "New idea"}</div>
          {workspace.admin && <p className="break-all text-xs text-gray-500">Member: {f.user_id}</p>}
          <p className="break-words text-gray-700">{f.notes || "Feedback recorded."}</p>
        </article>)}
      </section>
    </main>
  );
}
