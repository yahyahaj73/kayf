import { ApiError, setChatDevice } from '@/api/client';
import { chatApi, SignedKey } from '@/api/endpoints';
import { olm } from '@/crypto/olm';
import { randomBytes, toBase64 } from '@/crypto/random';
import { KV } from '../kv';
import { AccountRecord, KEY_TARGET } from './types';

/**
 * This phone's identity: the Olm account (keys never leave the phone) and the
 * public keys published on the server.
 */
export class Device {
  acct!: AccountRecord;

  constructor(private readonly kv: KV) {}

  /** Creates this phone's identity once. */
  async load() {
    let acct = await this.kv.get<AccountRecord>('acct');
    if (!acct) {
      const pickleKey = toBase64(randomBytes(32));
      const { account } = await olm<{ account: string }>('createAccount', {
        key: pickleKey,
      });
      const ik = await olm<{ curve25519: string; ed25519: string }>('identityKeys', { key: pickleKey, account });
      acct = {
        pickleKey,
        account,
        curve25519: ik.curve25519,
        ed25519: ik.ed25519,
        deviceId: null,
      };
      await this.kv.set('acct', acct);
    }
    this.acct = acct;
    setChatDevice(acct.deviceId);
  }

  get key() {
    return this.acct.pickleKey;
  }

  async setAccount(account: string) {
    this.acct = { ...this.acct, account };
    await this.kv.set('acct', this.acct);
  }

  /**
   * Publishes the public keys, or tops up one-time keys. Offline: tries later.
   * Throws ApiError DEVICE_IN_USE / NOT_THIS_DEVICE when the account's chats are
   * on another phone (the user decides with «نقل المحادثات لهذا الجوال»).
   */
  async publish() {
    if (!this.acct.deviceId) return this.register(false);
    try {
      const { oneTimeKeys } = await chatApi.keyCount();
      if (oneTimeKeys < KEY_TARGET / 3) await this.topUp(KEY_TARGET - oneTimeKeys);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NO_DEVICE') await this.register(false);
      else if (e instanceof ApiError) throw e;
    }
  }

  async topUpIfLow() {
    const { oneTimeKeys } = await chatApi.keyCount();
    if (oneTimeKeys < KEY_TARGET / 3) await this.topUp(KEY_TARGET - oneTimeKeys);
  }

  private async sign(message: string) {
    return (
      await olm<{ signature: string }>('sign', {
        key: this.key,
        account: this.acct.account,
        message,
      })
    ).signature;
  }

  private async newKeys(count: number) {
    const gen = await olm<{
      account: string;
      oneTimeKeys: Record<string, string>;
      fallbackKey: Record<string, string>;
    }>('generateKeys', { key: this.key, account: this.acct.account, count });
    await this.setAccount(gen.account);
    const signed = async (id: string, key: string): Promise<SignedKey> => ({
      id,
      key,
      signature: await this.sign(key),
    });
    const oneTimeKeys = await Promise.all(Object.entries(gen.oneTimeKeys).map(([id, key]) => signed(id, key)));
    const [fbId, fbKey] = Object.entries(gen.fallbackKey)[0]!;
    return { oneTimeKeys, fallbackKey: await signed(fbId, fbKey) };
  }

  /** `takeover`: move the account's chats from its other phone to this one. */
  async register(takeover: boolean) {
    const { oneTimeKeys, fallbackKey } = await this.newKeys(KEY_TARGET);
    const r = await chatApi.registerDevice({
      identityKey: this.acct.curve25519,
      signingKey: this.acct.ed25519,
      identitySignature: await this.sign(this.acct.curve25519),
      fallbackKey,
      oneTimeKeys,
      takeover,
    });
    this.acct = { ...this.acct, deviceId: r.deviceId };
    setChatDevice(r.deviceId);
    await this.kv.set('acct', this.acct);
  }

  private async topUp(count: number) {
    if (!this.acct.deviceId || count <= 0) return;
    const { oneTimeKeys } = await this.newKeys(Math.min(count, 50));
    await chatApi.addKeys(this.acct.deviceId, oneTimeKeys);
  }
}
