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
        setRoom({ state: "retry" });
      } finally {
        setBusy(false);
      }
    },
    [cycle],
  );
  useEffect(() => {
    const verify =
      new URLSearchParams(location.search).get("video") === "verify";
    const timer = setTimeout(() => void run(verify ? "verify" : "status"), 0);
    return () => clearTimeout(timer);
  }, [run]);
  const close = useCallback(() => {
    setRoom({ state: "hidden" });
    void run("status");
  }, [run]);
  const s = room.state;
  if (s === "hidden") return null;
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
