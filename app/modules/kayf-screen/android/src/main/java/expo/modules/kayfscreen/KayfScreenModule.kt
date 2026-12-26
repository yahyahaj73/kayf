package expo.modules.kayfscreen

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import androidx.annotation.RequiresApi
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.function.Consumer
import kotlin.concurrent.thread

/**
 * Tells JS when the user takes a screenshot (Android 14+, Activity.ScreenCaptureCallback)
 * or starts / stops recording the screen (Android 15+, screen recording callback).
 * Uses Android's own signals only: no gallery access, no content observer.
 * Watching is on only while a chat screen asks for it, and paused in the background.
 */
class KayfScreenModule : Module() {
  private var wanted = false
  private var registeredOn: Activity? = null
  private var captureCallback: Any? = null
  private var recordingCallback: Any? = null
  private var recording = false
  private val camera = CameraControls { appContext.currentActivity }

  private fun onCamera(run: () -> Unit) {
    appContext.currentActivity?.runOnUiThread {
      try {
        run()
      } catch (_: Exception) {
        // The camera closed meanwhile.
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KayfScreen")
    Events("onScreenshot", "onRecording", "onCameraMoved")

    Function("start") {
      wanted = true
      appContext.currentActivity?.let { a -> a.runOnUiThread { register(a) } }
    }

    Function("stop") {
      wanted = false
      registeredOn?.let { a -> a.runOnUiThread { unregister() } }
    }

    // The app switcher shows a blank card, not the last chat. Screenshots still work.
    Function("hideInRecents") {
      if (Build.VERSION.SDK_INT >= 33) {
        appContext.currentActivity?.let { a -> a.runOnUiThread { a.setRecentsScreenshotEnabled(false) } }
      }
    }

    Function("supported") {
      mapOf(
        "screenshot" to (Build.VERSION.SDK_INT >= 34),
        "recording" to (Build.VERSION.SDK_INT >= 35),
      )
    }

    // The app camera: brightness of our own window only (front ring light).
    // Any value < 0 gives the brightness back to the phone. No permission.
    Function("setBrightness") { value: Double ->
      appContext.currentActivity?.let { a ->
        a.runOnUiThread {
          val lp = a.window.attributes
          lp.screenBrightness = if (value < 0) {
            WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
          } else {
            value.coerceIn(0.0, 1.0).toFloat()
          }
          a.window.attributes = lp
        }
      }
    }

    // The camera that is open (see CameraControls).
    Function("cameraInfo") { front: Boolean -> camera.info(front) }
    AsyncFunction("cameraState") { camera.state() }.runOnQueue(Queues.MAIN)
    Function("setZoom") { front: Boolean, ratio: Double -> onCamera { camera.zoom(front, ratio.toFloat()) } }
    Function("setExposure") { front: Boolean, ev: Double -> onCamera { camera.exposure(front, ev) } }
    AsyncFunction("focusOn") { front: Boolean, x: Double, y: Double, promise: Promise ->
      try {
        val d = appContext.reactContext?.resources?.displayMetrics?.density ?: 1f
        camera.focus(front, x.toFloat() * d, y.toFloat() * d) { promise.resolve(it) }
      } catch (_: Exception) {
        promise.resolve("soft")
      }
    }.runOnQueue(Queues.MAIN)
    Function("freeFocus") { front: Boolean -> onCamera { camera.freeFocus(front) } }
    Function("lockExposure") { front: Boolean, on: Boolean -> onCamera { camera.lock(front, on) } }
    Function("autoExposure") { front: Boolean -> onCamera { camera.auto(front) } }
    Function("stabilize") { front: Boolean, mode: String -> onCamera { camera.stabilize(front, mode) } }
    Function("watchMotion") { on: Boolean ->
      onCamera { camera.watchMotion(on) { sendEvent("onCameraMoved", emptyMap<String, Any>()) } }
    }

    // What the camera preview shows right now, as a JPEG in the app's cache: the
    // photo appears at once while the full-size one is still being saved.
    // `closer`: digital zoom on top of the camera's own (the middle of the picture).
    AsyncFunction("snapshot") { flip: Boolean, closer: Double, promise: Promise ->
      val seen = try { camera.preview()?.bitmap } catch (_: Exception) { null }
      val cache = appContext.reactContext?.cacheDir
      if (seen == null || cache == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      thread {
        try {
          val dir = File(cache, "Camera").apply { mkdirs() }
          // `flip`: undo the selfie mirror (not used: a selfie is saved as seen).
          val m = Matrix()
          if (flip) m.postScale(-1f, 1f)
          val w = (seen.width / closer.coerceAtLeast(1.0)).toInt().coerceAtLeast(2)
          val h = (seen.height / closer.coerceAtLeast(1.0)).toInt().coerceAtLeast(2)
          if (w < seen.width) m.postScale(seen.width / w.toFloat(), seen.height / h.toFloat())
          val bitmap = if (m.isIdentity) {
            seen
          } else {
            Bitmap.createBitmap(seen, (seen.width - w) / 2, (seen.height - h) / 2, w, h, m, true)
          }
          val file = File(dir, "${UUID.randomUUID()}.jpg")
          FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) }
          promise.resolve(
            mapOf("uri" to Uri.fromFile(file).toString(), "width" to bitmap.width, "height" to bitmap.height)
          )
        } catch (_: Exception) {
          promise.resolve(null)
        }
      }
      return@AsyncFunction
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground {
      if (wanted) appContext.currentActivity?.let { a -> a.runOnUiThread { register(a) } }
    }

    OnActivityEntersBackground {
      registeredOn?.let { a -> a.runOnUiThread { unregister() } }
    }

    OnDestroy {
      unregister()
    }
  }

  private fun register(activity: Activity) {
    if (registeredOn === activity) return
    unregister()
    if (Build.VERSION.SDK_INT >= 34) registerCapture(activity)
    if (Build.VERSION.SDK_INT >= 35) registerRecording(activity)
    registeredOn = activity
  }

  private fun unregister() {
    val activity = registeredOn ?: return
    try {
      if (Build.VERSION.SDK_INT >= 34) unregisterCapture(activity)
      if (Build.VERSION.SDK_INT >= 35) unregisterRecording(activity)
    } catch (_: Exception) {
      // Activity already gone.
    }
    registeredOn = null
  }

  @RequiresApi(34)
  private fun registerCapture(activity: Activity) {
    val cb = Activity.ScreenCaptureCallback { sendEvent("onScreenshot", emptyMap<String, Any>()) }
    try {
      activity.registerScreenCaptureCallback(activity.mainExecutor, cb)
      captureCallback = cb
    } catch (_: SecurityException) {
      // Permission missing: no notices, nothing breaks.
    }
  }

  @RequiresApi(34)
  private fun unregisterCapture(activity: Activity) {
    (captureCallback as? Activity.ScreenCaptureCallback)?.let { activity.unregisterScreenCaptureCallback(it) }
    captureCallback = null
  }

  @RequiresApi(35)
  private fun registerRecording(activity: Activity) {
    val wm = activity.getSystemService(WindowManager::class.java) ?: return
    val cb = Consumer<Int> { state -> onRecordingState(state) }
    try {
      val initial = wm.addScreenRecordingCallback(activity.mainExecutor, cb)
      recordingCallback = cb
      onRecordingState(initial)
    } catch (_: SecurityException) {
      // Permission missing.
    }
  }

  @RequiresApi(35)
  private fun unregisterRecording(activity: Activity) {
    @Suppress("UNCHECKED_CAST")
    (recordingCallback as? Consumer<Int>)?.let {
      activity.getSystemService(WindowManager::class.java)?.removeScreenRecordingCallback(it)
    }
    recordingCallback = null
    recording = false
  }

  @RequiresApi(35)
  private fun onRecordingState(state: Int) {
    val now = state == WindowManager.SCREEN_RECORDING_STATE_VISIBLE
    if (now != recording) {
      recording = now
      sendEvent("onRecording", mapOf("recording" to now))
    }
  }
}
