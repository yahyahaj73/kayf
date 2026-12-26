import { useEffect, useState } from 'react';
import { Image, ImageProps } from 'react-native';
import { File, FileMode } from 'expo-file-system';
import { jpegSize } from '@/chat/media/jpeg';

/** Bigger pictures would not fit in one screen texture (and Android refuses to draw 100 MB). */
const MAX_PIXELS = 17e6;
const MAX_SIDE = 4096;

/** Reads only the start of the file. */
async function fits(uri: string): Promise<boolean> {
  const h = new File(uri).open(FileMode.ReadOnly);
  try {
    const s = jpegSize(await h.readBytes(512 * 1024));
    return !!s && s.width * s.height <= MAX_PIXELS && Math.max(s.width, s.height) <= MAX_SIDE;
  } finally {
    h.close();
  }
}

/**
 * A photo that fills the screen, at its real resolution. React Native shrinks
 * photos from the phone to 2048 pixels before drawing them, which is soft on
 * today's screens; `none` turns that off.
 */
export function SharpImage({ uri, ...props }: Omit<ImageProps, 'source'> & { uri: string }) {
  const [real, setReal] = useState<{ uri: string; fits: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    fits(uri)
      .catch(() => false)
      .then((ok) => live && setReal({ uri, fits: ok }));
    return () => {
      live = false;
    };
  }, [uri]);
  if (real?.uri !== uri) return null;
  return (
    <Image
      {...props}
      source={{ uri }}
      resizeMethod={real.fits ? 'none' : 'resize'}
      {...(real.fits ? {} : { resizeMultiplier: 1.5 })}
    />
  );
}
