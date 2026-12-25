import { useRef, useState } from 'react';
import { GestureResponderEvent, HostInstance, Platform } from 'react-native';

/**
 * Selecting messages like Telegram: hold one, then tap others, or keep the finger
 * down and move over them.
 */
export function useSelection(order: string[]) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const drag = useRef(false);
  const rows = useRef(new Map<string, HostInstance>());
  const spans = useRef<{ id: string; top: number; bottom: number }[]>([]);
  const start = useRef<{ id: string; before: Set<string> } | null>(null);
  const endedAt = useRef(0);
  const latest = useRef(order);
  latest.current = order;

  const toggle = (id: string) => {
    // Letting go of the held message is not a tap on it.
    if (id === start.current?.id && Date.now() - endedAt.current < 350) return;
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  function hold(id: string) {
    start.current = { id, before: new Set(picked) };
    setPicked((p) => new Set(p).add(id));
    // Where every message on the screen is now (the list doesn't move meanwhile).
    spans.current = [];
    for (const [key, v] of rows.current)
      v.measureInWindow((_x, y, _w, h) => spans.current.push({ id: key, top: y, bottom: y + h }));
    drag.current = true;
    setDragging(true);
    // A mouse sends no touch events.
    if (Platform.OS === 'web') globalThis.addEventListener('pointerup', end, { once: true });
  }

  function end() {
    if (!drag.current) return;
    drag.current = false;
    endedAt.current = Date.now();
    setDragging(false);
  }

  function move(e: GestureResponderEvent) {
    const from = start.current;
    if (!drag.current || !from) return;
    const y = e.nativeEvent.pageY;
    const at = spans.current.find((s) => y >= s.top && y <= s.bottom);
    if (!at) return;
    const list = latest.current;
    const [a, b] = [list.indexOf(from.id), list.indexOf(at.id)].sort((x, z) => x - z) as [number, number];
    if (a < 0) return;
    setPicked(new Set([...from.before, ...list.slice(a, b + 1)]));
  }

  return {
    picked,
    /** Being dragged over: the list must not scroll. */
    dragging,
    toggle,
    hold,
    clear: () => setPicked(new Set()),
    rowRef: (id: string) => (v: HostInstance | null) => {
      if (v) rows.current.set(id, v);
      else rows.current.delete(id);
    },
    /** On the view around the list. */
    handlers: {
      onMoveShouldSetResponderCapture: () => drag.current,
      onResponderMove: move,
      onResponderRelease: end,
      onResponderTerminate: end,
      onTouchEnd: end,
      onTouchCancel: end,
    },
  };
}
