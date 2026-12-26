import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatSettings, useMessages, useWallpaper } from '@/chat/ChatProvider';
import { ElsewhereBanner } from '@/components/chat/ElsewhereBanner';
import { WallBanner } from '@/components/wallpaper/WallBanner';
import { WallpaperView } from '@/components/wallpaper/WallpaperView';
import { enablePush } from '@/push';
import { ChatMessage } from '@/chat/engine';
import { ReplyPreview, replyLine, Sticker } from '@/chat/kinds';
import { bytesOf, pickAnyFile, pickMusic, pickPhotoOrVideo, TooLargeError } from '@/chat/media/pick';
import { Picked, MAX_FILE_TEXT } from '@/chat/media/types';
import { Attach, AttachStrip } from '@/components/chat/AttachStrip';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { Composer } from '@/components/chat/Composer';
import { ForwardSheet } from '@/components/chat/ForwardSheet';
import { ListMaker } from '@/components/chat/ListMaker';
import { DeleteMessages, MessageSelectionBar } from '@/components/chat/MessageSelectionBar';
import { QuickSheet } from '@/components/chat/QuickSheet';
import { ComposerStrip } from '@/components/chat/ReplyStrip';
import { useSelection } from '@/components/chat/useSelection';
import { LockGate } from '@/components/lock/LockGate';
import { useNoShare } from '@/security/useNoShare';
import { chatLock } from '@/security/chat-lock';
import { useAppActive } from '@/lib/useAppActive';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { ReactionBar } from '@/components/chat/Reactions';
import { PackSheet } from '@/stickers/PackSheet';
import { clean, Draft } from '@/emoji/entities';
import { MAX_TEXT } from '@/chat/engine/types';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { Sheet, SheetOption } from '@/components/Sheet';
import type { SavedSticker } from '@/sounds/store';
import { dayLabel } from '@/lib/time';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';
import { KayfPlace } from '@modules/kayf-place';

type Row = ChatMessage | { kind: 'day'; id: string; label: string };

const say = (msg: string) => notice(msg);
const OFFLINE = 'تأكد من الإنترنت وحاول مرة ثانية';

/** One conversation; a locked one opens with the fingerprint / code first. */
export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <LockGate peer={String(id)}>
      <Stack.Screen options={{ headerShown: false }} />
      <Chat key={String(id)} peer={String(id)} />
    </LockGate>
  );
}

/**
 * Screenshots are allowed, except with «تعطيل المشاركة» (useNoShare);
 * view-once media is always blocked, in its own viewer.
 */
function Chat({ peer }: { peer: string }) {
  const { engine, messages, typing } = useMessages(peer);
  const listRef = useRef<FlatList<Row>>(null);
  const [sheet, setSheet] = useState<'none' | 'attach' | 'list' | 'quick' | 'contact'>('none');
  const [pending, setPending] = useState<Picked | null>(null); // picked, choosing permanent / once
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage[] | null>(null);
  const [answer, setAnswer] = useState<ReplyPreview | null>(null);
  const [editing, setEditing] = useState<({ id: string } & Draft) | null>(null);
  const [emojiPack, setEmojiPack] = useState<string | null>(null);
  const [jumped, setJumped] = useState<string | null>(null);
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

  // ---------------------------------------------------------------- selecting

  const pickable = useMemo(() => (messages ?? []).filter((m) => m.kind !== 'system' && !m.deleted), [messages]);
  const sel = useSelection(pickable.map((m) => m.id));
  const chosen = pickable.filter((m) => sel.picked.has(m.id));
  const selecting = chosen.length > 0;
  const { clear } = sel;
  useEffect(() => {
    if (!selecting) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      clear();
      return true;
    });
    return () => back.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);

  async function copy(list: ChatMessage[]) {
    const text = list.filter((m) => m.text && m.kind !== 'file').map((m) => m.text);
    await Clipboard.setStringAsync(text.join('\n'));
    clear();
  }

  async function remove(list: ChatMessage[], both: boolean) {
    setDeleting(null);
    clear();
    try {
      for (const m of list) {
        if (both && engine?.canDeleteForEveryone(m)) await engine.deleteForEveryone(peer, m.id);
        else await engine?.deleteForMe(peer, m.id);
      }
    } catch {
      notice('ما انحذفت كل الرسائل', OFFLINE);
    }
  }

  // ---------------------------------------------------------------- sending

  const toBottom = () => listRef.current?.scrollToOffset({ offset: 0, animated: true });
  /** The message being answered, once. */
  const takeAnswer = () => {
    setAnswer(null);
    return answer;
  };

  async function onText(d: Draft) {
    if (!editing) {
      void engine?.sendText(peer, d.text, false, takeAnswer(), d.emojis);
      return toBottom();
    }
    const next = clean(d, MAX_TEXT);
    if (!next.text) return;
    const ids = (x: Draft) => x.emojis.map((e) => `${e.o}:${e.id}`).join();
    if (next.text !== editing.text || ids(next) !== ids(editing)) {
      try {
        await engine?.edit(peer, editing.id, next);
      } catch {
        return notice('ما انحفظ التعديل', OFFLINE);
      }
    }
    setEditing(null);
  }

  async function send(p: Picked, once: boolean) {
    await engine?.sendFile(peer, p, once, takeAnswer());
    toBottom();
  }

  async function attach(what: Attach) {
    if (what === 'place') return router.push(`/place?peer=${peer}`);
    if (what === 'list' || what === 'quick' || what === 'contact') return setSheet(what);
    try {
      const p = await chatLock.away(what === 'media' ? pickPhotoOrVideo : what === 'music' ? pickMusic : pickAnyFile);
      if (!p) return;
      // Photos and videos can be sent "view once"; other files are always kept.
      if ((p.info.kind === 'image' || p.info.kind === 'video') && !engine?.isSaved(peer)) setPending(p);
      else await send(p, false);
    } catch (e) {
      say(e instanceof TooLargeError ? `الحد الأقصى للملف ${MAX_FILE_TEXT}` : 'تعذّر فتح الملف');
    }
  }

  function sendSticker(s: Sticker) {
    engine?.sendKind(peer, { sticker: s.id }, { kind: 'sticker', text: s.emoji, body: { sticker: s } }, takeAnswer());
    engine?.stickers.used(s);
    toBottom();
  }

  async function sendMine(s: SavedSticker) {
    try {
      const bytes = await bytesOf(s.uri);
      const info = { kind: 'sticker' as const, name: 'sticker.png', mime: 'image/png', size: bytes.length };
      await send({ bytes, info: { ...info, width: Math.round(s.width), height: Math.round(s.height) } }, false);
    } catch {
      say('تعذّر إرسال الملصق');
    }
  }

  function sendContacts(ids: string[]) {
    for (const userId of ids) {
      const f = engine?.friend(userId);
      if (!f) continue;
      engine?.sendKind(
        peer,
        { contact: { userId } },
        { kind: 'contact', text: `👤 ${f.name}`, body: { contact: { name: f.name, userId, username: f.username } } },
        takeAnswer(),
      );
    }
    toBottom();
  }

  async function sendPhoneContact() {
    setSheet('none');
    try {
      const c = await chatLock.away(() => KayfPlace!.pickContact());
      if (!c) return;
      const name80 = c.name.slice(0, 80);
      engine?.sendKind(
        peer,
        { contact: { name: name80, phone: c.phone } },
        { kind: 'contact', text: `👤 ${name80}`, body: { contact: { name: name80, phone: c.phone } } },
        takeAnswer(),
      );
      toBottom();
    } catch {
      say('تعذّر فتح جهات الاتصال');
    }
  }

  // ---------------------------------------------------------------- one message

  const canReact = (m: ChatMessage) => !!m.sid && m.kind !== 'call' && !gone && !engine?.elsewhere;

  const menuOptions = (m: ChatMessage): SheetOption[] => [
    ...(engine?.replyTo(m) && !gone ? [{ key: 'reply', label: 'رد', icon: 'arrow-undo-outline' as const }] : []),
    ...(m.text && m.kind !== 'file' && m.kind !== 'sticker' && !settings.noShare
      ? [{ key: 'copy', label: 'نسخ', icon: 'copy-outline' as const }]
      : []),
    ...(engine?.canForward(m) ? [{ key: 'forward', label: 'تحويل', icon: 'arrow-redo-outline' as const }] : []),
    ...(engine?.canEdit(m) && !gone ? [{ key: 'edit', label: 'تعديل', icon: 'pencil-outline' as const }] : []),
    ...(m.emojis?.[0]?.pack ? [{ key: 'pack', label: 'حزمة الإيموجي', icon: 'happy-outline' as const }] : []),
    { key: 'select', label: 'تحديد', icon: 'checkmark-circle-outline' },
    { key: 'delete', label: 'حذف', icon: 'trash-outline', danger: true },
  ];

  function act(key: string, m: ChatMessage) {
    if (key === 'reply') {
      setEditing(null);
      setAnswer(engine!.replyTo(m));
    }
    if (key === 'copy') void copy([m]);
    if (key === 'forward') setForwarding([m.id]);
    if (key === 'edit') {
      setAnswer(null);
      setEditing({ id: m.id, text: m.text ?? '', emojis: m.emojis ?? [] });
    }
    if (key === 'pack') setEmojiPack(m.emojis![0]!.pack!);
    if (key === 'select') sel.toggle(m.id);
    if (key === 'delete') setDeleting([m]);
  }

  function jumpTo(id: string) {
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) return notice('الرسالة قديمة', 'ارجع لفوق في المحادثة عشان تشوفها.');
    listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    setJumped(id);
    setTimeout(() => setJumped((j) => (j === id ? null : j)), 1600);
  }

  const keyboardInset = useKeyboardInset();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {selecting ? (
        <MessageSelectionBar
          messages={chosen}
          onClose={clear}
          onCopy={() => void copy(chosen)}
          onForward={() => setForwarding(chosen.map((m) => m.id))}
          onDelete={() => setDeleting(chosen)}
        />
      ) : (
        <ChatHeader peer={peer} name={name} typing={typing} />
      )}

      {/* Held one message: the reactions too. */}
      {chosen.length === 1 && canReact(chosen[0]!) ? (
        <View style={styles.reactions}>
          <ReactionBar m={chosen[0]!} onDone={clear} />
        </View>
      ) : null}
      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: keyboardInset }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <WallpaperView wallpaper={wallpaper} />
        <WallBanner peer={peer} name={name} />
        <View style={{ flex: 1 }} {...sel.handlers}>
          <FlatList
            ref={listRef}
            inverted
            data={rows}
            extraData={[sel.picked, jumped]}
            keyExtractor={(r) => r.id}
            scrollEnabled={!sel.dragging}
            contentContainerStyle={{ padding: spacing.md, gap: 6 }}
            onScrollToIndexFailed={(i) => {
              // Not drawn yet: go near it, then to it.
              listRef.current?.scrollToOffset({ offset: i.averageItemLength * i.index, animated: true });
              setTimeout(
                () => listRef.current?.scrollToIndex({ index: i.index, animated: true, viewPosition: 0.5 }),
                300,
              );
            }}
            ListFooterComponent={
              <Text style={styles.e2e}>🔒 الرسائل مشفّرة أثناء النقل والتخزين، وتوصل لكل أجهزتك.</Text>
            }
            renderItem={({ item }) => {
              if (item.kind === 'day')
                return (
                  <View style={styles.dayWrap}>
                    <Text style={styles.day}>{item.label}</Text>
                  </View>
                );
              const bubble = (
                <MessageBubble
                  m={item}
                  highlight={jumped === item.id}
                  onPress={(m) => !m.deleted && setMenuFor(m)}
                  onLongPress={(m) => !m.deleted && sel.hold(m.id)}
                  onReplyPress={jumpTo}
                  onSticker={gone || engine?.elsewhere ? undefined : sendSticker}
                />
              );
              if (item.kind === 'system' || item.deleted) return bubble;
              const on = sel.picked.has(item.id);
              return (
                <View
                  ref={sel.rowRef(item.id)}
                  collapsable={false}
                  style={[styles.row, on && styles.rowOn]}
                  testID={`msg-${item.id}`}
                >
                  {selecting ? (
                    <Ionicons
                      name={on ? 'checkmark-circle' : 'ellipse-outline'}
                      size={24}
                      color={on ? colors.primaryLight : colors.textMuted}
                    />
                  ) : null}
                  <View style={{ flex: 1 }}>{bubble}</View>
                  {selecting ? (
                    <Pressable
                      style={StyleSheet.absoluteFill}
                      onPress={() => sel.toggle(item.id)}
                      onLongPress={() => sel.hold(item.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel="تحديد الرسالة"
                    />
                  ) : null}
                </View>
              );
            }}
          />
        </View>

        {engine?.elsewhere ? (
          <ElsewhereBanner />
        ) : gone ? (
          <View style={styles.gone}>
            <Text style={styles.goneText}>الحساب محذوف</Text>
          </View>
        ) : (
          <>
            {editing ? (
              <ComposerStrip icon="pencil" title="تعديل الرسالة" text={editing.text} onClose={() => setEditing(null)} />
            ) : answer ? (
              <ComposerStrip
                icon="arrow-undo"
                title={`رد على ${answer.sender === engine?.userId ? 'نفسك' : name}`}
                text={replyLine(answer)}
                onClose={() => setAnswer(null)}
              />
            ) : null}
            <Composer
              editing={editing}
              onText={(d) => void onText(d)}
              onTyping={() => !engine?.isSaved(peer) && engine?.typing(peer)}
              onAttach={() => setSheet('attach')}
              onVoice={(p, once) => void send(p, once)}
              onVideoNote={() => router.push(`/record/${peer}`)}
              onCamera={Platform.OS === 'web' ? undefined : () => router.push(`/camera/${peer}`)}
              onSticker={sendSticker}
              onMySticker={(s) => void sendMine(s)}
            />
          </>
        )}
      </KeyboardAvoidingView>

      <AttachStrip visible={sheet === 'attach'} onPick={(k) => void attach(k)} onClose={() => setSheet('none')} />
      <ListMaker
        visible={sheet === 'list'}
        onClose={() => setSheet('none')}
        onSend={(title, items) => {
          const shown = { title, items: items.map((text, i) => ({ id: String(i + 1), text, done: false })) };
          engine?.sendKind(
            peer,
            { list: { title, items } },
            { kind: 'list', text: `☑️ ${title}`, body: { list: shown } },
            takeAnswer(),
          );
          toBottom();
        }}
      />
      <QuickSheet
        visible={sheet === 'quick'}
        onClose={() => setSheet('none')}
        onSend={(text) => void onText({ text, emojis: [] })}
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
        visible={!!menuFor}
        header={menuFor && canReact(menuFor) ? <ReactionBar m={menuFor} onDone={() => setMenuFor(null)} /> : null}
        options={menuFor ? menuOptions(menuFor) : []}
        onPick={(k) => menuFor && act(k, menuFor)}
        onClose={() => setMenuFor(null)}
      />
      <PackSheet name={emojiPack} onClose={() => setEmojiPack(null)} />
      <DeleteMessages
        messages={deleting}
        name={name}
        onClose={() => setDeleting(null)}
        onDelete={(both) => deleting && void remove(deleting, both)}
      />
      <ForwardSheet
        visible={sheet === 'contact'}
        title="إرسال جهة اتصال"
        action="إرسال"
        extra={
          KayfPlace
            ? { label: 'من جهات اتصال الجوال', icon: 'call', onPress: () => void sendPhoneContact() }
            : undefined
        }
        onClose={() => setSheet('none')}
        onSend={async (ids) => sendContacts(ids)}
      />
      <ForwardSheet
        visible={!!forwarding}
        saved
        onClose={() => setForwarding(null)}
        onSend={async (ids) => {
          if (!forwarding) return;
          const sent = await engine?.forward(peer, forwarding, ids);
          clear();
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
  reactions: { paddingHorizontal: spacing.md, paddingVertical: 6 },
  safe: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.sm },
  rowOn: { backgroundColor: 'rgba(124,77,255,0.22)' },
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
