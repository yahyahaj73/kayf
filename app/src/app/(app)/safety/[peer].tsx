import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';

/**
 * «رمز الأمان»: the 60 digits from both phones' identity keys. If they are the
 * same on both phones (compare in person or on a call), the chat is really
 * end-to-end with this friend and nobody sits in the middle.
 */
export default function SafetyCodeScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const engine = useChatEngine();
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const name = engine?.friend(String(peer))?.name ?? '…';

  useEffect(() => {
    void engine
      ?.safetyCode(String(peer))
      .then(setCode)
      .catch(() => setCode(null));
  }, [engine, peer]);

  const groups = code ? code.split(' ') : [];
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'رمز الأمان' }} />
      <ScrollView contentContainerStyle={styles.body}>
        <Ionicons name="shield-checkmark" size={56} color={colors.primaryLight} style={{ alignSelf: 'center' }} />
        {code === undefined ? (
          <ActivityIndicator color={colors.primaryLight} />
        ) : code === null ? (
          <Text style={styles.text}>أرسل رسالة لـ{name} أولاً، وبعدها يظهر رمز الأمان.</Text>
        ) : (
          <>
            <View style={styles.card}>
              {[0, 1, 2, 3].map((r) => (
                <View key={r} style={styles.row}>
                  {groups.slice(r * 3, r * 3 + 3).map((g) => (
                    <Text key={g + r} style={styles.group}>
                      {g}
                    </Text>
                  ))}
                </View>
              ))}
            </View>
            <Text style={styles.text}>
              قارن هذا الرمز مع الرمز اللي عند {name} (وجهاً لوجه أو في مكالمة). إذا كان نفسه بالضبط، فمحادثتكم مشفّرة طرف
              لطرف ومحد في النص.
            </Text>
            <Text style={styles.note}>يتغيّر الرمز إذا ثبّت أحدكم التطبيق من جديد أو غيّر جواله.</Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-around', direction: 'ltr' },
  group: { color: colors.text, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 1 },
  text: { color: colors.text, fontSize: 15, textAlign: 'center', lineHeight: 24 },
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
});
