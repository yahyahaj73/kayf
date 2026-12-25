package expo.modules.kayfcall

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Where a call is heard. A connected headset (wire, USB, Bluetooth, hearing aid)
 * always comes first, the last one connected before the others; without one the
 * earpiece for voice and the speaker for video. The person can pick another at
 * any time. Works from Android 10 (and below); no permission.
 */
class CallAudio(private val ctx: Context, private val changed: (Map<String, Any>) -> Unit) {
  private val audio: AudioManager get() = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val main = Handler(Looper.getMainLooper())

  private var running = false
  private var video = false
  /** What the person picked; forgotten when a headset comes or the picked one goes. */
  private var choice: String? = null
  /** The headset connected last. */
  private var latest: String? = null
  private var known = emptySet<String>()
  var kind = EARPIECE
    private set

  private val devices = object : AudioDeviceCallback() {
    // Also called once by Android with everything already there: `known` tells them apart.
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = refresh()
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = refresh()
  }

  @Synchronized
  fun start() {
    if (!running) {
      running = true
      known = headsets().keys
      audio.registerAudioDeviceCallback(devices, main)
    }
    video = false
    choice = null
    latest = null
    apply()
  }

  /** The camera is on: the speaker, unless a headset is connected. */
  @Synchronized
  fun video(): Boolean {
    video = true
    if (choice == EARPIECE) choice = null
    if (running) apply()
    return kind == SPEAKER
  }

  @Synchronized
  fun pick(kind: String) {
    choice = kind
    if (running) apply()
  }

  @Synchronized
  fun stop() {
    if (running) audio.unregisterAudioDeviceCallback(devices)
    running = false
    val a = audio
    if (Build.VERSION.SDK_INT >= 31) {
      a.clearCommunicationDevice()
    } else {
      @Suppress("DEPRECATION")
      run {
        sco(a, false)
        a.isSpeakerphoneOn = false
      }
    }
    kind = EARPIECE
  }

  @Synchronized
  private fun refresh() {
    if (!running) return
    val now = headsets().keys
    val came = now - known
    if (came.isNotEmpty()) {
      latest = came.first()
      choice = null
    }
    if (choice != null && choice != SPEAKER && choice != EARPIECE && choice !in now) choice = null
    if (now != known) {
      known = now
      apply()
    }
  }

  private fun apply() {
    val headsets = headsets()
    val want = choice?.takeIf { it == SPEAKER || it == EARPIECE || it in headsets }
      ?: latest?.takeIf { it in headsets }
      ?: headsets.keys.firstOrNull()
      ?: if (video) SPEAKER else EARPIECE
    use(want)
    kind = want
    val names = mutableListOf(mapOf("kind" to EARPIECE, "name" to ""), mapOf("kind" to SPEAKER, "name" to ""))
    headsets.forEach { (k, name) -> names += mapOf("kind" to k, "name" to name) }
    changed(mapOf("kind" to want, "options" to names))
  }

  /** What is connected: kind → its name, Bluetooth first. */
  private fun headsets(): Map<String, String> {
    val all = if (Build.VERSION.SDK_INT >= 31) {
      audio.availableCommunicationDevices
    } else {
      audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    }
    val out = linkedMapOf<String, String>()
    for (k in listOf(BLUETOOTH, WIRED)) {
      all.firstOrNull { kindOf(it.type) == k }?.let { out[k] = it.productName?.toString().orEmpty() }
    }
    return out
  }

  private fun use(want: String) {
    val a = audio
    if (Build.VERSION.SDK_INT >= 31) {
      val d = a.availableCommunicationDevices.firstOrNull { kindOf(it.type) == want }
      if (d != null) a.setCommunicationDevice(d) else a.clearCommunicationDevice()
      return
    }
    @Suppress("DEPRECATION")
    run {
      sco(a, want == BLUETOOTH)
      a.isSpeakerphoneOn = want == SPEAKER
      // A wire is used by itself while the speaker is off.
    }
  }

  /** Android 11 and older: Bluetooth sound for calls is switched on by hand. */
  @Suppress("DEPRECATION")
  private fun sco(a: AudioManager, on: Boolean) {
    if (on == a.isBluetoothScoOn && !on) return
    try {
      if (on) {
        a.startBluetoothSco()
        a.isBluetoothScoOn = true
      } else {
        a.isBluetoothScoOn = false
        a.stopBluetoothSco()
      }
    } catch (_: Exception) {
      // This phone's Bluetooth refused: the call stays on the phone itself.
    }
  }

  companion object {
    const val EARPIECE = "earpiece"
    const val SPEAKER = "speaker"
    const val WIRED = "wired"
    const val BLUETOOTH = "bluetooth"

    fun kindOf(type: Int): String? = when (type) {
      AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> EARPIECE
      AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> SPEAKER
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
      AudioDeviceInfo.TYPE_BLE_HEADSET,
      AudioDeviceInfo.TYPE_HEARING_AID -> BLUETOOTH
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET,
      AudioDeviceInfo.TYPE_USB_DEVICE -> WIRED
      else -> null
    }
  }
}
