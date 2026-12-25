import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface KayfCryptoNative {
  call(op: string, args: string): Promise<string>;
}

/** Native encryption library (Android). The web uses the same Rust code as WebAssembly. */
export const KayfCryptoModule: KayfCryptoNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfCryptoNative>('KayfCrypto') : null;
