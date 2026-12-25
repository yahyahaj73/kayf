import { useEffect, useState } from 'react';
import { loadPhoto, PhotoKind } from './photos';

const memo = new Map<string, string>();

/** The local URI of a user's photo / cover (null while loading, none, or not allowed). */
export function useProfilePhoto(id?: string, kind: PhotoKind = 'avatar', v?: number | null): string | null {
  const key = id && v ? `${id}-${kind}-${v}` : '';
  const [uri, setUri] = useState<string | null>(key ? (memo.get(key) ?? null) : null);
  useEffect(() => {
    if (!key || !id || !v) return setUri(null);
    const known = memo.get(key);
    if (known) return setUri(known);
    let live = true;
    void loadPhoto(id, kind, v).then((u) => {
      if (u) memo.set(key, u);
      if (live) setUri(u);
    });
    return () => {
      live = false;
    };
  }, [key, id, kind, v]);
  return uri;
}
