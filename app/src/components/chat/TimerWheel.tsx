import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TIMER_OPTIONS } from '@/chat/engine';
import { Button } from '@/components/Button';
import { colors, radius, spacing } from '@/theme';

const ROW = 44;
const VISIBLE = 5;

/** «مؤقت المحادثة»: a small wheel you spin to the value (iOS-style). */
export function TimerWheel({
  visible,
  value,
  onDone,
  onClose,
}: {
  visible: boolean;
  value: number | null;
  onDone: (ms: number | null) => void;
  onClose: () => void;
}) {
  const start = Math.max(
    0,
    TIMER_OPTIONS.findIndex((o) => o.ms === value),
  );
  const [index, setIndex] = useState(start);
  const ref = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (!visible) return;
    setIndex(start);
    const t = setTimeout(() => ref.current?.scrollTo({ y: start * ROW, animated: false }), 0);
    return () => clearTimeout(t);
  }, [visible, start]);

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.y / ROW);
    setIndex(Math.min(TIMER_OPTIONS.length - 1, Math.max(0, i)));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <Text style={styles.title}>مؤقت المحادثة</Text>
        <Text style={styles.sub}>الرسائل الجديدة تنحذف من الجوالين بعد هذه المدة</Text>
        <View style={styles.wheel}>
          <View style={styles.band} pointerEvents="none" />
          <ScrollView
            ref={ref}
            showsVerticalScrollIndicator={false}
            snapToInterval={ROW}
            decelerationRate="fast"
            onMomentumScrollEnd={settle}
            onScrollEndDrag={settle}
            onScroll={settle}
            scrollEventThrottle={32}
            contentContainerStyle={{ paddingVertical: ((VISIBLE - 1) / 2) * ROW }}
          >
            {TIMER_OPTIONS.map((o, i) => (
              <Pressable
                key={o.label}
                style={styles.row}
                onPress={() => {
                  setIndex(i);
                  ref.current?.scrollTo({ y: i * ROW, animated: true });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: i === index }}
              >
                <Text style={[styles.item, i === index && styles.itemOn, Math.abs(i - index) >= 2 && styles.itemFar]}>
                  {o.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        <Button title="تم" onPress={() => onDone(TIMER_OPTIONS[index]?.ms ?? null)} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  sub: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  wheel: { height: ROW * VISIBLE, overflow: 'hidden' },
  band: {
    position: 'absolute',
    top: ((VISIBLE - 1) / 2) * ROW,
    left: spacing.xl,
    right: spacing.xl,
    height: ROW,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  item: { color: colors.textMuted, fontSize: 18 },
  itemOn: { color: colors.text, fontSize: 21, fontWeight: '700' },
  itemFar: { opacity: 0.4 },
});
