/**
 * Encrypted chat storage in the browser (iPhone home-screen app / web).
 *
 * IndexedDB holds every value encrypted with AES-256-GCM. The key is a
 * WebCrypto key created as non-extractable: page scripts can use it but can
 * never read its bytes. One database per account.
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  list<T>(prefix: string): Promise<{ key: string; value: T }[]>;
}

interface Sealed {
  iv: Uint8Array;
  ct: ArrayBuffer;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function openKV(userId: string): Promise<KV> {
  const db = await openDb(`kayf-chat-${userId}`);
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => undefined);

  const store = (name: 'kv' | 'meta', mode: IDBTransactionMode = 'readonly') =>
    db.transaction(name, mode).objectStore(name);

  let key = (await req(store('meta').get('key'))) as CryptoKey | undefined;
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await req(store('meta', 'readwrite').put(key, 'key'));
  }
  const k = key;

  const seal = async (value: unknown): Promise<Sealed> => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      k,
      enc.encode(JSON.stringify(value)),
    );
    return { iv, ct };
  };
  const open = async <T>(s: Sealed): Promise<T> =>
    JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, k, s.ct))) as T;

  return {
    async get<T>(key: string) {
      const s = (await req(store('kv').get(key))) as Sealed | undefined;
      return s ? open<T>(s) : null;
    },
    async set(key, value) {
      const sealed = await seal(value); // encrypt first: a transaction must not wait on other promises
      await req(store('kv', 'readwrite').put(sealed, key));
    },
    async del(key) {
      await req(store('kv', 'readwrite').delete(key));
    },
    async list<T>(prefix: string) {
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const s = store('kv');
      const [keys, values] = await Promise.all([req(s.getAllKeys(range)), req(s.getAll(range))]);
      const out: { key: string; value: T }[] = [];
      for (let i = 0; i < keys.length; i += 1)
        out.push({ key: String(keys[i]), value: await open<T>(values[i] as Sealed) });
      return out;
    },
  };
}
