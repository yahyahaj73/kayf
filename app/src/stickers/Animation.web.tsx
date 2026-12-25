import { useEffect, useRef } from 'react';
import { remoteText } from '@/api/remote-file';

/** An animated sticker (browser). `still`: one frame, for lists. */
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
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let anim: { destroy(): void } | null = null;
    let live = true;
    void (async () => {
      const text = await remoteText(path, name);
      // The player without «expressions»: an animation can only draw.
      const { default: lottie } = await import('lottie-web/build/player/lottie_light');
      if (!live || !text || !box.current) return;
      const a = lottie.loadAnimation({
        container: box.current,
        renderer: 'svg',
        loop: !still,
        autoplay: !still,
        animationData: JSON.parse(text) as object,
      });
      if (still) a.goToAndStop(a.totalFrames * 0.4, true);
      anim = a;
      onReady();
    })().catch(() => undefined);
    return () => {
      live = false;
      anim?.destroy();
    };
  }, [path, name, still, onReady]);
  return <div ref={box} style={{ width: size, height: size }} />;
}
