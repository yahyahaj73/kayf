/**
 * The app's own dialogs (drawn by components/DialogHost), instead of the grey
 * system ones: a question with choices, or a short notice.
 */
export interface Choice<T extends string> {
  label: string;
  value: T;
  destructive?: boolean;
}

export interface Dialog {
  id: number;
  title: string;
  message?: string;
  choices: Choice<string>[];
  /** null = cancelled / closed. */
  done: (value: string | null) => void;
}

let next = 1;
let queue: Dialog[] = [];
const listeners = new Set<() => void>();

export const dialogs = {
  current: () => queue[0] ?? null,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  answer(id: number, value: string | null) {
    const d = queue.find((x) => x.id === id);
    if (!d) return;
    queue = queue.filter((x) => x !== d);
    listeners.forEach((fn) => fn());
    d.done(value);
  },
};

function open(d: Omit<Dialog, 'id'>) {
  queue = [...queue, { ...d, id: next++ }];
  listeners.forEach((fn) => fn());
}

/** Resolves with the chosen value, or null if cancelled. */
export function confirm<T extends string>(title: string, message: string, choices: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => open({ title, message, choices, done: (v) => resolve(v as T | null) }));
}

/** «تعذّر …» and the like: one button. */
export function notice(title: string, message?: string) {
  open({ title, message, choices: [], done: () => undefined });
}
