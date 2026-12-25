package expo.modules.kayfplace

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors

/**
 * «موقع مباشر»: while something is shared, a notification says so (with «إيقاف»)
 * and the place goes to the server, also with the app closed. Each share has its
 * own secret, good for that one message only. It ends by itself at its time, with
 * «إيقاف», or when the server says it is over.
 */
class LiveService : Service() {
  private class Share(val url: String, val token: String, val until: Long)

  private val shares = LinkedHashMap<String, Share>()
  private val main = Handler(Looper.getMainLooper())
  private val net = Executors.newSingleThreadExecutor()
  private var fixes: Fixes? = null
  private var last: Location? = null
  private var sent: Location? = null
  private var sentAt = 0L
  @Volatile private var busy = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val id = intent?.getStringExtra("id")
    when (intent?.action) {
      START -> {
        val url = intent.getStringExtra("url")
        val token = intent.getStringExtra("token")
        // Told by Android to show the notification at once, whatever happens next.
        if (!show()) return START_NOT_STICKY
        if (id != null && url != null && token != null) {
          shares[id] = Share(url, token, intent.getLongExtra("until", 0))
          begin()
        }
      }
      STOP -> {
        // From the app: it has told the server already.
        if (id != null) shares.remove(id)
      }
      STOP_ALL -> {
        val all = shares.values.toList()
        shares.clear()
        for (s in all) net.execute { post(s, """{"token":"${s.token}","stop":true}""") }
      }
    }
    if (shares.isEmpty()) end()
    return START_NOT_STICKY
  }

  private fun begin() {
    if (fixes != null) return
    fixes = Fixes(this) { at ->
      if (Fixes.better(at, last)) last = at
      tick()
    }.also { it.start(EVERY_MS, 0f) }
    main.postDelayed(beat, EVERY_MS)
  }

  /** Also without moving: «تحدّث قبل …» stays true, and finished shares are closed. */
  private val beat = object : Runnable {
    override fun run() {
      tick()
      if (shares.isNotEmpty()) main.postDelayed(this, EVERY_MS)
    }
  }

  private fun tick() {
    val now = System.currentTimeMillis()
    if (shares.values.removeAll { it.until <= now } && shares.isEmpty()) return end()
    val at = last ?: return
    val since = now - sentAt
    val moved = sent?.let { it.distanceTo(at) > MOVED_M } ?: true
    if (busy || since < EVERY_MS || (!moved && since < STILL_MS)) return
    busy = true
    sent = at
    sentAt = now
    val body = String.format(
      Locale.US,
      """"lat":%.6f,"lng":%.6f,"acc":%d}""",
      at.latitude, at.longitude, Math.round(at.accuracy),
    )
    val list = shares.toMap()
    val awake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kayf:place")
    awake.acquire(40_000)
    net.execute {
      val over = list.filter { (_, s) -> post(s, """{"token":"${s.token}",$body""") == 410 }.keys
      if (awake.isHeld) awake.release()
      main.post {
        busy = false
        over.forEach { shares.remove(it) }
        if (shares.isEmpty()) end()
      }
    }
  }

  /** The server's answer, or 0 without internet (the next one tries again). */
  private fun post(s: Share, json: String): Int = try {
    val c = URL(s.url).openConnection() as HttpURLConnection
    try {
      c.requestMethod = "POST"
      c.connectTimeout = 15_000
      c.readTimeout = 20_000
      c.doOutput = true
      c.setRequestProperty("Content-Type", "application/json")
      c.outputStream.use { it.write(json.toByteArray()) }
      c.responseCode
    } finally {
      c.disconnect()
    }
  } catch (_: Exception) {
    0
  }

  private fun end() {
    fixes?.stop()
    fixes = null
    main.removeCallbacks(beat)
    last = null
    sent = null
    sentAt = 0
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
    stopSelf()
  }

  override fun onDestroy() {
    fixes?.stop()
    main.removeCallbacksAndMessages(null)
    net.shutdown() // what is waiting («stop») is still sent
    super.onDestroy()
  }

  private fun show(): Boolean {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "الموقع المباشر", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
      )
    }
    val pending = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, pending) }
    val stop = PendingIntent.getService(this, 1, Intent(this, LiveService::class.java).setAction(STOP_ALL), pending)
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
      .takeIf { it != 0 } ?: android.R.drawable.ic_menu_mylocation
    @Suppress("DEPRECATION")
    val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this))
      .setSmallIcon(icon)
      .setContentTitle("تشارك موقعك المباشر")
      .setContentText("صديقك يشوف مكانك وأنت تتحرك")
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_SERVICE)
      .addAction(Notification.Action.Builder(null, "إيقاف", stop).build())
      .apply { open?.let { setContentIntent(it) } }
      .build()
    return try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      else startForeground(ID, n)
      true
    } catch (_: Exception) {
      // No permission any more, or not started from the app.
      stopSelf()
      false
    }
  }

  companion object {
    private const val CHANNEL = "live_place"
    private const val ID = 4811
    private const val START = "kayf.place.START"
    private const val STOP = "kayf.place.STOP"
    private const val STOP_ALL = "kayf.place.STOP_ALL"
    private const val EVERY_MS = 10_000L
    private const val STILL_MS = 60_000L
    private const val MOVED_M = 10f

    fun start(ctx: Context, id: String, url: String, token: String, until: Long) {
      val i = Intent(ctx, LiveService::class.java).setAction(START)
        .putExtra("id", id).putExtra("url", url).putExtra("token", token).putExtra("until", until)
      if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
    }

    fun stop(ctx: Context, id: String) {
      // Not running (or the app is in the background): nothing to tell it.
      runCatching { ctx.startService(Intent(ctx, LiveService::class.java).setAction(STOP).putExtra("id", id)) }
    }
  }
}
