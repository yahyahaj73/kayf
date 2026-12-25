import type { Stroke } from '@/editor/types';

function d(p: number[]) {
  let s = `M${p[0]} ${p[1]}`;
  if (p.length === 2) return `${s}l0.1 0`;
  for (let i = 2; i < p.length; i += 2)
    s += `Q${p[i - 2]} ${p[i - 1]} ${(p[i - 2]! + p[i]!) / 2} ${(p[i - 1]! + p[i + 1]!) / 2}`;
  return `${s}L${p.at(-2)} ${p.at(-1)}`;
}

export function Strokes({ done, live }: { done: Stroke[]; live: Stroke | null }) {
  return (
    <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      {[...done, ...(live ? [live] : [])].map((s, i) => (
        <path
          key={i}
          d={d(s.points)}
          stroke={s.color}
          strokeWidth={s.width}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
