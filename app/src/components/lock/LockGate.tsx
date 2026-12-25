import { ReactNode, useEffect, useSyncExternalStore } from 'react';
import { useChatLocked } from '@/chat/ChatProvider';
import { chatLock } from '@/security/chat-lock';
import { UnlockView } from './UnlockView';

/**
 * What belongs to a locked chat shows only after the fingerprint / code, and
 * locks again when the last such screen closes or the app is left. Without
 * `peer`: the list of locked chats.
 */
export function LockGate({ peer, children }: { peer?: string; children: ReactNode }) {
  const lockedChat = useChatLocked(peer ?? '');
  const locked = !peer || lockedChat;
  const open = useSyncExternalStore(chatLock.subscribe, chatLock.isOpen, () => false);
  useEffect(() => (locked ? chatLock.enter() : undefined), [locked]);
  if (locked && !open) return <UnlockView back={!!peer} />;
  return <>{children}</>;
}
