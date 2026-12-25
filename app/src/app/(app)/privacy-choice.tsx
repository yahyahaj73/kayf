import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PrivacySettings, privacyApi, PublicUser, socialApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { TIMER_OPTIONS } from '@/chat/engine';
import { Avatar } from '@/components/Avatar';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

type What = 'photo' | 'calls' | 'forwards' | 'timer';

const TITLES: Record<What, string> = {
  photo: 'صورة الملف الشخصي والغلاف',
  calls: 'المكالمات',
  forwards: 'الرسائل المحوّلة',
  timer: 'مؤقت المحادثة',
};

const QUESTIONS: Record<What, string> = {
  photo: 'من يشوف صورتي والغلاف',
  calls: 'من يقدر يتصل فيني',
  forwards: 'لما أحد يحوّل رسالتي، وش يبيّن',
  timer: 'مؤقت كل محادثة جديدة',
};

const OPTIONS: Record<What, { value: string; label: string }[]> = {
  photo: [
    { value: 'everyone', label: 'الجميع' },
    { value: 'friends', label: 'أصدقائي' },
    { value: 'selected', label: 'أشخاص أحددهم' },
    { value: 'nobody', label: 'لا أحد' },
  ],
  calls: [
    { value: 'friends', label: 'أصدقائي' },
    { value: 'selected', label: 'أشخاص أحددهم' },
  ],
  forwards: [
    { value: 'link', label: 'اسمي، ويقدرون يفتحون حسابي' },
    { value: 'name', label: 'اسمي بدون رابط' },
    { value: 'none', label: '«مُحوَّلة» فقط' },
  ],
  timer: TIMER_OPTIONS.map((o) => ({ value: String(o.ms), label: o.label })),
};

const NOTES: Record<What, string> = {
  photo: 'اللي ما يقدر يشوفها يشوف أول حرف من اسمك على لون ملفك.',
  calls: 'اللي ما يقدر يتصل يطلع له «لا يمكنك الاتصال بهذا الحساب بسبب إعدادات الخصوصية».',
  forwards: 'مع «اسمي، ويقدرون يفتحون حسابي» يقدر اللي وصلته الرسالة المحوّلة يضغط اسمك ويضيفك.',
  timer: 'ينطبق على المحادثات الجديدة فقط. تقدر تغيّره لكل محادثة من قائمتها ⋮.',
};

function current(p: PrivacySettings, what: What): string {
  if (what === 'photo') return p.photo.visibility;
  if (what === 'calls') return p.calls.mode;
  if (what === 'forwards') return p.forwards;
  return String(p.defaultTimer);
}

/** One choice of «الخصوصية والأمان» (with a friends list for «أشخاص أحددهم»). */
export default function PrivacyChoice() {
  const { what = 'photo' } = useLocalSearchParams<{ what?: What }>();
  const { state, setUser } = useAuth();
  const [p, setP] = useState<PrivacySettings | null>(null);
  const [friends, setFriends] = useState<PublicUser[]>([]);

  useEffect(() => {
    privacyApi
      .get()
      .then(setP)
      .catch(() => undefined);
    socialApi
      .friends()
      .then((f) => setFriends(f.friends))
      .catch(() => undefined);
  }, []);

  if (!p) return <Screen edges={['bottom']}>{null}</Screen>;
  const value = current(p, what);
  const allow = new Set(what === 'photo' ? p.photo.allow : what === 'calls' ? p.calls.allow : []);

  async function save(next: PrivacySettings, body: Parameters<typeof privacyApi.set>[0]) {
    const before = p;
    setP(next);
    try {
      await privacyApi.set(body);
      if (body.photo && state.status === 'signedIn') setUser({ ...state.user, photoVisibility: body.photo });
    } catch {
      setP(before);
      const msg = 'تعذّر حفظ الإعداد';
      notice(msg);
    }
  }

  function choose(v: string) {
    if (!p) return;
    if (what === 'photo') {
      const visibility = v as PrivacySettings['photo']['visibility'];
      void save({ ...p, photo: { ...p.photo, visibility } }, { photo: visibility });
    } else if (what === 'calls') {
      const mode = v as PrivacySettings['calls']['mode'];
      void save({ ...p, calls: { ...p.calls, mode } }, { calls: mode });
    } else if (what === 'forwards') {
      const forwards = v as PrivacySettings['forwards'];
      void save({ ...p, forwards }, { forwards });
    } else {
      const ms = v === 'null' ? null : Number(v);
      void save({ ...p, defaultTimer: ms }, { defaultTimer: ms });
    }
  }

  function toggleFriend(id: string) {
    if (!p) return;
    const next = new Set(allow);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const list = [...next];
    if (what === 'photo') void save({ ...p, photo: { ...p.photo, allow: list } }, { photoAllow: list });
    else void save({ ...p, calls: { ...p.calls, allow: list } }, { callsAllow: list });
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: TITLES[what] }} />
      <ScrollView>
        <Text style={styles.section}>{QUESTIONS[what]}</Text>
        <View style={styles.card}>
          {OPTIONS[what].map((o, i) => (
            <View key={o.value}>
              {i > 0 && <View style={styles.sep} />}
              <Pressable
                style={styles.option}
                onPress={() => choose(o.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: value === o.value }}
              >
                <Text style={styles.optionText}>{o.label}</Text>
                <Ionicons
                  name={value === o.value ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={value === o.value ? colors.primaryLight : colors.textMuted}
                />
              </Pressable>
            </View>
          ))}
        </View>
        <Text style={styles.note}>{NOTES[what]}</Text>

        {value === 'selected' && (
          <>
            <Text style={styles.section}>{allow.size > 0 ? `المسموح لهم (${allow.size})` : 'اختر الأشخاص'}</Text>
            <View style={styles.card}>
              {friends.length === 0 && <Text style={styles.note}>ما عندك أصدقاء بعد</Text>}
              {friends.map((f, i) => (
                <View key={f.id}>
                  {i > 0 && <View style={styles.sep} />}
                  <Pressable
                    style={styles.friend}
                    onPress={() => toggleFriend(f.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: allow.has(f.id) }}
                  >
                    <Avatar name={f.displayName} size={36} id={f.id} v={f.avatarV} color={f.color} />
                    <Text style={[styles.optionText, { flex: 1 }]}>{f.displayName}</Text>
                    <Ionicons
                      name={allow.has(f.id) ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={allow.has(f.id) ? colors.primaryLight : colors.textMuted}
                    />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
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
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md },
  optionText: { color: colors.text, fontSize: 16 },
  sep: { height: 1, backgroundColor: colors.border },
  note: { color: colors.textFaint, fontSize: 12, marginTop: spacing.sm, lineHeight: 18 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
});
