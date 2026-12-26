package expo.modules.kayfcall

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Call pushes (data only): «مكالمة من …» rings, «call_end» stops it. */
class CallPushReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val b = intent.extras ?: return
    when (b.getString("kayf")) {
      "call" -> IncomingCall.Call.from(b)?.let {
        val pending = goAsync()
        IncomingCall.ring(ctx.applicationContext, it) { pending.finish() }
      }
      "call_end" -> b.getString("kayf_id")?.let { IncomingCall.stop(ctx.applicationContext, it) }
    }
  }
}

class CallDeclineReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val call = IncomingCall.Call.from(intent.extras) ?: return
    val pending = goAsync()
    IncomingCall.decline(ctx.applicationContext, call) { pending.finish() }
  }
}
