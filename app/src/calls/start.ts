import { useCallback } from 'react';
import { router } from 'expo-router';
import { useChatEngine } from '@/chat/ChatProvider';

/** Starts a call to a friend and opens the call screen. */
export function useStartCall() {
  const engine = useChatEngine();
  return useCallback(
    (peer: string, video = false) => {
      // The chats (and calls) are on the account's other phone: the banner explains it.
      if (!engine || engine.unavailable || engine.elsewhere) return;
      if (engine.group.busy) return router.push('/group-call');
      // Already in a call: just go back to it.
      if (!engine.calls.busy) void engine.calls.start(peer, video);
      router.push('/call');
    },
    [engine],
  );
}
