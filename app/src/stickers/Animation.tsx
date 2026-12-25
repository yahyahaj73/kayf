import { useEffect, useState } from 'react';
import LottieView from 'lottie-react-native';
import { remoteText } from '@/api/remote-file';

type Json = React.ComponentProps<typeof LottieView>['source'];

/** An animated sticker (phones). `still`: one frame, for lists. */
export function Animation({
  path,
  name,
  size,
  still,
  onReady,
}: {
  path: string;
  name: string;
  size: number;
  still?: boolean;
  onReady: () => void;
}) {
  const [json, setJson] = useState<Json | null>(null);
  useEffect(() => {
    let live = true;
    void remoteText(path, name)
      .then((t) => live && t && setJson(JSON.parse(t) as Json))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [path, name]);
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
