package expo.modules.kayfcall

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.net.Uri
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The phone side of calls: the ringtone (rings in normal mode, only vibrates in
 * vibrate mode, silent in silent mode), the «يرن» tone for the caller, in-call
 * audio (earpiece / speaker / headset), the proximity sensor, and the
 * «مكالمة جارية» service. No extra permissions beyond the owner's list.
 */
class KayfCallModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private val audio: AudioManager get() = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private var ringtone: Ringtone? = null
  private var tone: ToneGenerator? = null
  private var focus: AudioFocusRequest? = null
  private var proximity: PowerManager.WakeLock? = null
  private val sound by lazy {
    CallAudio(ctx) { route ->
      // The screen goes dark at the ear, with the earpiece only.
      setProximity(route["kind"] == CallAudio.EARPIECE)
      sendEvent("onRoute", route)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KayfCall")
    Events("onAnswer", "onRoute")

    OnCreate { IncomingCall.onAnswer = { sendEvent("onAnswer", emptyMap<String, Any>()) } }
    OnDestroy { IncomingCall.onAnswer = null }

    /** The `calls` channel used by the «📞 مكالمة من …» push: the phone's ringtone + vibration. */
    Function("setup") { api: String ->
      ensureCallsChannel(ctx)
      IncomingCall.setApi(ctx, api)
    }

    /** «رد» pressed on the notification / lock screen: which call (once), else null. */
    Function("takeAnswer") {
      IncomingCall.takeAnswer()?.let { mapOf("id" to it.id, "video" to it.video, "to" to it.to) }
    }
    Function("returnAnswer") { id: String, video: Boolean, to: String -> IncomingCall.returnAnswer(id, video, to) }
    Function("setAccount") { id: String -> IncomingCall.setAccount(ctx, id) }
    Function("isOverLock") { IncomingCall.isOverLock }
    /** The answered call left the screen: the lock screen covers the app again. */
    Function("leaveLockScreen") { IncomingCall.overLock(null, false) }

    /** Android 14+: may calls open full screen? (a switch in the phone's settings) */
    Function("canFullScreen") {
      Build.VERSION.SDK_INT < 34 ||
        (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canUseFullScreenIntent()
    }
    Function("openFullScreenSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        ctx.startActivity(
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${ctx.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
    }

    Function("muteMic") { on: Boolean -> Microphone.mute(on) }

    Function("startRinging") { startRinging() }
    Function("stopRinging") { stopRinging() }

    Function("startRingback") {
      stopRingback()
      tone = try {
        ToneGenerator(AudioManager.STREAM_VOICE_CALL, 70).also { it.startTone(ToneGenerator.TONE_SUP_RINGTONE) }
      } catch (_: Exception) {
        null
      }
    }
    Function("stopRingback") { stopRingback() }

    Function("startCall") { name: String ->
      stopRinging()
      stopRingback()
      IncomingCall.stop(ctx)
      IncomingCall.inCall = true
      val a = audio
      a.mode = AudioManager.MODE_IN_COMMUNICATION
      if (Build.VERSION.SDK_INT >= 26) {
        focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build(),
          )
          .build()
          .also { a.requestAudioFocus(it) }
      }
      sound.start()
      try {
        val i = Intent(ctx, CallService::class.java).putExtra("name", name)
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
      } catch (_: Exception) {
        // Not allowed right now (app in the background): the call goes on without it.
      }
    }

    /** "earpiece" / "speaker" / "wired" / "bluetooth". */
    Function("pickRoute") { kind: String -> sound.pick(kind) }

    /** Video: a connected headset, else the speaker. Returns true for the speaker. */
    Function("videoRoute") { sound.video() }

    Function("stopCall") {
      stopRinging()
      stopRingback()
      IncomingCall.inCall = false
      Microphone.mute(false)
      try {
        ctx.stopService(Intent(ctx, CallService::class.java))
      } catch (_: Exception) {
      }
      sound.stop()
      setProximity(false)
      val a = audio
      if (Build.VERSION.SDK_INT >= 26) focus?.let { a.abandonAudioFocusRequest(it) }
      focus = null
      a.mode = AudioManager.MODE_NORMAL
    }
  }

  // ---------------------------------------------------------------- ringing

  private fun startRinging() {
    stopRinging()
    IncomingCall.stop(ctx) // the open app rings instead of the notification
    if (System.currentTimeMillis() - IncomingCall.answeredAt < 20_000) return
    val a = audio
    val mode = a.ringerMode
    if (mode == AudioManager.RINGER_MODE_SILENT) return // silent: nothing (the screen still shows)
    if (mode == AudioManager.RINGER_MODE_NORMAL) {
      try {
        val uri = RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE)
          ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        ringtone = RingtoneManager.getRingtone(ctx, uri)?.apply {
          audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
          if (Build.VERSION.SDK_INT >= 28) isLooping = true
          play()
        }
      } catch (_: Exception) {
      }
    }
    // Vibrate in vibrate mode, and in normal mode too (like a phone call).
    vibrator()?.let { v ->
      val pattern = longArrayOf(0, 800, 800)
      if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, 0))
      else {
        @Suppress("DEPRECATION")
        v.vibrate(pattern, 0)
      }
    }
  }

  private fun stopRinging() {
    try {
      ringtone?.stop()
    } catch (_: Exception) {
    }
    ringtone = null
    vibrator()?.cancel()
  }

  private fun stopRingback() {
    try {
      tone?.stopTone()
      tone?.release()
    } catch (_: Exception) {
    }
    tone = null
  }

  private fun vibrator(): Vibrator? =
    if (Build.VERSION.SDK_INT >= 31) {
      (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

  // ---------------------------------------------------------------- the screen at the ear

  private fun setProximity(on: Boolean) {
    if (on) {
      if (proximity?.isHeld == true) return
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
      if (!pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
      proximity = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "kayf:call").apply {
        setReferenceCounted(false)
        acquire(4 * 60 * 60 * 1000L)
      }
    } else {
      try {
        if (proximity?.isHeld == true) proximity?.release()
      } catch (_: Exception) {
      }
      proximity = null
    }
  }

  companion object {
    fun ensureCallsChannel(ctx: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel("calls") != null) return
      val ch = NotificationChannel("calls", "المكالمات", NotificationManager.IMPORTANCE_HIGH).apply {
        setSound(
          RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 800, 800, 800, 800, 800)
        lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      }
      nm.createNotificationChannel(ch)
    }
  }
}
