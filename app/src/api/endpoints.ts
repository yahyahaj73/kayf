import { deviceName } from '@/lib/device-info';
import { Platform } from 'react-native';
import type { KindInput, Kinds, ReplyPreview, Sticker, StickerPack, SuggestedPack } from '@/chat/kinds';
import type { EmojiRef, TextEmoji } from '@/emoji/entities';
import { api, PhotoVisibility, Session, SelfUser } from './client';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  /** Profile colour key; photo / cover versions when I may see them. */
  color?: string | null;
  avatarV?: number | null;
  coverV?: number | null;
  /** «موثّق»: given by the administration; its emoji, or our own mark. */
  badge?: Badge | null;
}
export interface Badge {
  emoji?: EmojiRef;
}

/** A friend as I see them: `displayName` is the name I gave them, if any. */
export interface Friend extends PublicUser {
  realName?: string;
  customName?: string | null;
  bio?: string;
  since: string;
  /** Their account was deleted: the old chat stays, nothing can be sent. */
  deleted?: boolean;
  /** «كتم»: 'always', an ISO time, or null. */
  mutedUntil?: string | null;
}

export type MuteChoice = '1h' | '8h' | '2d' | 'always' | 'off';

export interface NewAccount {
  username: string;
  firstName: string;
  lastName?: string;
  password: string;
}

export type UsernameStatus = 'available' | 'taken' | 'mine' | 'invalid';

export const profileApi = {
  settings: (body: { photoVisibility?: PhotoVisibility; color?: string | null }) =>
    api<void>('/api/profile/settings', { method: 'PUT', body }),
  removePhoto: (kind: 'avatar' | 'cover') => api<void>(`/api/profile/photo/${kind}`, { method: 'DELETE' }),
  of: (id: string) =>
    api<{ id: string; color: string | null; avatarV: number | null; coverV: number | null }>(`/api/profile/${id}`),
};

export const accountApi = {
  /** «حذف حسابي»: final, needs the password. */
  deleteAccount: (password: string) => api<void>('/api/account', { method: 'DELETE', body: { password } }),
  updateProfile: (body: { firstName: string; lastName: string; bio: string }) =>
    api<{ user: SelfUser }>('/api/account/profile', { method: 'PUT', body }),
  usernameStatus: (u: string) =>
    api<{ status: UsernameStatus }>(`/api/account/username-status?u=${encodeURIComponent(u)}`),
  /** «نسيت الرمز؟» of the chat lock. */
  checkPassword: (password: string) =>
    api<{ right: boolean }>('/api/account/check-password', { method: 'POST', body: { password } }),
  changeUsername: (username: string) =>
    api<{ user: SelfUser }>('/api/account/username', { method: 'PUT', body: { username } }),
};

export type Relation = 'none' | 'friend' | 'outgoing' | 'incoming' | 'blocked';

export interface FriendRequest {
  id: string;
  createdAt: string;
  user: PublicUser;
}

export type MemberStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'member';
  status: MemberStatus;
  createdAt: string;
  approvedAt: string | null;
  locked: boolean;
  badge?: Badge | null;
  /** Reference numbers, one per phone (the last used first). */
  devices?: AdminDevice[];
}

export interface AdminDevice {
  ref: number;
  name: string | null;
  platform: string | null;
  firstAt: string;
  lastAt: string;
}

export const authApi = {
  register: (account: NewAccount) => api<Session>('/api/auth/register', { method: 'POST', auth: false, body: account }),
  /** Signs in with the private login name (the API field is still called "username"). */
  login: (username: string, password: string, secondPassword?: string) =>
    api<Session>('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username, password, deviceName: deviceName(), ...(secondPassword ? { secondPassword } : {}) },
    }),
  logout: (refreshToken: string) =>
    api<void>('/api/auth/logout', { method: 'POST', auth: false, body: { refreshToken } }),
  me: () => api<{ user: SelfUser }>('/api/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<Session>('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),
};

export const socialApi = {
  search: (username: string) =>
    api<{ user: (PublicUser & { relation: Relation }) | null }>(
      `/api/users/search?username=${encodeURIComponent(username)}`,
    ),
  friends: () => api<{ friends: Friend[]; deleted?: { id: string; displayName: string }[] }>('/api/friends'),
  mute: (userId: string, mute: MuteChoice) =>
    api<{ mutedUntil: string | null }>(`/api/friends/${userId}/mute`, { method: 'PUT', body: { mute } }),
  setFriendName: (userId: string, name: string | null) =>
    api<void>(`/api/friends/${userId}/name`, { method: 'PUT', body: { name } }),
  requests: () => api<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>('/api/friends/requests'),
  sendRequest: (userId: string) =>
    api<{ relation: Relation }>('/api/friends/requests', { method: 'POST', body: { userId } }),
  accept: (requestId: string) =>
    api<{ relation: Relation }>(`/api/friends/requests/${requestId}/accept`, { method: 'POST' }),
  decline: (requestId: string) =>
    api<{ relation: Relation }>(`/api/friends/requests/${requestId}/decline`, { method: 'POST' }),
  cancel: (requestId: string) => api<void>(`/api/friends/requests/${requestId}`, { method: 'DELETE' }),
  unfriend: (userId: string) => api<void>(`/api/friends/${userId}`, { method: 'DELETE' }),
  blocked: () => api<{ users: PublicUser[] }>('/api/blocks'),
  block: (userId: string) => api<void>('/api/blocks', { method: 'POST', body: { userId } }),
  unblock: (userId: string) => api<void>(`/api/blocks/${userId}`, { method: 'DELETE' }),
};

export const adminApi = {
  stats: () => api<{ pending: number; active: number; suspended: number }>('/api/admin/stats'),
  users: (status?: MemberStatus) => api<{ users: AdminUser[] }>(`/api/admin/users${status ? `?status=${status}` : ''}`),
  /** Whose reference number this is (deleted accounts too). */
  findRef: (ref: number) =>
    api<{ found: (AdminDevice & { userId: string; username: string; deleted: boolean }) | null }>(
      `/api/admin/refs/${ref}`,
    ),
  approve: (id: string) => api<{ user: AdminUser }>(`/api/admin/users/${id}/approve`, { method: 'POST' }),
  reject: (id: string) => api<{ user: AdminUser }>(`/api/admin/users/${id}/reject`, { method: 'POST' }),
  suspend: (id: string) => api<{ user: AdminUser }>(`/api/admin/users/${id}/suspend`, { method: 'POST' }),
  unsuspend: (id: string) => api<{ user: AdminUser }>(`/api/admin/users/${id}/unsuspend`, { method: 'POST' }),
  remove: (id: string) => api<void>(`/api/admin/users/${id}`, { method: 'DELETE' }),
  /** A one-time address of the encrypted backup (needs the owner's password). */
  serverBackup: (password: string) =>
    api<{ path: string }>('/api/admin/server-backup', { method: 'POST', body: { password } }),
  /** `password` = typed by the owner; omitted = a random one from the server. */
  tempPassword: (id: string, password?: string) =>
    api<{ tempPassword: string; expiresAt: string }>(`/api/admin/users/${id}/temp-password`, {
      method: 'POST',
      body: password ? { password } : {},
    }),
};

// ---------- App updates ----------

export interface PublicRelease {
  id: string;
  versionCode: number;
  versionName: string;
  sizeBytes: number;
  sha256: string;
  /** Ed25519 signature (base64) made by CI over version, size and SHA-256. */
  signature: string;
  notes: string;
  publishedAt: string | null;
}

export type LatestResponse =
  | { updateAvailable: false; minVersionCode: number }
  | { updateAvailable: true; mandatory: boolean; testing: boolean; minVersionCode: number; release: PublicRelease };

export type ReleaseStatus = 'draft' | 'testing' | 'published' | 'archived' | 'withdrawn';

export interface AdminRelease {
  id: string;
  versionCode: number;
  versionName: string;
  sizeBytes: number;
  sha256: string;
  status: ReleaseStatus;
  mandatory: boolean;
  notes: string;
  commitSha: string | null;
  signed: boolean;
  ownerVerifiedAt: string | null;
  createdAt: string;
  publishedAt: string | null;
  hasFile: boolean;
}

export const updatesApi = {
  // Sends the session if there is one: the owner also gets owner-only test builds.
  latest: (versionCode: number) => api<LatestResponse>(`/api/app/latest?versionCode=${versionCode}`),
  reportInstalled: (versionCode: number) =>
    api<{ verified: boolean }>('/api/app/installed', { method: 'POST', body: { versionCode } }),
  apkPath: (releaseId: string) => `/api/app/releases/${releaseId}/apk`,
};

export const adminReleasesApi = {
  list: () => api<{ releases: AdminRelease[] }>('/api/admin/releases'),
  test: (id: string) => api<{ release: AdminRelease }>(`/api/admin/releases/${id}/test`, { method: 'POST' }),
  publish: (id: string, mandatory: boolean, notes?: string) =>
    api<{ release: AdminRelease }>(`/api/admin/releases/${id}/publish`, {
      method: 'POST',
      body: { mandatory, notes },
    }),
  setMandatory: (id: string, mandatory: boolean) =>
    api<{ release: AdminRelease }>(`/api/admin/releases/${id}/mandatory`, {
      method: 'POST',
      body: { mandatory },
    }),
  setNotes: (id: string, notes: string) =>
    api<{ release: AdminRelease }>(`/api/admin/releases/${id}/notes`, { method: 'POST', body: { notes } }),
  restore: (id: string) => api<{ release: AdminRelease }>(`/api/admin/releases/${id}/restore`, { method: 'POST' }),
  withdraw: (id: string) => api<{ release: AdminRelease }>(`/api/admin/releases/${id}/withdraw`, { method: 'POST' }),
  remove: (id: string) => api<void>(`/api/admin/releases/${id}`, { method: 'DELETE' }),
};

// ---------- Encrypted chat (the server only sees keys and ciphertext) ----------

export interface SignedKey {
  id: string;
  key: string;
  signature: string;
}

export interface KeyBundle {
  userId: string;
  deviceId: string;
  identityKey: string;
  signingKey: string;
  oneTimeKey: SignedKey & { fallback: boolean };
}

export interface InboxMessage {
  id: string;
  from: string;
  fromDevice: string;
  fromIdentityKey: string;
  clientId: string;
  kind: 0 | 1;
  body: string;
  sentAt: string;
}

export const chatApi = {
  registerDevice: (body: {
    identityKey: string;
    signingKey: string;
    identitySignature: string;
    fallbackKey: SignedKey;
    oneTimeKeys: SignedKey[];
    takeover: boolean;
  }) => api<{ deviceId: string; changed: boolean }>('/api/chat/device', { method: 'PUT', body }),
  addKeys: (deviceId: string, oneTimeKeys: SignedKey[]) =>
    api<{ oneTimeKeys: number }>('/api/chat/keys', { method: 'POST', body: { deviceId, oneTimeKeys } }),
  keyCount: () => api<{ oneTimeKeys: number }>('/api/chat/keys/count'),
  claim: (userId: string) => api<KeyBundle>('/api/chat/keys/claim', { method: 'POST', body: { userId } }),
  device: (userId: string) => api<Omit<KeyBundle, 'oneTimeKey'>>(`/api/chat/devices/${userId}`),
  send: (body: {
    to: string;
    deviceId: string;
    clientId: string;
    kind: number;
    body: string;
    notify?: boolean | 'call';
  }) => api<{ stored: boolean; duplicate: boolean }>('/api/chat/messages', { method: 'POST', body }),
  inbox: () => api<{ messages: InboxMessage[] }>('/api/chat/inbox'),
  ack: (ids: string[]) => api<{ acked: number }>('/api/chat/inbox/ack', { method: 'POST', body: { ids } }),
  receipts: () => api<{ receipts: { id: number; peer: string; clientId: string; at: string }[] }>('/api/chat/receipts'),
  ackReceipts: (upTo: number) => api<{ ok: true }>('/api/chat/receipts/ack', { method: 'POST', body: { upTo } }),
  typing: (to: string) => api<{ ok: true }>('/api/chat/typing', { method: 'POST', body: { to } }),
};

// ---------- Calls ----------

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface TurnUsage {
  month: string;
  bytes: number;
  calls: number;
  warnBytes: number;
  stopBytes: number;
  warning: boolean;
  paused: boolean;
}

export const callsApi = {
  /** STUN + short-lived TURN credentials; 503 CALLS_PAUSED past 950 GB this month. */
  ice: () => api<{ iceServers: IceServer[]; ttl: number }>('/api/calls/ice'),
  /** Bytes that went through TURN during a call (0 = direct). */
  usage: (bytes: number) => api<{ ok: true }>('/api/calls/usage', { method: 'POST', body: { bytes } }),
  adminUsage: () => api<TurnUsage>('/api/admin/calls/usage'),
};

// ---------- Group calls ----------

export interface GroupMember {
  id: string;
  name: string;
  dev: string;
  muted: boolean;
  /** Track names (null = not sending). A camera turned on again gets a new name. */
  audio: string | null;
  video: string | null;
  /** The picture is a shared screen. */
  screen?: boolean;
}

export interface GroupRoom {
  id: string;
  video: boolean;
  members: GroupMember[];
  ringing: { id: string; name: string }[];
}

const G = '/api/calls/group';
export const groupApi = {
  create: (body: { dev: string; video: boolean; invite: string[]; peer?: string; move?: string }) =>
    api<{ room: GroupRoom; refused: string[] }>(G, { method: 'POST', body }),
  pending: () => api<{ calls: { from: string; move?: string; room: GroupRoom }[] }>(`${G}/pending`),
  invite: (id: string, users: string[]) =>
    api<{ refused: string[] }>(`${G}/${id}/invite`, { method: 'POST', body: { users } }),
  join: (id: string, dev: string) => api<{ room: GroupRoom }>(`${G}/${id}/join`, { method: 'POST', body: { dev } }),
  decline: (id: string) => api<{ ok: true }>(`${G}/${id}/decline`, { method: 'POST' }),
  publish: (id: string, body: { kind: 'audio' | 'video'; sdp: string; mid: string }) =>
    api<{ sdp: string; track: string }>(`${G}/${id}/publish`, { method: 'POST', body }),
  live: (id: string) => api<{ ok: true }>(`${G}/${id}/live`, { method: 'POST' }),
  state: (id: string, body: { muted?: boolean; camera?: false; screen?: boolean }) =>
    api<{ room: GroupRoom }>(`${G}/${id}/state`, { method: 'POST', body }),
  pull: (id: string, tracks: string[], fresh: boolean) =>
    api<{ sdp: string | null; tracks: { track: string; mid: string | null; error: string | null }[] }>(
      `${G}/${id}/pull`,
      { method: 'POST', body: { want: tracks.map((track) => ({ track })), fresh } },
    ),
  answer: (id: string, sdp: string) => api<{ ok: true }>(`${G}/${id}/answer`, { method: 'POST', body: { sdp } }),
  leave: (id: string) => api<{ ok: true }>(`${G}/${id}/leave`, { method: 'POST' }),
};

// ---------- Sessions («الجلسات»), last seen and privacy ----------

export interface SessionInfo {
  id: string;
  current: boolean;
  deviceName: string | null;
  platform: string | null;
  appVersion: string | null;
  userAgent: string | null;
  ip: string | null;
  country: string | null;
  city: string | null;
  createdAt: string;
  lastActiveAt: string;
}

export const sessionsApi = {
  list: () => api<{ sessions: SessionInfo[] }>('/api/sessions'),
  end: (id: string) => api<void>(`/api/sessions/${id}`, { method: 'DELETE' }),
  endOthers: () => api<{ ended: number }>('/api/sessions/end-others', { method: 'POST' }),
};

/** `other` = my second account on this phone: it keeps its own notifications. */
export type PushSubscriptionBody = { other?: string } & (
  | { kind: 'fcm'; token: string; nativeCalls?: boolean }
  | { kind: 'webpush'; endpoint: string; p256dh: string; auth: string }
);

/** «مكتبة الأصوات» (the owner adds, everyone uses). */
export interface LibrarySound {
  id: string;
  title: string;
  duration: number;
}
export const soundsApi = {
  list: () => api<{ sounds: LibrarySound[] }>('/api/sounds'),
  remove: (id: string) => api<void>(`/api/sounds/${id}`, { method: 'DELETE' }),
};

/** What the editor adds to a photo / video besides what is drawn on it. */
export interface MediaExtras {
  link?: string;
  /** Photos: seconds on screen. */
  seconds?: number;
  sound?: { title: string; id?: string };
}

export const pushApi = {
  config: () => api<{ webPushKey: string; android: boolean }>('/api/push/config'),
  register: (body: PushSubscriptionBody) => api<void>('/api/push/subscription', { method: 'PUT', body }),
  unregister: () => api<void>('/api/push/subscription', { method: 'DELETE' }),
};

export type Approx = 'recently' | 'week' | 'month' | 'long';
export interface Presence {
  userId: string;
  online?: boolean;
  lastSeen?: string | null;
  approx?: Approx;
}

export type LastSeenMode = 'friends' | 'nobody';
export interface LastSeenPrivacy {
  mode: LastSeenMode;
  always: PublicUser[];
  never: PublicUser[];
}

export const presenceApi = {
  of: (ids: string[]) => api<{ presence: Presence[] }>(`/api/presence?ids=${ids.join(',')}`),
  privacy: () => api<{ lastSeen: LastSeenPrivacy }>('/api/privacy'),
  setLastSeen: (mode: LastSeenMode, always: string[], never: string[]) =>
    api<{ lastSeen: LastSeenPrivacy }>('/api/privacy/last-seen', { method: 'PUT', body: { mode, always, never } }),
};

// ---------- Cloud chats (like Telegram: on the server, every device) ----------

export interface CloudFileRef extends MediaExtras {
  id: string;
  kind: 'image' | 'video' | 'voice' | 'videonote' | 'audio' | 'sticker' | 'file';
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  duration?: number;
  once?: boolean;
  gallery?: boolean;
}

export interface CloudMessage extends Kinds {
  id: string;
  clientId: string;
  sender: string;
  kind: 'text' | 'file' | 'call' | 'system' | 'contact' | 'place' | 'list' | 'sticker';
  at: number;
  expiresAt: number | null;
  text?: string;
  file?: CloudFileRef;
  fwd?: { name?: string; userId?: string; username?: string };
  storyReply?: boolean;
  call?: { video: boolean; outcome: 'done' | 'missed' | 'rejected' | 'busy' | 'cancelled' | 'failed'; dur?: number };
  system?: string;
  viewed?: boolean;
  replyTo?: string;
  reply?: ReplyPreview;
  /** «معدّلة»: when. */
  editedAt?: number;
}

export interface CloudChat {
  peer: string;
  last: CloudMessage;
  unread: number;
  markedUnread: boolean;
  pinnedAt: number | null;
  archived: boolean;
  /** «قفل المحادثة». */
  locked?: boolean;
  muted: boolean;
  peerReadAt: number;
}

export interface CloudSettings {
  timer: number | null;
  /** On for both while either side has it on. */
  noShare: boolean;
  /** Turned on by me / by the friend (only they can turn theirs off). */
  noShareMine?: boolean;
  noShareTheirs?: boolean;
}

/** A wallpaper a friend put on my side of our chat. */
export interface CloudWall {
  id: string;
  peer: string;
  wall:
    | { kind: 'gradient'; colors: [string, string] }
    | { kind: 'design'; key: string }
    | { kind: 'photo'; fileId: string; dim: number };
  /** «اعتماد» was pressed. */
  kept: boolean;
}

export interface CloudStory extends MediaExtras {
  id: string;
  owner: string;
  kind: 'image' | 'video' | 'text';
  fileId: string | null;
  text?: string;
  bg?: [string, string];
  gallery?: boolean;
  width?: number;
  height?: number;
  duration?: number;
  mime?: string;
  pinned: boolean;
  at: number;
  expiresAt: number;
  seen: boolean;
  views: number;
}

export interface CloudMemory {
  id: string;
  fileId: string | null;
  kind: 'image' | 'video' | 'text';
  mime?: string;
  width?: number;
  height?: number;
  duration?: number;
  at: number;
}

const enc = encodeURIComponent;

export const cloudApi = {
  chats: () => api<{ chats: CloudChat[] }>('/api/c/chats'),
  messages: (peer: string, q: { before?: number; after?: number; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (q.before) p.set('before', String(q.before));
    if (q.after) p.set('after', String(q.after));
    p.set('limit', String(q.limit ?? 100));
    return api<{ messages: CloudMessage[]; peerReadAt: number; settings: CloudSettings }>(
      `/api/c/chats/${enc(peer)}/messages?${p.toString()}`,
    );
  },
  send: (
    peer: string,
    body: {
      clientId: string;
      text?: string;
      emojis?: TextEmoji[];
      file?: CloudFileRef;
      storyReply?: boolean;
      forwardOf?: string;
      replyTo?: string;
    } & KindInput,
  ) =>
    /** `liveToken`: what this phone's service moves a «موقع مباشر» with. */
    api<{ message: CloudMessage; liveToken?: string }>(`/api/c/chats/${enc(peer)}/messages`, { method: 'POST', body }),
  read: (peer: string, upTo?: number) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}/read`, { method: 'POST', body: upTo ? { upTo } : {} }),
  state: (peer: string, s: { pinned?: boolean; archived?: boolean; unread?: boolean; locked?: boolean }) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}/state`, { method: 'PUT', body: s }),
  deleteChat: (peer: string, both: boolean) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}?both=${both ? 1 : 0}`, { method: 'DELETE' }),
  clear: (peer: string) => api<{ ok: true }>(`/api/c/chats/${enc(peer)}/clear`, { method: 'POST' }),
  settings: (peer: string, s: { timer?: number | null; noShare?: boolean }) =>
    api<CloudSettings>(`/api/c/chats/${enc(peer)}/settings`, { method: 'PUT', body: s }),
  capture: (peer: string, what: 'screenshot' | 'recording', story = false) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}/capture`, { method: 'POST', body: { what, story } }),
  deleteMessage: (id: string, all: boolean) =>
    api<{ ok: true }>(`/api/c/messages/${enc(id)}?all=${all ? 1 : 0}`, { method: 'DELETE' }),
  editMessage: (id: string, text: string, emojis?: TextEmoji[]) =>
    api<{ message: CloudMessage }>(`/api/c/messages/${enc(id)}`, { method: 'PUT', body: { text, emojis } }),
  react: (id: string, reaction: { e: string } | { id: string } | null) =>
    api<{ message: CloudMessage }>(`/api/c/messages/${enc(id)}/reaction`, { method: 'PUT', body: { reaction } }),
  changeList: (id: string, change: { item: string; done: boolean } | { add: string }) =>
    api<{ ok: true }>(`/api/c/messages/${enc(id)}/list`, { method: 'POST', body: change }),
  stopLive: (id: string) => api<{ ok: true }>(`/api/c/messages/${enc(id)}/live/stop`, { method: 'POST' }),
  quickReplies: () => api<{ replies: string[] }>('/api/c/quick-replies'),
  saveQuickReplies: (replies: string[]) =>
    api<{ replies: string[] }>('/api/c/quick-replies', { method: 'PUT', body: { replies } }),
  viewed: (id: string) => api<{ ok: true }>(`/api/c/messages/${enc(id)}/viewed`, { method: 'POST' }),
  stories: () => api<{ stories: CloudStory[] }>('/api/c/stories'),
  postStory: (body: Record<string, unknown>) =>
    api<{ id: string; audience: string[] }>('/api/c/stories', { method: 'POST', body }),
  walls: () => api<{ walls: CloudWall[] }>('/api/c/walls'),
  /** Puts my wallpaper on the friend's side too. */
  sendWall: (peer: string, wall: CloudWall['wall']) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}/wall`, { method: 'PUT', body: wall }),
  keepWall: (peer: string, id: string) =>
    api<{ ok: true }>(`/api/c/chats/${enc(peer)}/wall/keep`, { method: 'POST', body: { id } }),
  dropWall: (peer: string) => api<{ ok: true }>(`/api/c/chats/${enc(peer)}/wall`, { method: 'DELETE' }),
  memories: () => api<{ memories: CloudMemory[] }>('/api/c/memories'),
  addMemory: (body: Record<string, unknown>) => api<{ id: string }>('/api/c/memories', { method: 'POST', body }),
  deleteMemory: (id: string) => api<{ ok: true }>(`/api/c/memories/${enc(id)}`, { method: 'DELETE' }),
  signal: (body: {
    to: string;
    callId: string;
    op: string;
    sdp?: string;
    video?: boolean;
    screen?: boolean;
    muted?: boolean;
    dev: string;
  }) => api<{ ok: true }>('/api/calls/signal', { method: 'POST', body }),
  pendingCalls: () =>
    api<{ calls: { callId: string; from: string; video: boolean; sdp: string; at: number }[] }>('/api/calls/pending'),
  logCall: (body: { peer: string; callId: string; video: boolean; outcome: string; dur?: number }) =>
    api<{ message: CloudMessage }>('/api/calls/log', { method: 'POST', body }),
};

export const stickersApi = {
  mine: () => api<{ packs: StickerPack[]; suggested?: SuggestedPack[]; gone?: string[] }>('/api/stickers'),
  pack: (name: string) =>
    api<{ pack: StickerPack; mine: boolean; offered?: boolean }>(`/api/stickers/packs/${enc(name)}`),
  add: (name: string) => api<{ ok: true }>(`/api/stickers/packs/${enc(name)}`, { method: 'PUT' }),
  remove: (name: string) => api<{ ok: true }>(`/api/stickers/packs/${enc(name)}`, { method: 'DELETE' }),
};

/** «مكتبة الملصقات والإيموجي» (owner). */
export interface LibraryPack {
  name: string;
  label: string;
  /** On Telegram (only the owner sees them). */
  title: string;
  link: string;
  emoji: boolean;
  published: boolean;
  withdrawn: boolean;
  count: number;
  bytes: number;
  users: number;
  preview: Sticker[];
}
type Library = { packs: LibraryPack[]; canImport?: boolean };
export const libraryApi = {
  list: () => api<Library>('/api/admin/stickers'),
  import: (link: string, label: string) =>
    api<Library & { name: string }>('/api/admin/stickers/import', { method: 'POST', body: { link, label } }),
  change: (name: string, body: { label?: string; published?: boolean }) =>
    api<Library>(`/api/admin/stickers/${enc(name)}`, { method: 'PATCH', body }),
  order: (names: string[]) => api<Library>('/api/admin/stickers/order', { method: 'PUT', body: { names } }),
  withdraw: (name: string) => api<Library>(`/api/admin/stickers/${enc(name)}/withdraw`, { method: 'POST' }),
  badge: (userId: string, verified: boolean, emoji: string | null) =>
    api<{ ok: true }>(`/api/admin/users/${enc(userId)}/badge`, { method: 'PUT', body: { verified, emoji } }),
};

// ---------- «الخصوصية والأمان» ----------

export interface PrivacySettings {
  photo: { visibility: 'everyone' | 'friends' | 'nobody' | 'selected'; allow: string[] };
  calls: { mode: 'friends' | 'selected'; allow: string[] };
  forwards: 'none' | 'name' | 'link';
  defaultTimer: number | null;
  twoStep: { enabled: boolean; hint: string };
}

export const privacyApi = {
  get: () => api<PrivacySettings>('/api/account/privacy'),
  set: (body: {
    photo?: PrivacySettings['photo']['visibility'];
    photoAllow?: string[];
    calls?: PrivacySettings['calls']['mode'];
    callsAllow?: string[];
    forwards?: PrivacySettings['forwards'];
    defaultTimer?: number | null;
  }) => api<{ ok: true }>('/api/account/privacy', { method: 'PUT', body }),
  enableTwoStep: (password: string, secondPassword: string, hint?: string) =>
    api<{ ok: true }>('/api/account/privacy/two-step', { method: 'PUT', body: { password, secondPassword, hint } }),
  disableTwoStep: (secondPassword: string) =>
    api<{ ok: true }>('/api/account/privacy/two-step', { method: 'DELETE', body: { secondPassword } }),
};

export const storageApi = {
  get: () =>
    api<{ databaseBytes: number; limitBytes: number; warnBytes: number; mediaBytes: number; mediaFiles: number }>(
      '/api/admin/storage',
    ),
  purgeMedia: () =>
    api<{ deleted: number }>('/api/admin/storage/purge-media', {
      method: 'POST',
      body: { confirm: 'DELETE_ALL_MEDIA' },
    }),
  setTwoStep: (userId: string, secondPassword: string) =>
    api<{ ok: true }>(`/api/admin/users/${encodeURIComponent(userId)}/two-step`, {
      method: 'POST',
      body: { secondPassword },
    }),
};
