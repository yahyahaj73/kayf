import { sha256 } from '@noble/hashes/sha2.js';

/** 64 easy-to-tell-apart emoji (6 bits each). */
const EMOJI = [
  '🐶',
  '🐱',
  '🦊',
  '🐻',
  '🐼',
  '🐨',
  '🐯',
  '🦁',
  '🐮',
  '🐷',
  '🐸',
  '🐵',
  '🐔',
  '🐧',
  '🐦',
  '🦉',
  '🐴',
  '🦄',
  '🐝',
  '🦋',
  '🐢',
  '🐙',
  '🦀',
  '🐬',
  '🐳',
  '🦒',
  '🦓',
  '🐘',
  '🦔',
  '🌵',
  '🌲',
  '🌻',
  '🍎',
  '🍋',
  '🍉',
  '🍇',
  '🍓',
  '🍒',
  '🥕',
  '🌽',
  '🍄',
  '🥥',
  '🍕',
  '🍩',
  '🍪',
  '🎂',
  '☕',
  '⚽',
  '🏀',
  '🎸',
  '🎲',
  '🚗',
  '🚲',
  '✈️',
  '🚀',
  '⛵',
  '🏠',
  '⏰',
  '💡',
  '🔑',
  '🎁',
  '📚',
  '⭐',
  '🌙',
];

function fingerprints(sdp: string | undefined) {
  return [...(sdp ?? '').matchAll(/^a=fingerprint:(\S+) (\S+)/gm)].map((m) => `${m[1]} ${m[2]!.toUpperCase()}`);
}

export function callEmoji(localSdp: string, remoteSdp: string): string[] | null {
  const all = [...fingerprints(localSdp), ...fingerprints(remoteSdp)].sort();
  if (all.length < 2) return null;
  const h = sha256(new TextEncoder().encode(`kayf-call-v1|${all.join('|')}`));
  return [0, 1, 2, 3].map((i) => EMOJI[h[i]! % 64]!);
}
