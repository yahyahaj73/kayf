import { KayfCryptoModule } from '@modules/kayf-crypto';

/**
 * Calls the Kayf encryption library (Rust on vodozemac, see crypto/ in the
 * repo). Android: native library. Web: the same code as WebAssembly
 * (olm.web.ts). Errors are thrown as `Error("CODE: detail")`.
 */
export async function olm<T>(op: string, args: Record<string, unknown>): Promise<T> {
  if (!KayfCryptoModule) throw new Error('CRYPTO_UNAVAILABLE');
  return JSON.parse(await KayfCryptoModule.call(op, JSON.stringify(args))) as T;
}
