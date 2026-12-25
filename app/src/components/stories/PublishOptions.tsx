import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Friend, socialApi } from '@/api/endpoints';
import { STORY_HOURS } from '@/chat/engine';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { alignRight, colors, radius, spacing } from '@/theme';

type Audience = 'all' | 'contacts' | 'pick';
type Hours = (typeof STORY_HOURS)[number];

/**
 * Who sees the story and for how long: كل الأصدقاء / جهات الاتصال (friends I
 * saved under a name) / أختار, and 12 · 24 · 48 ساعة.
 */
export function PublishOptions({
  busy,
  onPublish,
}: {
  busy: boolean;
  onPublish: (ids: string[], hours: Hours) => void;
}) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [mode, setMode] = useState<Audience>('all');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [hours, setHours] = useState<Hours>(24);

  useEffect(() => {
    socialApi
      .friends()
      .then((r) => setFriends(r.friends))
      .catch(() => setFriends([]));
  }, []);

  const contacts = (friends ?? []).filter((f) => f.customName);
  const ids =
    mode === 'all' ? (friends ?? []).map((f) => f.id) : mode === 'contacts' ? contacts.map((f) => f.id) : [...chosen];

  const chip = (on: boolean, label: string, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>مين يشوفها</Text>
      <View style={styles.row}>
        {chip(mode === 'all', `كل الأصدقاء${friends ? ` (${friends.length})` : ''}`, () => setMode('all'))}
        {chip(mode === 'contacts', `جهات الاتصال (${contacts.length})`, () => setMode('contacts'))}
        {chip(mode === 'pick', 'أختار', () => setMode('pick'))}
      </View>
      {mode === 'pick' && (
        <ScrollView style={styles.list} nestedScrollEnabled>
          {(friends ?? []).map((f) => {
            const on = chosen.has(f.id);
            return (
              <Pressable
                key={f.id}
                style={styles.friend}
                onPress={() =>
                  setChosen((s) => {
                    const n = new Set(s);
                    if (on) n.delete(f.id);
                    else n.add(f.id);
                    return n;
                  })
                }
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Avatar name={f.displayName} size={34} id={f.id} v={f.avatarV} color={f.color} />
                <Text style={styles.friendName}>{f.displayName}</Text>
                <Ionicons
                  name={on ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={on ? colors.primaryLight : colors.textMuted}
                />
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <Text style={styles.label}>المدة</Text>
      <View style={styles.row}>{STORY_HOURS.map((h) => chip(hours === h, `${h} ساعة`, () => setHours(h)))}</View>
      <Button
        title={ids.length ? `نشر لـ ${ids.length}` : 'اختر من يشوفها'}
        icon="paper-plane"
        onPress={() => onPublish(ids, hours)}
        disabled={!ids.length}
        loading={busy}
      />
      <Text style={styles.note}>مشفّرة طرف لطرف، وما يقدر يفتحها غير اللي اخترتهم.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg },
  label: { color: colors.primaryLight, fontSize: 14, fontWeight: '700', textAlign: alignRight },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 14 },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  list: { maxHeight: 220 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
  friendName: { color: colors.text, fontSize: 15, flex: 1, textAlign: alignRight },
  note: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
});
