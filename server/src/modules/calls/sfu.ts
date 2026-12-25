import { config } from "../../config";
import { HttpError } from "../../lib/http-error";

/**
 * Cloudflare Realtime SFU (group calls): each person sends one copy of their
 * voice / picture to Cloudflare, which passes it on to the others. The app
 * secret stays on this server; phones only exchange SDP with us.
 */
export interface SfuTrack {
  location: "local" | "remote";
  mid?: string;
  trackName: string;
  sessionId?: string;
}

interface SfuReply {
  sessionId?: string;
  sessionDescription?: { type: string; sdp: string };
  requiresImmediateRenegotiation?: boolean;
  tracks?: (SfuTrack & { errorCode?: string; errorDescription?: string })[];
  errorCode?: string;
  errorDescription?: string;
}

export const sfuReady = () =>
  !!config.calls.sfuAppId && !!config.calls.sfuToken;

async function call(
  method: "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<SfuReply> {
  if (!sfuReady()) throw new HttpError(503, "GROUP_CALLS_OFF");
  const r = await fetch(
    `${config.calls.sfuBase}/apps/${encodeURIComponent(config.calls.sfuAppId!)}${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${config.calls.sfuToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    },
  );
  const j = (await r.json().catch(() => ({}))) as SfuReply;
  if (!r.ok || j.errorCode) {
    console.error(
      `SFU ${path.replace(/[0-9a-f]{16,}/g, "…")}: HTTP ${r.status} ${j.errorCode ?? ""} ${j.errorDescription ?? ""}`,
    );
    throw new HttpError(502, "GROUP_CALL_FAILED");
  }
  return j;
}

export async function newSession(): Promise<string> {
  const id = (await call("POST", "/sessions/new")).sessionId;
  if (!id) throw new HttpError(502, "GROUP_CALL_FAILED");
  return id;
}

/** Sends one track to the SFU; returns its answer. */
export async function publish(
  session: string,
  offer: string,
  mid: string,
  trackName: string,
) {
  const j = await call("POST", `/sessions/${session}/tracks/new`, {
    sessionDescription: { type: "offer", sdp: offer },
    tracks: [{ location: "local", mid, trackName }],
  });
  if (!j.sessionDescription || j.tracks?.some((t) => t.errorCode))
    throw new HttpError(502, "GROUP_CALL_FAILED");
  return j.sessionDescription.sdp;
}

/** Asks for other people's tracks; the SFU makes the offer. */
export async function pull(
  session: string,
  tracks: { sessionId: string; trackName: string }[],
) {
  const j = await call("POST", `/sessions/${session}/tracks/new`, {
    tracks: tracks.map((t) => ({ location: "remote", ...t })),
  });
  return { sdp: j.sessionDescription?.sdp ?? null, tracks: j.tracks ?? [] };
}

export const answer = (session: string, sdp: string) =>
  call("PUT", `/sessions/${session}/renegotiate`, {
    sessionDescription: { type: "answer", sdp },
  });
