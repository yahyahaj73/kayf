// Bad input, races and limits. Run on a fresh test server:
//   API=http://localhost:4000 OWNER_PASSWORD=… node test/hardening.mjs
import net from "node:net";
import WebSocket from "ws";

const API = process.env.API ?? "http://localhost:4000";
const WS = API.replace(/^http/, "ws") + "/api/chat/ws";
let failed = 0;
let n = 0;
const check = (name, ok, extra = "") => {
  n += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` ${extra}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, path, { token, body, raw } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: {
      ...(raw
        ? { "Content-Type": "application/octet-stream" }
        : body
          ? { "Content-Type": "application/json" }
          : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: r.status, body: json };
}
const alive = async () => {
  await sleep(600);
  try {
    return (await fetch(`${API}/health`)).ok;
  } catch {
    return false;
  }
};
const socket = (token) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(WS);
    ws.events = [];
    ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token })));
    ws.on("message", (m) => {
      const e = JSON.parse(m.toString());
      ws.events.push(e);
      if (e.type === "ready") resolve(ws);
    });
    ws.on("close", (code) => (ws.closedWith = code));
    ws.on("error", reject);
  });

// ---------- the server must survive anything a stranger sends
await new Promise((resolve) => {
  const s = net.connect(
    Number(new URL(API).port || 80),
    new URL(API).hostname,
    () =>
      s.write(
        "GET // HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n",
      ),
  );
  s.on("close", resolve);
  s.on("error", resolve);
  setTimeout(resolve, 800);
});
check("a malformed upgrade address doesn't stop the server", await alive());
await new Promise((resolve) => {
  const ws = new WebSocket(WS);
  ws.on("open", () => ws.send("x".repeat(20_000)));
  ws.on("close", resolve);
  ws.on("error", resolve);
  setTimeout(resolve, 1500);
});
check("an oversized live frame doesn't stop the server", await alive());
if (failed) {
  console.log("\nThe server is down: stopping here.");
  process.exit(1);
}

// ---------- three members: A and B friends, A and C friends
const owner = (
  await call("POST", "/api/auth/login", {
    body: { username: "owner", password: process.env.OWNER_PASSWORD },
  })
).body.accessToken;
const tag = Date.now()
  .toString(36)
  .replace(/[^a-z0-9]/g, "");
async function member(name) {
  const r = await call("POST", "/api/auth/register", {
    body: {
      username: `${name}${tag}`,
      firstName: name,
      password: "member-pass-1",
    },
  });
  return {
    id: r.body.user.id,
    token: r.body.accessToken,
    username: `${name}${tag}`,
  };
}
const [a, b, c] = [
  await member("hia"),
  await member("hib"),
  await member("hic"),
];
async function befriend(x, y) {
  await call("POST", "/api/friends/requests", {
    token: x.token,
    body: { userId: y.id },
  });
  const rq = await call("GET", "/api/friends/requests", { token: y.token });
  await call("POST", `/api/friends/requests/${rq.body.incoming[0].id}/accept`, {
    token: y.token,
  });
}
await befriend(a, b);
await befriend(b, c);
await befriend(a, c);
const cid = () => `h-${Math.random().toString(36).slice(2, 14)}`;
const send = (x, y, body) =>
  call("POST", `/api/c/chats/${y.id}/messages`, {
    token: x.token,
    body: { clientId: cid(), ...body },
  });
async function upload(x, bytes, mime = "image/jpeg") {
  const f = await call("POST", "/api/files", {
    token: x.token,
    body: { size: bytes.length, mime },
  });
  if (f.status !== 201) return f;
  await call("PUT", `/api/files/${f.body.id}/chunks/0`, {
    token: x.token,
    raw: bytes,
  });
  await call("POST", `/api/files/${f.body.id}/complete`, { token: x.token });
  return f;
}
const ref = (id, more = {}) => ({
  id,
  kind: "image",
  name: "p.jpg",
  mime: "image/jpeg",
  size: 4,
  ...more,
});

// ---------- somebody else's file
const file = (await upload(a, Buffer.from("abcd"))).body.id;
await send(a, b, { file: ref(file) });
const steal = await send(b, c, { file: ref(file, { once: true }) });
check(
  "a friend's file can't be sent on under a new message",
  steal.status === 400,
  steal.status,
);
if (steal.status === 201)
  await call("POST", `/api/c/messages/${steal.body.message.id}/viewed`, {
    token: c.token,
  });
check(
  "…so nobody can destroy it by «viewing» a copy",
  (await call("GET", `/api/files/${file}`, { token: a.token })).status === 200,
);
const mem = await call("POST", "/api/c/memories", {
  token: b.token,
  body: { kind: "image", fileId: file },
});
check("…nor keep it as a memory", mem.status === 400, mem.status);
const orig = (
  await call("GET", `/api/c/chats/${a.id}/messages`, { token: b.token })
).body.messages[0];
const fwd = await send(b, c, { forwardOf: orig.id });
check(
  "real forwarding still works",
  fwd.status === 201 &&
    (await call("GET", `/api/files/${file}`, { token: c.token })).status ===
      200,
);
const own = (await upload(a, Buffer.from("once"))).body.id;
const once = await send(a, b, { file: ref(own, { once: true }) });
await call("POST", `/api/c/messages/${once.body.message.id}/viewed`, {
  token: b.token,
});
check(
  "a view-once file is gone after viewing",
  (await call("GET", `/api/files/${own}`, { token: a.token })).status === 404,
);
check(
  "a file type can't carry other headers",
  (
    await call("POST", "/api/files", {
      token: a.token,
      body: { size: 4, mime: "text/html\r\nX: 1" },
    })
  ).status === 400,
);

// ---------- the monthly call counter
for (let i = 0; i < 5; i += 1)
  await call("POST", "/api/calls/usage", {
    token: b.token,
    body: { bytes: 20e9 },
  });
const usage = (await call("GET", "/api/admin/calls/usage", { token: owner }))
  .body.bytes;
check(
  "one account can't use up everyone's calls for the month",
  usage <= 25e9,
  usage,
);

// ---------- live channel
const gone = new WebSocket(WS);
await new Promise((r) => gone.on("open", r));
gone.on("error", () => undefined);
gone.send(JSON.stringify({ type: "auth", token: c.token }));
gone.terminate(); // the network dropped while signing in
await sleep(500);
const seen = (
  await call("GET", `/api/presence?ids=${c.id}`, { token: a.token })
).body.presence[0];
check(
  "a connection lost while signing in isn't «online» forever (no lost notifications)",
  seen.online === false,
  JSON.stringify(seen),
);

const live = await socket(b.token);
await call("POST", `/api/admin/users/${b.id}/suspend`, { token: owner });
await sleep(300);
const before = live.events.length;
await send(a, b, { text: "بعد الإيقاف" });
await sleep(400);
check(
  "a suspended member's live connection is closed",
  live.closedWith === 4001 && live.events.length === before,
  live.closedWith,
);
await call("POST", `/api/admin/users/${b.id}/unsuspend`, { token: owner });

const phone = await call("POST", "/api/auth/login", {
  body: { username: c.username, password: "member-pass-1" },
});
const other = await socket(phone.body.accessToken);
const same = await socket(c.token);
await call("POST", "/api/auth/change-password", {
  token: c.token,
  body: { currentPassword: "member-pass-1", newPassword: "member-pass-2" },
});
await sleep(300);
check(
  "changing the password closes the other devices at once",
  other.closedWith === 4001,
  other.closedWith,
);

check(
  "…and the phone that changed it isn't cut off before it has its new session",
  same.closedWith === undefined,
  same.closedWith,
);

// ---------- guessing
const wrong = await Promise.all(
  Array.from({ length: 5 }, () =>
    call("POST", "/api/auth/login", {
      body: { username: a.username, password: "wrong-pass" },
    }),
  ),
);
const after = await call("POST", "/api/auth/login", {
  body: { username: a.username, password: "member-pass-1" },
});
check(
  "wrong passwords sent all at once still lock the account",
  wrong.every((w) => w.status === 401 || w.status === 423) &&
    after.status === 423,
  after.status,
);
let limited = 0;
for (let i = 0; i < 40; i += 1)
  if (
    (
      await call("PUT", "/api/account/username", {
        token: a.token,
        body: { username: "owner" },
      })
    ).status === 429
  )
    limited += 1;
check(
  "changing the username can't be used to look for names",
  limited > 0,
  limited,
);

console.log(
  failed ? `\n${failed} of ${n} FAILED` : `\nAll ${n} hardening checks passed.`,
);
process.exit(failed ? 1 : 0);
