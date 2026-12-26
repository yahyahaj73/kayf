/**
 * Our changes to expo-camera's Android code (postinstall). Built from source, see
 * `expo.autolinking.android.buildFromSource` in package.json. Every change must
 * find its place, or the install stops: a new expo-camera version is never
 * shipped half patched.
 */
const fs = require('fs');
const path = require('path');

const VERSION = '58.0.15';
const root = path.join(__dirname, '..', 'node_modules', 'expo-camera');
const code = path.join(root, 'android/src/main/java/expo/modules/camera');
const MARK = '// كيف: patched by scripts/patch-camera.js\n';

const found = require(path.join(root, 'package.json')).version;
if (found !== VERSION) {
  throw new Error(`expo-camera is ${found}, the changes were written for ${VERSION}: check scripts/patch-camera.js`);
}

function patch(file, changes) {
  const p = path.join(code, file);
  let s = fs.readFileSync(p, 'utf8');
  if (s.startsWith(MARK)) return;
  for (const [what, from, to] of changes) {
    const n = s.split(from).length - 1;
    if (n !== 1) throw new Error(`patch-camera: «${what}» found ${n} times in ${file}`);
    s = s.replace(from, () => to);
  }
  fs.writeFileSync(p, MARK + s);
  console.log(`patch-camera: ${file} (${changes.length})`);
}

// CameraX 1.7 can record H.265 (much better picture in the same size).
patch('../../../../../../build.gradle', [
  ['CameraX 1.7', 'def camerax_version = "1.6.0"', 'def camerax_version = "1.7.0"'],
]);

patch('CameraViewModule.kt', [
  [
    'frames per second, codec',
    '      Prop("mirror") { view, mirror: Boolean? ->\n',
    `      Prop("videoFrameRate") { view, fps: Int? ->
        if (view.videoFrameRate != fps) view.videoFrameRate = fps
      }

      Prop("videoCodec") { view, codec: String? ->
        if (view.videoCodec != codec) view.videoCodec = codec
      }

      Prop("mirror") { view, mirror: Boolean? ->
`,
  ],
]);

patch('ExpoCameraView.kt', [
  [
    'imports',
    'import android.hardware.camera2.CameraCharacteristics\n',
    `import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.media.MediaFormat
import android.util.Range
import androidx.camera.camera2.interop.Camera2Interop
`,
  ],
  [
    'frames per second, codec (settings)',
    '  var videoStabilizationMode: VideoStabilizationMode = VideoStabilizationMode.AUTO\n    set(value) {\n      field = value\n',
    `  /** 60, or null for the phone's usual (30). */
  var videoFrameRate: Int? = null
    set(value) {
      field = value
      plain = false
      shouldCreateCamera = true
    }

  /** "hevc" when the phone has it. */
  var videoCodec: String? = null
    set(value) {
      field = value
      plain = false
      shouldCreateCamera = true
    }

  /** This phone refused the extras (60 frames, H.265, steady preview): the usual video instead. */
  private var plain = false

  /** What the camera really does now: "stab=2 ois=1 fps=60 plain=0". */
  @Volatile
  var kayfState: String = ""

  var videoStabilizationMode: VideoStabilizationMode = VideoStabilizationMode.AUTO
    set(value) {
      field = value
      plain = false
`,
  ],
  [
    'refused: once more, plain',
    '    } catch (e: Exception) {\n      shouldCreateCamera = true\n      onMountError(\n',
    `    } catch (e: Exception) {
      shouldCreateCamera = true
      if (!plain && cameraMode == CameraMode.VIDEO) {
        plain = true
        return createCamera()
      }
      onMountError(
`,
  ],
  [
    'steady preview, asked for before the camera opens',
    `    val preview = Preview.Builder()
      .setResolutionSelector(resolutionSelector)
      .build()
`,
    `    val previewBuilder = Preview.Builder().setResolutionSelector(resolutionSelector)
    if (cameraMode == CameraMode.VIDEO) steady(previewBuilder, cameraProvider)
    val preview = previewBuilder
      .build()
`,
  ],
  [
    'H.265',
    '        setTargetVideoEncodingBitRate(it)\n      }\n',
    `        setTargetVideoEncodingBitRate(it)
      }
      if (!plain && videoCodec == "hevc" &&
        Recorder.getSupportedVideoMimeTypes().contains(MediaFormat.MIMETYPE_VIDEO_HEVC)
      ) {
        setVideoMimeType(MediaFormat.MIMETYPE_VIDEO_HEVC)
      }
`,
  ],
  [
    '60 frames',
    '      setVideoStabilizationEnabled(isVideoStabilizationEnabled(cameraInfo))\n',
    `      setVideoStabilizationEnabled(isVideoStabilizationEnabled(cameraInfo))
      videoFrameRate?.let { if (!plain) setTargetFrameRate(Range(it, it)) }
`,
  ],
  [
    'steady preview (how)',
    '  private fun isVideoStabilizationEnabled(cameraInfo: CameraInfo?): Boolean {\n',
    `  /** «قوي»: the phone's strongest stabiliser, part of the session from its start. Also notes what it really does. */
  @SuppressLint("UnsafeOptInUsageError")
  private fun steady(builder: Preview.Builder, provider: ProcessCameraProvider) {
    val selector = CameraSelector.Builder().requireLensFacing(lensFacing.mapToCharacteristic()).build()
    val info = selector.filter(provider.availableCameraInfos).firstOrNull()
    if (!plain && info != null && videoStabilizationMode == VideoStabilizationMode.CINEMATIC &&
      Preview.getPreviewCapabilities(info).isStabilizationSupported
    ) {
      builder.setPreviewStabilizationEnabled(true)
    }
    var n = 0
    Camera2Interop.Extender(builder).setSessionCaptureCallback(object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureCompleted(s: CameraCaptureSession, q: CaptureRequest, r: TotalCaptureResult) {
        if (n++ % 15 != 0) return
        kayfState = "stab=\${r.get(CaptureResult.CONTROL_VIDEO_STABILIZATION_MODE) ?: 0}" +
          " ois=\${r.get(CaptureResult.LENS_OPTICAL_STABILIZATION_MODE) ?: 0}" +
          " fps=\${r.get(CaptureResult.CONTROL_AE_TARGET_FPS_RANGE)?.upper ?: 0}" +
          " plain=\${if (plain) 1 else 0}"
      }
    })
  }

  private fun isVideoStabilizationEnabled(cameraInfo: CameraInfo?): Boolean {
`,
  ],
  [
    'the camera refused after it opened',
    '      when (it.type) {\n        CameraState.Type.OPEN -> {\n',
    `      if (it.error?.code == CameraState.ERROR_STREAM_CONFIG && !plain && cameraMode == CameraMode.VIDEO) {
        plain = true
        shouldCreateCamera = true
        recreateCamera()
        return@observe
      }
      when (it.type) {
        CameraState.Type.OPEN -> {
`,
  ],
  [
    // The app is portrait only: a phone held sideways turned the saved photo by
    // 90 degrees while the screen showed it upright.
    'the photo stays as on the screen',
    '    orientationEventListener.enable()\n',
    '',
  ],
  [
    // A closed camera screen kept listening (for the whole app's life) and turned
    // its light on when another one opened.
    'a closed view stops listening',
    '    cameraInfo.cameraState.observe(currentActivity) {\n',
    `    cameraInfo.cameraState.removeObservers(currentActivity)
    cameraInfo.cameraState.observe(currentActivity) {
      if (closed) return@observe
`,
  ],
  [
    'closed view (flag)',
    '  var camera: Camera? = null\n',
    '  private var closed = false\n  var camera: Camera? = null\n',
  ],
  [
    'closed view (set)',
    '    orientationEventListener.disable()\n    cancelCoroutineScope()\n',
    '    closed = true\n    setTorchEnabled(false)\n    cancelCoroutineScope()\n',
  ],
  [
    // The flash mode reaches the camera only for the shot itself: while it was
    // set, some phones fired the light whenever the camera opened.
    'flash off when the camera opens, best quality',
    '      .setFlashMode(currentFlashMode.mapToLens())\n',
    // …and the phone's best processing instead of the fastest (CameraX's default):
    // the frozen preview is on the screen meanwhile.
    `      .setFlashMode(ImageCapture.FLASH_MODE_OFF)
      .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
      .setJpegQuality(98)
`,
  ],
  [
    'flash not sent when chosen',
    '    imageCaptureUseCase?.flashMode = currentMode.mapToLens()\n',
    '    if (currentMode == FlashMode.SCREEN) imageCaptureUseCase?.flashMode = currentMode.mapToLens()\n',
  ],
  [
    'flash on for the shot',
    '    imageCaptureUseCase?.takePicture(\n',
    '    if (flashMode != FlashMode.SCREEN) imageCaptureUseCase?.flashMode = flashMode.mapToLens()\n    imageCaptureUseCase?.takePicture(\n',
  ],
  [
    'flash off after the shot',
    '          val data = image.planes.toByteArray()\n',
    '          val data = image.planes.toByteArray()\n          imageCaptureUseCase?.flashMode = ImageCapture.FLASH_MODE_OFF\n',
  ],
  [
    'flash off after a failed shot',
    '          promise.reject(CameraExceptions.ImageCaptureFailed())\n',
    '          imageCaptureUseCase?.flashMode = ImageCapture.FLASH_MODE_OFF\n          promise.reject(CameraExceptions.ImageCaptureFailed())\n',
  ],
]);

patch('tasks/ResolveTakenPicture.kt', [
  [
    // The selfie as it was on the screen, without re-encoding: only the note in
    // the file that says how the picture is turned.
    'selfies stay mirrored',
    '        // read exif information\n        val exifInterface = ExifInterface(filePath)\n',
    `        // read exif information
        val exifInterface = ExifInterface(filePath)
        if (mirror) {
          val turned = exifInterface.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            .let { if (it == ExifInterface.ORIENTATION_UNDEFINED) ExifInterface.ORIENTATION_NORMAL else it }
          exifInterface.setAttribute(ExifInterface.TAG_ORIENTATION, getMirroredOrientation(turned).toString())
          exifInterface.saveAttributes()
        }
`,
  ],
]);
