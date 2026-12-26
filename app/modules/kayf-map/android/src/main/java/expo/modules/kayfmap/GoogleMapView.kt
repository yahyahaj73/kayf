package expo.modules.kayfmap

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.view.MotionEvent
import android.widget.LinearLayout
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.BitmapDescriptor
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import com.google.android.gms.maps.model.CircleOptions
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.MarkerOptions
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** One map: `still` = a light picture of it, for messages. */
class GoogleMapView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  private val onDrawn by EventDispatcher<Map<String, Any>>()
  private val onMoved by EventDispatcher<Map<String, Any>>()

  var still = false
  var center: List<Double> = emptyList()
  var zoom = 15f
  var follow = false
  var satellite = false
  var back = 0
  var markers: List<Map<String, Any?>> = emptyList()

  private var view: MapView? = null
  private var map: GoogleMap? = null
  private var awake = false
  private var ended = false
  private var shownCenter: List<Double>? = null
  private var shownMarkers: List<Map<String, Any?>>? = null
  private var shownBack = 0
  /** The person dragged it: a live place no longer pulls the map along. */
  private var moved = false

  fun update() {
    if (ended || center.size < 2) return
    if (view == null) start() else map?.let { show(it) }
  }

  private fun start() {
    // «liteMode» can only be chosen when the view is made.
    val v = MapView(context, GoogleMapOptions().liteMode(still).mapToolbarEnabled(false))
    view = v
    v.onCreate(null)
    addView(v, LinearLayout.LayoutParams(-1, -1))
    wake()
    v.getMapAsync { m ->
      if (ended) return@getMapAsync
      map = m
      m.uiSettings.apply {
        isMapToolbarEnabled = false
        isCompassEnabled = !still
        isTiltGesturesEnabled = false
      }
      if (still) v.isClickable = false
      m.setOnCameraMoveStartedListener { why ->
        if (why == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE && !moved) {
          moved = true
          onMoved(emptyMap())
        }
      }
      m.setOnMapLoadedCallback { if (!ended) onDrawn(emptyMap()) }
      show(m)
    }
  }

  private fun show(m: GoogleMap) {
    val type = if (satellite) GoogleMap.MAP_TYPE_HYBRID else GoogleMap.MAP_TYPE_NORMAL
    if (m.mapType != type) m.mapType = type
    val at = LatLng(center[0], center[1])
    if (shownCenter == null || still) {
      if (shownCenter != center) m.moveCamera(CameraUpdateFactory.newLatLngZoom(at, zoom))
    } else if (back != shownBack) {
      moved = false
      m.animateCamera(CameraUpdateFactory.newLatLngZoom(at, zoom))
    } else if (shownCenter != center && follow && !moved) {
      m.animateCamera(CameraUpdateFactory.newLatLng(at))
    }
    shownBack = back
    shownCenter = center
    if (markers == shownMarkers) return
    shownMarkers = markers
    m.clear()
    for (k in markers) {
      val lat = (k["lat"] as? Number)?.toDouble() ?: continue
      val lng = (k["lng"] as? Number)?.toDouble() ?: continue
      val where = LatLng(lat, lng)
      val acc = (k["acc"] as? Number)?.toDouble() ?: 0.0
      if (acc > 0 && !still)
        m.addCircle(
          CircleOptions().center(where).radius(acc)
            .fillColor(Color.argb(40, 124, 77, 255)).strokeColor(Color.argb(130, 124, 77, 255)).strokeWidth(2f),
        )
      val letter = k["letter"] as? String
      m.addMarker(
        MarkerOptions().position(where).apply {
          if (!letter.isNullOrEmpty()) icon(person(letter)).anchor(0.5f, 0.5f)
        },
      )
    }
  }

  /** A purple circle with the first letter of the name. */
  private fun person(letter: String): BitmapDescriptor {
    val d = resources.displayMetrics.density
    val side = (40 * d).toInt()
    val b = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    val c = Canvas(b)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val mid = side / 2f
    p.color = Color.WHITE
    c.drawCircle(mid, mid, mid, p)
    p.color = Color.rgb(124, 77, 255)
    c.drawCircle(mid, mid, mid - 3 * d, p)
    p.color = Color.WHITE
    p.textSize = 17 * d
    p.typeface = Typeface.DEFAULT_BOLD
    p.textAlign = Paint.Align.CENTER
    c.drawText(letter, mid, mid - (p.ascent() + p.descent()) / 2, p)
    return BitmapDescriptorFactory.fromBitmap(b)
  }

  // Dragging the map must not move what it stands in.
  override fun dispatchTouchEvent(e: MotionEvent): Boolean {
    if (still) return false
    if (e.actionMasked == MotionEvent.ACTION_DOWN) parent?.requestDisallowInterceptTouchEvent(true)
    return super.dispatchTouchEvent(e)
  }

  fun wake() {
    if (awake || ended) return
    val v = view ?: return
    awake = true
    v.onStart()
    v.onResume()
  }

  fun sleep() {
    if (!awake) return
    awake = false
    view?.onPause()
    view?.onStop()
  }

  fun end() {
    if (ended) return
    sleep()
    ended = true
    map = null
    view?.onDestroy()
    view = null
    removeAllViews()
  }
}
