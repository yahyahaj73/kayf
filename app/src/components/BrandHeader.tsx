import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, spacing } from '@/theme';

/** Glowing paper-plane logo and the «كيف» wordmark. */
export function BrandHeader({ subtitle = 'تواصل أذكى .. بكل سهولة' }: { subtitle?: string }) {
  return (
    <View style={styles.wrap}>
      <LinearGradient
        colors={['#3A1F8A', '#140F26']}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={styles.logo}
      >
        <Ionicons name="paper-plane" size={64} color={colors.primaryLight} />
      </LinearGradient>
      <Text style={styles.wordmark}>كيف</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xl },
  logo: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOpacity: 0.8,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 0 },
    elevation: 20,
    marginBottom: spacing.md,
  },
  wordmark: {
    fontSize: 52,
    fontWeight: '800',
    color: colors.primaryLight,
    lineHeight: 72,
  },
  subtitle: { color: colors.textMuted, fontSize: 16 },
});
