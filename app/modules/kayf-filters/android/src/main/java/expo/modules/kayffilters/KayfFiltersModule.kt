package expo.modules.kayffilters

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * Colour / light filters (camera tab): applies a 4x5 colour matrix to a photo in
 * the app's cache and writes a new JPEG next to it. On-device, no network, no
 * permissions. Only files inside the app's own cache directory are accepted.
 */
class KayfFiltersModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KayfFilters")

    AsyncFunction("apply") { uri: String, matrix: List<Double>, maxSide: Int ->
      if (matrix.size != 20) throw CodedException("BAD_MATRIX", "matrix must have 20 values", null)
      val ctx = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "no context", null)
      val src = File(Uri.parse(uri).path ?: "").canonicalFile
      val cache = ctx.cacheDir.canonicalFile
      if (!src.path.startsWith(cache.path + File.separator) || !src.isFile) {
        throw CodedException("BAD_FILE", "only app cache files", null)
      }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(src.path, bounds)
      var sample = 1
      if (maxSide > 0) {
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
      }
      val input = BitmapFactory.decodeFile(src.path, BitmapFactory.Options().apply { inSampleSize = sample })
        ?: throw CodedException("BAD_IMAGE", "cannot decode", null)
      val out = Bitmap.createBitmap(input.width, input.height, Bitmap.Config.ARGB_8888)
      val paint = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        colorFilter = ColorMatrixColorFilter(ColorMatrix(matrix.map { it.toFloat() }.toFloatArray()))
      }
      Canvas(out).drawBitmap(input, 0f, 0f, paint)
      input.recycle()
      val dir = File(cache, "kayf-filters").apply { mkdirs() }
      val dest = File(dir, "${UUID.randomUUID()}.jpg")
      FileOutputStream(dest).use { out.compress(Bitmap.CompressFormat.JPEG, 90, it) }
      val w = out.width
      val h = out.height
      out.recycle()
      mapOf("uri" to Uri.fromFile(dest).toString(), "width" to w, "height" to h)
    }
  }
}
