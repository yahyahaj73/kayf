import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine } from '@/chat/ChatProvider';
import { useCaptureNotices } from '@/chat/useCaptureNotices';
import { useScreenCaptureBlocked } from './screen-protection';

/** The owner may always capture the screen (to look into problems). */
export function useIsOwner() {
  const { state } = useAuth();
  return state.status === 'signedIn' && state.user.role === 'owner';
}

/**
 * «تعطيل المشاركة» with any of these friends: captures of this screen come out
 * black, and that friend is told about the attempt. Otherwise captures are
 * allowed, silently. The owner's account (settings / administration) is exempt
 * from both. Returns whether sharing is off, for everyone (no copying).
 */
export function useNoShare(key: string, peers: string[]) {
  const engine = useChatEngine();
  const owner = useIsOwner();
  const protectedBy = peers.filter((p) => engine?.chatSettings(p).noShare);
  const on = protectedBy.length > 0;
  useScreenCaptureBlocked(key, on && !owner);
  useCaptureNotices(on && !owner, (what) => protectedBy.forEach((p) => void engine?.sendCapture(p, what)));
  return on;
}
