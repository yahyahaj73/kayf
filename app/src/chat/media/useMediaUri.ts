import { useEffect, useState } from 'react';
import { mediaUri } from './storage';

/** A displayable URI for a decrypted attachment on this phone. */
export function useMediaUri(local: string | undefined) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUri(null);
    if (local)
      mediaUri(local)
        .then((u) => live && setUri(u))
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [local]);
  return uri;
}
