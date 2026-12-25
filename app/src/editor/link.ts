/** «example.com» → «https://example.com/»; null when it isn't a web address. https only. */
export function cleanLink(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t) || t.length > 480) return null;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t.replace(/^http:/i, 'https:') : `https://${t}`;
  try {
    const u = new URL(full);
    if (u.protocol !== 'https:' || u.username || u.password || !/\.[^.]{2,}$/.test(u.hostname)) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

/** What the viewer sees before opening (never only the title: that could lie). */
export function linkHost(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
