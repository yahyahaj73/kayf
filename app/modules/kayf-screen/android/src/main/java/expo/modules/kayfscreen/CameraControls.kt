@file:androidx.annotation.OptIn(androidx.camera.camera2.interop.ExperimentalCamera2Interop::class)

package expo.modules.kayfscreen

import android.app.Activity
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import android.media.CamcorderProfile
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaRecorder
import android.os.Build
import android.util.Size
import android.view.View
import android.view.ViewGroup
import androidx.camera.camera2.interop.Camera2CameraControl
import androidx.camera.camera2.interop.CaptureRequestOptions
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max

/**
 * What expo-camera doesn't offer: every zoom step of the phone (also below 1x),
 * brightness (exposure) with a lock, focus where the finger touched, and the
 * stabiliser. Works on the camera that expo-camera has open; never opens one.
 * Everything here runs on the main thread.
 */
class CameraControls(private val activity: () -> Activity?) {
  private var locked = false
  private var stabilizer = "normal"

  private fun findView(v: View, match: (View) -> Boolean): View? {
    if (match(v)) return v
    if (v is ViewGroup) for (i in 0 until v.childCount) findView(v.getChildAt(i), match)?.let { return it }
    return null
  }

  fun preview(): PreviewView? =
    activity()?.window?.decorView?.let { root -> findView(root) { it is PreviewView && it.isShown } as? PreviewView }

  private fun camera(front: Boolean): Camera? {
    val a = activity() ?: return null
    // expo-camera's own handle (kept by our R8 rule)…
    try {
      val view = findView(a.window.decorView) { it.javaClass.name == "expo.modules.camera.ExpoCameraView" && it.isShown }
      (view?.javaClass?.getMethod("getCamera")?.invoke(view) as? Camera)?.let { return it }
    } catch (_: Exception) {
      // …or the same camera from CameraX: nothing is bound without use cases.
    }
    return try {
      val provider = ProcessCameraProvider.getInstance(a)
      if (!provider.isDone) return null
      val facing = if (front) CameraSelector.LENS_FACING_FRONT else CameraSelector.LENS_FACING_BACK
      provider.get().bindToLifecycle(
        a as LifecycleOwner, CameraSelector.Builder().requireLensFacing(facing).build(),
      )
    } catch (_: Exception) {
      null
    }
  }

  // ---------------------------------------------------------------- what this phone can do

  private val cameras: CameraManager?
    get() = activity()?.getSystemService(Context.CAMERA_SERVICE) as? CameraManager

  private fun cameraId(front: Boolean): String? {
    val cm = cameras ?: return null
    val want = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    return cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want }
  }

  private fun characteristics(front: Boolean): CameraCharacteristics? =
    cameraId(front)?.let { cameras?.getCameraCharacteristics(it) }

  fun info(front: Boolean): Map<String, Any> {
    val c = try { characteristics(front) } catch (_: Exception) { null }
    val range = if (Build.VERSION.SDK_INT >= 30) c?.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE) else null
    val zoomMax = range?.upper ?: c?.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
    val ev = c?.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE)
    val step = c?.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP)?.toDouble() ?: 0.0
    val modes = c?.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES) ?: IntArray(0)
    val ois = c?.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION) ?: IntArray(0)
    val normal = modes.contains(CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_ON) ||
      ois.contains(CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON)
    return mapOf(
      "minZoom" to (range?.lower ?: 1f).toDouble(),
      "maxZoom" to max(1.0, zoomMax.toDouble()),
      // Some makers tell apps less than their own camera reaches: the rest is ours, digitally.
      "phoneZoom" to if (front) 1.0 else phoneZoom(),
      "evMin" to (ev?.lower ?: 0) * step,
      "evMax" to (ev?.upper ?: 0) * step,
      "stabilizers" to listOfNotNull(
        "normal".takeIf { normal },
        "strong".takeIf { Build.VERSION.SDK_INT >= 33 && modes.contains(PREVIEW_STABILIZATION) },
      ),
      "model" to "${Build.MANUFACTURER} ${Build.MODEL}",
      "lenses" to lenses(),
      "videoModes" to videoModes(front),
      "eightK" to eightK(front),
      "hevc" to hevc(),
    )
  }

  /** Strongest first: what this phone lets apps film. */
  private fun videoModes(front: Boolean): List<String> = try {
    val id = cameraId(front)!!
    val c = characteristics(front)!!
    val map = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!
    val fast = c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
      ?.any { it.lower == 60 && it.upper == 60 } == true
    val sizes = map.getOutputSizes(MediaRecorder::class.java).orEmpty()
    fun has(s: Size, profile: Int) = sizes.contains(s) && CamcorderProfile.hasProfile(id.toInt(), profile)
    fun smooth(s: Size) = fast && map.getOutputMinFrameDuration(MediaRecorder::class.java, s) in 1..17_000_000L
    val uhd = has(UHD, CamcorderProfile.QUALITY_2160P)
    val fhd = has(FHD, CamcorderProfile.QUALITY_1080P)
    listOfNotNull(
      "4k60".takeIf { uhd && smooth(UHD) },
      "4k".takeIf { uhd },
      "hd60".takeIf { fhd && smooth(FHD) },
      "hd".takeIf { fhd },
    )
  } catch (_: Exception) {
    emptyList()
  }

  /** Does the phone offer 8K video to apps at all (for the owner's report). */
  private fun eightK(front: Boolean): Boolean = try {
    characteristics(front)!!.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!
      .getOutputSizes(MediaRecorder::class.java).orEmpty().any { it.width >= 7680 }
  } catch (_: Exception) {
    false
  }

  /** H.265 made by the phone's own chip. */
  private fun hevc(): Boolean = try {
    MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { i: MediaCodecInfo ->
      i.isEncoder && i.supportedTypes.any { it.equals(MediaFormat.MIMETYPE_VIDEO_HEVC, true) } &&
        (Build.VERSION.SDK_INT < 29 || i.isHardwareAccelerated)
    }
  } catch (_: Exception) {
    false
  }

  /** What the open camera really does: "stab=2 ois=1 fps=60 plain=0" (video only). */
  fun state(): String = try {
    val view = activity()?.window?.decorView?.let { root ->
      findView(root) { it.javaClass.name == "expo.modules.camera.ExpoCameraView" && it.isShown }
    }
    view?.javaClass?.getMethod("getKayfState")?.invoke(view) as? String ?: ""
  } catch (_: Exception) {
    ""
  }

  /** «0:back 1:front 2:back»: for finding out what a phone gives apps. */
  private fun lenses(): String = try {
    val cm = activity()?.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    cm.cameraIdList.joinToString(" ") { id ->
      val c = cm.getCameraCharacteristics(id)
      val side = if (c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT) "F" else "B"
      val mm = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.joinToString("/") { "%.1f".format(it) }
      val inside = if (Build.VERSION.SDK_INT >= 28) c.physicalCameraIds.size else 0
      "$id$side${mm.orEmpty()}${if (inside > 0) "+$inside" else ""}"
    }
  } catch (_: Exception) {
    ""
  }

  /** How far the phone's own camera zooms, for models known to go further than they tell apps. */
  private fun phoneZoom(): Double {
    val m = Build.MODEL.uppercase()
    if (!Build.MANUFACTURER.equals("samsung", true)) return 1.0
    return when {
      Regex("^SM-(G988|G998|S9\\d8)").containsMatchIn(m) -> 100.0 // S20 Ultra … S26 Ultra
      Regex("^SM-(G98[16]|G99[16]|S9\\d[167])").containsMatchIn(m) -> 30.0 // S / S+ / Edge
      else -> 1.0
    }
  }

  // ---------------------------------------------------------------- controls

  fun zoom(front: Boolean, ratio: Float) {
    val c = camera(front) ?: return
    val z = c.cameraInfo.zoomState.value ?: return
    c.cameraControl.setZoomRatio(ratio.coerceIn(z.minZoomRatio, z.maxZoomRatio))
  }

  /** Brighter / darker, in EV (like -1.7). */
  fun exposure(front: Boolean, ev: Double) {
    val c = camera(front) ?: return
    val s = c.cameraInfo.exposureState
    if (!s.isExposureCompensationSupported) return
    val i = Math.round(ev / s.exposureCompensationStep.toDouble()).toInt()
    c.cameraControl.setExposureCompensationIndex(
      i.coerceIn(s.exposureCompensationRange.lower, s.exposureCompensationRange.upper),
    )
  }

  /**
   * Focus only (not the light) on this point of the preview (px); it stays until
   * `freeFocus` / `auto`. Answers "sharp", "soft" (after a second try with a bigger
   * spot) or "fixed" (this lens can't focus).
   */
  fun focus(front: Boolean, x: Float, y: Float, done: (String) -> Unit) {
    val c = camera(front) ?: return done("soft")
    val view = preview() ?: return done("soft")
    val run = ++focusRun
    fun look(size: Float, last: Boolean) {
      val action = FocusMeteringAction.Builder(
        view.meteringPointFactory.createPoint(x, y, size),
        FocusMeteringAction.FLAG_AF,
      ).setAutoCancelDuration(10, TimeUnit.MINUTES).build()
      if (!c.cameraInfo.isFocusMeteringSupported(action)) return done("fixed")
      val answer = c.cameraControl.startFocusAndMetering(action)
      answer.addListener({
        val sharp = try { answer.get().isFocusSuccessful } catch (_: Exception) { false }
        when {
          sharp -> done("sharp")
          // Another spot was touched meanwhile: that one goes on.
          last || run != focusRun -> done("soft")
          else -> look(0.25f, true)
        }
      }, ContextCompat.getMainExecutor(view.context))
    }
    look(0.12f, false)
  }

  private var focusRun = 0

  /** Focus by itself again; the light stays. */
  fun freeFocus(front: Boolean) {
    focusRun++
    camera(front)?.cameraControl?.cancelFocusAndMetering()
  }

  fun lock(front: Boolean, on: Boolean) {
    locked = on
    apply(front)
  }

  fun stabilize(front: Boolean, mode: String) {
    stabilizer = mode
    apply(front)
  }

  /** Everything automatic again. */
  fun auto(front: Boolean) {
    locked = false
    apply(front)
    val c = camera(front) ?: return
    focusRun++
    c.cameraControl.cancelFocusAndMetering()
    if (c.cameraInfo.exposureState.isExposureCompensationSupported) c.cameraControl.setExposureCompensationIndex(0)
  }

  /**
   * Lock and lens stabiliser travel together: CameraX replaces all the options at once.
   * The electronic stabiliser is part of the session (scripts/patch-camera.js), not sent here.
   */
  private fun apply(front: Boolean) {
    val c = camera(front) ?: return
    val o = CaptureRequestOptions.Builder()
    if (locked) {
      o.setCaptureRequestOption(CaptureRequest.CONTROL_AE_LOCK, true)
      o.setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true)
    }
    val can = try { characteristics(front) } catch (_: Exception) { null }
    val ois = can?.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION) ?: IntArray(0)
    if (ois.contains(CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON)) {
      o.setCaptureRequestOption(
        CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE,
        if (stabilizer == "off") {
          CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_OFF
        } else {
          CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON
        },
      )
    }
    Camera2CameraControl.from(c.cameraControl).setCaptureRequestOptions(o.build())
  }

  // ---------------------------------------------------------------- the phone was turned to something else

  private var watching: SensorEventListener? = null

  /** Calls back once when the camera is clearly pointed elsewhere (gyroscope, no permission). */
  fun watchMotion(on: Boolean, moved: () -> Unit) {
    val sm = activity()?.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return
    watching?.let { sm.unregisterListener(it) }
    watching = null
    if (!on) return
    val gyro = sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE) ?: return
    val l = object : SensorEventListener {
      private var last = 0L
      private val turned = FloatArray(3)
      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
      override fun onSensorChanged(e: SensorEvent) {
        if (last != 0L) {
          val dt = (e.timestamp - last) / 1e9f
          for (i in 0..2) turned[i] += e.values[i] * dt
          if (abs(turned[0]) > MOVED || abs(turned[1]) > MOVED) {
            watchMotion(false) {}
            moved()
          }
        }
        last = e.timestamp
      }
    }
    watching = l
    sm.registerListener(l, gyro, SensorManager.SENSOR_DELAY_UI)
  }

  companion object {
    /** CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION (Android 13). */
    private const val PREVIEW_STABILIZATION = 2
    private val UHD = Size(3840, 2160)
    private val FHD = Size(1920, 1080)
    /** About 25 degrees. */
    private const val MOVED = 0.45f
  }
}
