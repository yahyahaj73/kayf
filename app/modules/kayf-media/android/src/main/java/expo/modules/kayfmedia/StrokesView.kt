package expo.modules.kayfmedia

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Finger drawing. Vector, so it is also sharp when drawn onto a full-size photo. */
class StrokesView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private class Stroke(val path: Path, val color: Int, val width: Float)

  private var done = listOf<Stroke>()
  private var live = listOf<Stroke>()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }

  init {
    setWillNotDraw(false)
  }

  fun setDone(s: String) {
    done = parse(s)
    invalidate()
  }

  fun setLive(s: String) {
    live = parse(s)
    invalidate()
  }

  private fun parse(s: String): List<Stroke> {
    val k = resources.displayMetrics.density
    return s.split(';').mapNotNull { one ->
      val part = one.split('|')
      if (part.size != 3) return@mapNotNull null
      val pts = part[2].split(' ').mapNotNull { p ->
        val i = p.indexOf(',')
        val x = if (i > 0) p.substring(0, i).toFloatOrNull() else null
        val y = if (i > 0) p.substring(i + 1).toFloatOrNull() else null
        if (x == null || y == null) null else floatArrayOf(x * k, y * k)
      }
      if (pts.isEmpty()) return@mapNotNull null
      val path = Path().apply { moveTo(pts[0][0], pts[0][1]) }
      if (pts.size == 1) path.lineTo(pts[0][0] + 0.1f, pts[0][1])
      for (i in 1 until pts.size) {
        val a = pts[i - 1]
        val b = pts[i]
        path.quadTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      }
      pts.last().let { path.lineTo(it[0], it[1]) }
      val color = try {
        Color.parseColor(part[0])
      } catch (_: Exception) {
        Color.WHITE
      }
      Stroke(path, color, (part[1].toFloatOrNull() ?: 6f) * k)
    }
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    for (st in done + live) {
      paint.color = st.color
      paint.strokeWidth = st.width
      canvas.drawPath(st.path, paint)
    }
  }
}
