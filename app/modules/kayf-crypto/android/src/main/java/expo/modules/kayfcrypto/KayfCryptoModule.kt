package expo.modules.kayfcrypto

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Native half of the Rust library (crypto/ in the repo), built by CI into jniLibs. */
object KayfCryptoNative {
  init {
    System.loadLibrary("kayf_crypto")
  }

  @JvmStatic external fun call(op: String, args: String): String
}

/**
 * End-to-end encryption for chats (vodozemac / Olm). Exactly the same Rust
 * code runs on the web as WebAssembly. Stateless: JSON in, JSON out.
 */
class KayfCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KayfCrypto")

    AsyncFunction("call") Coroutine { op: String, args: String ->
      withContext(Dispatchers.Default) {
        try {
          KayfCryptoNative.call(op, args)
        } catch (e: RuntimeException) {
          throw CryptoException(e.message ?: "CRYPTO_FAILED")
        }
      }
    }
  }
}

class CryptoException(message: String) :
  CodedException(message.substringBefore(':').ifBlank { "CRYPTO_FAILED" }, message, null)
