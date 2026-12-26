import { Badge, socialApi } from '@/api/endpoints';
import { KV } from '../kv';

export interface FriendInfo {
  name: string;
  username: string;
  /** The account was deleted: the chat stays, but nothing can be sent. */
  deleted?: boolean;
  /** A friend now: since when (older entries are kept only for their name). */
  since?: number;
  /** Profile colour key and photo versions (null = none / not allowed). */
  color?: string | null;
  avatarV?: number | null;
  coverV?: number | null;
  /** «موثّق». */
  badge?: Badge | null;
}

const KEY = 'friends:v1';
const MIN_GAP_MS = 4_000;

/**
 * Names for the chats list and headers. Kept on the phone (encrypted store), so
 * names show at once and still show after a friend deletes their account.
 * Reloaded: at start, when the app comes back, on the live «friends» nudge
 * (request sent / accepted / unfriend), and when a chat needs a name it lacks.
 */
export class FriendDirectory {
  private map = new Map<string, FriendInfo>();
  private lastLoad = 0;
  private loading: Promise<void> | null = null;
  /** Incoming friend requests waiting (red badge on 👤+). */
  pendingRequests = 0;

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async loadCached() {
    const saved = await this.kv.get<Record<string, FriendInfo>>(KEY);
    if (saved) this.map = new Map(Object.entries(saved));
  }

  /** My friends now (each one is in the chats list, also without messages). */
  current(): [string, FriendInfo][] {
    return [...this.map].filter(([, f]) => f.since !== undefined && !f.deleted);
  }

  get(peer: string): FriendInfo | null {
    const f = this.map.get(peer);
    if (!f) void this.refresh(); // a new friend: fetch the name now
    return f ?? null;
  }

  refresh(force = false): Promise<void> {
    if (this.loading) return this.loading;
    if (!force && Date.now() - this.lastLoad < MIN_GAP_MS) return Promise.resolve();
    this.loading = this.load().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async load() {
    this.lastLoad = Date.now();
    try {
      const [{ friends, deleted }, requests] = await Promise.all([
        socialApi.friends(),
        socialApi.requests().catch(() => null),
      ]);
      const next = new Map<string, FriendInfo>();
      // People who are no longer friends keep their last known name.
      for (const [id, f] of this.map) next.set(id, { ...f, since: undefined });
      for (const f of friends) {
        next.set(f.id, {
          name: f.displayName,
          username: f.username,
          since: Date.parse(f.since) || 0,
          color: f.color ?? null,
          avatarV: f.avatarV ?? null,
          coverV: f.coverV ?? null,
          badge: f.badge ?? null,
        });
      }
      // Deleted accounts: keep the name I knew, mark the chat read-only.
      for (const d of deleted ?? []) {
        const old = this.map.get(d.id);
        next.set(d.id, { name: old?.name ?? d.displayName, username: '', color: old?.color, deleted: true });
      }
      this.map = next;
      if (requests) this.pendingRequests = requests.incoming.length;
      await this.kv.set(KEY, Object.fromEntries(this.map));
      this.changed();
    } catch {
      /* offline: keep what we have */
    }
  }
}
