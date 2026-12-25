import { Dimensions, PixelRatio } from 'react-native';
import { mediaDevices, MediaStream, MediaStreamTrack, RTCPeerConnection, RTCRtpSender } from 'react-native-webrtc';
import type { Rtc, RtcPeer, RtcStream } from './rtc-types';
import { VIDEO, VIDEO_BITRATE } from './video-quality';

const facing = (front: boolean) => (front ? 'user' : 'environment');

/** Phones: the native WebRTC library (DTLS-SRTP, always encrypted). */
export const rtc: Rtc = {
  peer: (iceServers) => new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' }) as unknown as RtcPeer,
  microphone: async () => (await mediaDevices.getUserMedia({ audio: true, video: false })) as unknown as RtcStream,
  camera: async (front) =>
    (await mediaDevices.getUserMedia({
      audio: false,
      video: { ...VIDEO, facingMode: facing(front) },
    })) as unknown as RtcStream,
  canShareScreen: true,
  screen: async () => {
    // Text stays readable at 1600 px on the long side; more only costs battery and data.
    const { width, height } = Dimensions.get('screen');
    const resolutionScale = Math.min(1, 1600 / (Math.max(width, height) * PixelRatio.get()));
    return (await mediaDevices.getDisplayMedia({
      android: { createConfigForDefaultDisplay: true, resolutionScale },
    })) as unknown as RtcStream;
  },
  flipCamera: async (stream, front) => {
    const t = stream.getVideoTracks()[0] as unknown as MediaStreamTrack;
    await t.applyConstraints({ ...VIDEO, facingMode: facing(front) });
    return stream;
  },
  tuneVideo: async (sender) => {
    const s = sender as unknown as RTCRtpSender;
    const p = s.getParameters();
    for (const e of p.encodings) e.maxBitrate = VIDEO_BITRATE;
    await s.setParameters(p);
  },
  streamOf: (track) => new MediaStream([track as unknown as MediaStreamTrack]) as unknown as RtcStream,
  // Phones play the remote audio by themselves.
  playRemote: () => () => undefined,
};
