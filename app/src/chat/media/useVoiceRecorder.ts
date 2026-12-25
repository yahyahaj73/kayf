import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { cutAudio } from './audio-cut';
import { prepareForListening } from './playback';
import { MAX_FILE_BYTES, Picked } from './types';

export type RecState = 'idle' | 'recording' | 'paused';

/** Shortest voice message that is sent (shorter = an accidental tap, like WhatsApp). */
export const MIN_VOICE_MS = 1000;
const LEVELS = 48;

/** What was recorded so far, ready to listen to. */
export interface Take {
  uri: string;
  ms: number;
  mime: string;
  name: string;
  /** The whole waveform (0…1). */
  levels: number[];
}

/** Which part to send (ms). */
export interface Cut {
  start: number;
  end: number;
}

/**
 * Voice messages: hold to record, slide up to lock. «إيقاف» closes the recording
 * so it can be heard and trimmed; «متابعة» records more and joins it on. The
 * microphone permission is asked the first time only (never at install).
 */
export function useVoiceRecorder() {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const status = useAudioRecorderState(recorder, 100);
  const [state, setStateRaw] = useState<RecState>('idle');
  // Gesture handlers call these from older renders: read the state from a ref.
  const stateRef = useRef<RecState>('idle');
  const setState = (s: RecState) => {
    stateRef.current = s;
    setStateRaw(s);
  };
  const [denied, setDenied] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const all = useRef<number[]>([]);
  const [take, setTakeRaw] = useState<Take | null>(null);
  const takeRef = useRef<Take | null>(null);
  const setTake = (t: Take | null) => {
    takeRef.current = t;
    setTakeRaw(t);
  };
  const startedAt = useRef(0);
  const busy = useRef(false);

  // Live waveform: the microphone level (dB, −60…0) as 0…1 bars.
  useEffect(() => {
    if (state !== 'recording') return;
    const db = status.metering ?? -60;
    const v = Math.max(0.08, Math.min(1, (db + 60) / 60));
    all.current.push(v);
    setLevels(all.current.slice(-LEVELS));
  }, [status.metering, status.durationMillis, state]);

  const now = () => (status.durationMillis > 0 ? status.durationMillis : Date.now() - startedAt.current);
  const durationMs = state === 'idle' ? 0 : (take?.ms ?? 0) + (state === 'recording' ? now() : 0);

  async function begin() {
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    startedAt.current = Date.now();
    setState('recording');
  }

  async function start() {
    if (busy.current || stateRef.current !== 'idle') return false;
    busy.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setDenied(true);
        return false;
      }
      all.current = [];
      setLevels([]);
      setTake(null);
      await begin();
      return true;
    } finally {
      busy.current = false;
    }
  }

  /** Closes the current piece and joins it to what was recorded before. */
  async function closePiece() {
    const ms = Date.now() - startedAt.current;
    await recorder.stop();
    // Back to playback mode (and keep playing on vibrate / silent).
    await prepareForListening();
    const uri = recorder.uri;
    const web = Platform.OS === 'web';
    if (!uri) return;
    const before = takeRef.current;
    if (!before) {
      const file = web ? { mime: 'audio/webm', name: 'voice.webm' } : { mime: 'audio/mp4', name: 'voice.m4a' };
      setTake({ uri, ms, ...file, levels: [...all.current] });
      return;
    }
    const joined = await cutAudio([before.uri, uri], 0, 0);
    setTake({ ...joined, ms: joined.durationMs, levels: [...all.current] });
  }

  async function pause() {
    if (busy.current || stateRef.current !== 'recording') return;
    busy.current = true;
    try {
      await closePiece();
      setState('paused');
    } finally {
      busy.current = false;
    }
  }

  async function resume() {
    if (busy.current || stateRef.current !== 'paused') return;
    busy.current = true;
    try {
      await begin();
    } finally {
      busy.current = false;
    }
  }

  /** Ends; returns the recording ready to send (null if too short or cancelled). */
  async function stop(cancel = false, cut?: Cut): Promise<Picked | null> {
    while (busy.current) await new Promise((r) => setTimeout(r, 30));
    if (stateRef.current === 'idle') return null;
    busy.current = true;
    try {
      if (stateRef.current === 'recording') await closePiece();
      let t = takeRef.current;
      setState('idle');
      setTake(null);
      if (cancel || !t) return null;
      if (cut && (cut.start > 50 || cut.end < t.ms - 50)) {
        const c = await cutAudio([t.uri], cut.start, cut.end);
        t = { ...t, ...c, ms: c.durationMs };
      }
      if (t.ms < MIN_VOICE_MS) return null;
      const bytes =
        Platform.OS === 'web'
          ? new Uint8Array(await (await fetch(t.uri)).arrayBuffer())
          : await new File(t.uri).bytes();
      if (bytes.length > MAX_FILE_BYTES) return null;
      return {
        bytes,
        info: {
          kind: 'voice',
          name: t.name,
          mime: t.mime,
          size: bytes.length,
          duration: Math.max(1, Math.round(t.ms / 1000)),
        },
      };
    } finally {
      busy.current = false;
    }
  }

  return { state, recording: state !== 'idle', denied, durationMs, levels, take, start, pause, resume, stop };
}

export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
