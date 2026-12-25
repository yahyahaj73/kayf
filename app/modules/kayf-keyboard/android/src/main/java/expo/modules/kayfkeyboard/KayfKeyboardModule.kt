package expo.modules.kayfkeyboard

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * The keyboard's height, read straight from Android's window insets.
 * Android 15+ apps are edge-to-edge: the window no longer shrinks when the
 * keyboard opens, and React Native's keyboard events are unreliable there.
 * Two sources, whichever comes first:
 *   - the IME insets animation (smooth, frame by frame), and
 *   - a light poll of the root insets while a screen with inputs is open
 *     (some phones skip the animation).
 * Emits `onKeyboard { height, bottomInset }` in dp. No permissions.
 */
class KayfKeyboardModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var users = 0
  private var view: View? = null
  private var lastHeight = -1
  private var lastNav = -1

  private val poll = object : Runnable {
    override fun run() {
      readRoot()
      if (users > 0) main.postDelayed(this, POLL_MS)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KayfKeyboard")
    Events("onKeyboard")

    /** A screen with text inputs mounted (ref-counted). */
    Function("start") {
      main.post {
        users += 1
        if (users == 1) appContext.currentActivity?.let { attach(it) }
      }
    }

    Function("stop") {
      main.post {
        users = (users - 1).coerceAtLeast(0)
        if (users == 0) detach()
      }
    }

    OnActivityEntersForeground {
      main.post { if (users > 0) appContext.currentActivity?.let { attach(it) } }
    }

    OnActivityEntersBackground {
      main.post { detach() }
    }

    OnDestroy {
      main.post { detach() }
    }
  }

  private fun attach(activity: Activity) {
    val content = activity.findViewById<View>(android.R.id.content) ?: return
    if (view === content) return
    detach()
    view = content
    ViewCompat.setWindowInsetsAnimationCallback(
      content,
      object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
        override fun onProgress(
          insets: WindowInsetsCompat,
          running: MutableList<WindowInsetsAnimationCompat>,
        ): WindowInsetsCompat {
          if (running.any { it.typeMask and WindowInsetsCompat.Type.ime() != 0 }) emit(insets)
          return insets
        }

        override fun onEnd(animation: WindowInsetsAnimationCompat) {
          readRoot()
        }
      },
    )
    main.removeCallbacks(poll)
    main.post(poll)
  }

  private fun detach() {
    main.removeCallbacks(poll)
    view?.let { ViewCompat.setWindowInsetsAnimationCallback(it, null) }
    view = null
  }

  private fun readRoot() {
    val v = view ?: return
    ViewCompat.getRootWindowInsets(v)?.let { emit(it) }
  }

  private fun emit(insets: WindowInsetsCompat) {
    val v = view ?: return
    val density = v.resources.displayMetrics.density
    val ime = (insets.getInsets(WindowInsetsCompat.Type.ime()).bottom / density).roundToInt()
    val nav = (insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom / density).roundToInt()
    if (ime == lastHeight && nav == lastNav) return
    lastHeight = ime
    lastNav = nav
    sendEvent("onKeyboard", mapOf("height" to ime, "bottomInset" to nav))
  }

  companion object {
    private const val POLL_MS = 120L
  }
}
