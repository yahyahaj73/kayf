import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LastSeenMode, presenceApi, PublicUser, socialApi } from '@/api/endpoints';
import { Avatar } from '@/components/Avatar';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

/**
 * «آخر ظهور ومتصل الآن» — like Telegram: friends or nobody, with exceptions.
 * If you hide yours from someone, you only see an approximate status for them.
 */
export default function PrivacyScreen() {
  const [mode, setMode] = useState<LastSeenMode>('friends');
  const [always, setAlways] = useState<Set<string>>(new Set());
  const [never, setNever] = useState<Set<string>>(new Set());
  const [friends, setFriends] = useState<PublicUser[]>([]);
  const [editing, setEditing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      Promise.all([presenceApi.privacy(), socialApi.friends()])
        .then(([p, f]) => {
          setMode(p.lastSeen.mode);
          setAlways(new Set(p.lastSeen.always.map((u) => u.id)));
          setNever(new Set(p.lastSeen.never.map((u) => u.id)));
          setFriends(f.friends);
        })
        .catch(() => undefined);
    }, []),
  );

  async function save(nextMode: LastSeenMode, a: Set<string>, n: Set<string>) {
    setMode(nextMode);
    setAlways(a);
    setNever(n);
    try {
      // Only the exception list that applies to the chosen mode is kept.
      await presenceApi.setLastSeen(
        nextMode,
        nextMode === 'nobody' ? [...a] : [],
        nextMode === 'friends' ? [...n] : [],
      );
    } catch {
      const msg = 'تعذّر حفظ الإعداد';
      notice(msg);
    }
  }

  const list = mode === 'friends' ? never : always;
  const listTitle = mode === 'friends' ? 'إخفاء دائماً عن' : 'إظهار دائماً لـ';

  function toggle(id: string) {
    const next = new Set(list);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (mode === 'friends') void save(mode, always, next);
    else void save(mode, next, never);
  }

  const option = (value: LastSeenMode, label: string) => (
    <Pressable
      style={styles.option}
      onPress={() => save(value, always, never)}
      accessibilityRole="radio"
      accessibilityState={{ checked: mode === value }}
    >
      <Text style={styles.optionText}>{label}</Text>
      <Ionicons
        name={mode === value ? 'radio-button-on' : 'radio-button-off'}
        size={22}
        color={mode === value ? colors.primaryLight : colors.textMuted}
      />
    </Pressable>
  );

  return (
    <Screen edges={['bottom']}>
      <ScrollView>
        <Text style={styles.section}>من يشوف آخر ظهوري ومتصل الآن</Text>
        <View style={styles.card}>
          {option('friends', 'أصدقائي')}
          <View style={styles.sep} />
          {option('nobody', 'لا أحد')}
        </View>
        <Text style={styles.note}>
          إذا أخفيت آخر ظهورك عن أحد، ما تشوف آخر ظهوره الدقيق، يطلع لك تقريبي فقط (قريباً، خلال أسبوع، خلال شهر).
        </Text>

        <Text style={styles.section}>الاستثناءات</Text>
        <Pressable style={[styles.card, styles.option]} onPress={() => setEditing((v) => !v)}>
          <Text style={styles.optionText}>{listTitle}</Text>
          <Text style={styles.count}>{list.size > 0 ? `${list.size} أصدقاء` : 'لا أحد'}</Text>
        </Pressable>

        {editing && (
          <View style={[styles.card, { marginTop: spacing.sm }]}>
            {friends.length === 0 && <Text style={styles.note}>ما عندك أصدقاء بعد</Text>}
            {friends.map((f, i) => (
              <View key={f.id}>
                {i > 0 && <View style={styles.sep} />}
                <Pressable
                  style={styles.friend}
                  onPress={() => toggle(f.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: list.has(f.id) }}
                >
                  <Avatar name={f.displayName} size={36} id={f.id} v={f.avatarV} color={f.color} />
                  <Text style={[styles.optionText, { flex: 1 }]}>{f.displayName}</Text>
                  <Ionicons
                    name={list.has(f.id) ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={list.has(f.id) ? colors.primaryLight : colors.textMuted}
                  />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  optionText: { color: colors.text, fontSize: 16 },
  count: { color: colors.textMuted, fontSize: 14 },
  sep: { height: 1, backgroundColor: colors.border },
  note: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  friend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
});
