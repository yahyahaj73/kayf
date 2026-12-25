import { ApiError } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import { KV } from '../kv';
import { Attachments } from './attachments';
import { Sessions } from './sessions';
import { MessageStore, sortKey } from './store';
import { ChatMessage, OutboxItem, Payload } from './types';

/** Queued outgoing payloads: kept on the phone and sent in order when online. */
export class Outbox {
  constructor(
    private readonly kv: KV,
    private readonly store: MessageStore,
    private readonly sessions: Sessions,
    private readonly files: Attachments,
  ) {}

  add(peer: string, payload: Payload, clientId = randomId()) {
    const item: OutboxItem = { peer, clientId, payload, tries: 0 };
    return this.kv.set(`out:${sortKey(Date.now(), clientId)}`, item);
  }

  /** Sends what it can. Call inside the engine's exclusive section. */
  async flush() {
    for (const { key, value } of await this.kv.list<OutboxItem>('out:')) {
      const result = await this.deliver(value, key).catch((e: unknown) => e);
      if (result === true) {
        await this.kv.del(key);
        await this.setStatus(value, (s) => (s === 'pending' ? 'sent' : s));
      } else if (result === 'later') {
        continue; // this friend can't receive yet; try the others
      } else if (result instanceof ApiError && result.code === 'NOT_THIS_DEVICE') {
        throw result; // the chats moved to the account's other phone: keep everything queued
      } else if (result instanceof ApiError && (result.code === 'NOT_FRIENDS' || result.status === 400)) {
        await this.kv.del(key);
        await this.setStatus(value, () => 'failed');
      } else {
        break; // offline or server error: keep order, retry later
      }
    }
  }

  private async setStatus(item: OutboxItem, next: (s: ChatMessage['status']) => ChatMessage['status']) {
    if (item.payload.t !== 'text' && item.payload.t !== 'file') return;
    await this.store.update(item.peer, item.clientId, (m) => ({
      ...m,
      status: next(m.status),
    }));
    await this.store.touch(item.peer);
  }

  /** Encrypts and posts one item. true = stored on the server, 'later' = friend not ready. */
  private async deliver(item: OutboxItem, outKey: string, retried = false): Promise<true | 'later'> {
    try {
      if (item.payload.t === 'file' && !item.payload.file.fid) {
        // Upload once; keep the key with the queued message in case sending fails.
        item = await this.files.upload(item);
        await this.kv.set(outKey, item);
      }
      const enc = await this.sessions.encrypt(item.peer, JSON.stringify(item.payload));
      await chatApi.send({
        to: item.peer,
        deviceId: enc.deviceId,
        clientId: item.clientId,
        kind: enc.kind,
        body: enc.body,
        // Only real messages ring the friend's phone; receipts and deletes stay silent.
        notify:
          item.payload.t === 'call'
            ? item.payload.op === 'offer' && 'call'
            : item.payload.t === 'text' || item.payload.t === 'file',
      });
      return true;
    } catch (e) {
      // They moved to a new phone: start over with their new keys (once).
      if (e instanceof ApiError && e.code === 'DEVICE_CHANGED' && !retried) {
        await this.sessions.reset(item.peer);
        return this.deliver(item, outKey, true);
      }
      if (e instanceof ApiError && (e.code === 'NO_DEVICE' || e.code === 'NO_KEYS')) return 'later';
      throw e;
    }
  }
}
