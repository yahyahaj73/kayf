package expo.modules.kayfmedia

import android.content.ContentValues
import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Build
import android.provider.MediaStore
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The phone's own gallery: apps may add to it without a permission from Android 10 on (never read it). */
object Album {
  val supported: Boolean
    get() = Build.VERSION.SDK_INT >= 29

  fun save(ctx: Context, file: File, mime: String, takenAt: Long): Boolean {
    require(Build.VERSION.SDK_INT >= 29) { "needs Android 10" }
    val video = mime.startsWith("video/")
    require(video || mime.startsWith("image/")) { "only photos and videos" }
    val ext = when (mime) {
      "video/quicktime" -> "mov"
      "image/png" -> "png"
      "image/webp" -> "webp"
      else -> if (video) "mp4" else "jpg"
    }
    val name = "Kayf-" + SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(Date(takenAt)) + "." + ext
    val where = if (video) {
      MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    } else {
      MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    }
    val row = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.RELATIVE_PATH, "DCIM/Kayf")
      put(MediaStore.MediaColumns.DATE_TAKEN, takenAt)
      // Hidden from the gallery until it is complete.
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = ctx.contentResolver.insert(where, row) ?: error("no gallery")
    try {
      ctx.contentResolver.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 18) } }
      ctx.contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Throwable) {
      ctx.contentResolver.delete(uri, null, null)
      throw e
    }
    return true
  }

  fun info(file: File): Map<String, Any> {
    val x = MediaExtractor()
    try {
      x.setDataSource(file.path)
      for (i in 0 until x.trackCount) {
        val f = x.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME).orEmpty()
        if (!mime.startsWith("video/")) continue
        val us = if (f.containsKey(MediaFormat.KEY_DURATION)) f.getLong(MediaFormat.KEY_DURATION) else 0L
        // Counted, not read from the header: what was really filmed.
        x.selectTrack(i)
        var frames = 0
        while (frames < 6000 && x.sampleTime >= 0) {
          frames++
          if (!x.advance()) break
        }
        val seconds = us / 1e6
        return mapOf(
          "width" to f.getInteger(MediaFormat.KEY_WIDTH),
          "height" to f.getInteger(MediaFormat.KEY_HEIGHT),
          "codec" to mime,
          "fps" to if (seconds > 0 && frames < 6000) frames / seconds else 0.0,
          "mbps" to if (seconds > 0) file.length() * 8 / 1e6 / seconds else 0.0,
        )
      }
      error("no video")
    } finally {
      x.release()
    }
  }
}
