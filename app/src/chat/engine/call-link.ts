import type { RtcPeer } from '@/calls/rtc-types';

/** ICE gathering: send what we have after this long. */
const GATHER_MS = 2_500;

/** Waits for ICE candidates (sent inside the SDP: one encrypted message, no trickle). */
export function gathered(pc: RtcPeer) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

/** Bytes relayed through TURN (both directions), 0 when the call was direct. */
export async function relayedBytes(pc: RtcPeer): Promise<number> {
  try {
    const stats = await pc.getStats();
    const all: Record<string, unknown>[] = [];
    stats.forEach((v) => all.push(v));
    const byId = new Map(all.map((v) => [v.id as string, v]));
    const pair = all.find(
      (v) => v.type === 'candidate-pair' && (v.selected === true || v.nominated === true) && v.state === 'succeeded',
    );
    if (!pair) return 0;
    const local = byId.get(pair.localCandidateId as string);
    const remote = byId.get(pair.remoteCandidateId as string);
    if (local?.candidateType !== 'relay' && remote?.candidateType !== 'relay') return 0;
    return Math.round(Number(pair.bytesSent ?? 0) + Number(pair.bytesReceived ?? 0));
  } catch {
    return 0;
  }
}
