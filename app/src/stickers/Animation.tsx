import { useEffect, useState } from 'react';
import LottieView from 'lottie-react-native';
import { lottieJson } from './lottie-json';

type Json = React.ComponentProps<typeof LottieView>['source'];

/** An animated sticker (phones). `still`: one frame, for lists. */
export function Animation({
  path,
  name,
  size,
  still,
  tint,
  onReady,
}: {
  path: string;
  name: string;
  size: number;
  still?: boolean;
  tint?: boolean;
  onReady: () => void;
}) {
  const [json, setJson] = useState<Json | null>(null);
  useEffect(() => {
    let live = true;
    void lottieJson(path, name, !!tint).then((j) => live && j && setJson(j as Json));
    return () => {
      live = false;
    };
  }, [path, name, tint]);
  if (!json) return null;
  return (
    <LottieView
      onAnimationLoaded={onReady}
      source={json}
      style={{ width: size, height: size }}
      autoPlay={!still}
      loop={!still}
      progress={still ? 0.4 : undefined}
    />
  );
}
