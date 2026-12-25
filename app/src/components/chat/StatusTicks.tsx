import Ionicons from '@expo/vector-icons/Ionicons';
import { MessageStatus } from '@/chat/engine';
import { colors } from '@/theme';

/** 🕓 waiting · ✓ on the server · ✓✓ on their phone · purple ✓✓ read · ! failed */
export function StatusTicks({ status, size = 15 }: { status: MessageStatus; size?: number }) {
  switch (status) {
    case 'pending':
      return (
        <Ionicons name="time-outline" size={size - 2} color={colors.textFaint} accessibilityLabel="بانتظار الإرسال" />
      );
    case 'sent':
      return <Ionicons name="checkmark" size={size} color={colors.textMuted} accessibilityLabel="أُرسلت" />;
    case 'delivered':
      return <Ionicons name="checkmark-done" size={size} color={colors.textMuted} accessibilityLabel="وصلت" />;
    case 'read': // bright cyan: readable on the purple bubble
      return <Ionicons name="checkmark-done" size={size} color="#5EE7FF" accessibilityLabel="قُرئت" />;
    default:
      return <Ionicons name="alert-circle" size={size} color={colors.danger} accessibilityLabel="لم تُرسل" />;
  }
}
