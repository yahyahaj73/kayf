import { cloudApi, CloudChat, CloudMessage } from '@/api/endpoints';
import { clearNotifications } from '@/push/clear';

/**
 * Reading: opening a chat clears its count here at once, tells the server (the
 * friend sees ✓✓, my other devices clear theirs) and takes the phone's
 * notification away. Offline, the server is told when the app is online again.
 */
export class ReadState {
  /** Read here, but the server doesn't know yet: peer → time of the newest message read. */
  private waiting = new Map<string, number>();

  constructor(private readonly emit: () => void) {}

  markRead(chat: CloudChat, messages: CloudMessage[], me: string) {
    if (!chat.unread && !chat.markedUnread) return;
    const newest = messages.find((m) => m.sender !== me);
    const at = Math.max(newest?.at ?? 0, chat.last.at);
    chat.unread = 0;
    chat.markedUnread = false;
    this.waiting.set(chat.peer, at);
    this.emit();
    void clearNotifications([chat.peer], me);
    return this.tell(chat.peer, at);
  }

  private async tell(peer: string, at: number) {
    try {
      // +1: the server's times are finer than a millisecond.
      await cloudApi.read(peer, at + 1);
      if (this.waiting.get(peer) === at) this.waiting.delete(peer);
    } catch {
      /* offline: `retry` on the next sync */
    }
  }

  retry() {
    return Promise.all([...this.waiting].map(([peer, at]) => this.tell(peer, at)));
  }

  /** Marked unread on purpose: an older «read» no longer counts. */
  forget(peer: string) {
    this.waiting.delete(peer);
  }

  /** A fresh list from the server: keep what was read here meanwhile, tidy the notifications. */
  apply(chats: CloudChat[], me: string) {
    for (const c of chats) {
      const at = this.waiting.get(c.peer);
      if (at !== undefined && c.last.at <= at) {
        c.unread = 0;
        c.markedUnread = false;
      }
    }
    void clearNotifications(
      chats.filter((c) => !c.unread && !c.markedUnread).map((c) => c.peer),
      me,
    );
  }
}
