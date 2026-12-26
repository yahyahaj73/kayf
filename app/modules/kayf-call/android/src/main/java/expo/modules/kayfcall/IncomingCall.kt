package expo.modules.kayfcall

import android.app.Activity
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * An incoming call while the app is closed or in the background: one ringing
 * notification that Android turns into the full-screen IncomingCallActivity
 * when the phone is locked. The app itself only starts when it is answered.
 */
object IncomingCall {
  const val NOTIFICATION = 4208
  private const val RING_MS = 45_000L
  private const val PREFS = "kayf-call"

  /** Set by the activity listener: while the app is open, it rings by itself. */
  @Volatile var appVisible = false
  /** A call is connected: the app answers «busy» over its live connection. */
  @Volatile var inCall = false
  /** Answered from the notification / lock screen; the app picks it up. */
  @Volatile private var answered: Answer? = null
  /** Just answered: the app must not start ringing again while it picks the call up. */
  @Volatile var answeredAt = 0L
    private set
  @Volatile private var ringing: String? = null
  @Volatile private var ringingTo = ""
  /** The account that is open in the app (a phone may hold two). */
  @Volatile private var account: String? = null
  private val ended = ArrayDeque<String>()
  var onAnswer: (() -> Unit)? = null

  data class Answer(val id: String, val video: Boolean, val to: String, val at: Long)

  data class Call(val id: String, val name: String, val video: Boolean, val group: Boolean, val decline: String,
    /** The account that is called, and its name when the phone holds two. */
    val to: String, val toName: String,
  ) {
    fun into(i: Intent): Intent = i
      .putExtra("kayf_id", id)
      .putExtra("kayf_name", name)
      .putExtra("kayf_video", if (video) "1" else "0")
      .putExtra("kayf_group", if (group) "1" else "0")
      .putExtra("kayf_decline", decline)
      .putExtra("kayf_to", to)
      .putExtra("kayf_account", toName)

    val title: String
      get() = plain + if (toName.isEmpty()) "" else " \u2190 $toName"

    private val plain: String
      get() = when {
        group -> "$name يدعوك إلى مكالمة جماعية"
        video -> "مكالمة فيديو واردة"
        else -> "مكالمة صوتية واردة"
      }

    companion object {
      fun from(b: Bundle?): Call? {
        val id = b?.getString("kayf_id") ?: return null
        if (!Regex("[A-Za-z0-9_-]{8,64}").matches(id)) return null
        return Call(
          id,
          b.getString("kayf_name").orEmpty().take(80),
          b.getString("kayf_video") == "1",
          b.getString("kayf_group") == "1",
          b.getString("kayf_decline").orEmpty(),
          b.getString("kayf_to").orEmpty(),
          b.getString("kayf_account").orEmpty().take(80),
        )
      }
    }
  }

  // ---------------------------------------------------------------- ringing

  /** `done` once the caller was told that it rings here. */
  fun ring(ctx: Context, call: Call, done: () -> Unit = {}) {
    // The open app rings by itself, for the account that is open in it.
    val here = call.to.isEmpty() || account == null || call.to == account
    if ((appVisible && here) || inCall || synchronized(ended) { call.id in ended }) return done()
    KayfCallModule.ensureCallsChannel(ctx)
    ringing = call.id
    ringingTo = call.to
    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val full = PendingIntent.getActivity(
      ctx,
      1,
      call.into(Intent(ctx, IncomingCallActivity::class.java)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      flags,
    )
    val answer = answerIntent(ctx, call, call.video)?.let { PendingIntent.getActivity(ctx, 2, it, flags) } ?: full
    val decline = PendingIntent.getBroadcast(
      ctx,
      3,
      call.into(Intent(ctx, CallDeclineReceiver::class.java)),
      flags,
    )
    val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName)
      .takeIf { it != 0 } ?: android.R.drawable.sym_call_incoming
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, "calls") else Notification.Builder(ctx)
    b.setSmallIcon(icon)
      .setContentTitle(call.name)
      .setContentText(call.title)
      .setCategory(Notification.CATEGORY_CALL)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(full)
      .setFullScreenIntent(full, true)
    if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(RING_MS)
    if (Build.VERSION.SDK_INT >= 31) {
      val who = Person.Builder().setName(call.name.ifEmpty { "كيف" }).setImportant(true).build()
      b.setStyle(Notification.CallStyle.forIncomingCall(who, decline, answer).setIsVideo(call.video))
    } else {
      @Suppress("DEPRECATION")
      b.addAction(0, "رفض", decline).addAction(0, "رد", answer)
    }
    val n = b.build()
    n.flags = n.flags or Notification.FLAG_INSISTENT // keeps ringing until answered
    try {
      manager(ctx).notify(NOTIFICATION, n)
    } catch (_: Exception) {
      return done()
    }
    // Notifications are off: nothing rings, so nothing is said.
    if (!manager(ctx).areNotificationsEnabled()) return done()
    tell(ctx, "ringing", call, done)
  }

  /** Stops the ringing (one call, or whatever rings). */
  fun stop(ctx: Context, id: String? = null) {
    if (id != null) {
      synchronized(ended) {
        ended.addLast(id)
        while (ended.size > 20) ended.removeFirst()
      }
      if (ringing != null && ringing != id) return
    }
    ringing = null
    manager(ctx).cancel(NOTIFICATION)
    IncomingCallActivity.close()
  }

  private fun manager(ctx: Context) = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  // ---------------------------------------------------------------- answer / decline

  fun answerIntent(ctx: Context, call: Call, video: Boolean): Intent? =
    ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      ?.putExtra("kayf_answer", call.id)
      ?.putExtra("kayf_answer_video", video)

  /** The app was opened by «رد»: remember it, and show over the lock screen for this call. */
  fun opened(activity: Activity, intent: Intent?) {
    val id = intent?.getStringExtra("kayf_answer") ?: return
    intent.removeExtra("kayf_answer") // not again when the activity is recreated
    // Only a call that is ringing here right now (another app can't make us answer).
    if (id != ringing) return
    answered = Answer(id, intent.getBooleanExtra("kayf_answer_video", false), ringingTo, System.currentTimeMillis())
    answeredAt = System.currentTimeMillis()
    stop(activity)
    val lock = activity.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    if (lock.isKeyguardLocked) overLock(activity, true)
    onAnswer?.invoke()
  }

  fun takeAnswer(): Answer? {
    val a = answered
    answered = null
    return a?.takeIf { System.currentTimeMillis() - it.at < RING_MS }
  }

  /** Answered for the other account: given back, taken again after the app restarts in it. */
  fun returnAnswer(id: String, video: Boolean, to: String) {
    answered = Answer(id, video, to, answeredAt)
  }

  /** The app opened this account; from now on it rings for it by itself. */
  fun setAccount(ctx: Context, id: String) {
    account = id
    if (appVisible && ringing != null && ringingTo == id) stop(ctx)
  }

  private var over: WeakReference<Activity>? = null

  /** The app's window above the lock screen: only while the answered call is on screen. */
  fun overLock(activity: Activity?, on: Boolean) {
    val a = activity ?: over?.get() ?: return
    over = if (on) WeakReference(a) else null
    a.runOnUiThread {
      if (Build.VERSION.SDK_INT >= 27) {
        a.setShowWhenLocked(on)
        a.setTurnScreenOn(on)
      } else {
        @Suppress("DEPRECATION")
        val f = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        if (on) a.window.addFlags(f) else a.window.clearFlags(f)
      }
    }
  }

  val isOverLock get() = over?.get() != null

  fun setApi(ctx: Context, url: String) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("api", url).apply()
  }

  fun decline(ctx: Context, call: Call, done: () -> Unit = {}) {
    stop(ctx, call.id)
    tell(ctx, "decline", call, done)
  }

  /** Tells the server with the one-time secret of this ring: «ringing» or «decline». */
  private fun tell(ctx: Context, what: String, call: Call, done: () -> Unit) {
    val api = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("api", null)
    if (api == null || !api.startsWith("https://")) return done()
    Thread {
      try {
        val c = URL("$api/api/calls/$what").openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.connectTimeout = 4500
        c.readTimeout = 4500
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        val body = JSONObject().put("callId", call.id).put("token", call.decline).toString()
        c.outputStream.use { it.write(body.toByteArray()) }
        c.responseCode
        c.disconnect()
      } catch (_: Exception) {
        // No network: the caller's phone gives up by itself after 45 s.
      } finally {
        done()
      }
    }.start()
  }
}
