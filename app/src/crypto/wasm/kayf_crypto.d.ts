/** Types for the WebAssembly glue that CI generates (crypto-wasm.yml). */
export function call(op: string, args: string): string;
export default function init(options?: { module_or_path?: string | URL | Request }): Promise<unknown>;
