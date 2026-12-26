import { useEffect, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import { KayfScreen, type CameraInfo } from '@modules/kayf-screen';

/** The dial goes away after this long without a touch (a lock stays). */
const DIAL_MS = 3500;
/** Dragging this far goes from the middle to the brightest / darkest. */
const TRAVEL = 170;

/** busy: looking · sharp: it is · soft: the phone couldn't · fixed: this lens has no focus. */
export type Focus = 'busy' | 'sharp' | 'soft' | 'fixed';

/**
 * Touch = focus on that spot, and nothing else: the light stays automatic for the
 * whole picture. Drag up / down = brighter / darker, 🔒 = the light stays like
 * that whatever comes in front of the camera. Focus and light are automatic
 * again once the camera is pointed at something else.
 */
export function useExposure(front: boolean, info: CameraInfo) {
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [ev, setEv] = useState(0);
  const [locked, setLocked] = useState(false);
  /** What the camera answered for the touched spot. */
  const [focus, setFocus] = useState<Focus>('busy');
  const asked = useRef(0);
  const evRef = useRef(0);
  const from = useRef(0);
  const lockedRef = useRef(false);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const available = info.evMin < 0 && info.evMax > 0;

  function stay() {
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setSpot(null), DIAL_MS);
  }

  function value(v: number) {
    evRef.current = v;
    setEv(v);
  }

  function auto() {
    if (hide.current) clearTimeout(hide.current);
    setSpot(null);
    lockedRef.current = false;
    setLocked(false);
    value(0);
    KayfScreen?.watchMotion?.(false);
    KayfScreen?.autoExposure?.(front);
  }
  const frontRef = useRef(front);
  frontRef.current = front;
  const autoRef = useRef(auto);
  autoRef.current = auto;

  useEffect(() => {
    const sub = KayfScreen?.addListener('onCameraMoved', () =>
      lockedRef.current ? KayfScreen?.freeFocus?.(frontRef.current) : autoRef.current(),
    );
    return () => {
      sub?.remove();
      if (hide.current) clearTimeout(hide.current);
      KayfScreen?.watchMotion?.(false);
    };
  }, []);

  /** `digital`: the preview is enlarged this much, around the middle (cx, cy). */
  function touch(x: number, y: number, digital: number, cx: number, cy: number) {
    setSpot({ x, y });
    setFocus('busy');
    const n = (asked.current += 1);
    void KayfScreen?.focusOn?.(front, cx + (x - cx) / digital, cy + (y - cy) / digital)
      .catch(() => 'soft' as const)
      .then((r) => {
        if (n !== asked.current) return; // another spot was touched meanwhile
        setFocus(r);
        if (r === 'sharp') Vibration.vibrate(12);
      });
    KayfScreen?.watchMotion?.(true);
    stay();
  }

  function dragStart() {
    from.current = evRef.current;
  }

  /** `dy` upwards = brighter. */
  function drag(dy: number) {
    if (!available) return;
    const v = from.current + (dy / TRAVEL) * info.evMax;
    const next = Math.round(Math.min(info.evMax, Math.max(info.evMin, v)) * 10) / 10;
    if (next === evRef.current) return;
    value(next);
    KayfScreen?.setExposure?.(front, next);
    stay();
  }

  function toggleLock() {
    if (lockedRef.current) return auto();
    lockedRef.current = true;
    setLocked(true);
    KayfScreen?.lockExposure?.(front, true);
    stay();
  }

  /** The camera was opened again (photo ↔ video): the same light. */
  function again() {
    if (evRef.current) KayfScreen?.setExposure?.(front, evRef.current);
    // A moment for the light to settle before it is held.
    if (lockedRef.current) setTimeout(() => lockedRef.current && KayfScreen?.lockExposure?.(front, true), 350);
  }

  return {
    spot,
    focus,
    ev,
    locked,
    available,
    /** Where the sun sits on its line: -1 (darkest) .. 1 (brightest). */
    at: ev / Math.max(0.1, ev < 0 ? -info.evMin : info.evMax),
    touch,
    dragStart,
    drag,
    toggleLock,
    auto,
    again,
  };
}
