import {
  sessionCents as cents,
  verifiedVideoPayment,
} from "@/lib/video-payment";
import { createClient } from "@supabase/supabase-js";
import { resolvePaystackMode } from "@/supabase/functions/_shared/paystack-mode";

const env = process.env;
const reply = (state: string, extra: Record<string, unknown> = {}) =>
  Response.json(
    { state, ...extra },
    { headers: { "Cache-Control": "private, no-store" } },
  );

async function api(url: string, key: string, body?: object) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Provider unavailable");
  return response.json();
}

async function join(id: string, expires: number, user: string, key: string) {
  const base = "https://api.daily.co/v1/";
  const name = "fc-" + id;
  const config = {
    exp: expires,
    eject_at_room_exp: true,
    max_participants: 2,
    enable_screenshare: true,
    enable_knocking: false,
    start_video_off: true,
    start_audio_off: true,
  };
  const getRoom = () => api(base + "rooms/" + name, key);
  const room = await api(base + "rooms", key, {
    name,
    privacy: "private",
    properties: config,
  }).catch(getRoom);
  if (
    room.config?.enable_recording ||
    room.name !== name ||
    room.privacy !== "private" ||
    room.config?.max_participants !== 2 ||
    room.config.exp !== expires ||
    room.config.eject_at_room_exp !== true ||
    !/^https:\/\/[a-z0-9-]+\.daily\.co\//i.test(room.url)
  )
    throw Error();
  const { token } = await api(base + "meeting-tokens", key, {
    properties: {
      room_name: name,
      exp: expires,
      eject_at_token_exp: true,
      user_id: user,
      is_owner: false,
      enable_recording_ui: false,
    },
  });
  if (!token) throw Error();
  return { url: room.url, token, expires };
}

export async function POST(request: Request) {
  try {
    const key = env.FC_DAILY_KEY;
    if (!key || !env.SUPABASE_SERVICE_ROLE_KEY || !env.FC_VIDEO_PILOT_IDS)
      return reply("hidden");
    const db = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL!,
      env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) return reply("hidden");
    const {
      data: { user },
    } = await db.auth.getUser(bearer.slice(7));
    if (!user) return reply("hidden");
    const { cycle, action } = await request.json();
    if (
      typeof cycle !== "string" ||
      !["status", "start", "redeem", "checkout", "verify"].includes(action)
    )
      return reply("hidden");
    const pilot = env.FC_VIDEO_PILOT_IDS.split(",").map((x) => x.trim());
    if (!pilot.includes(user.id)) return reply("hidden");
    const { data: pair } = await db
      .from("mentorships")
      .select("mentor_id,mentee_id")
      .eq("id", cycle)
      .maybeSingle();
    if (
      !pair ||
      !pilot.includes(pair.mentor_id) ||
      !pilot.includes(pair.mentee_id)
    )
      return reply("hidden");
    const secret = env.FC_VIDEO_PAYSTACK_KEY;
    const mode = resolvePaystackMode(env.FC_VIDEO_PAYMENT_MODE, secret);
    const read = async (intent: string) => {
      const { data, error } = await db.rpc("cycle_video_state", {
        p_cycle: cycle,
        p_actor: user.id,
        p_action: intent,
        p_mode: mode ?? "disabled",
      });
      if (error || !data) throw Error();
      return data;
    };
    const state = await read(action);
    if (state.state === "denied") return reply("hidden");
    if (state.state === "active" && ["start", "redeem"].includes(action)) {
      const ticket = await join(state.id, state.expires, user.id, key);
      const current = await read("status");
      if (current.id !== state.id) return reply("retry");
      const issued = await db
        .from("cycle_video_sessions")
        .update({ issued: true })
        .eq("id", state.id)
        .select("id")
        .single();
      if (issued.error || !issued.data) return reply("retry");
      return reply("joined", ticket);
    }
    if (state.state !== "payment")
      return reply(state.state, { expires: state.expires });
    if (!mode || !secret || !user.email || !env.NEXT_PUBLIC_APP_URL)
      return reply("locked");
    const orders = db.from("cycle_video_orders");
    const { data: pending, error } = await orders
      .select("*")
      .eq("cycle", cycle)
      .eq("mode", mode)
      .eq("pending", true)
      .maybeSingle();
    if (error) throw error;
    const base = "https://api.paystack.co/transaction/";
    if (
      pending &&
      !pending.checkout &&
      Date.parse(pending.created_at) < Date.now() - 120000
    ) {
      // A checkout URL is returned only after it has been persisted.
      const released = await db
        .from("cycle_video_orders")
        .update({ pending: false })
        .eq("reference", pending.reference)
        .is("checkout", null)
        .select("reference")
        .single();
      return reply(released.error ? "retry" : "payment");
    }
    if (pending) {
      if (action === "verify") {
        const result = await api(
          base + "verify/" + encodeURIComponent(pending.reference),
          secret,
        );
        if (
          pending.cents === cents &&
          verifiedVideoPayment(result, pending.reference, mode)
        ) {
          const updated = await db
            .from("cycle_video_orders")
            .update({ paid_at: new Date().toISOString(), pending: false })
            .eq("reference", pending.reference)
            .eq("pending", true);
          if (updated.error) throw updated.error;
          const current = await read("status");
          return reply(current.state, { expires: current.expires });
        }
      }
      if (
        action === "checkout" &&
        pending.payer === user.id &&
        pending.checkout
      )
        return reply("redirect", { url: pending.checkout });
      return reply("pending", {
        resume: pending.payer === user.id && !!pending.checkout,
      });
    }
    if (action !== "checkout") return reply("payment");
    const ref = "fc-video-" + crypto.randomUUID();
    const callback = new URL(
      "/mentorships/" + encodeURIComponent(cycle) + "?video=verify",
      env.NEXT_PUBLIC_APP_URL,
    );
    if (callback.protocol !== "https:") throw Error();
    const inserted = await orders.insert({
      reference: ref,
      cycle,
      payer: user.id,
      cents,
      mode,
    });
    if (inserted.error) return reply("retry");
    const check = await read("status");
    if (check.state !== "payment") {
      await db
        .from("cycle_video_orders")
        .update({ pending: false })
        .eq("reference", ref);
      return reply(check.state, { expires: check.expires });
    }
    const result = await api(base + "initialize", secret, {
      email: user.email,
      amount: cents,
      currency: "ZAR",
      reference: ref,
      callback_url: callback.href,
    });
    const url = result.data?.authorization_url;
    if (
      result.status !== true ||
      result.data.reference !== ref ||
      new URL(url).origin !== "https://checkout.paystack.com"
    )
      throw Error();
    const saved = await db
      .from("cycle_video_orders")
      .update({ checkout: url })
      .eq("reference", ref)
      .eq("pending", true)
      .select("reference")
      .single();
    if (saved.error) throw saved.error;
    return reply("redirect", { url });
  } catch {
    return reply("retry");
  }
}
