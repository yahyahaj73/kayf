import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { LockGate } from '@/components/lock/LockGate';
import { LockSetup } from '@/components/lock/LockSetup';
import { ListRow, Section } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { notice } from '@/lib/confirm';

/** «قفل المحادثات»: change the code / fingerprint (after opening with the old one). */
export default function LockSettings() {
  const [setup, setSetup] = useState(true);
  return (
    <LockGate>
      <Screen edges={['bottom']}>
        <Stack.Screen options={{ title: 'قفل المحادثات' }} />
        <Section>
          <ListRow title="تغيير طريقة الفتح أو الرمز" icon="keypad" onPress={() => setSetup(true)} />
        </Section>
        <LockSetup
          visible={setup}
          onClose={() => setSetup(false)}
          onDone={() => {
            setSetup(false);
            notice('تم الحفظ');
            router.back();
          }}
        />
      </Screen>
    </LockGate>
  );
}
