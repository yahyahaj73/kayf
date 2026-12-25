import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const subscribe = (fn: () => void) => {
  const sub = AppState.addEventListener('change', fn);
  return () => sub.remove();
};

/** The app is open in front of the user (not in the background). */
export const useAppActive = () =>
  useSyncExternalStore(
    subscribe,
    () => AppState.currentState !== 'background',
    () => true,
  );
