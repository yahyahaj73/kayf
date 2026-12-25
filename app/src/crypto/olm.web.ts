/**
 * Web: the Kayf encryption library compiled to WebAssembly by CI
 * (.github/workflows/crypto-wasm.yml) from crypto/ in the repo.
 */
import init, { call } from './wasm/kayf_crypto';

let ready: Promise<unknown> | null = null;

export async function olm<T>(op: string, args: Record<string, unknown>): Promise<T> {
  ready ??= init({ module_or_path: '/crypto/kayf_crypto_bg.wasm' });
  await ready;
  try {
    return JSON.parse(call(op, JSON.stringify(args))) as T;
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }
}
