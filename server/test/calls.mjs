/**
 * Calls: ICE servers for signed-in members, TURN usage, stop at 950 GB.
 * Run on a fresh server started with TURN_TEST_FAKE=1 (it pauses calls for the month).
 *   OWNER_PASSWORD=... npm run test:calls
 */
import pg from "pg";

const API = process.env.API_URL ?? "http://localhost:4000";
const OWNER = {
  username: process.env.OWNER_USERNAME ?? "owner",
  password: process.env.OWNER_PASSWORD,
};
let passed = 0;
const check = (name, cond, extra) => {
  if (!cond) {
    console.error(`FAIL  ${name}`, extra ?? "");
    process.exit(1);
  }
  passed += 1;
  console.log(`ok    ${name}`);
};
async function json(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text ? JSON.parse(text) : null,
  };
}
const owner = (await json("POST", "/api/auth/login", { body: OWNER })).body
  .accessToken;
const tag = Date.now().toString(36);
const PASS = "member-pass-1";
const approve = async (username) => {
  const u = (
    await json("GET", "/api/admin/users?status=active", { token: owner })
  ).body.users.find((x) => x.username === username);
  await json("POST", `/api/admin/users/${u.id}/approve`, { token: owner });
  return u.id;
};
const login = (name) =>
  json("POST", "/api/auth/login", { body: { username: name, password: PASS } });

const mk = async (name) => {
  const u = `${name}${tag}`;
  await json("POST", "/api/auth/register", {
    body: { username: u, firstName: name, password: PASS },
  });
  const id = await approve(u);
  return { u, id, token: (await login(u)).body.accessToken };
};
const a = await mk("ca");

let r = await json("GET", "/api/calls/ice");
check("ICE servers need sign-in", r.status === 401, r);
r = await json("GET", "/api/calls/ice", { token: a.token });
check(
  "a member gets STUN + TURN",
  r.status === 200 &&
    r.body.iceServers[0].urls[0].startsWith("stun:") &&
    r.body.iceServers.some(
      (x) => x.urls[0].startsWith("turn:") && x.username && x.credential,
    ),
  r.body,
);
check(
  "no caching of credentials",
  r.headers.get("cache-control") === "no-store",
);

r = await json("POST", "/api/calls/usage", {
  token: a.token,
  body: { bytes: -1 },
});
check("negative usage is refused", r.status === 400, r);
r = await json("POST", "/api/calls/usage", {
  token: a.token,
  body: { bytes: 21e9 },
});
check("one report can not add more than 20 GB", r.status === 400, r);

r = await json("GET", "/api/admin/calls/usage", { token: a.token });
check("members can not read the usage", r.status === 403, r);
r = await json("GET", "/api/admin/calls/usage", { token: owner });
const start = r.body.bytes;
check(
  "the owner sees this month's usage",
  r.status === 200 && typeof start === "number" && r.body.stopBytes === 950e9,
  r.body,
);

r = await json("POST", "/api/calls/usage", {
  token: a.token,
  body: { bytes: 1234 },
});
r = await json("GET", "/api/admin/calls/usage", { token: owner });
check("a report is added", r.body.bytes === start + 1234, r.body);
const used = r.body.bytes;

// ---- signalling: camera on / off, long calls ----
const b = await mk("cb"),
  c = await mk("cc");
await json("POST", "/api/friends/requests", {
  token: a.token,
  body: { userId: b.id },
});
const fr = (await json("GET", "/api/friends/requests", { token: b.token })).body
  .incoming[0];
await json("POST", `/api/friends/requests/${fr.id}/accept`, { token: b.token });
const sig = (who, to, op, extra = {}) =>
  json("POST", "/api/calls/signal", {
    token: who.token,
    body: {
      to: to.id,
      callId: "call-test-0001",
      op,
      dev: "devtest1",
      ...extra,
    },
  });
r = await sig(a, b, "offer", {
  sdp: "v=0\n" + "a".repeat(45_000),
  video: true,
});
check("a video offer (long SDP) goes through", r.status === 200, r);
r = await json("GET", "/api/calls/pending", { token: b.token });
check(
  "the friend's phone sees a video call ringing",
  r.body.calls?.[0]?.video === true,
  r.body,
);
await sig(b, a, "ringing");
await sig(b, a, "busy");
r = await json("GET", "/api/calls/pending", { token: b.token });
check(
  "«busy» from a phone that already rings doesn't end the call",
  r.body.calls?.length === 1,
  r.body,
);
r = await sig(b, a, "cam", { video: false });
check("camera on / off is relayed", r.status === 200, r);
r = await json("POST", "/api/calls/signal", {
  token: a.token,
  body: { to: b.id, callId: "call-long-0002", op: "hangup", dev: "devtest1" },
});
check(
  "hanging up works after the ringing entry is gone (long call)",
  r.status === 200,
  r,
);
r = await json("POST", "/api/calls/signal", {
  token: c.token,
  body: { to: b.id, callId: "call-long-0002", op: "hangup", dev: "devtest1" },
});
check("a stranger can't send call signals", r.status === 403, r);

// ---- group calls: who may enter (the media itself is tested in a browser) ----
const g = (who, method, path, body) =>
  json(method, `/api/calls/group${path}`, { token: who.token, body });
r = await g(a, "POST", "", { dev: "deva1", video: false, invite: [c.id] });
if (r.status === 503) console.log("(no SFU configured: group checks skipped)");
else {
  check(
    "ringing only non-friends is refused",
    r.status === 403 && r.body.error.code === "CALLS_PRIVACY",
    r,
  );
  r = await g(a, "POST", "", {
    dev: "deva1",
    video: true,
    invite: [b.id, c.id],
  });
  check(
    "start a group call: the friend rings, the stranger is left out",
    r.status === 201 &&
      r.body.refused[0] === c.id &&
      r.body.room.ringing.length === 1,
    r,
  );
  const gid = r.body.room.id;
  r = await g(b, "GET", "/pending");
  check(
    "the friend sees it ringing",
    r.body.calls[0]?.room.id === gid && r.body.calls[0].from === a.id,
    r.body,
  );
  r = await g(c, "POST", `/${gid}/join`, { dev: "devc1" });
  check("a stranger who knows the id can't join", r.status === 404, r);
  r = await g(b, "POST", `/${gid}/pull`, {
    want: [{ track: "audio-x" }],
    fresh: true,
  });
  check("ringing isn't enough to listen", r.status === 404, r);
  r = await g(b, "POST", `/${gid}/join`, { dev: "devb1" });
  check(
    "the friend joins",
    r.status === 200 &&
      r.body.room.members.length === 2 &&
      r.body.room.ringing.length === 0,
    r,
  );
  r = await g(b, "POST", `/${gid}/pull`, {
    want: [{ track: "audio-made-up" }],
    fresh: true,
  });
  check(
    "unknown tracks are never asked for",
    r.status === 200 && r.body.sdp === null,
    r,
  );
  r = await g(a, "POST", `/${gid}/leave`);
  r = await g(b, "POST", `/${gid}/state`, {});
  check("the call ends when one person is left", r.status === 404, r);
}

// Push the month past 950 GB → calls stop. (One account can't report that much:
// it is written straight to the test database.)
const db = new pg.Client({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://postgres:pw@127.0.0.1:5544/devchat",
});
await db.connect();
await db.query("UPDATE turn_usage SET bytes = $1", [951e9]);
await db.end();
r = await json("GET", "/api/admin/calls/usage", { token: owner });
check(
  "warning + paused at 950 GB",
  r.body.warning === true && r.body.paused === true,
  r.body,
);
r = await json("GET", "/api/calls/ice", { token: a.token });
check(
  "no ICE servers once paused (CALLS_PAUSED)",
  r.status === 503 && r.body.error.code === "CALLS_PAUSED",
  r,
);

console.log(`\nAll ${passed} call checks passed.`);
