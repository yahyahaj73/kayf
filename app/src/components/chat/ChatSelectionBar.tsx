import { ComponentProps, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ApiError } from '@/api/client';
import { MuteChoice, socialApi } from '@/api/endpoints';
import { useChatEngine } from '@/chat/ChatProvider';
import type { Conversation } from '@/chat/engine';
import { Sheet, SheetOption } from '@/components/Sheet';
import { confirm, notice } from '@/lib/confirm';
import { MUTE_OPTIONS } from '@/lib/mute';
import { alignRight, colors, radius, spacing } from '@/theme';

const PIN_LIMIT = 5;

function say(text: string) {
  notice(text);
}

/**
 * The bar over the chats list while chats are selected, like Telegram:
 * ✕ + count · 🔕 mute · archive · delete · ⋮ (pin, unread, clear, block).
 */
export function ChatSelectionBar({ chats, onDone }: { chats: Conversation[]; onDone: () => void }) {
  const engine = useChatEngine();
  const [sheet, setSheet] = useState<'none' | 'mute' | 'more' | 'delete'>('none');
  const one = chats.length === 1 ? chats[0]! : null;
  // «الرسائل المحفوظة» can't be muted, blocked or deleted «from the other side».
  const saved = chats.some((c) => c.saved);
  const allMuted = chats.every((c) => c.muted);
  const allArchived = chats.every((c) => c.archived);
  const allPinned = chats.every((c) => c.pinnedAt);
  const allUnread = chats.every((c) => c.unread > 0);

  /** The same thing for every selected chat; the selection closes at the end. */
  async function each(run: (peer: string) => Promise<unknown>) {
    const peers = chats.map((c) => c.peer);
    onDone();
    try {
      for (const p of peers) await run(p);
    } catch (e) {
      say(
        e instanceof ApiError && e.code === 'PIN_LIMIT'
          ? `تقدر تثبّت ${PIN_LIMIT} محادثات كحد أقصى`
          : 'ما ضبطت، تأكد من الاتصال وحاول مرة ثانية',
      );
    }
  }

  async function more(key: string) {
    if (!engine) return;
    if (key === 'pin') return each((p) => engine.setChatState(p, { pinned: !allPinned }));
    if (key === 'unread')
      return each((p) => (allUnread ? engine.markRead(p) : engine.setChatState(p, { unread: true })));
    if (key === 'clear') {
      const ok = await confirm(
        'مسح السجل',
        one ? `تنمسح كل رسائل ${one.name} من عندك، والمحادثة تبقى.` : 'تنمسح الرسائل من عندك، والمحادثات تبقى.',
        [{ label: 'مسح', value: 'yes', destructive: true }],
      );
      if (ok) await each((p) => engine.clearHistory(p));
    }
    if (key === 'block') {
      const ok = await confirm(
        one ? `حظر ${one.name}` : `حظر ${chats.length} أشخاص`,
        'ما يقدر يراسلك ولا يشوفك بعد الحظر.',
        [{ label: 'حظر', value: 'yes', destructive: true }],
      );
      if (ok)
        await each(async (p) => {
          await socialApi.block(p);
          await engine.refreshFriends();
        });
    }
  }

  const button = (icon: ComponentProps<typeof Ionicons>['name'], label: string, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={6} style={styles.btn} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={24} color={colors.text} />
    </Pressable>
  );

  const options: SheetOption[] = [
    { key: 'pin', label: allPinned ? 'إلغاء التثبيت' : 'تثبيت', icon: 'pin-outline' },
    {
      key: 'unread',
      label: allUnread ? 'تحديد كمقروءة' : 'تحديد كغير مقروءة',
      icon: allUnread ? 'mail-open-outline' : 'mail-unread-outline',
    },
    { key: 'clear', label: 'مسح السجل', icon: 'brush-outline' },
    ...(saved ? [] : [{ key: 'block', label: 'حظر', icon: 'ban-outline' as const, danger: true }]),
  ];

  return (
    <View style={styles.bar}>
      {button('close', 'إلغاء التحديد', onDone)}
      <Text style={styles.count}>{chats.length}</Text>
      {saved
        ? null
        : button(allMuted ? 'notifications' : 'notifications-off', allMuted ? 'إلغاء الكتم' : 'كتم', () => {
            if (allMuted) void each((p) => engine!.muteChat(p, 'off'));
            else setSheet('mute');
          })}
      {button(allArchived ? 'arrow-undo' : 'archive', allArchived ? 'إلغاء الأرشفة' : 'أرشفة', () => {
        void each((p) => engine!.setChatState(p, { archived: !allArchived }));
      })}
      {button('trash', 'حذف', () => setSheet('delete'))}
      {button('ellipsis-vertical', 'المزيد', () => setSheet('more'))}
      <Sheet
        visible={sheet === 'mute'}
        title="كتم الإشعارات"
        options={MUTE_OPTIONS.map((o) => ({ ...o, icon: 'notifications-off-outline' as const }))}
        onPick={(k) => void each((p) => engine!.muteChat(p, k as MuteChoice))}
        onClose={() => setSheet('none')}
      />
      <Sheet
        visible={sheet === 'more'}
        options={options}
        onPick={(k) => void more(k)}
        onClose={() => setSheet('none')}
      />
      <DeleteChats
        visible={sheet === 'delete'}
        saved={saved}
        name={one?.name ?? null}
        count={chats.length}
        onClose={() => setSheet('none')}
        onDelete={(both) => {
          setSheet('none');
          void each((p) => engine!.deleteConversation(p, both));
        }}
      />
    </View>
  );
}

/** «حذف المحادثة نهائياً مع X؟» + ☐ «حذف من عند X أيضاً». */
function DeleteChats({
  visible,
  saved,
  name,
  count,
  onClose,
  onDelete,
}: {
  visible: boolean;
  saved: boolean;
  name: string | null;
  count: number;
  onClose: () => void;
  onDelete: (both: boolean) => void;
}) {
  const [both, setBoth] = useState(false);
  const close = () => {
    setBoth(false);
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="إغلاق" />
      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.dialog}>
          <Text style={styles.title}>{name ? 'حذف المحادثة' : `حذف ${count} محادثات`}</Text>
          <Text style={styles.text}>
            {saved && name
              ? 'حذف كل رسائلك المحفوظة نهائياً؟'
              : name
                ? `حذف المحادثة نهائياً مع ${name}؟`
                : 'حذف المحادثات المحددة نهائياً؟'}
          </Text>
          {saved ? null : (
            <Pressable
              style={styles.tick}
              onPress={() => setBoth(!both)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: both }}
            >
              <Ionicons
                name={both ? 'checkbox' : 'square-outline'}
                size={24}
                color={both ? colors.primaryLight : colors.textMuted}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.tickText}>{name ? `حذف من عند ${name} أيضاً` : 'حذف من عندهم أيضاً'}</Text>
                <Text style={styles.hint}>تنحذف رسائلك أنت من جواله، ورسائله تبقى عنده.</Text>
              </View>
            </Pressable>
          )}
          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                onDelete(both);
                setBoth(false);
              }}
              style={styles.action}
              accessibilityRole="button"
            >
              <Text style={[styles.actionText, { color: colors.danger }]}>حذف المحادثة</Text>
            </Pressable>
            <Pressable onPress={close} style={styles.action} accessibilityRole="button">
              <Text style={styles.actionText}>إلغاء</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 60,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  btn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '800', textAlign: alignRight },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  center: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  title: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: alignRight },
  text: { color: colors.text, fontSize: 16, textAlign: alignRight, lineHeight: 24 },
  tick: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
  tickText: { color: colors.text, fontSize: 16, textAlign: alignRight },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: alignRight, marginTop: 2 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md },
  action: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
  actionText: { color: colors.primaryLight, fontSize: 16, fontWeight: '700' },
});
