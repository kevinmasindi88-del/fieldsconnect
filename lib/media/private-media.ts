"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Bucket = "profile-avatars" | "timeline-images" | "market-listing-images";
const pending = new Map<string, Promise<Blob | null>>();

// Only deduplicate concurrent requests for the same account and object.
// No signed bearer URLs or persistent media cache are created.
function readMedia(bucket: Bucket, path: string, accountId: string) {
  const key = JSON.stringify([accountId, bucket, path]);
  const existing = pending.get(key);
  if (existing) return existing;
  const task = (async () => {
    const { data, error } = await getSupabaseBrowserClient().storage.from(bucket).download(path);
    return error || !data ? null : data;
  })().catch(() => null).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export function usePrivateMediaUrl(bucket: Bucket, path: string | null | undefined) {
  const [media, setMedia] = useState<{path: string; bucket: Bucket; url: string} | null>(null);
  useEffect(() => {
    let active = true;
    let generation = 0;
    let localUrl: string | null = null;
    let accountId: string | null = null;
    function clear() {
      if (localUrl) URL.revokeObjectURL(localUrl);
      localUrl = null;
      if (active) setMedia(null);
    }
    clear();
    if (!path || !isSupabaseConfigured()) return;
    const objectPath = path;
    const client = getSupabaseBrowserClient();
    async function load(id: string | null) {
      if (!active || id === accountId) return;
      accountId = id;
      const request = ++generation;
      clear();
      if (!id) return;
      const blob = await readMedia(bucket, objectPath, id);
      if (!active || request !== generation || !blob) return;
      localUrl = URL.createObjectURL(blob);
      setMedia({path: objectPath, bucket, url: localUrl});
    }
    const {data: {subscription}} = client.auth.onAuthStateChange((_event, session) => {
      // Avoid invoking Supabase APIs inside its auth callback.
      const id = session?.user.id ?? null;
      if (id !== accountId) { generation++; clear(); }
      if (!id) { accountId = null; return; }
      void Promise.resolve().then(() => load(id));
    });
    void client.auth.getSession().then(({data}) => load(data.session?.user.id ?? null)).catch(() => {});
    return () => { active = false; generation++; subscription.unsubscribe(); clear(); };
  }, [bucket, path]);
  return media?.path === path && media.bucket === bucket ? media.url : null;
}
