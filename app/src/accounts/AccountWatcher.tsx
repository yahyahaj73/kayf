import { useEffect } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { returnAnswer, setCallAccount, useAnswered } from '@/calls/lockscreen';
import { useCall, useGroupCall } from '@/chat/ChatProvider';
import { onTapped } from './tapped';

/** A call is on: the account can't change under it. */
export function useInCall() {
  const { call } = useCall();
  const { call: group } = useGroupCall();
  return (!!call && call.phase !== 'ended') || (!!group && group.phase !== 'ended');
}

/** A notification or an answered call for my other account opens that account. */
export function AccountWatcher() {
  const { state, other, switchAccount } = useAuth();
  const me = state.user?.id;
  const busy = useInCall();
  const answered = useAnswered();

  useEffect(() => {
    if (me) setCallAccount(me);
  }, [me]);

  useEffect(() => {
    if (!other || !answered?.to || answered.to !== other.id || busy) return;
    returnAnswer(answered); // picked up again after the restart
    void switchAccount();
  }, [answered, other, busy, switchAccount]);

  useEffect(() => {
    if (!other || busy) return;
    return onTapped((to) => to === other.id && void switchAccount());
  }, [other, busy, switchAccount]);

  return null;
}
