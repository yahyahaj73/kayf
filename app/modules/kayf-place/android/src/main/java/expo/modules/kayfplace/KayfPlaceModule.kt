package expo.modules.kayfplace

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PICK_CONTACT = 48213

/** Good enough to stop looking for a better one. */
private const val EXACT_M = 25f

/** Where the phone is, «موقع مباشر», and one number from the phone's contacts screen. */
class KayfPlaceModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private val main = Handler(Looper.getMainLooper())
  private var picking: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("KayfPlace")

    Function("enabled") { Fixes.enabled(ctx) }

    Function("openLocationSettings") {
      ctx.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("current") { timeoutMs: Long, promise: Promise -> main.post { current(timeoutMs, promise) } }

    AsyncFunction("startLive") { id: String, url: String, token: String, until: Double ->
      LiveService.start(ctx, id, url, token, until.toLong())
    }

    Function("stopLive") { id: String -> LiveService.stop(ctx, id) }

    AsyncFunction("pickContact") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw CodedException("NO_ACTIVITY", "No screen", null)
      picking?.resolve(null)
      picking = promise
      try {
        // The phone's own screen; it lends us only the number that is chosen.
        activity.startActivityForResult(
          Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI),
          PICK_CONTACT,
        )
      } catch (e: ActivityNotFoundException) {
        picking = null
        promise.reject(CodedException("NO_CONTACTS_APP", "No contacts app", e))
      }
    }

    OnActivityResult { _, result ->
      if (result.requestCode != PICK_CONTACT) return@OnActivityResult
      val promise = picking ?: return@OnActivityResult
      picking = null
      promise.resolve(if (result.resultCode == Activity.RESULT_OK) read(result.data) else null)
    }

    OnDestroy {
      picking?.resolve(null)
      picking = null
    }
  }

  /** The best place found in `timeoutMs`; sooner when it is exact. */
  private fun current(timeoutMs: Long, promise: Promise) {
    var best: Location? = null
    var done = false
    var fixes: Fixes? = null
    fun finish() {
      if (done) return
      done = true
      fixes?.stop()
      val at = best
      if (at == null) promise.reject(CodedException("NO_FIX", "No position", null))
      else promise.resolve(mapOf("lat" to at.latitude, "lng" to at.longitude, "acc" to Math.round(at.accuracy)))
    }
    fixes = Fixes(ctx) { at ->
      if (Fixes.better(at, best)) best = at
      if (at.accuracy <= EXACT_M) finish()
      // Inside a building it may never be exact: don't keep the person waiting.
      else main.postDelayed({ finish() }, 5_000)
    }
    if (!fixes.start(0, 0f)) return finish()
    main.postDelayed({ finish() }, timeoutMs)
  }

  private fun read(data: Intent?): Map<String, String>? {
    val uri = data?.data ?: return null
    val columns = arrayOf(
      ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
      ContactsContract.CommonDataKinds.Phone.NUMBER,
    )
    return runCatching {
      ctx.contentResolver.query(uri, columns, null, null, null)?.use { c ->
        if (!c.moveToFirst()) return@use null
        val phone = c.getString(1)?.filter { it.isDigit() || it in "+*#() -" }?.trim()?.take(30)
        if (phone.isNullOrEmpty() || phone.length < 3) return@use null
        // Digits typed in Arabic become the usual ones.
        val plain = phone.map { ch -> if (ch.isDigit()) Character.digit(ch, 10).toString() else ch.toString() }
        mapOf("name" to (c.getString(0)?.trim()?.ifEmpty { null } ?: phone), "phone" to plain.joinToString(""))
      }
    }.getOrNull()
  }
}
