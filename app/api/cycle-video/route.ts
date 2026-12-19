import { createClient } from "@supabase/supabase-js";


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
    const serverKey = env.FC_VIDEO_SERVER_KEY;
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) return reply("hidden");
    const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: {persistSession: false, autoRefreshToken: false},
      global: {headers: {Authorization: bearer}},
    });
    const {
      data: { user },
    } = await db.auth.getUser(bearer.slice(7));
    if (!user) return reply("hidden");
    const { cycle, action } = await request.json();
    if (typeof cycle !== "string" || !["status","start"].includes(action)) return reply("hidden");
    if (!key || !serverKey || env.FC_VIDEO_ENABLED !== "true") {
      if (action !== "status") return reply("hidden");
      const { data, error } = await db.rpc("video_review_allowed", { p_cycle: cycle });
      return reply(!error && data === true ? "review" : "hidden");
    }
    const read = async (intent: string, id?: string) => {
      const {data,error} = await db.rpc("video_pilot", {
        p_cycle:cycle, p_action:intent, p_key:serverKey, p_issue:id ?? null,
      });
      if(error || !data) throw Error();
      return data;
    };
    const state=await read(action);
    if(state.state==="denied") return reply("hidden");
    if(state.state==="active" && action==="start"){
      const ticket=await join(state.id,state.expires,user.id,key);
      if((await read("issue",state.id)).state!=="issued")return reply("retry");
      return reply("joined",ticket);
    }
    return reply(state.state,{expires:state.expires});
  }catch{return reply("hidden");}
}
