"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Access = { feedback: boolean; team: boolean; moderation: boolean };

export default function AdminAccessPage() {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) {
      setError(true);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    async function load() {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !auth.user) {
          setAccess({ feedback: false, team: false, moderation: false });
          return;
        }
        const [roleResult, teamResult] = await Promise.all([
          supabase.rpc("current_platform_role"),
          supabase.rpc("is_fc_team_member"),
        ]);
        if (!active) return;
        if (roleResult.error || teamResult.error) throw roleResult.error ?? teamResult.error;
        const role = roleResult.data ?? "user";
        const team = Boolean(teamResult.data);
        setAccess({
          feedback: role === "admin" || team,
          team: role === "senior_moderator" || role === "admin" || team,
          moderation: ["moderator", "senior_moderator", "admin"].includes(role),
        });
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        active = false;
        setAccess({ feedback: false, team: false, moderation: false });
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const links = [
    { title: "Feedback Review", href: "/feedback/manage", allowed: access?.feedback },
    { title: "FC Team", href: "/feedback/team", allowed: access?.team },
    { title: "Moderation", href: "/moderation/dashboard", allowed: access?.moderation },
  ].filter(link => link.allowed);

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-5 px-4 py-5 sm:px-6">
      <h1 className="text-2xl font-semibold text-gray-950">Admin access</h1>
      {error ? <p role="alert" className="text-sm text-gray-600">Unable to load access. Please refresh.</p> :
        !access ? <p className="text-sm text-gray-500">Loading...</p> :
        !links.length ? <p className="text-sm text-gray-600">This page is not available for your account.</p> :
        <nav aria-label="Admin access" className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {links.map(link => (
            <Link key={link.href} href={link.href} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-gray-900 hover:bg-gray-50">
              {link.title}
              <span aria-hidden="true" className="text-lg text-gray-400">›</span>
            </Link>
          ))}
        </nav>}
    </main>
  );
}
