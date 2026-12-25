import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { SavedSticker } from '@/sounds/store';
import { colors, radius, spacing } from '@/theme';

const EMOJI: { name: string; list: string }[] = [
  {
    name: 'وجوه',
    list: '😀 😂 🤣 😊 😍 😘 😎 🤩 🥳 😜 🤪 😏 😴 🤔 🙄 😢 😭 😡 🤯 😱 🥶 🥵 🤗 🤭 🤫 😇 🥰 🤓 🤠 👻 💀 🤡',
  },
  {
    name: 'أيدي وقلوب',
    list: '👍 👎 👏 🙌 🙏 💪 ✌️ 🤞 🤙 👋 👌 🤝 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💯 🔥 ✨ ⭐ 🌟 💥 💫 🎉 🎊 👑',
  },
  {
    name: 'طبيعة وأكل',
    list: '🌙 ☀️ ⛅ 🌧️ ❄️ 🌈 🌊 🌴 🌵 🌹 🌸 🌻 🐪 🦅 🐎 🐱 🐶 🦁 🦋 🐝 ☕ 🫖 🍔 🍕 🍟 🍗 🍰 🍩 🍓 🍉 🥭 🌶️',
  },
  {
    name: 'أشياء',
    list: '⚽ 🏀 🎮 🎯 🏆 🎁 🎂 🎈 📷 🎬 🎧 🎤 🎸 🚗 🏍️ ✈️ 🚀 🏖️ 🏕️ 🕌 🏠 📍 ⏰ 💡 📚 💰 💎 🔑 🚫 ✅ ❌ ❓',
  },
];

/** «الملصقات والإيموجي»: time and date, my own cut-out stickers, emoji. */
export function StickerSheet({
  visible,
  mine,
  canCut,
  onClose,
  onEmoji,
  onText,
  onMine,
  onDelete,
  onCut,
}: {
  visible: boolean;
  mine: SavedSticker[];
  canCut: boolean;
  onClose: () => void;
  onEmoji: (e: string) => void;
  onText: (t: string) => void;
  onMine: (s: SavedSticker) => void;
  onDelete: (s: SavedSticker) => void;
  onCut: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const now = new Date();
  const stamps = [
    now.toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' }),
    now.toLocaleDateString('ar', { weekday: 'long' }),
    now.toLocaleDateString('ar', { day: 'numeric', month: 'long' }),
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
          <View style={styles.row}>
            {stamps.map((s) => (
              <Pressable key={s} style={styles.stamp} onPress={() => onText(s)}>
                <Text style={styles.stampText}>{s}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.head}>
            <Text style={styles.title}>ملصقاتي</Text>
            {mine.length > 0 ? (
              <Pressable onPress={() => setDeleting(!deleting)} hitSlop={8}>
                <Text style={styles.link}>{deleting ? 'تم' : 'حذف'}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.grid}>
            {canCut ? (
              <Pressable style={[styles.sticker, styles.cut]} onPress={onCut} accessibilityLabel="قص ملصق من الصورة">
                <Ionicons name="cut" size={26} color={colors.primaryLight} />
                <Text style={styles.cutText}>من الصورة</Text>
              </Pressable>
            ) : mine.length === 0 ? (
              <Text style={styles.empty}>قص ملصقاتك من الصور بأداة المقص، وتطلع لك هنا.</Text>
            ) : null}
            {mine.map((s) => (
              <Pressable
                key={s.uri}
                style={styles.sticker}
                onPress={() => (deleting ? onDelete(s) : onMine(s))}
                accessibilityLabel={deleting ? 'حذف الملصق' : 'ملصقي'}
              >
                <Image source={{ uri: s.uri }} style={{ width: 66, height: 66 }} resizeMode="contain" />
                {deleting ? <Ionicons name="close-circle" size={22} color={colors.danger} style={styles.x} /> : null}
              </Pressable>
            ))}
          </View>
          {EMOJI.map((g) => (
            <View key={g.name} style={{ gap: spacing.sm }}>
              <Text style={styles.title}>{g.name}</Text>
              <View style={styles.grid}>
                {g.list.split(' ').map((e) => (
                  <Pressable key={e} onPress={() => onEmoji(e)} style={styles.emoji} accessibilityLabel={e}>
                    <Text style={{ fontSize: 30 }}>{e}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    height: '62%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
  },
  row: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', flexWrap: 'wrap' },
  stamp: { backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  stampText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  head: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  link: { color: colors.primaryLight, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sticker: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center' },
  cut: { borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary },
  cutText: { color: colors.primaryLight, fontSize: 11, marginTop: 2 },
  empty: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing.sm },
  x: { position: 'absolute', top: 0, start: 0 },
  emoji: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
});
