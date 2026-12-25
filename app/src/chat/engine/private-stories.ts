import { randomId } from '@/crypto/random';
import { KV } from '../kv';

/**
 * «قصة خاصة» lists, like Snapchat's private stories: a name + the friends who
 * see it. Picked with one tap in «إرسال إلى…», editable later. On the phone
 * only (encrypted store, in the encrypted backup).
 */
export interface PrivateStoryList {
  id: string;
  name: string;
  members: string[];
  at: number;
}

const K = (id: string) => `plist:${id}`;

export class PrivateStoryLists {
  private items = new Map<string, PrivateStoryList>();

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    this.items.clear();
    for (const { value } of await this.kv.list<PrivateStoryList>('plist:')) this.items.set(value.id, value);
  }

  list(): PrivateStoryList[] {
    return [...this.items.values()].sort((a, b) => b.at - a.at);
  }

  get(id: string) {
    return this.items.get(id) ?? null;
  }

  /** Creates (no id) or updates a list. */
  async save(l: { id?: string; name: string; members: string[] }) {
    const name = l.name.trim().slice(0, 40);
    if (!name) throw new Error('NAME_REQUIRED');
    const members = [...new Set(l.members)].slice(0, 500);
    const old = l.id ? this.items.get(l.id) : undefined;
    const item: PrivateStoryList = { id: old?.id ?? randomId(12), name, members, at: old?.at ?? Date.now() };
    this.items.set(item.id, item);
    await this.kv.set(K(item.id), item);
    this.changed();
    return item;
  }

  async remove(id: string) {
    this.items.delete(id);
    await this.kv.del(K(id));
    this.changed();
  }
}
