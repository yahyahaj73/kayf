import { useEffect, useRef } from 'react';
import { lottieJson } from './lottie-json';

/** An animated sticker (browser). `still`: one frame, for lists. */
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
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let anim: { destroy(): void } | null = null;
    let live = true;
    void (async () => {
      const json = await lottieJson(path, name, !!tint);
      // The player without «expressions»: an animation can only draw.
      const { default: lottie } = await import('lottie-web/build/player/lottie_light');
      if (!live || !json || !box.current) return;
      const a = lottie.loadAnimation({
        container: box.current,
        renderer: 'svg',
        loop: !still,
        autoplay: !still,
        // The player writes into it: each one gets its own copy.
        animationData: structuredClone(json),
      });
      if (still) a.goToAndStop(a.totalFrames * 0.4, true);
      anim = a;
      onReady();
    })().catch(() => undefined);
    return () => {
      live = false;
      anim?.destroy();
    };
  }, [path, name, still, tint, onReady]);
  return <div ref={box} style={{ width: size, height: size }} />;
}
