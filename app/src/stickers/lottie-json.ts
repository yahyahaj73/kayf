import { remoteText } from '@/api/remote-file';
import { colors } from '@/theme';

const [r, g, b] = [1, 3, 5].map((i) => parseInt(colors.text.slice(i, i + 2), 16) / 255) as [number, number, number];

/** One-colour emoji: every fill and line takes the colour of the text. */
function paint(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(paint);
  if (!node || typeof node !== 'object') return;
  const o = node as Record<string, unknown>;
  if (o.ty === 'fl' || o.ty === 'st') o.c = { a: 0, k: [r, g, b, 1] };
  Object.values(o).forEach(paint);
}

const KEEP = 150;
const ready = new Map<string, Promise<object | null>>();

/** An animation, read once however many times it is on the screen. */
export function lottieJson(path: string, name: string, tint: boolean): Promise<object | null> {
  const key = `${name}${tint ? '*' : ''}`;
  let p = ready.get(key);
  if (!p) {
    p = remoteText(path, name)
      .then((t) => {
        if (!t) return null;
        const json = JSON.parse(t) as object;
        if (tint) paint(json);
        return json;
      })
      .catch(() => null);
    if (ready.size >= KEEP) ready.delete(ready.keys().next().value!);
    ready.set(key, p);
    void p.then((j) => j ?? ready.delete(key));
  }
  return p;
}
