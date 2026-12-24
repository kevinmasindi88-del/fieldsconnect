"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

const exercises = [
  { prompt: "A classmate shares a helpful study tip. What should you do?", options: ["Thank them kindly", "Make fun of their idea"], correct: 0, explanation: "Encouraging helpful contributions builds a welcoming community." },
  { prompt: "Someone asks for your home address in a game. What should you do?", options: ["Share it", "Keep it private and tell a trusted adult"], correct: 1, explanation: "Keep personal information private and ask a trusted adult for help." },
  { prompt: "A discussion is becoming an argument. What should you do?", options: ["Join the argument", "Step away and ask a trusted adult for help"], correct: 1, explanation: "You do not need to handle disagreements yourself." },
];

export default function JuniorFcModPage() {
  const [access, setAccess] = useState<"loading" | "allowed" | "denied">("loading");
  const [answers, setAnswers] = useState<Record<number, number>>({});

  useEffect(() => {
    if (!isSupabaseConfigured()) { setAccess("denied"); return; }
    const supabase = getSupabaseBrowserClient();
    let disposed = false;
    let request = 0;

    async function checkAccess() {
      const version = ++request;
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw new Error("No authenticated member");
        const { data, error } = await supabase.from("junior_fc_mod_members")
          .select("user_id").eq("user_id", auth.user.id).maybeSingle();
        if (!disposed && version === request) setAccess(!error && data ? "allowed" : "denied");
      } catch {
        if (!disposed && version === request) setAccess("denied");
      }
    }

    void checkAccess();
    const refresh = () => { setAccess("loading"); void checkAccess(); };
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(() => void checkAccess(), 30000);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) { ++request; setAccess("denied"); setAnswers({}); }
    });
    return () => {
      disposed = true;
      window.removeEventListener("focus", refresh);
      window.clearInterval(interval);
      subscription.unsubscribe();
    };
  }, []);

  if (access !== "allowed") return (
    <main className="mx-auto max-w-xl p-6 text-gray-700" role="status">
      {access === "loading" ? "Checking access…" : "This practice workspace is not available to your account."}
    </main>
  );

  const score = exercises.filter((item, index) => answers[index] === item.correct).length;
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:p-8">
      <header className="rounded-2xl border border-gray-200 bg-white p-5">
        <h1 className="text-2xl font-bold text-gray-950">Junior FC Mod</h1>
        <p className="mt-2 text-sm text-gray-600">Practice building a safe, kind community with a trusted adult. These are fictional examples, not real reports.</p>
        <p className="mt-4 text-sm font-medium text-gray-900">{score} of {exercises.length} correct</p>
      </header>
      {exercises.map((item, index) => (
        <section key={item.prompt} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="font-semibold text-gray-950">{item.prompt}</h2>
          {item.options.map((option, choice) => (
            <button key={option} type="button" aria-pressed={answers[index] === choice}
              onClick={() => setAnswers(previous => ({ ...previous, [index]: choice }))}
              className={`block w-full rounded-xl border px-4 py-3 text-left text-sm ${answers[index] === choice ? "border-blue-600 bg-blue-50" : "border-gray-200 hover:bg-gray-50"}`}>
              {option}
            </button>
          ))}
          {answers[index] !== undefined && (
            <p role="status" className="text-sm text-gray-700">{answers[index] === item.correct ? "Well done! " : "Try again. "}{item.explanation}</p>
          )}
        </section>
      ))}
      <button type="button" onClick={() => setAnswers({})} className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-medium">Start again</button>
    </main>
  );
}
