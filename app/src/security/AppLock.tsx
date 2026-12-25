import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AUTO_LOCK_AFTER_MS } from '@/config';
import { Button } from '@/components/Button';
import { KayfScreen } from '@modules/kayf-screen';
import { useCallGate } from '@/calls/lockscreen';
import { colors, font, spacing } from '@/theme';
import * as biometric from './biometric';

/**
 * Covers the signed-in app until the user passes Face ID / fingerprint /
 * phone passcode. Locks again after the app sits in the background.
 * Also hides content in the app switcher. Screenshots are allowed (owner's
 * decision), except with «تعطيل المشاركة» (useNoShare) and view-once media.
 */
export function AppLock({ children }: { children: ReactNode }) {
  useEffect(() => {
    KayfScreen?.hideInRecents?.();
  }, []);

  const [locked, setLocked] = useState<boolean | null>(null); // null = checking
  const [method, setMethod] = useState('');
  const [backgrounded, setBackgrounded] = useState(false);
  const leftAt = useRef<number | null>(null);
  const prompting = useRef(false);
  // A call answered from the lock screen shows without unlocking: only the call
  // screen, and only while that call is on it.
  const gate = useCallGate();
  const path = usePathname();
  const callOnly = gate && (path === '/call' || path === '/group-call');
  const gateRef = useRef(gate);
  gateRef.current = gate;

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await biometric.authenticate()) setLocked(false);
    } finally {
      prompting.current = false;
    }
  }, []);

  // Initial lock state.
  useEffect(() => {
    (async () => {
      const enabled = await biometric.isEnabled();
      setMethod(await biometric.describeMethod());
      setLocked(enabled);
      if (enabled && !gateRef.current) void unlock();
    })();
  }, [unlock]);

  // Re-lock after the app has been in the background for a while.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      if (next === 'background' || next === 'inactive') {
        setBackgrounded(true);
        leftAt.current ??= Date.now();
        return;
      }
      setBackgrounded(false);
      const away = leftAt.current ? Date.now() - leftAt.current : 0;
      leftAt.current = null;
      if (away > AUTO_LOCK_AFTER_MS && (await biometric.isEnabled())) {
        setLocked(true);
        if (!gateRef.current) void unlock();
      }
    });
    return () => sub.remove();
  }, [unlock]);

  // The answered call is over: the normal lock is back.
  const hadGate = useRef(gate);
  useEffect(() => {
    if (hadGate.current && !gate && locked && AppState.currentState === 'active') void unlock();
    hadGate.current = gate;
  }, [gate, locked, unlock]);

  if (locked === null) return <View style={styles.fill} />;

  return (
    <View style={styles.fill}>
      {children}
      {gate && !callOnly ? (
        <View style={[StyleSheet.absoluteFill, styles.cover]}>
          <Text style={styles.subtitle}>جاري الربط…</Text>
        </View>
      ) : null}
      {(locked || backgrounded) && !gate && (
        <View style={[StyleSheet.absoluteFill, styles.cover]}>
          <Ionicons name="lock-closed" size={64} color={colors.primaryLight} />
          <Text style={styles.title}>كيف مقفل</Text>
          {locked && (
            <>
              <Text style={styles.subtitle}>افتحه باستخدام {method}</Text>
              <Button title="فتح" icon="finger-print" onPress={unlock} style={styles.button} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  cover: {
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  title: { ...font.title, color: colors.text },
  subtitle: { ...font.body, color: colors.textMuted, textAlign: 'center' },
  button: { alignSelf: 'stretch', marginTop: spacing.lg },
});
