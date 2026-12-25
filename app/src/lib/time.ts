/** Arabic time labels used across the chat screens. */

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function yesterday(now: Date) {
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  return y;
}

/** List rows: "3:20 م", "أمس", or a short date. */
export function timeLabel(at: number) {
  const d = new Date(at);
  const now = new Date();
  if (sameDay(d, now)) {
    return d.toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
  }
  if (sameDay(d, yesterday(now))) return 'أمس';
  return d.toLocaleDateString('ar', { day: 'numeric', month: 'numeric' });
}

/** Day separators in a chat: "اليوم", "أمس", "الأربعاء 18 ديسمبر". */
export function dayLabel(at: number) {
  const d = new Date(at);
  const now = new Date();
  if (sameDay(d, now)) return 'اليوم';
  if (sameDay(d, yesterday(now))) return 'أمس';
  return d.toLocaleDateString('ar', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export const clock = (at: number) => new Date(at).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
