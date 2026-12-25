package expo.modules.kayfcall

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import java.lang.ref.WeakReference
import kotlin.math.abs

/**
 * The incoming call on the lock screen: name, «رد» on the right, «رفض» on the
 * left; each is pulled up or tapped, like the phone's own. Plain Android views, so it shows at once without starting the app.
 * The sound and vibration belong to the notification.
 */
class IncomingCallActivity : Activity() {
  private val hide = Handler(Looper.getMainLooper())
  private var call: IncomingCall.Call? = null

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
      )
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    current = WeakReference(this)
    show(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    show(intent)
  }

  override fun onDestroy() {
    hide.removeCallbacksAndMessages(null)
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun show(intent: Intent?) {
    val c = IncomingCall.Call.from(intent?.extras) ?: return finish()
    call = c
    hide.removeCallbacksAndMessages(null)
    hide.postDelayed({ finish() }, 46_000)
    setContentView(build(c))
  }

  private fun dp(v: Int) = TypedValue.applyDimension(
    TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics,
  ).toInt()

  private fun text(s: String, size: Float, alpha: Int = 255, bold: Boolean = false) = TextView(this).apply {
    text = s
    textSize = size
    gravity = Gravity.CENTER
    setTextColor(Color.argb(alpha, 255, 255, 255))
    if (bold) typeface = Typeface.DEFAULT_BOLD
  }

  private fun circle(color: Int) = GradientDrawable().apply {
    shape = GradientDrawable.OVAL
    setColor(color)
  }

  private fun build(c: IncomingCall.Call): View {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      layoutDirection = View.LAYOUT_DIRECTION_RTL
      setPadding(dp(24), dp(96), dp(24), dp(72))
      background = GradientDrawable(
        GradientDrawable.Orientation.TOP_BOTTOM,
        intArrayOf(Color.parseColor("#6B35C9"), Color.parseColor("#1E0F46")),
      )
    }
    val letter = text(c.name.trim().take(1).ifEmpty { "ك" }, 48f, bold = true).apply {
      background = circle(Color.parseColor("#7C3FE4"))
    }
    root.addView(letter, LinearLayout.LayoutParams(dp(128), dp(128)))
    root.addView(text(c.name, 30f, bold = true), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(24) })
    root.addView(text(c.title, 17f, 215), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
    root.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      layoutDirection = View.LAYOUT_DIRECTION_RTL
      clipChildren = false
    }
    root.clipChildren = false
    root.clipToPadding = false
    fun button(label: String, color: String, icon: Int, pull: Boolean, onClick: () -> Unit) {
      val cell = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
        clipChildren = false
        clipToPadding = false
      }
      if (pull) cell.addView(text("\u2303", 26f, 200), LinearLayout.LayoutParams(-2, -2))
      val img = ImageView(this).apply {
        setImageResource(icon)
        setColorFilter(Color.WHITE)
        scaleType = ImageView.ScaleType.CENTER_INSIDE
        setPadding(dp(20), dp(20), dp(20), dp(20))
      }
      val b = FrameLayout(this).apply {
        background = circle(Color.parseColor(color))
        contentDescription = label
        isClickable = true
        addView(img, FrameLayout.LayoutParams(-1, -1))
        setOnClickListener { onClick() }
      }
      if (pull) pullUp(b, onClick)
      cell.addView(b, LinearLayout.LayoutParams(dp(76), dp(76)))
      cell.addView(text(label, 14f), LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(8) })
      row.addView(cell, LinearLayout.LayoutParams(0, -1, 1f))
    }
    button("رد", "#22C55E", if (c.video) R.drawable.kayf_video else R.drawable.kayf_call, true) { answer(c, c.video) }
    if (c.video) button("رد بالصوت", "#5B3FA6", R.drawable.kayf_call, false) { answer(c, false) }
    button("رفض", "#EF4444", R.drawable.kayf_call_end, true) {
      IncomingCall.decline(applicationContext, c)
      finish()
    }
    root.addView(row, LinearLayout.LayoutParams(-1, -2))
    return root
  }

  /** The button follows the finger upwards; far enough = done, else it goes back. A tap works too. */
  @SuppressLint("ClickableViewAccessibility") // taps go through performClick
  private fun pullUp(b: View, done: () -> Unit) {
    val far = dp(80).toFloat()
    val slop = dp(8).toFloat()
    var startX = 0f
    var startY = 0f
    var ready = false
    b.setOnTouchListener { v, e ->
      val dy = e.rawY - startY
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startX = e.rawX
          startY = e.rawY
          ready = false
        }
        MotionEvent.ACTION_MOVE -> {
          v.translationY = dy.coerceIn(-far * 1.3f, 0f)
          val now = dy <= -far
          if (now && !ready) v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
          ready = now
        }
        MotionEvent.ACTION_UP -> when {
          dy <= -far -> done()
          abs(dy) < slop && abs(e.rawX - startX) < slop -> v.performClick()
          else -> v.animate().translationY(0f).setDuration(180).start()
        }
        MotionEvent.ACTION_CANCEL -> v.animate().translationY(0f).setDuration(180).start()
      }
      true
    }
  }

  private fun answer(c: IncomingCall.Call, video: Boolean) {
    IncomingCall.answerIntent(this, c, video)?.let { startActivity(it) }
    finish()
  }

  companion object {
    private var current: WeakReference<IncomingCallActivity>? = null

    fun close() {
      current?.get()?.let { a -> a.runOnUiThread { a.finish() } }
    }
  }
}
