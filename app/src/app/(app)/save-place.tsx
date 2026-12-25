import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SAVE_PLACE_LABEL, SavePlace, savePlace } from '@/camera/save-place';
import { useChatEngine } from '@/chat/ChatProvider';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';

const CHOICES: SavePlace[] = ['album', 'memories', 'both'];

/** «الذكريات»: where ⬇ saves what was filmed or photographed in the app. */
export default function SavePlaceScreen() {
  const engine = useChatEngine();
  const [value, setValue] = useState<SavePlace>(() => savePlace(engine));
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'الذكريات' }} />
      <ScrollView>
        <Text style={styles.section}>وين ينحفظ اللي أصوّره</Text>
        <View style={styles.card}>
          {CHOICES.map((c, i) => (
            <View key={c}>
              {i > 0 && <View style={styles.sep} />}
              <Pressable
                style={styles.option}
                onPress={() => {
                  setValue(c);
                  void engine?.setSavePlace(c);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: value === c }}
              >
                <Text style={styles.text}>{SAVE_PLACE_LABEL[c]}</Text>
                <Ionicons
                  name={value === c ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={value === c ? colors.primaryLight : colors.textMuted}
                />
              </Pressable>
            </View>
          ))}
        </View>
        <Text style={styles.note}>لما تضغط ⬇ في الكاميرا أو في قصتك. ألبوم الكاميرا تشوفه تطبيقات الصور في جوالك.</Text>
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
  text: { color: colors.text, fontSize: 16 },
  sep: { height: 1, backgroundColor: colors.border },
  note: { color: colors.textFaint, fontSize: 12, marginTop: spacing.sm, lineHeight: 18 },
});
