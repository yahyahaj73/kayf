package expo.modules.kayfplace

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Looper

/** The phone's own location service (works on phones without Google's). */
internal class Fixes(ctx: Context, private val onFix: (Location) -> Unit) {
  private val manager = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager

  private val listener = object : LocationListener {
    override fun onLocationChanged(location: Location) = onFix(location)
    override fun onProviderEnabled(provider: String) = Unit
    override fun onProviderDisabled(provider: String) = Unit
    // Called on Android 10 only; without it that version crashes.
    @Deprecated("Deprecated in Java")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
  }

  /** False when no source could be started. */
  @SuppressLint("MissingPermission")
  fun start(everyMs: Long, metres: Float): Boolean {
    var any = false
    for (provider in SOURCES) {
      try {
        if (!manager.allProviders.contains(provider)) continue
        manager.requestLocationUpdates(provider, everyMs, metres, listener, Looper.getMainLooper())
        any = true
      } catch (_: SecurityException) {
        // Only the approximate place is allowed: the other source is enough.
      } catch (_: IllegalArgumentException) {
      }
    }
    return any
  }

  fun stop() {
    try {
      manager.removeUpdates(listener)
    } catch (_: SecurityException) {
    }
  }

  companion object {
    private val SOURCES = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)

    fun enabled(ctx: Context): Boolean {
      val m = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      return SOURCES.any { p -> runCatching { m.isProviderEnabled(p) }.getOrDefault(false) }
    }

    /** Is `new` worth taking over `old`? Newer wins, unless it is much less exact. */
    fun better(new: Location, old: Location?): Boolean {
      if (old == null) return true
      val later = new.elapsedRealtimeNanos - old.elapsedRealtimeNanos
      if (later > 30_000_000_000L) return true
      if (later < 0) return false
      return new.accuracy <= old.accuracy * 1.5f
    }
  }
}
