import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatSettings, useMessages, useWallpaper } from '@/chat/ChatProvider';
import { ElsewhereBanner } from '@/components/chat/ElsewhereBanner';
import { WallBanner } from '@/components/wallpaper/WallBanner';
import { WallpaperView } from '@/components/wallpaper/WallpaperView';
import { enablePush } from '@/push';
import { ChatMessage } from '@/chat/engine';
import { pickAnyFile, pickPhotoOrVideo, TooLargeError } from '@/chat/media/pick';
import { Picked, MAX_FILE_TEXT } from '@/chat/media/types';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { Composer } from '@/components/chat/Composer';
import { ForwardSheet } from '@/components/chat/ForwardSheet';
import { useNoShare } from '@/security/useNoShare';
import { useAppActive } from '@/lib/useAppActive';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { Sheet } from '@/components/Sheet';
import { dayLabel } from '@/lib/time';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

type Row = ChatMessage | { kind: 'day'; id: string; label: string };

const say = (msg: string) => notice(msg);

/**
 * One conversation. Screenshots are allowed, except with «تعطيل المشاركة»
 * (useNoShare); view-once media is always blocked, in its own viewer.
 */
export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const peer = String(id);
  const { engine, messages, typing } = useMessages(peer);
  const listRef = useRef<FlatList<Row>>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pending, setPending] = useState<Picked | null>(null); // picked, choosing permanent / once
  const [actionsFor, setActionsFor] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const settings = useChatSettings(peer);
  const wallpaper = useWallpaper(peer);
  useNoShare(`chat-noshare-${peer}`, [peer]);

  const name = engine?.friend(peer)?.name ?? '…';
  // The friend deleted the account: the chat stays, but nothing can be sent.
  const gone = !!engine?.friend(peer)?.deleted;

  // Android asks for notification permission the first time a chat is opened.
  // (Browsers need a tap: the web app has a button on the chats list.)
  useEffect(() => {
    if (Platform.OS === 'android') void enablePush(true);
  }, []);

  // Read = the chat is in front of the user: this screen on top, the app open.
  const focused = useIsFocused();
  const inFront = useAppActive() && focused;
  useEffect(() => {
    if (engine && inFront && messages) void engine.markRead(peer);
  }, [engine, inFront, messages, peer]);

  // Newest at the bottom: the list is inverted, so rows go newest first.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const list = messages ?? [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const m = list[i]!;
      out.push(m);
      const older = list[i - 1];
      if (!older || new Date(older.at).toDateString() !== new Date(m.at).toDateString()) {
        out.push({ kind: 'day', id: `day-${m.at}`, label: dayLabel(m.at) });
      }
    }
    return out;
  }, [messages]);

  const toBottom = () => listRef.current?.scrollToOffset({ offset: 0, animated: true });

  async function pick(what: string) {
    try {
      const p = what === 'media' ? await pickPhotoOrVideo() : await pickAnyFile();
      if (!p) return;
      // Photos and videos can be sent "view once"; other files are always kept.
      if (p.info.kind === 'image' || p.info.kind === 'video') setPending(p);
      else await send(p, false);
    } catch (e) {
      say(e instanceof TooLargeError ? `الحد الأقصى للملف ${MAX_FILE_TEXT}` : 'تعذّر فتح الملف');
    }
  }

  async function send(p: Picked, once: boolean) {
    await engine?.sendFile(peer, p, once);
    toBottom();
  }

  const actionOptions = (m: ChatMessage) => [
    ...(engine?.canForward(m) ? [{ key: 'forward', label: 'تحويل', icon: 'arrow-redo-outline' as const }] : []),
    ...(m.kind === 'text' && m.text && !settings.noShare
      ? [{ key: 'copy', label: 'نسخ', icon: 'copy-outline' as const }]
      : []),
    { key: 'me', label: 'حذف من جوالي', icon: 'trash-outline' as const, danger: true },
    ...(engine?.canDeleteForEveryone(m)
      ? [{ key: 'all', label: 'حذف للجميع', icon: 'trash' as const, danger: true, hint: 'خلال يومين من الإرسال' }]
      : []),
  ];

  async function act(key: string, m: ChatMessage) {
    if (key === 'copy' && m.text) {
      await Clipboard.setStringAsync(m.text);
    }
    if (key === 'forward') setForwarding(m);
    if (key === 'me') await engine?.deleteForMe(peer, m.id);
    if (key === 'all') await engine?.deleteForEveryone(peer, m.id);
  }

  const keyboardInset = useKeyboardInset();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ChatHeader peer={peer} name={name} typing={typing} />

      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: keyboardInset }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <WallpaperView wallpaper={wallpaper} />
        <WallBanner peer={peer} name={name} />
        <FlatList
          ref={listRef}
          inverted
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: spacing.md, gap: 6 }}
          ListFooterComponent={<Text style={styles.e2e}>🔒 الرسائل مشفّرة أثناء النقل والتخزين، وتوصل لكل أجهزتك.</Text>}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <View style={styles.dayWrap}>
                <Text style={styles.day}>{item.label}</Text>
              </View>
            ) : (
              <MessageBubble m={item} onLongPress={(m) => !m.deleted && setActionsFor(m)} />
            )
          }
        />

        {engine?.elsewhere ? (
          <ElsewhereBanner />
        ) : gone ? (
          <View style={styles.gone}>
            <Text style={styles.goneText}>الحساب محذوف</Text>
          </View>
        ) : (
          <Composer
            onText={(t) => {
              void engine?.sendText(peer, t);
              toBottom();
            }}
            onTyping={() => engine?.typing(peer)}
            onAttach={() => setAttachOpen(true)}
            onVoice={(p, once) => void send(p, once)}
            onVideoNote={() => router.push(`/record/${peer}`)}
            onCamera={Platform.OS === 'web' ? undefined : () => router.push(`/camera/${peer}`)}
          />
        )}
      </KeyboardAvoidingView>

      <Sheet
        visible={attachOpen}
        options={[
          { key: 'media', label: 'صورة أو فيديو', icon: 'images' },
          { key: 'file', label: 'ملف', icon: 'document-attach', hint: `حتى ${MAX_FILE_TEXT}` },
        ]}
        onPick={pick}
        onClose={() => setAttachOpen(false)}
      />
      <Sheet
        visible={!!pending}
        title={pending?.info.kind === 'voice' ? 'إرسال الرسالة الصوتية' : 'إرسال'}
        options={[
          { key: 'keep', label: 'إرسال', icon: 'send' },
          { key: 'once', label: 'إرسال لمرة واحدة', icon: 'flame', hint: 'تختفي من الجوالين بعد ما يشوفها صديقك' },
          { key: 'drop', label: 'حذف', icon: 'trash', danger: true },
        ]}
        onPick={(k) => {
          if (pending && k !== 'drop') void send(pending, k === 'once');
          setPending(null);
        }}
        onClose={() => setPending(null)}
      />
      <Sheet
        visible={!!actionsFor}
        options={actionsFor ? actionOptions(actionsFor) : []}
        onPick={(k) => actionsFor && void act(k, actionsFor)}
        onClose={() => setActionsFor(null)}
      />
      <ForwardSheet
        visible={!!forwarding}
        onClose={() => setForwarding(null)}
        onSend={async (ids) => {
          if (!forwarding) return;
          const sent = await engine?.forward(peer, forwarding.id, ids);
          if (!sent) notice('تعذّر التحويل', 'حاول مرة ثانية');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  gone: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  goneText: { color: colors.textMuted, fontSize: 15 },
  safe: { flex: 1, backgroundColor: colors.background },
  e2e: {
    color: colors.textMuted,
    fontSize: 12,
    textAlign: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginBottom: spacing.md,
    lineHeight: 18,
  },
  dayWrap: { alignItems: 'center', marginVertical: spacing.sm },
  day: {
    color: colors.textMuted,
    fontSize: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
});
