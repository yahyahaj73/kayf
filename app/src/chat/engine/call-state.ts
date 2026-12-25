export type CallPhase = 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

export type CallEnd =
  | 'hangup'
  | 'rejected'
  | 'busy'
  | 'missed'
  | 'no_answer'
  | 'cancelled'
  | 'failed'
  | 'paused'
  | 'mic'
  /** The friend's «المكالمات» privacy doesn't allow me. */
  | 'privacy';

export interface CallState {
  id: string;
  peer: string;
  out: boolean;
  video: boolean;
  phase: CallPhase;
  /** Outgoing: the friend's phone is ringing. */
  ringing: boolean;
  connectedAt: number | null;
  muted: boolean;
  /** 4 emoji from both encryption fingerprints: the same on both phones = nobody in the middle. */
  emoji: string[] | null;
  end: CallEnd | null;
  /** The friend's microphone is off: 🔇 next to their name. */
  theirMuted: boolean;
  /** Reconnecting after the network dropped. */
  weak: boolean;
  /** My camera / the friend's camera is on. */
  cam: boolean;
  theirCam: boolean;
  /** The picture is a shared screen (mine / the friend's). */
  screen: boolean;
  theirScreen: boolean;
  /** The friend's app can receive video (false: an older version). */
  canVideo: boolean;
  /** The camera couldn't open (no permission): said on the screen. */
  camError: boolean;
}

/** A new call before anything happened in it. */
export function newCall(id: string, peer: string, out: boolean, video: boolean): CallState {
  return {
    id,
    peer,
    out,
    video,
    phase: out ? 'outgoing' : 'incoming',
    ringing: false,
    connectedAt: null,
    muted: false,
    theirMuted: false,
    emoji: null,
    end: null,
    weak: false,
    cam: false,
    theirCam: !out && video,
    screen: false,
    theirScreen: false,
    canVideo: out,
    camError: false,
  };
}
