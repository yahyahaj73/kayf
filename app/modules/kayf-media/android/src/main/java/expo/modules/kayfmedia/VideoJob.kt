@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package expo.modules.kayfmedia

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.MediaCodecList
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.util.Size
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.common.collect.ImmutableList
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

typealias Done = (Map<String, Any>?, Throwable?) -> Unit

/** Re-encodes on the phone's own video chip with Google's Media3 Transformer. */
object VideoJob {
  /** One way to make the result: its size and codec. */
  class Plan(val size: Size, val mime: String) {
    /** 4K: 20 Mbit/s in H.265, 30 in H.264; never under what 1080p got before. */
    val bitrate: Int
      get() {
        val hevc = mime == MimeTypes.VIDEO_H265
        val share = size.width.toDouble() * size.height / (3840 * 2160)
        return max(if (hevc) 10e6 else 12e6, share * (if (hevc) 24e6 else 34e6)).toInt()
      }
  }

  private fun encodes(mime: String, s: Size) = try {
    MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { i ->
      i.isEncoder && (Build.VERSION.SDK_INT < 29 || i.isHardwareAccelerated) &&
        i.supportedTypes.any { it.equals(mime, true) } &&
        i.getCapabilitiesForType(mime).videoCapabilities?.isSizeSupported(s.width, s.height) == true
    }
  } catch (_: Exception) {
    false
  }

  /** Full size first; smaller only when this phone can't (each is tried when the one before fails). */
  fun plans(base: File, o: ComposeOptions): List<Plan> {
    val full = sizeOf(base, o, 3840)
    val small = sizeOf(base, o, 1920)
    val all = listOf(
      Plan(full, MimeTypes.VIDEO_H265), Plan(full, MimeTypes.VIDEO_H264), Plan(small, MimeTypes.VIDEO_H264),
    )
    // The last one always stays: the encoder picks what it can.
    return all.filterIndexed { i, p -> i == all.lastIndex || encodes(p.mime, p.size) }
  }

  /** The picture gets closer / further while it plays, as it did while filming. */
  private fun zoomed(steps: List<Double>) = MatrixTransformation { timeUs ->
    val ms = timeUs / 1000.0
    var f = steps[1]
    for (i in 0 until steps.size / 2) if (steps[i * 2] <= ms) f = steps[i * 2 + 1]
    Matrix().apply { setScale(f.toFloat(), f.toFloat()) }
  }

  private fun even(v: Double) = max(2, (v / 2).roundToInt() * 2)

  /** The result's size: no longer than `longSide`, cropped to what the person saw. */
  private fun sizeOf(base: File, o: ComposeOptions, longSide: Int): Size {
    val (w, h) = if (o.image) {
      val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(base.path, b)
      val turned = android.media.ExifInterface(base.path)
        .getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1) >= 5
      if (turned) b.outHeight to b.outWidth else b.outWidth to b.outHeight
    } else {
      val r = MediaMetadataRetriever()
      try {
        r.setDataSource(base.path)
        fun n(k: Int) = r.extractMetadata(k)?.toIntOrNull() ?: 0
        val vw = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
        val vh = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
        if (n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0) vh to vw else vw to vh
      } finally {
        r.release()
      }
    }
    require(w > 0 && h > 0) { "cannot read the size" }
    val aspect = o.aspect?.takeIf { it > 0 } ?: (w.toDouble() / h)
    // The cropped area, then no bigger than the source.
    var cw = w.toDouble()
    var ch = h.toDouble()
    if (cw / ch > aspect) cw = ch * aspect else ch = cw / aspect
    val k = min(1.0, longSide / max(cw, ch))
    return Size(even(cw * k), even(ch * k))
  }

  fun start(
    ctx: Context, base: File, sound: File?, o: ComposeOptions, plan: Plan, overlay: Bitmap?, out: File, done: Done,
  ) {
    val size = plan.size
    val speed = o.speed.toFloat().coerceIn(0.25f, 4f)
    val video = mutableListOf<Effect>()
    val audio = mutableListOf<AudioProcessor>()
    if (!o.image && speed != 1f) {
      video += SpeedChangeEffect(speed)
      audio += SonicAudioProcessor().apply { setSpeed(speed) }
    }
    o.zoom?.takeIf { it.size >= 2 && !o.image }?.let { steps -> video.add(0, zoomed(steps)) }
    video += Presentation.createForWidthAndHeight(size.width, size.height, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP)
    if (overlay != null) {
      video += OverlayEffect(ImmutableList.of<TextureOverlay>(BitmapOverlay.createStaticBitmapOverlay(overlay)))
    }
    val source = MediaItem.Builder().setUri(Uri.fromFile(base))
    if (o.image) source.setImageDurationMs(o.imageMs.toLong())
    val item = EditedMediaItem.Builder(source.build())
      .setEffects(Effects(audio, video))
      .setRemoveAudio(o.image || !o.keepAudio)
    if (o.image) item.setFrameRate(30)
    val sequences = mutableListOf(EditedMediaItemSequence.Builder(item.build()).build())
    if (sound != null) {
      val clip = MediaItem.Builder().setUri(Uri.fromFile(sound)).setClippingConfiguration(
        MediaItem.ClippingConfiguration.Builder().setStartPositionMs(o.soundStartMs.toLong()).build(),
      ).build()
      // Repeats until the picture ends.
      sequences += EditedMediaItemSequence.Builder(EditedMediaItem.Builder(clip).setRemoveVideo(true).build())
        .setIsLooping(true)
        .build()
    }
    val composition = Composition.Builder(sequences)
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()
    val t = Transformer.Builder(ctx)
      .setVideoMimeType(plan.mime)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(
        DefaultEncoderFactory.Builder(ctx)
          .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(plan.bitrate).build())
          .build(),
      )
      .addListener(listener(out, size, done))
      .build()
    t.start(composition, out.path)
  }

  fun audio(ctx: Context, file: File, startMs: Long, lengthMs: Long, out: File, done: Done) {
    val clip = MediaItem.Builder().setUri(Uri.fromFile(file)).setClippingConfiguration(
      MediaItem.ClippingConfiguration.Builder()
        .setStartPositionMs(startMs)
        .setEndPositionMs(if (lengthMs > 0) startMs + lengthMs else C.TIME_END_OF_SOURCE)
        .build(),
    ).build()
    Transformer.Builder(ctx)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .addListener(listener(out, null, done))
      .build()
      .start(EditedMediaItem.Builder(clip).setRemoveVideo(true).build(), out.path)
  }

  private fun listener(out: File, size: Size?, done: Done) = object : Transformer.Listener {
    override fun onCompleted(composition: Composition, exportResult: ExportResult) {
      val r = mutableMapOf<String, Any>(
        "uri" to Uri.fromFile(out).toString(),
        "size" to out.length().toDouble(),
        "durationMs" to exportResult.durationMs.toDouble(),
      )
      if (size != null) {
        r["width"] = size.width
        r["height"] = size.height
      }
      done(r, null)
    }

    override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
      out.delete()
      done(null, exportException)
    }
  }
}
