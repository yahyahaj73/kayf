import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { colors, font, spacing } from '@/theme';

/**
 * Shown after registering, or when a pending account tries to log in.
 * The password is deliberately not kept here; the user logs in again once
 * the owner approves.
 */
export default function PendingScreen() {
  const { username } = useLocalSearchParams<{ username?: string }>();
  return (
    <Screen>
      <View style={styles.container}>
        <View style={styles.iconWrap}>
          <Ionicons name="hourglass-outline" size={56} color={colors.primaryLight} />
        </View>
        <Text style={styles.title}>طلبك بانتظار الموافقة</Text>
        <Text style={styles.text}>
          وصل طلب التسجيل{username ? ` للحساب @${username}` : ''} إلى المالك. بعد ما يوافق تقدر تسجّل دخولك.
        </Text>
        <Button title="تسجيل الدخول" onPress={() => router.replace('/login')} style={styles.button} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  iconWrap: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: { ...font.title, color: colors.text, textAlign: 'center' },
  text: { ...font.body, color: colors.textMuted, textAlign: 'center', lineHeight: 26 },
  button: { alignSelf: 'stretch', marginTop: spacing.lg },
});
