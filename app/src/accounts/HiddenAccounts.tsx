import { useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { ListRow } from '@/components/ListRow';
import { Sheet, SheetOption } from '@/components/Sheet';
import { DEMO } from '@/config';
import { notice } from '@/lib/confirm';
import { useInCall } from './AccountWatcher';

const TAPS = 10;
const WITHIN_MS = 4000;

/**
 * «حول التطبيق». Ten quick taps open the phone's accounts (nothing
 * on the screen gives it away, so the row looks and feels like plain text).
 */
export function AboutRow({ version }: { version: string }) {
  const { state, other, addAccount, switchAccount } = useAuth();
  const busy = useInCall();
  const taps = useRef<number[]>([]);
  const [open, setOpen] = useState(false);

  const tap = () => {
    const now = Date.now();
    taps.current = [...taps.current, now].slice(-TAPS);
    if (taps.current.length < TAPS || now - taps.current[0]! > WITHIN_MS || DEMO) return;
    taps.current = [];
    setOpen(true);
  };

  const me = state.user;
  const options: SheetOption[] = [];
  if (me) options.push({ key: 'me', label: me.displayName, hint: `@${me.username}`, icon: 'checkmark-circle' });
  if (other)
    options.push({ key: 'other', label: other.displayName, hint: `@${other.username}`, icon: 'person-circle' });
  else options.push({ key: 'add', label: 'إضافة حساب آخر', icon: 'person-add' });

  const pick = (k: string) => {
    if (k === 'me') return;
    if (busy) return notice('أنت في مكالمة', 'أنهِ المكالمة أولاً');
    void (k === 'add' ? addAccount() : switchAccount());
  };

  return (
    <>
      <ListRow title="حول التطبيق" icon="information-circle" subtitle={`كيف ${version}`} onPress={tap} quiet />
      <Sheet visible={open} title="الحسابات" options={options} onPick={pick} onClose={() => setOpen(false)} />
    </>
  );
}
