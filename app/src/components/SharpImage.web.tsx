import { Image, ImageProps } from 'react-native';

/** Browsers draw photos at their real resolution by themselves. */
export function SharpImage({ uri, ...props }: Omit<ImageProps, 'source'> & { uri: string }) {
  return <Image {...props} source={{ uri }} />;
}
