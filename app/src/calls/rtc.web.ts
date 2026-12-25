import type { Rtc, RtcPeer, RtcStream } from './rtc-types';
import { VIDEO, VIDEO_BITRATE } from './video-quality';

const camera = async (front: boolean) =>
  (await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: VIDEO.width },
      height: { ideal: VIDEO.height },
      frameRate: { ideal: VIDEO.frameRate },
      facingMode: front ? 'user' : 'environment',
    },
  })) as unknown as RtcStream;

/** Browsers (iPhone home-screen app, web): the built-in WebRTC. */
export const rtc: Rtc = {
  peer: (iceServers) => new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' }) as unknown as RtcPeer,
  microphone: async () =>
    (await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    })) as unknown as RtcStream,
  camera,
  canShareScreen: typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia,
  screen: async () =>
    (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false })) as unknown as RtcStream,
  flipCamera: async (stream, front) => {
    // Phone browsers can't open both cameras: close one first.
    stream.getTracks().forEach((t) => t.stop());
    return camera(front);
  },
  tuneVideo: async (sender) => {
    const s = sender as unknown as RTCRtpSender;
    const p = s.getParameters();
    for (const e of p.encodings ?? []) e.maxBitrate = VIDEO_BITRATE;
    await s.setParameters(p);
  },
  streamOf: (track) => new MediaStream([track as unknown as MediaStreamTrack]) as unknown as RtcStream,
  playRemote: (stream) => {
    // Browsers need an <audio> element for the friend's voice.
    const el = new Audio();
    el.autoplay = true;
    el.srcObject = stream as unknown as MediaStream;
    void el.play().catch(() => undefined);
    return () => {
      el.pause();
      el.srcObject = null;
    };
  },
};
