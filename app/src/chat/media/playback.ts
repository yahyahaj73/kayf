import { setAudioModeAsync } from 'expo-audio';

/**
 * Voice and video messages play in every ringer mode (normal, vibrate, silent,
 * do-not-disturb): the user tapped play to listen, it is not a ringtone.
 * Called before every playback, because recording changes the audio mode.
 */
export async function prepareForListening() {
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
    });
  } catch {
    // Best effort: playback still tries.
  }
}
