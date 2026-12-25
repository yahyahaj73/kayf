package expo.modules.kayfcall

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * «مكالمة جارية مع …»: a foreground service (type microphone) so Android keeps
 * the call's microphone working in the background or with the screen off.
 * Runs only while a call is connected. Tapping it opens the app.
 */
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val name = intent?.getStringExtra("name").orEmpty()
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "مكالمة جارية", NotificationManager.IMPORTANCE_LOW).apply {
          setShowBadge(false)
        },
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
      .takeIf { it != 0 } ?: android.R.drawable.sym_call_outgoing
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    val n = builder
      .setSmallIcon(icon)
      .setContentTitle("كيف")
      .setContentText(if (name.isNotEmpty()) "مكالمة جارية مع $name" else "مكالمة جارية")
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_CALL)
      .apply { open?.let { setContentIntent(it) } }
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      } else {
        startForeground(ID, n)
      }
    } catch (_: Exception) {
      // Started from the background (Android 14+ refuses): the call still works in the app.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  companion object {
    const val CHANNEL = "ongoing_call"
    const val ID = 4207
  }
}
