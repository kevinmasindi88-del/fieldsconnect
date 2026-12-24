"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";



export default function AdminAccessPage() {
  const [access, setAccess] = useState<boolean | null>(null);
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
          setAccess(false);
          return;
        }
        const roleResult = await supabase.rpc("current_platform_role");
        if (!active) return;
        if (roleResult.error) throw roleResult.error;
        setAccess(roleResult.data === "admin");
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        active = false;
        setAccess(false);
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const links = [
    { title: "Feedback Review", href: "/feedback/manage",  },
    { title: "FC Team", href: "/feedback/team",  },
    { title: "Junior FC Mod recruitment", href: "/admin-access/junior-fc-mod" },
    { title: "Moderation", href: "/moderation/dashboard",  },
  ];

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-5 px-4 py-5 sm:px-6">
      <h1 className="text-2xl font-semibold text-gray-950">Admin access</h1>
      {error ? <p role="alert" className="text-sm text-gray-600">Unable to load access. Please refresh.</p> :
        access === null ? <p className="text-sm text-gray-500">Loading...</p> :
        !access ? <p className="text-sm text-gray-600">This page is not available for your account.</p> :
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
