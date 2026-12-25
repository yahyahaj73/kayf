import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

/** A round button of a call, with its name under it. */
export function CallButton({
  icon,
  label,
  onPress,
  bg,
  on,
  down,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  bg?: string;
  /** A switch: white while on. */
  on?: boolean;
  /** The receiver lies down (hang up). */
  down?: boolean;
}) {
  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={onPress}
        style={[styles.btn, { backgroundColor: bg ?? (on ? '#fff' : 'rgba(255,255,255,0.18)') }]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={on !== undefined ? { selected: on } : undefined}
      >
        <Ionicons
          name={icon}
          size={26}
          color={on ? '#111' : '#fff'}
          style={down ? { transform: [{ rotate: '135deg' }] } : undefined}
        />
      </Pressable>
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6, flex: 1, maxWidth: 100 },
  btn: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontSize: 12 },
});
