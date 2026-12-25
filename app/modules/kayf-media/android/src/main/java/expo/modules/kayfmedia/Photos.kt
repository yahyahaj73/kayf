package expo.modules.kayfmedia

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.media.ExifInterface
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

object Photos {
  /** Upright, and no bigger than `maxSide` (a phone runs out of memory on 200 MP). */
  fun load(file: File, maxSide: Int): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    require(bounds.outWidth > 0) { "not an image" }
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
    val raw = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: error("cannot decode")
    val m = upright(file)
    val scale = maxSide.toFloat() / max(raw.width, raw.height)
    if (scale < 1f) m.postScale(scale, scale)
    if (m.isIdentity) return raw
    val out = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
    if (out !== raw) raw.recycle()
    return out
  }

  /** The middle of a photo, `factor` times closer, from its full-size pixels. */
  fun middle(file: File, factor: Double): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    val w = max(16, (bounds.outWidth / factor).roundToInt())
    val h = max(16, (bounds.outHeight / factor).roundToInt())
    val x = (bounds.outWidth - w) / 2
    val y = (bounds.outHeight - h) / 2
    @Suppress("DEPRECATION")
    val reader = BitmapRegionDecoder.newInstance(file.path, false) ?: error("cannot decode")
    val raw = reader.decodeRegion(Rect(x, y, x + w, y + h), BitmapFactory.Options()) ?: error("cannot decode")
    reader.recycle()
    val m = upright(file)
    val bigger = 1920f / max(w, h)
    if (bigger > 1f) m.postScale(bigger, bigger)
    if (m.isIdentity) return raw
    val out = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
    if (out !== raw) raw.recycle()
    return out
  }

  /** How to turn the stored pixels upright. */
  private fun upright(file: File): Matrix {
    val m = Matrix()
    when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
      2 -> m.postScale(-1f, 1f)
      3 -> m.postRotate(180f)
      4 -> m.postScale(1f, -1f)
      5 -> { m.postRotate(90f); m.postScale(-1f, 1f) }
      6 -> m.postRotate(90f)
      7 -> { m.postRotate(270f); m.postScale(-1f, 1f) }
      8 -> m.postRotate(270f)
    }
    return m
  }

  /** The middle of the picture with this width / height (what a full-screen «cover» shows). Recycles `src`. */
  fun cropTo(src: Bitmap, aspect: Double): Bitmap {
    val now = src.width.toDouble() / src.height
    var w = src.width
    var h = src.height
    if (aspect > 0) {
      if (now > aspect) w = (h * aspect).roundToInt() else h = (w / aspect).roundToInt()
    }
    val out = Bitmap.createBitmap(max(1, w), max(1, h), Bitmap.Config.ARGB_8888)
    Canvas(out).drawBitmap(src, -(src.width - w) / 2f, -(src.height - h) / 2f, null)
    src.recycle()
    return out
  }

  /** What is inside the traced line, with a white edge like a real sticker. */
  fun sticker(src: Bitmap, points: List<Double>): Bitmap {
    require(points.size >= 6) { "draw around something" }
    val path = Path()
    for (i in 0 until points.size / 2) {
      val x = (points[i * 2] * src.width).toFloat()
      val y = (points[i * 2 + 1] * src.height).toFloat()
      if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    path.close()
    val box = RectF()
    @Suppress("DEPRECATION")
    path.computeBounds(box, true)
    box.intersect(0f, 0f, src.width.toFloat(), src.height.toFloat())
    require(box.width() > 24 && box.height() > 24) { "too small" }
    val edge = max(box.width(), box.height()) * 0.025f
    val k = minOf(1f, 900f / max(box.width(), box.height()))
    val out = Bitmap.createBitmap(
      ((box.width() + edge * 2) * k).roundToInt(),
      ((box.height() + edge * 2) * k).roundToInt(),
      Bitmap.Config.ARGB_8888,
    )
    val c = Canvas(out)
    c.scale(k, k)
    c.translate(edge - box.left, edge - box.top)
    val p = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    // White shape a little bigger, then the picture inside the line.
    p.color = Color.WHITE
    p.style = Paint.Style.FILL_AND_STROKE
    p.strokeWidth = edge * 2
    p.strokeJoin = Paint.Join.ROUND
    c.drawPath(path, p)
    val layer = c.saveLayer(null, null)
    p.style = Paint.Style.FILL
    c.drawPath(path, p)
    p.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
    c.drawBitmap(src, 0f, 0f, p)
    c.restoreToCount(layer)
    return out
  }
}
