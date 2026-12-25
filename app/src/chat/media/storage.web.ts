/**
 * Decrypted attachments in the browser: IndexedDB, encrypted with a
 * non-extractable WebCrypto key (like the chat store, kv.web.ts).
 */
interface Sealed {
  iv: Uint8Array;
  ct: ArrayBuffer;
  mime: string;
}

let dbp: Promise<{ db: IDBDatabase; key: CryptoKey }> | null = null;
const urls = new Map<string, string>();

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function open(): Promise<{ db: IDBDatabase; key: CryptoKey }> {
  dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('kayf-media', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('files');
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }).then(async (db) => {
    const meta = () => db.transaction('meta', 'readwrite').objectStore('meta');
    let key = (await req(meta().get('key'))) as CryptoKey | undefined;
    if (!key) {
      key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await req(meta().put(key, 'key'));
    }
    return { db, key };
  });
  return dbp;
}

const files = (db: IDBDatabase, mode: IDBTransactionMode = 'readonly') =>
  db.transaction('files', mode).objectStore('files');

export async function saveMedia(userId: string, id: string, bytes: Uint8Array, mime = 'application/octet-stream') {
  const { db, key } = await open();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes as BufferSource);
  const local = `${userId}:${id}`;
  await req(files(db, 'readwrite').put({ iv, ct, mime } satisfies Sealed, local));
  return local;
}

async function load(local: string) {
  const { db, key } = await open();
  const s = (await req(files(db).get(local))) as Sealed | undefined;
  if (!s) throw new Error('NO_FILE');
  return {
    bytes: new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, key, s.ct)),
    mime: s.mime,
  };
}

/** Browsers never hand over files by path: read it, then save it. */
export async function saveMediaFile(userId: string, id: string, src: string, mime?: string) {
  return saveMedia(userId, id, new Uint8Array(await (await fetch(src)).arrayBuffer()), mime);
}

export async function mediaContent(local: string): Promise<{ bytes: Uint8Array; file?: string; size: number }> {
  const bytes = await readMedia(local);
  return { bytes, size: bytes.length };
}

export async function readMedia(local: string) {
  return (await load(local)).bytes;
}

export async function mediaUri(local: string) {
  const cached = urls.get(local);
  if (cached) return cached;
  const { bytes, mime } = await load(local);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  urls.set(local, url);
  return url;
}

export async function deleteMedia(local: string | undefined) {
  if (!local) return;
  const url = urls.get(local);
  if (url) URL.revokeObjectURL(url);
  urls.delete(local);
  const { db } = await open();
  await req(files(db, 'readwrite').delete(local));
}
