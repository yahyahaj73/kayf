import { Presence } from '@/api/endpoints';
import { clock } from './time';

/** "متصل الآن" / "آخر ظهور منذ 5 دقائق" / "آخر ظهور قريباً" … (like Telegram). */
export function presenceText(p: Presence | null | undefined): string | null {
  if (!p) return null;
  if (p.approx) {
    return {
      recently: 'آخر ظهور قريباً',
      week: 'آخر ظهور خلال أسبوع',
      month: 'آخر ظهور خلال شهر',
      long: 'آخر ظهور منذ فترة طويلة',
    }[p.approx];
  }
  if (p.online) return 'متصل الآن';
  if (!p.lastSeen) return 'آخر ظهور منذ فترة طويلة';
  const at = Date.parse(p.lastSeen);
  const mins = Math.floor((Date.now() - at) / 60_000);
  if (mins < 1) return 'آخر ظهور الآن';
  if (mins === 1) return 'آخر ظهور منذ دقيقة';
  if (mins === 2) return 'آخر ظهور منذ دقيقتين';
  if (mins < 11) return `آخر ظهور منذ ${mins} دقائق`;
  if (mins < 60) return `آخر ظهور منذ ${mins} دقيقة`;
  const d = new Date(at);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `آخر ظهور اليوم ${clock(at)}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `آخر ظهور أمس ${clock(at)}`;
  return `آخر ظهور ${d.toLocaleDateString('ar', { day: 'numeric', month: 'long' })}`;
}
