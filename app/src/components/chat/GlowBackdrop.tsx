import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/** Soft purple waves behind empty states (the كيف look). */
export function GlowBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={['transparent', 'rgba(124,77,255,0.35)', 'transparent']}
        start={{ x: 0, y: 0.2 }}
        end={{ x: 1, y: 0.6 }}
        style={[styles.wave, { top: '18%', transform: [{ rotate: '-8deg' }] }]}
      />
      <LinearGradient
        colors={['transparent', 'rgba(91,47,224,0.28)', 'transparent']}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[styles.wave, { bottom: '6%', transform: [{ rotate: '6deg' }] }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wave: { position: 'absolute', left: '-20%', right: '-20%', height: 140, borderRadius: 140 },
});
