import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { PrivacySettings, privacyApi } from '@/api/endpoints';
import { albumWorks, SAVE_PLACE_LABEL, savePlace } from '@/camera/save-place';
import { useChatEngine } from '@/chat/ChatProvider';
import { timerLabel } from '@/chat/engine';
import { ListRow, Section } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import * as biometric from '@/security/biometric';
import { colors, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

const PHOTO: Record<string, string> = {
  everyone: 'الجميع',
  friends: 'أصدقائي',
  nobody: 'لا أحد',
  selected: 'أشخاص أحددهم',
};
const FORWARDS: Record<string, string> = { none: 'مُحوَّلة فقط', name: 'الاسم بدون رابط', link: 'الاسم مع الحساب' };
const CALLS: Record<string, string> = { friends: 'أصدقائي', selected: 'أشخاص أحددهم' };

/** «الخصوصية والأمان», like Telegram's. */
export default function SecurityScreen() {
  const engine = useChatEngine();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState<PrivacySettings | null>(null);

  useEffect(() => {
    (async () => {
      setAvailable(await biometric.isAvailable());
      setEnabled(await biometric.isEnabled());
      setMethod(await biometric.describeMethod());
    })();
  }, []);

  useFocusEffect(
    useCallback(() => {
      privacyApi
        .get()
        .then(setP)
        .catch(() => undefined);
    }, []),
  );

  async function toggle(value: boolean) {
    setBusy(true);
    try {
      const ok = value ? await biometric.enable() : await biometric.disable();
      if (ok) setEnabled(value);
      else if (value) notice('تعذر تفعيل القفل', 'تأكد إن جوالك فيه رمز مرور أو بصمة مفعّلة.');
    } finally {
      setBusy(false);
    }
  }

  const go = (what: string) => router.push(`/privacy-choice?what=${what}`);

  return (
    <Screen edges={['bottom']}>
      <ScrollView>
        <Text style={styles.section}>الأمان</Text>
        <Section>
          <ListRow
            title="قفل التطبيق"
            subtitle={available ? method : 'غير متاح على هذا الجهاز'}
            icon="finger-print"
            right={
              <Switch
                value={enabled}
                onValueChange={toggle}
                disabled={!available || busy}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor={colors.text}
              />
            }
          />
          <ListRow
            title="قفل المحادثات"
            subtitle="الرمز أو البصمة للمحادثات اللي تقفلها من ⋮"
            icon="chatbubble-ellipses"
            onPress={() => router.push('/lock-settings')}
          />
          <ListRow
            title="التحقق بخطوتين"
            subtitle={p ? (p.twoStep.enabled ? 'مفعّل' : 'متوقف') : ''}
            icon="key"
            onPress={() => router.push('/two-step')}
          />
          <ListRow title="تغيير كلمة المرور" icon="lock-closed" onPress={() => router.push('/change-password')} />
          <ListRow
            title="مؤقت المحادثة"
            subtitle={p ? (p.defaultTimer ? timerLabel(p.defaultTimer) : 'متوقف') : ''}
            icon="timer"
            onPress={() => go('timer')}
          />
          <ListRow title="المستخدمون المحظورون" icon="ban" onPress={() => router.push('/blocked')} />
          <ListRow title="الأجهزة" icon="phone-portrait" onPress={() => router.push('/sessions')} />
        </Section>

        <Text style={styles.section}>الخصوصية</Text>
        <Section>
          <ListRow title="آخر ظهور ومتصل الآن" icon="eye" onPress={() => router.push('/privacy')} />
          <ListRow
            title="صورة الملف الشخصي والغلاف"
            subtitle={p ? PHOTO[p.photo.visibility] : ''}
            icon="image"
            onPress={() => go('photo')}
          />
          <ListRow
            title="الرسائل المحوّلة"
            subtitle={p ? FORWARDS[p.forwards] : ''}
            icon="arrow-redo"
            onPress={() => go('forwards')}
          />
          <ListRow title="المكالمات" subtitle={p ? CALLS[p.calls.mode] : ''} icon="call" onPress={() => go('calls')} />
          {albumWorks() ? (
            <ListRow
              title="الذكريات"
              subtitle={SAVE_PLACE_LABEL[savePlace(engine)]}
              icon="albums"
              onPress={() => router.push('/save-place')}
            />
          ) : null}
        </Section>
        <Text style={styles.note}>
          مؤقت المحادثة: كل محادثة جديدة تبدأ بهذا المؤقت، والرسائل تنحذف من الطرفين بعد المدة.
        </Text>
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
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 20, paddingHorizontal: spacing.sm, marginTop: spacing.md },
});
