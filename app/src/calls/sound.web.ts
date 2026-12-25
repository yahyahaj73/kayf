import { callRoute, RouteKind } from './route';

/**
 * Browsers: simple tones with Web Audio (no ringtone file, no permission).
 * Speaker / earpiece and the ongoing-call service only exist on phones.
 */
const TEST = process.env.EXPO_PUBLIC_EDIT_TEST === '1';
if (TEST) {
  const headset = { kind: 'bluetooth', name: 'Galaxy Buds' } as const;
  callRoute.set({
    kind: 'bluetooth',
    options: [{ kind: 'earpiece', name: '' }, { kind: 'speaker', name: '' }, headset],
  });
}

let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function beep(freqs: number[], ms: number) {
  try {
    ctx ??= new AudioContext();
    const g = ctx.createGain();
    g.gain.value = 0.08;
    g.connect(ctx.destination);
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(g);
      o.start();
      o.stop(ctx.currentTime + ms / 1000);
    }
  } catch {
    /* no audio in this browser */
  }
}

function loop(freqs: number[], on: number, every: number) {
  stopTones();
  beep(freqs, on);
  timer = setInterval(() => beep(freqs, on), every);
}

function stopTones() {
  if (timer) clearInterval(timer);
  timer = null;
}

export const callSound = {
  startRinging: () => loop([440, 480], 1200, 3000),
  stopRinging: stopTones,
  startRingback: () => loop([425], 1000, 4000),
  stopRingback: stopTones,
  startCall: (_name: string) => stopTones(),
  // Only a browser test shows the button (with a made-up headset).
  pickRoute: (kind: RouteKind) => TEST && callRoute.set({ ...callRoute.get(), kind }),
  videoRoute: () => undefined,
  muteMic: (_on: boolean) => undefined,
  canSwitchSpeaker: TEST,
  stopCall: stopTones,
};
