import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useAuth } from '@/auth/AuthProvider';
import { Presence, presenceApi } from '@/api/endpoints';
import { DEMO } from '@/config';
import { enablePush } from '@/push';
import { ChatEngine } from './cloud/engine';
import { ChatMessage, Conversation } from './engine';

const EngineContext = createContext<ChatEngine | null>(null);

/** Starts the chat engine (cloud chats, like Telegram) for the signed-in account. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const userId = state.status === 'signedIn' && !state.user.mustChangePassword ? state.user.id : null;
  const [engine, setEngine] = useState<ChatEngine | null>(null);

  useEffect(() => {
    if (!userId || DEMO) return;
    let current: ChatEngine | null = null;
    let cancelled = false;
    ChatEngine.start(userId).then((e) => {
      if (cancelled) return e.stop();
      current = e;
      setEngine(e);
      // Android: ask for notifications right after signing in (Android itself
      // stops showing the prompt after the user refuses twice; then the banner on
      // المحادثات opens the app's settings). Browsers need a tap: banner only.
      void enablePush(Platform.OS === 'android');
    });
    return () => {
      cancelled = true;
      current?.stop();
      setEngine(null);
    };
  }, [userId]);

  return <EngineContext.Provider value={engine}>{children}</EngineContext.Provider>;
}

export const useChatEngine = () => useContext(EngineContext);

/** Re-renders whenever the engine reports a change. */
function useEngineTick(engine: ChatEngine | null) {
  const [tick, setTick] = useState(0);
  useEffect(() => engine?.subscribe(() => setTick((t) => t + 1)), [engine]);
  return tick;
}

/** The call in progress (or just ended), live. */
export function useCall() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return { engine, call: engine?.calls?.state ?? null };
}

/** The group call in progress (or ringing / just ended), live. */
export function useGroupCall() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return { engine, group: engine?.group, call: engine?.group?.state ?? null };
}

export function useConversations() {
  const engine = useChatEngine();
  const tick = useEngineTick(engine);
  const [list, setList] = useState<Conversation[] | null>(null);
  useEffect(() => {
    let live = true;
    engine?.conversations().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [engine, tick]);
  // The offline demo has no chat server: show the empty state.
  return { engine, conversations: DEMO ? [] : list, loading: !DEMO && (!engine || list === null) };
}

export function useMessages(peer: string) {
  const engine = useChatEngine();
  const tick = useEngineTick(engine);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  useEffect(() => {
    let live = true;
    engine?.messages(peer).then((m) => live && setMessages(m));
    return () => {
      live = false;
    };
  }, [engine, peer, tick]);
  return { engine, messages, typing: engine?.isTyping(peer) ?? false };
}

/** A friend's «متصل الآن / آخر ظهور», refreshed live and every 30 s. */
export function usePresence(peer: string) {
  const engine = useChatEngine();
  useEngineTick(engine);
  const version = engine?.presenceVersion.get(peer) ?? 0;
  const [presence, setPresence] = useState<Presence | null>(null);
  useEffect(() => {
    if (!engine || DEMO) return;
    let live = true;
    const load = () =>
      presenceApi
        .of([peer])
        .then((r) => live && setPresence(r.presence[0] ?? null))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [engine, peer, version]);
  return presence;
}

/** «مؤقت المحادثة» and «تعطيل المشاركة» for one chat (live). */
export function useChatSettings(peer: string) {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.chatSettings(peer) ?? { timer: null, noShare: false, at: 0 };
}

/** Stories at the top of «المحادثات»: mine + friends', unseen first (live). */
export function useStoryGroups() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.stories?.groups() ?? [];
}

/** One person's current stories ('me' for mine), oldest first. */
export function useStoriesOf(owner: string) {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.stories?.of(owner) ?? [];
}

/** Current + pinned stories of a person (profile «المنشورات»), newest first. */
export function useStoryPosts(owner: string) {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.stories?.posts(owner) ?? [];
}

/** «قصة خاصة» lists (live). */
export function usePrivateStories() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.privateStories?.list() ?? [];
}

/** «مفضلتي» sounds and my stickers (live). */
export function useSounds() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.sounds ?? null;
}

/** «ذكرياتي», newest first (live). */
export function useMemories() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.memories?.list() ?? [];
}

/** The wallpaper this chat shows (its own, else the default; null = plain). */
export function useWallpaper(peer: string | null) {
  const engine = useChatEngine();
  useEngineTick(engine);
  if (!engine?.wallpapers) return null;
  return peer ? engine.wallpapers.resolved(peer) : engine.wallpapers.get(null);
}

/** Incoming friend requests waiting (live: updated by the «friends» nudge). */
export function usePendingRequests() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.pendingRequests() ?? 0;
}

/** «ملصقات»: my packs, recent and favourites (live). */
export function useStickers() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.stickers ?? null;
}

/** «الردود السريعة» (live). */
export function useQuickReplies() {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.quick ?? null;
}

/** «قفل المحادثة» is on for this chat (live). */
export function useChatLocked(peer: string) {
  const engine = useChatEngine();
  useEngineTick(engine);
  return engine?.isLocked(peer) ?? false;
}
