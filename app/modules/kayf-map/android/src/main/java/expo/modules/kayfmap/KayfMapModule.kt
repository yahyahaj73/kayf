package expo.modules.kayfmap

import android.content.pm.PackageManager
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Collections
import java.util.WeakHashMap

/** Google's map as a view. Without a key or Google's services the app draws its other map. */
class KayfMapModule : Module() {
  private val views = Collections.newSetFromMap(WeakHashMap<GoogleMapView, Boolean>())

  private fun ready(): Boolean {
    val context = appContext.reactContext ?: return false
    val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
    if (info.metaData?.getString("com.google.android.geo.API_KEY").isNullOrBlank()) return false
    return GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS
  }

  override fun definition() = ModuleDefinition {
    Name("KayfMap")

    Function("ready") { runCatching { ready() }.getOrDefault(false) }

    OnActivityEntersForeground { views.toList().forEach { it.wake() } }
    OnActivityEntersBackground { views.toList().forEach { it.sleep() } }

    View(GoogleMapView::class) {
      Events("onDrawn", "onMoved")
      Prop("still") { v: GoogleMapView, on: Boolean -> v.still = on }
      Prop("center") { v: GoogleMapView, at: List<Double> -> v.center = at }
      Prop("zoom") { v: GoogleMapView, z: Float -> v.zoom = z }
      Prop("follow") { v: GoogleMapView, on: Boolean -> v.follow = on }
      Prop("satellite") { v: GoogleMapView, on: Boolean -> v.satellite = on }
      // Grows by one each time «back to the place» is tapped.
      Prop("back") { v: GoogleMapView, n: Int -> v.back = n }
      Prop("markers") { v: GoogleMapView, list: List<Map<String, Any?>> -> v.markers = list }
      OnViewDidUpdateProps { v: GoogleMapView ->
        views.add(v)
        v.update()
      }
      OnViewDestroys { v: GoogleMapView ->
        views.remove(v)
        v.end()
      }
    }
  }
}
