import { ApiError } from '@/api/client';
import { chatApi, InboxMessage } from '@/api/endpoints';
import { olm } from '@/crypto/olm';
import { KV } from '../kv';
import { Device } from './device';
import { MessageStore } from './store';
import { IDENTITY_CHANGED, PeerRecord } from './types';

/** Why a message could not be decrypted (shown as a short code to help support). */
export class DecryptError extends Error {
  constructor(readonly code: 'NO_SESSION' | 'NO_MATCH' | 'PREKEY') {
    super(code);
  }
}

/**
 * Olm sessions with each friend: encrypting for them (starting a session from
 * their published keys when needed) and decrypting what they send.
 */
export class Sessions {
  constructor(
    private readonly kv: KV,
    private readonly device: Device,
    private readonly store: MessageStore,
  ) {}

  /** The friend's identity key, if we ever talked (for «رمز الأمان»). */
  async identityOf(peer: string) {
    return (await this.get(peer))?.identityKey ?? null;
  }

  private get(peer: string) {
    return this.kv.get<PeerRecord>(`peer:${peer}`);
  }

  private put(peer: string, rec: PeerRecord) {
    return this.kv.set(`peer:${peer}`, rec);
  }

  /** Forget the sessions with a friend whose phone changed. */
  async reset(peer: string) {
    const rec = await this.get(peer);
    if (rec) await this.put(peer, { ...rec, sessions: [], deviceId: null });
  }

  /**
   * The next message to this friend starts a brand-new session (after one of
   * theirs could not be decrypted). Old sessions stay for decrypting.
   */
  async renew(peer: string) {
    const rec = await this.get(peer);
    if (rec) await this.put(peer, { ...rec, deviceId: null });
  }

  /** Encrypts for a friend. Throws ApiError NO_DEVICE / NO_KEYS when they can't receive yet. */
  async encrypt(peer: string, plaintext: string): Promise<{ deviceId: string; kind: number; body: string }> {
    let rec = await this.get(peer);
    if (!rec || rec.sessions.length === 0 || !rec.deviceId) rec = await this.startSession(peer, rec);
    const enc = await olm<{ session: string; kind: number; body: string }>('encrypt', {
      key: this.device.key,
      session: rec.sessions[0],
      plaintext,
    });
    await this.put(peer, {
      ...rec,
      sessions: [enc.session, ...rec.sessions.slice(1)],
    });
    return { deviceId: rec.deviceId!, kind: enc.kind, body: enc.body };
  }

  private async startSession(peer: string, old: PeerRecord | null): Promise<PeerRecord> {
    const b = await chatApi.claim(peer);
    // The one-time key must be signed by the device that owns the identity key.
    const { valid } = await olm<{ valid: boolean }>('verify', {
      publicKey: b.signingKey,
      message: b.oneTimeKey.key,
      signature: b.oneTimeKey.signature,
    });
    if (!valid) throw new ApiError(400, 'BAD_KEY_SIGNATURE');
    if (old && old.identityKey !== b.identityKey) await this.store.systemNotice(peer, IDENTITY_CHANGED);
    const out = await olm<{ session: string }>('outbound', {
      key: this.device.key,
      account: this.device.acct.account,
      theirIdentityKey: b.identityKey,
      theirOneTimeKey: b.oneTimeKey.key,
    });
    const rec: PeerRecord = {
      deviceId: b.deviceId,
      identityKey: b.identityKey,
      signingKey: b.signingKey,
      // Same phone: keep the older sessions for messages still on their way.
      sessions: [out.session, ...(old && old.identityKey === b.identityKey ? old.sessions : [])].slice(0, 5),
    };
    await this.put(peer, rec);
    return rec;
  }

  /** Decrypts one mailbox message; returns the plaintext JSON. */
  async decrypt(m: InboxMessage): Promise<string> {
    const k = this.device.key;
    let rec = await this.get(m.from);
    if (rec && rec.identityKey !== m.fromIdentityKey) {
      await this.store.systemNotice(m.from, IDENTITY_CHANGED);
      rec = null;
    }
    rec = {
      ...(rec ?? {
        identityKey: m.fromIdentityKey,
        signingKey: null,
        sessions: [],
      }),
      deviceId: m.fromDevice,
    };

    let plaintext: string | null = null;
    const sessions = [...rec.sessions];
    for (let i = 0; i < sessions.length && plaintext === null; i += 1) {
      if (m.kind === 0) {
        const { matches } = await olm<{ matches: boolean }>('matches', {
          key: k,
          session: sessions[i],
          body: m.body,
        });
        if (!matches) continue;
      }
      try {
        const d = await olm<{ session: string; plaintext: string }>('decrypt', {
          key: k,
          session: sessions[i],
          kind: m.kind,
          body: m.body,
        });
        plaintext = d.plaintext;
        sessions.splice(i, 1);
        sessions.unshift(d.session); // last used first
      } catch {
        /* try the next session */
      }
    }
    if (plaintext === null && m.kind === 0) {
      // First message of a new session: uses up one of our one-time keys.
      const inb = await olm<{
        account: string;
        session: string;
        plaintext: string;
      }>('inbound', {
        key: k,
        account: this.device.acct.account,
        theirIdentityKey: m.fromIdentityKey,
        body: m.body,
      }).catch(() => {
        throw new DecryptError('PREKEY');
      });
      await this.device.setAccount(inb.account);
      sessions.unshift(inb.session);
      plaintext = inb.plaintext;
    }
    await this.put(m.from, { ...rec, sessions: sessions.slice(0, 5) });
    if (plaintext === null) throw new DecryptError(rec.sessions.length === 0 ? 'NO_SESSION' : 'NO_MATCH');
    return plaintext;
  }
}
