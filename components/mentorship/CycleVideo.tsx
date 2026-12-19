"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

type Room = {
  state: string;
  expires?: number;
  token?: string;
  url?: string;
  resume?: boolean;
};
const button =
  "rounded-full bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

function Call({ room, close }: { room: Room; close: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false;
    let destroy = () => {};
    const tick = () => {
      const seconds = Math.max(
        0,
        room.expires! - Math.floor(Date.now() / 1000),
      );
      setLeft(seconds);
      if (!seconds) close();
    };
    const timer = setInterval(tick, 1000);
    import("@daily-co/daily-js")
      .then(async ({ default: Daily }) => {
        if (disposed || !host.current) return;
        const frame = Daily.createFrame(host.current, {
          showLeaveButton: true,
          iframeStyle: { width: "100%", height: "100%", border: "0" },
        });
        destroy = () => {
          void frame.destroy();
        };
        frame.on("left-meeting", () => {
          if (!disposed) close();
        });
        await frame.join({ url: room.url, token: room.token });
        if (!disposed) frame.setBandwidth({ kbs: 400 });
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      clearInterval(timer);
      destroy();
    };
  }, [room, close]);
  return (
    <div>
      <div className="my-3 flex items-center justify-between gap-2">
        <strong>
          {left === null
            ? "Connecting…"
            : Math.floor(left / 60) +
              ":" +
              String(left % 60).padStart(2, "0") +
              " left"}
        </strong>
        <button onClick={close} className={button}>
          Leave call
        </button>
      </div>
      <p role="status" className="font-medium text-amber-800">
        {left !== null && left <= 300
          ? left <= 60
            ? "Final minute. The call will end automatically."
            : "Five minutes or less remaining."
          : ""}
      </p>
      {error && (
        <p role="alert">
          Unable to connect. Leave and rejoin within the same session.
        </p>
      )}
      <div
        className="h-[58vh] overflow-hidden rounded-xl bg-slate-950"
        ref={host}
      />
    </div>
  );
}

export function CycleVideo({ cycle }: { cycle: string }) {
  const [room, setRoom] = useState<Room>({ state: "hidden" });
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action: string) => {
      setBusy(true);
      try {
        const { data } = await getSupabaseBrowserClient().auth.getSession();
        if (!data.session) return;
        const r = await fetch("/api/cycle-video", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + data.session.access_token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ cycle, action }),
        });
        const result: Room = await r.json();
        if (result.state === "redirect" && result.url) {
          location.assign(result.url);
          return;
        }
        setRoom(result);
      } catch {
        setRoom({ state: "hidden" });
      } finally {
        setBusy(false);
      }
    },
    [cycle],
  );
  useEffect(() => {
    const timer = setTimeout(() => void run("status"), 0);
    return () => clearTimeout(timer);
  }, [run]);
  const close = useCallback(() => {
    setRoom({ state: "hidden" });
    void run("status");
  }, [run]);
  const s = room.state;
  if (s === "hidden") return null;
  if (s === "review") return (
    <section aria-label="Live session preview" className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <rect x="2" y="5" width="14" height="14" rx="3" />
          <path d="M16 10l6-4v12l-6-4z" />
        </svg>
        <h2 className="text-lg font-semibold text-slate-950">Live session</h2>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">Private preview</span>
      </div>
      <p className="mt-2 text-sm font-medium text-slate-800">One free 30-minute video call every 7 days</p>
      <p className="mt-1 mb-4 text-sm text-slate-600">Only you and your mentorship partner can join. Calls are disabled during this preview.</p>
      <button type="button" disabled className="min-h-11 w-full cursor-not-allowed rounded-full bg-slate-200 px-5 py-2 text-sm font-semibold text-slate-600 sm:w-auto">Start free call</button>
    </section>
  );
  return (
    <section className="mb-4 min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-950">Live session</h2>
      {s === "joined" ? (
        <Call room={room} close={close} />
      ) : (
        <>
          <p className="my-2 text-sm text-slate-600" role="status">
            {
              (
                {
                  free: "One free 30-minute call for both of you every 7 days, subject to monthly availability. Start when you’re both ready. The timer starts immediately.",
                  active:
                    "Your call is open until " +
                    (room.expires
                      ? new Date(room.expires * 1000).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "the session ends") +
                    ". Rejoining won’t reset the timer.",
                  payment:
                    "The free allowance is used up. Either of you can pay R10 once for both of you. Your extra 30 minutes start when one of you starts the call.",
                  pending:
                    "A checkout is open for this cycle. Check payment before starting a call.",
                  locked:
                    "Free session limit reached. Extra calls are disabled during the pilot.",
                  credit:
                    "Payment confirmed for both participants. Start your 30 minutes when you’re both ready.",
                  retry:
                    "Unable to confirm session status. Refresh before trying again.",
                } as Record<string, string>
              )[s]
            }
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {["active", "free", "credit"].includes(s) && (
              <button
                disabled={busy}
                className={button}
                onClick={() => run(s === "credit" ? "redeem" : "start")}
              >
                {s === "active"
                  ? "Join call"
                  : s === "free"
                    ? "Start free call"
                    : "Start paid call"}
              </button>
            )}
            {(s === "payment" || room.resume) && (
              <button
                className={button}
                disabled={busy}
                onClick={() => run("checkout")}
              >
                {room.resume ? "Resume R10 checkout" : "Pay R10 with Paystack"}
              </button>
            )}
            <button
              disabled={busy}
              className="text-sm font-medium underline"
              onClick={() => run(s === "pending" ? "verify" : "status")}
            >
              {busy
                ? "Checking…"
                : s === "pending"
                  ? "Check payment"
                  : "Refresh"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function VideoUsage() {
  const [usage, setUsage] = useState<{
    reserved: number;
    paid: number;
    active: number;
  } | null>(null);
  useEffect(() => {
    void getSupabaseBrowserClient()
      .rpc("cycle_video_usage")
      .then(({ data }) => setUsage(data));
  }, []);
  return usage ? (
    <section className="my-4 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">Live sessions · this month (UTC)</h2>
      <p>
        {usage.reserved.toLocaleString()} / 9,000 free participant-minutes
        reserved · {usage.paid} paid sessions · {usage.active} open
      </p>
    </section>
  ) : null;
}
