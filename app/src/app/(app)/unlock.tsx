import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useChatEngine } from '@/chat/ChatProvider';
import { UnlockView } from '@/components/lock/UnlockView';
import { notice } from '@/lib/confirm';

/** «إلغاء قفل المحادثة»: the fingerprint / code first. */
export default function UnlockScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const engine = useChatEngine();
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <UnlockView
        onUnlocked={() =>
          void engine
            ?.setChatState(peer, { locked: false })
            .catch(() => notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية'))
            .finally(() => router.back())
        }
      />
    </>
  );
}
