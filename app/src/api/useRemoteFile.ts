import { useEffect, useState } from 'react';
import { remoteFile } from './remote-file';

/** A file of the server as something an <Image> can show (null = not here yet). */
export function useRemoteFile(path: string | null, name: string) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUri(null);
    if (path) void remoteFile(path, name).then((u) => live && setUri(u));
    return () => {
      live = false;
    };
  }, [path, name]);
  return uri;
}
