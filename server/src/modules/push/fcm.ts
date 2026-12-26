import { createSign } from "crypto";

/**
 * Firebase Cloud Messaging (HTTP v1) with a service account, no SDK:
 * a signed JWT is exchanged for a 1-hour access token, then messages are posted.
 */
type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

export type FcmResult = "ok" | "gone" | "error";

export class Fcm {
  private account: ServiceAccount;
  private token: { value: string; until: number } | null = null;

  constructor(json: string) {
    const a = JSON.parse(json) as Partial<ServiceAccount>;
    if (!a.project_id || !a.client_email || !a.private_key)
      throw new Error("FIREBASE_SERVICE_ACCOUNT is incomplete");
    this.account = a as ServiceAccount;
  }

  private async accessToken() {
    if (this.token && this.token.until > Date.now() + 60_000)
      return this.token.value;
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString("base64url");
    const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
      iss: this.account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })}`;
    const sig = createSign("RSA-SHA256")
      .update(unsigned)
      .sign(this.account.private_key)
      .toString("base64url");
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${sig}`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`FCM auth failed: ${r.status}`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    this.token = {
      value: j.access_token,
      until: Date.now() + j.expires_in * 1000,
    };
    return j.access_token;
  }

  /** A visible notification; `tag` makes newer ones from the same friend replace older ones. */
  async send(
    token: string,
    n: {
      title: string;
      body: string;
      tag: string;
      /** The account it is for. */
      to?: string;
      open?: string;
      call?: boolean;
      ring?: Record<string, string>;
    },
  ): Promise<FcmResult> {
    const r = await fetch(
      `https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: n.ring
            ? {
                // The app's own receiver draws it (kayf-call, CallPushReceiver.kt).
                token,
                data: n.ring,
                android: { priority: "high", ttl: "45s" },
              }
            : {
                token,
                notification: { title: n.title, body: n.body },
                data: {
                  ...(n.to ? { kayf_to: n.to } : {}),
                  ...(n.open ? { kayf_open: n.open } : {}),
                },
                android: {
                  priority: "high",
                  ttl: n.call ? "45s" : "86400s",
                  collapse_key: n.tag,
                  // `alerts` rings in normal mode and vibrates in vibrate mode (the app
                  // creates the channel; the old silent `messages` channel is removed).
                  notification: {
                    tag: n.tag,
                    // `calls` = the phone's ringtone (created natively by the app).
                    channel_id: n.call ? "calls" : "alerts",
                    ...(n.call
                      ? {}
                      : { sound: "default", default_sound: true }),
                    default_vibrate_timings: true,
                    notification_priority: "PRIORITY_HIGH",
                  },
                },
              },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (r.ok) return "ok";
    // The app was uninstalled or the token replaced.
    if (r.status === 404 || r.status === 400) {
      const text = await r.text();
      if (
        /UNREGISTERED|INVALID_ARGUMENT.*registration/i.test(text) ||
        r.status === 404
      )
        return "gone";
    }
    return "error";
  }
}
