import { ApiError } from '@/api/client';
import { encryptFile, decryptFile } from '../media/crypt';
import { deleteMedia, readMedia, saveMedia } from '../media/storage';
import { deleteRemoteFile, downloadFile, uploadFile } from '../media/transfer';
import { FileInfo, Picked } from '../media/types';
import { MessageStore } from './store';
import { ChatMessage, OutboxItem } from './types';

/** Downloaded automatically when they arrive (smaller, and not view-once). */
const AUTO_DOWNLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Photos, videos, files, voice and video messages.
 * Sending: saved on this phone → encrypted with a one-off key → uploaded →
 * the key goes inside the end-to-end encrypted message.
 * Receiving: downloaded → checked and decrypted → saved here → deleted from the server.
 * View once: the friend opens it once; then it disappears from both phones.
 */
export class Attachments {
  private downloading = new Set<string>();

  constructor(
    private readonly userId: string,
    private readonly store: MessageStore,
    private readonly changed: () => void,
  ) {}

  /** A new attachment from me: stored locally, waiting in the outbox. */
  async create(
    peer: string,
    id: string,
    at: number,
    picked: Picked,
    once: boolean,
    forwarded = false,
  ): Promise<ChatMessage> {
    const local = await saveMedia(this.userId, id, picked.bytes, picked.info.mime);
    const file: FileInfo = { ...picked.info, once: once || undefined };
    const m: ChatMessage = {
      id,
      peer,
      mine: true,
      kind: 'file',
      text: null,
      at,
      status: 'pending',
      file,
      fileState: 'local',
      local,
      forwarded: forwarded || undefined,
    };
    await this.store.save(m);
    return m;
  }

  /** Before sending: encrypt and upload the bytes, put the key in the payload. */
  async upload(item: OutboxItem): Promise<OutboxItem> {
    if (item.payload.t !== 'file' || item.payload.file.fid) return item;
    const found = await this.store.find(item.peer, item.payload.id);
    if (!found?.m.local) throw new ApiError(400, 'FILE_MISSING');
    const { cipher, key, iv } = await encryptFile(await readMedia(found.m.local));
    const fid = await uploadFile(item.peer, cipher);
    return { ...item, payload: { ...item.payload, file: { ...item.payload.file, fid, key, iv } } };
  }

  /** An attachment from a friend arrived. */
  async receive(peer: string, id: string, at: number, file: FileInfo, forwarded = false) {
    if (!file.fid || !file.key || !file.iv) return;
    if (await this.store.find(peer, id)) return;
    await this.store.save({
      id,
      peer,
      mine: false,
      kind: 'file',
      text: null,
      at,
      read: false,
      file,
      fileState: 'remote',
      forwarded: forwarded || undefined,
    });
    if (!file.once && file.size <= AUTO_DOWNLOAD_BYTES && file.kind !== 'file') void this.download(peer, id);
  }

  /** The decrypted bytes of an attachment on this phone (downloaded first if needed). */
  async bytesOf(peer: string, id: string): Promise<Uint8Array | null> {
    const local = (await this.store.find(peer, id))?.m.local ?? (await this.download(peer, id));
    return local ? readMedia(local) : null;
  }

  /** Fetches, decrypts and keeps it on this phone; the server copy is deleted. */
  async download(peer: string, id: string): Promise<string | null> {
    const found = await this.store.find(peer, id);
    const f = found?.m.file;
    if (!found || !f?.fid || !f.key || !f.iv) return null;
    if (found.m.local) return found.m.local;
    if (this.downloading.has(id)) return null;
    this.downloading.add(id);
    await this.store.update(peer, id, (m) => ({ ...m, fileState: 'downloading' }));
    this.changed();
    try {
      const plain = await decryptFile(await downloadFile(f.fid), f.key, f.iv);
      const local = await saveMedia(this.userId, id, plain, f.mime);
      await this.store.update(peer, id, (m) => ({ ...m, local, fileState: 'local' }));
      void deleteRemoteFile(f.fid);
      return local;
    } catch (e) {
      const gone = e instanceof ApiError && e.code === 'FILE_NOT_FOUND';
      await this.store.update(peer, id, (m) => ({ ...m, fileState: gone ? 'viewed' : 'failed' }));
      return null;
    } finally {
      this.downloading.delete(id);
      this.changed();
    }
  }

  /** View once, on the friend's phone: after watching/listening it is removed. */
  async finishViewOnce(peer: string, id: string) {
    const found = await this.store.find(peer, id);
    if (!found || found.m.mine || !found.m.file?.once) return false;
    await deleteMedia(found.m.local);
    await this.store.update(peer, id, (m) => ({ ...m, local: undefined, fileState: 'viewed', read: true }));
    return true;
  }

  /** The friend opened my view-once message: it disappears here too. */
  async viewedByFriend(peer: string, id: string) {
    const found = await this.store.find(peer, id);
    if (!found || !found.m.mine || !found.m.file?.once) return;
    await deleteMedia(found.m.local);
    await this.store.update(peer, id, (m) => ({ ...m, local: undefined, fileState: 'viewed', status: 'read' }));
  }

  /** Deleting a message also deletes its file on this phone. */
  async forget(m: ChatMessage | undefined | null) {
    if (m?.local) await deleteMedia(m.local);
  }
}
