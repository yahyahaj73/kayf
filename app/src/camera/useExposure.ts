import { useEffect, useRef, useState } from 'react';
import { KayfScreen, type CameraInfo } from '@modules/kayf-screen';

/** The dial goes away after this long without a touch (a lock stays). */
const DIAL_MS = 3500;
/** Dragging this far goes from the middle to the brightest / darkest. */
const TRAVEL = 170;

/**
 * Brightness like the phone's own camera: touch = focus and light for that
 * spot, drag up / down = brighter / darker, 🔒 = stays like that whatever comes
 * in front of the camera. Unlocked, it is automatic again once the camera is
 * pointed at something else.
 */
export function useExposure(front: boolean, info: CameraInfo) {
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [ev, setEv] = useState(0);
  const [locked, setLocked] = useState(false);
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
  const autoRef = useRef(auto);
  autoRef.current = auto;

  useEffect(() => {
    const sub = KayfScreen?.addListener('onCameraMoved', () => !lockedRef.current && autoRef.current());
    return () => {
      sub?.remove();
      if (hide.current) clearTimeout(hide.current);
      KayfScreen?.watchMotion?.(false);
    };
  }, []);

  /** `digital`: the preview is enlarged this much, around the middle (cx, cy). */
  function touch(x: number, y: number, digital: number, cx: number, cy: number) {
    if (lockedRef.current) {
      // Locked: only shows the dial again (🔒 opens it).
      setSpot((s) => s ?? { x, y });
      return stay();
    }
    setSpot({ x, y });
    value(0);
    KayfScreen?.setExposure?.(front, 0);
    KayfScreen?.focusAt?.(front, cx + (x - cx) / digital, cy + (y - cy) / digital);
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
    KayfScreen?.watchMotion?.(false);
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
