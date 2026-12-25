import { socialApi } from '@/api/endpoints';
import { confirm, notice } from './confirm';

/** Asks, then blocks or unfriends. True when it was done. */
export async function leaveFriend(what: 'block' | 'unfriend', peer: string, name?: string): Promise<boolean> {
  const who = name ? ` ${name}` : '';
  const ok = await confirm(
    what === 'block' ? `حظر${who}؟` : `إلغاء الصداقة مع${who || ' هذا الصديق'}؟`,
    what === 'block'
      ? 'ما يقدر يراسلك ولا يشوفك بعد الحظر.'
      : 'ما تقدرون تتراسلون لين ترجعون أصدقاء. تقدر ترسل له طلب صداقة بعدين.',
    [{ label: what === 'block' ? 'حظر' : 'إلغاء الصداقة', value: 'yes', destructive: true }],
  );
  if (ok !== 'yes') return false;
  try {
    if (what === 'block') await socialApi.block(peer);
    else await socialApi.unfriend(peer);
    return true;
  } catch {
    notice('ما ضبطت، تأكد من الاتصال وحاول مرة ثانية');
    return false;
  }
}
