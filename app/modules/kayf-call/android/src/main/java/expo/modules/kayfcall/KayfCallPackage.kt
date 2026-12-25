package expo.modules.kayfcall

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import com.oney.WebRTCModule.WebRTCModuleOptions
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import org.webrtc.audio.AudioDeviceModule
import org.webrtc.audio.JavaAudioDeviceModule

/** Hooks that must run before / outside the JavaScript side. */
class KayfCallPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        Microphone.install(application)
        // Screen sharing needs its own foreground service while it runs (Android 10+).
        WebRTCModuleOptions.getInstance().enableMediaProjectionService = true
      }
    })

  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(object : ReactActivityLifecycleListener {
      private var activity: Activity? = null

      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        this.activity = activity
        IncomingCall.opened(activity, activity.intent)
      }

      override fun onNewIntent(intent: Intent): Boolean {
        activity?.let { IncomingCall.opened(it, intent) }
        return false
      }

      override fun onResume(activity: Activity) {
        this.activity = activity
        IncomingCall.appVisible = true
      }

      override fun onPause(activity: Activity) {
        IncomingCall.appVisible = false
      }

      override fun onDestroy(activity: Activity) {
        if (this.activity === activity) this.activity = null
      }
    })
}

/**
 * «كتم» at the source: WebRTC records through this module, and while muted it
 * gets only silence, whatever happens to the tracks above it.
 */
object Microphone {
  @Volatile private var adm: AudioDeviceModule? = null

  fun install(ctx: Context) {
    try {
      val m = JavaAudioDeviceModule.builder(ctx).setEnableVolumeLogger(false).createAudioDeviceModule()
      WebRTCModuleOptions.getInstance().audioDeviceModule = m
      adm = m
    } catch (_: Throwable) {
      // WebRTC makes its own; muting still works on the track.
    }
  }

  fun mute(on: Boolean) {
    adm?.setMicrophoneMute(on)
  }
}
