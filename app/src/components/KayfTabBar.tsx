import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '@/theme';

const icons: Record<string, ComponentProps<typeof Ionicons>['name']> = {
  index: 'chatbubble',
  friends: 'people',
  camera: 'camera',
  market: 'storefront',
  settings: 'settings',
};

/** `href: null` hides a tab: expo-router marks it with display: none. */
function isShown(o: BottomTabBarProps['descriptors'][string]['options'] | undefined) {
  const style = StyleSheet.flatten(o?.tabBarItemStyle) as { display?: string } | undefined;
  return style?.display !== 'none';
}

/** Without the phone's own bar under it. */
export const TAB_BAR_HEIGHT = 74;

/** Rounded bottom bar: the open tab is purple with a bar under it. */
export function KayfTabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  // The camera fills the screen: the bar floats over it, and goes away over a captured photo.
  const open = StyleSheet.flatten(descriptors[state.routes[state.index]!.key]?.options.tabBarStyle) as
    { display?: string; position?: string } | undefined;
  if (open?.display === 'none') return null;
  const floating = open?.position === 'absolute';
  return (
    <View style={[styles.outer, floating && styles.floating, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
      <View style={[styles.bar, floating && styles.barFloating]}>
        {state.routes
          .filter((r) => isShown(descriptors[r.key]?.options))
          .map((route, i) => {
            const focused = state.routes[state.index]?.key === route.key;
            const { options } = descriptors[route.key]!;
            const label = (options.title ?? route.name) as string;
            const badge = options.tabBarBadge;
            const color = focused ? colors.primaryLight : colors.textMuted;
            return (
              <View key={route.key} style={styles.slot}>
                {i > 0 && <View style={styles.divider} />}
                <Pressable
                  style={styles.item}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={label}
                  onPress={() => {
                    if (!focused) navigateToTab(route.key);
                  }}
                >
                  <View>
                    <Ionicons name={icons[route.name] ?? 'ellipse'} size={26} color={color} />
                    {!!badge && (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{badge}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.label, { color }, focused && styles.labelOn]}>{label}</Text>
                  <View style={[styles.indicator, focused && styles.indicatorOn]} />
                </Pressable>
              </View>
            );
          })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
  },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'transparent' },
  barFloating: { backgroundColor: 'rgba(18,12,36,0.72)', borderColor: 'rgba(255,255,255,0.12)' },
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingTop: spacing.sm,
  },
  slot: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  divider: { width: 1, height: 36, backgroundColor: colors.border },
  item: { flex: 1, alignItems: 'center', gap: 4 },
  label: { fontSize: 13, lineHeight: 20 },
  labelOn: { fontWeight: '700' },
  indicator: {
    height: 3,
    width: '70%',
    borderRadius: 2,
    marginTop: 2,
    backgroundColor: 'transparent',
  },
  indicatorOn: { backgroundColor: colors.primary },
  badge: {
    position: 'absolute',
    top: -4,
    end: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
