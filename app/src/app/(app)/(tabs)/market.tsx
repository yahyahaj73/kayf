import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { GlowBackdrop } from '@/components/chat/GlowBackdrop';
import { Screen } from '@/components/Screen';
import { TabTitle } from '@/components/TabTitle';
import { colors, font, spacing } from '@/theme';

/** Market: coming soon. */
export default function MarketScreen() {
  const { state } = useAuth();
  if (state.user?.role !== 'owner') return <Redirect href="/" />;
  return (
    <Screen edges={['top']}>
      <TabTitle title="السوق" />
      <View style={styles.center}>
        <GlowBackdrop />
        <View style={styles.iconRing}>
          <Ionicons name="storefront" size={64} color={colors.primaryLight} />
        </View>
        <Text style={styles.big}>قريباً</Text>
        <Text style={styles.text}>نجهّز لك السوق، تابعنا.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  iconRing: {
    width: 150,
    height: 150,
    borderRadius: 75,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124,77,255,0.18)',
    borderWidth: 1.5,
    borderColor: 'rgba(166,136,255,0.6)',
  },
  big: { ...font.title, color: colors.text },
  text: { ...font.body, color: colors.textMuted, textAlign: 'center' },
});
