import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useWallpaper } from '@/chat/ChatProvider';
import { ListRow, Section } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { WallpaperView } from '@/components/wallpaper/WallpaperView';
import { colors, radius, spacing } from '@/theme';

/** «إعدادات المحادثة»: the default wallpaper for every chat (only I see it). */
export default function ChatSettingsScreen() {
  const wall = useWallpaper(null);
  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.preview}>
          <WallpaperView wallpaper={wall} />
          {!wall && <Text style={styles.none}>بدون خلفية</Text>}
        </View>
        <Section>
          <ListRow
            title="خلفية المحادثات"
            subtitle="لكل المحادثات · تقدر تغيّرها لمحادثة وحدة من ⋮"
            icon="image"
            onPress={() => router.push('/wallpaper')}
            isLast
          />
        </Section>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.md, gap: spacing.md },
  preview: {
    height: 160,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  none: { color: colors.textMuted, fontSize: 14 },
});
