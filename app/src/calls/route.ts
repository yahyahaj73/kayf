/** Where a call is heard (phones). */
export type RouteKind = 'earpiece' | 'speaker' | 'wired' | 'bluetooth';
export interface CallRoute {
  kind: RouteKind;
  /** Earpiece and speaker always; a headset while it is connected. */
  options: { kind: RouteKind; name: string }[];
}

let now: CallRoute = { kind: 'earpiece', options: [] };
const listeners = new Set<() => void>();

export const callRoute = {
  get: () => now,
  set: (r: CallRoute) => {
    now = r;
    listeners.forEach((l) => l());
  },
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const hasHeadset = (r: CallRoute) => r.options.some((o) => o.kind === 'wired' || o.kind === 'bluetooth');
