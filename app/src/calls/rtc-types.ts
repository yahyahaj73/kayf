import type { IceServer } from '@/api/endpoints';

/** The small part of WebRTC the calls use (same on phones and browsers). */
export interface RtcTrack {
  kind: string;
  enabled: boolean;
  stop(): void;
  addEventListener?(type: 'ended', fn: () => void): void;
}

export interface RtcStream {
  getTracks(): RtcTrack[];
  getAudioTracks(): RtcTrack[];
  getVideoTracks(): RtcTrack[];
}

export interface RtcSender {
  replaceTrack(track: RtcTrack | null): Promise<void>;
}

export interface RtcTransceiver {
  mid: string | null;
  direction: string;
  sender: RtcSender;
  receiver: { track: RtcTrack | null };
}

export interface RtcDescription {
  type: string;
  sdp: string;
}

export interface RtcPeer {
  connectionState: string;
  iceGatheringState: string;
  localDescription: RtcDescription | null;
  remoteDescription: RtcDescription | null;
  addTrack(track: RtcTrack, stream: RtcStream): unknown;
  addTransceiver(kind: string, init: { direction: string }): RtcTransceiver;
  getTransceivers(): RtcTransceiver[];
  createOffer(): Promise<RtcDescription>;
  createAnswer(): Promise<RtcDescription>;
  setLocalDescription(d: RtcDescription): Promise<void>;
  setRemoteDescription(d: RtcDescription): Promise<void>;
  addEventListener(
    type: string,
    fn: (ev: { track?: RtcTrack; streams?: RtcStream[]; transceiver?: { mid: string | null } }) => void,
  ): void;
  getStats(): Promise<{ forEach(fn: (v: Record<string, unknown>) => void): void }>;
  close(): void;
}

export interface Rtc {
  peer(iceServers: IceServer[]): RtcPeer;
  microphone(): Promise<RtcStream>;
  /** The camera (720p, 30 frames; WebRTC lowers it by itself on a weak network). */
  camera(front: boolean): Promise<RtcStream>;
  /** This device can share its screen (not iPhone browsers). */
  canShareScreen: boolean;
  /** Android / the browser asks the person every time. */
  screen(): Promise<RtcStream>;
  /** Front ↔ back. Returns the stream to use from now on (the same one on phones). */
  flipCamera(stream: RtcStream, front: boolean): Promise<RtcStream>;
  /** Allows a sharp picture when the network can carry it. */
  tuneVideo(sender: RtcSender): Promise<void>;
  /** A stream to show / play a track that came without one. */
  streamOf(track: RtcTrack): RtcStream;
  /** Plays the friend's audio; returns a stop function. */
  playRemote(stream: RtcStream): () => void;
}
