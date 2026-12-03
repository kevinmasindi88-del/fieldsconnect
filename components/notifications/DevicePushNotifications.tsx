"use client";

import { useEffect, useState } from "react";
import {
  restoreDevicePushForSignedInUser,
  setDevicePushOptIn,
  waitForDevicePushRestore,
} from "@/lib/push-preferences";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/browser";

type PushState =
  | "checking"
  | "unsupported"
  | "disabled"
  | "enabled"
  | "blocked";

function urlBase64ToUint8Array(base64String: string) {
  const padding =
    "=".repeat((4 - (base64String.length % 4)) % 4);

  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);

  return Uint8Array.from(
    Array.from(rawData).map(
      (character) => character.charCodeAt(0)
    )
  );
}

export function DevicePushNotifications() {
  const [pushState, setPushState] =
    useState<PushState>("checking");

  const [message, setMessage] =
    useState<string | null>(null);

  const [isWorking, setIsWorking] =
    useState(false);

  const vapidPublicKey =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    let cancelled = false;

    async function checkPushStatus() {
      if (
        typeof window === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (!cancelled) setPushState("unsupported");
        return;
      }

      if (Notification.permission === "denied") {
        if (!cancelled) setPushState("blocked");
        return;
      }

      if (!isSupabaseConfigured()) {
        if (!cancelled) setPushState("disabled");
        return;
      }

      try {
        const supabase = getSupabaseBrowserClient();
        const { data: { user }, error } =
          await supabase.auth.getUser();

        if (error) throw error;

        if (!user) {
          if (!cancelled) setPushState("disabled");
          return;
        }

        const restored =
          await restoreDevicePushForSignedInUser(user.id);

        if (!cancelled) {
          setPushState(restored ? "enabled" : "disabled");
        }
      } catch (error) {
        if (!cancelled) {
          setPushState("disabled");
          setMessage(
            error instanceof Error
              ? error.message
              : "Unable to check device notification status."
          );
        }
      }
    }

    void checkPushStatus();

    return () => {
      cancelled = true;
    };
  }, []);

  async function enablePushNotifications() {
    setMessage(null);

    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured.");
      return;
    }

    if (!vapidPublicKey) {
      setMessage(
        "Device notifications are not configured yet."
      );
      return;
    }

    setIsWorking(true);

    try {
      const permission =
        await Notification.requestPermission();

      if (permission !== "granted") {
        setPushState(
          permission === "denied"
            ? "blocked"
            : "disabled"
        );

        setMessage(
          permission === "denied"
            ? "Notifications are blocked in your browser settings."
            : "Notification permission was not granted."
        );
        return;
      }

      const supabase = getSupabaseBrowserClient();
      const { data: { user }, error: userError } =
        await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        throw new Error("Sign in to enable device notifications.");
      }

      await waitForDevicePushRestore(user.id);

      const registration =
        await navigator.serviceWorker.register(
          "/sw.js"
        );

      let subscription =
        await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription =
          await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey:
              urlBase64ToUint8Array(
                vapidPublicKey
              ),
          });
      }

      const subscriptionJson =
        subscription.toJSON();

      const p256dh =
        subscriptionJson.keys?.p256dh;

      const auth =
        subscriptionJson.keys?.auth;

      if (!p256dh || !auth) {
        throw new Error(
          "The browser did not provide valid push subscription keys."
        );
      }

      const { data: { user: currentUser } } =
        await supabase.auth.getUser();

      if (currentUser?.id !== user.id) {
        throw new Error("Account changed while enabling notifications.");
      }

      const { error } = await supabase.rpc(
        "register_push_subscription",
        {
          subscription_endpoint:
            subscription.endpoint,
          subscription_p256dh: p256dh,
          subscription_auth: auth,
          subscription_user_agent:
            navigator.userAgent,
        }
      );

      if (error) throw error;

      setDevicePushOptIn(user.id, true, p256dh);
      setPushState("enabled");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to enable device notifications."
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function disablePushNotifications() {
    setMessage(null);
    setIsWorking(true);

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { user }, error: userError } =
        await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        throw new Error("Sign in to disable device notifications.");
      }

      await waitForDevicePushRestore(user.id);

      const registration =
        await navigator.serviceWorker.getRegistration();

      const subscription =
        registration
          ? await registration.pushManager.getSubscription()
          : null;

      if (!subscription) {
        setDevicePushOptIn(user.id, false);
        setPushState("disabled");
        return;
      }

      const endpoint = subscription.endpoint;

      const { error } = await supabase.rpc(
        "unregister_push_subscription",
        {
          subscription_endpoint: endpoint,
        }
      );

      if (error) throw error;

      await subscription.unsubscribe();

      setDevicePushOptIn(user.id, false);
      setPushState("disabled");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to disable device notifications."
      );
    } finally {
      setIsWorking(false);
    }
  }

  if (pushState === "checking") {
    return null;
  }

  if (pushState === "unsupported") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
        <p className="text-sm font-semibold text-slate-900">
          Device notifications
        </p>
        <p className="mt-1 text-sm text-gray-600">
          This browser does not support web push
          notifications.
        </p>
      </div>
    );
  }

  if (pushState === "blocked") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
        <p className="text-sm font-semibold text-slate-900">
          Device notifications
        </p>
        <p className="mt-1 text-sm text-gray-600">
          Notifications are blocked. Enable them in
          your browser or device settings, then return
          here.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900"><svg aria-hidden="true" className="h-5 w-5 shrink-0 text-blue-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>Device notifications</p>
        {pushState === "enabled" ? (
          <button
            aria-label="Disable device notifications"
            className="min-h-10 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
            disabled={isWorking}
            onClick={disablePushNotifications}
            type="button"
          >
            {isWorking ? "Disabling..." : "Disable"}
          </button>
        ) : (
          <button
            aria-label="Enable device notifications"
            className="min-h-10 shrink-0 rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
            disabled={isWorking}
            onClick={enablePushNotifications}
            type="button"
          >
            {isWorking ? "Enabling..." : "Enable"}
          </button>
        )}
      </div>

      {message && (
        <p className="mt-3 text-sm text-gray-700" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
