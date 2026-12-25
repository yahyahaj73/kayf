package expo.modules.kayfmedia

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import com.facebook.react.uimanager.util.ReactFindViewUtil
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

class ComposeOptions : Record {
  /** The photo or video. */
  @Field var base: String = ""
  @Field var image: Boolean = false
  /** A photo with a sound becomes a video this long. */
  @Field var imageMs: Double = 10_000.0
  /** Key from holdOverlay: the text, stickers and drawing. */
  @Field var overlay: String? = null
  /** Width / height of what the person sees (the rest is cropped). Null: keep the whole picture. */
  @Field var aspect: Double? = null
  @Field var speed: Double = 1.0
  @Field var sound: String? = null
  @Field var soundStartMs: Double = 0.0
  /** Keep the video's own sound too. */
  @Field var keepAudio: Boolean = true
  /** Digital zoom while filming: ms, factor, ms, factor… (steps in time). */
  @Field var zoom: List<Double>? = null
}

/** On-device media tools: no network, no permissions, only the app's own files. */
class KayfMediaModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "no context", null)
  private val main = Handler(Looper.getMainLooper())
  private val work = Executors.newSingleThreadExecutor()

  /** Only files inside this app's private folders. */
  private fun input(uri: String): File {
    val f = File(Uri.parse(uri).path ?: "").canonicalFile
    val roots = listOf(ctx.cacheDir, ctx.filesDir).map { it.canonicalPath + File.separator }
    if (!f.isFile || roots.none { f.path.startsWith(it) }) throw CodedException("BAD_FILE", "only app files", null)
    return f
  }

  private fun output(ext: String) =
    File(File(ctx.cacheDir, "kayf-media").apply { mkdirs() }, "${UUID.randomUUID()}.$ext")

  /** Text / stickers / drawing, kept as pictures until the result is made (the screen may close first). */
  private val held = LinkedHashMap<String, Bitmap>()

  private fun hold(id: String): String {
    val root = appContext.currentActivity?.window?.decorView ?: error("no window")
    val view: View = ReactFindViewUtil.findView(root, id) ?: error("overlay not found")
    require(view.width > 0 && view.height > 0) { "overlay is empty" }
    // At least 2400 px on the long side, so text stays sharp on a full-size photo.
    val k = maxOf(1f, 2400f / maxOf(view.width, view.height))
    val bmp = Bitmap.createBitmap((view.width * k).toInt(), (view.height * k).toInt(), Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    c.scale(k, k)
    view.draw(c)
    val key = UUID.randomUUID().toString()
    synchronized(held) {
      held[key] = bmp
      while (held.size > 3) held.remove(held.keys.first())
    }
    return key
  }

  private fun overlay(key: String?): Bitmap? =
    key?.let { k -> synchronized(held) { held[k] } ?: error("overlay is gone") }

  private fun run(promise: Promise, code: String, block: () -> Any?) = work.execute {
    try {
      promise.resolve(block())
    } catch (e: Throwable) {
      promise.reject(CodedException(code, e.message ?: code, e))
    }
  }

  /** The strongest way first; the next one only when the phone's chip refuses. On the work thread. */
  private fun make(plans: List<VideoJob.Plan>, base: File, sound: File?, o: ComposeOptions, promise: Promise) {
    val plan = plans.first()
    // Media3 lays the picture over the video pixel by pixel: make it exactly this size.
    val top = overlay(o.overlay)?.let { Bitmap.createScaledBitmap(it, plan.size.width, plan.size.height, true) }
    val failed = { e: Throwable? ->
      if (plans.size > 1) {
        work.execute {
          try {
            make(plans.drop(1), base, sound, o, promise)
          } catch (e: Throwable) {
            promise.reject(CodedException("COMPOSE", e.message ?: "failed", e))
          }
        }
      } else {
        promise.reject(CodedException("COMPOSE", e?.message ?: "failed", e))
      }
    }
    main.post {
      try {
        VideoJob.start(ctx, base, sound, o, plan, top, output("mp4")) { r, e ->
          if (r != null) promise.resolve(r) else failed(e)
        }
      } catch (e: Throwable) {
        failed(e)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KayfMedia")

    /** Joins recordings one after the other and keeps start..end (ms) of the result. */
    AsyncFunction("cutAudio") { inputs: List<String>, startMs: Double, endMs: Double ->
      val out = output("m4a")
      val ms = AudioCut.run(inputs.map(::input), startMs.toLong(), endMs.toLong(), out)
      mapOf("uri" to Uri.fromFile(out).toString(), "durationMs" to ms.toDouble())
    }

    /** Keeps what the view with this nativeID shows now; returns a key for bakePhoto / compose. */
    AsyncFunction("holdOverlay") { id: String, promise: Promise ->
      main.post {
        try {
          promise.resolve(hold(id))
        } catch (e: Throwable) {
          promise.reject(CodedException("OVERLAY", e.message ?: "failed", e))
        }
      }
    }

    /** The photo as the person sees it (cropped to `aspect`), with the overlay drawn on it. */
    AsyncFunction("bakePhoto") { uri: String, key: String?, aspect: Double, maxSide: Int, promise: Promise ->
      run(promise, "BAKE") {
        val photo = Photos.load(input(uri), maxSide)
        val out = Photos.cropTo(photo, aspect)
        overlay(key)?.let { top ->
          Canvas(out).drawBitmap(top, null, Rect(0, 0, out.width, out.height), Paint(Paint.FILTER_BITMAP_FLAG))
        }
        val file = output("jpg")
        file.outputStream().use { out.compress(Bitmap.CompressFormat.JPEG, 94, it) }
        val r = mapOf("uri" to Uri.fromFile(file).toString(), "width" to out.width, "height" to out.height)
        out.recycle()
        r
      }
    }

    /** Digital zoom past what the camera gives: the middle of the photo, at least 1920 px long. */
    AsyncFunction("zoomPhoto") { uri: String, factor: Double, promise: Promise ->
      run(promise, "ZOOM") {
        val out = Photos.middle(input(uri), factor)
        val file = output("jpg")
        file.outputStream().use { out.compress(Bitmap.CompressFormat.JPEG, 94, it) }
        val r = mapOf("uri" to Uri.fromFile(file).toString(), "width" to out.width, "height" to out.height)
        out.recycle()
        r
      }
    }

    /** «ملصق مخصّص»: what was traced with the finger (points 0..1 of the seen picture), with a white edge. */
    AsyncFunction("cutSticker") { uri: String, points: List<Double>, aspect: Double, promise: Promise ->
      run(promise, "STICKER") {
        val seen = Photos.cropTo(Photos.load(input(uri), 2000), aspect)
        val cut = Photos.sticker(seen, points)
        seen.recycle()
        val dir = File(ctx.filesDir, "stickers").apply { mkdirs() }
        val file = File(dir, "${UUID.randomUUID()}.png")
        file.outputStream().use { cut.compress(Bitmap.CompressFormat.PNG, 100, it) }
        val r = mapOf("uri" to Uri.fromFile(file).toString(), "width" to cut.width, "height" to cut.height)
        cut.recycle()
        r
      }
    }

    /** Text / stickers / drawing, a sound and speed on a video (or a photo with a sound) → MP4. */
    AsyncFunction("compose") { o: ComposeOptions, promise: Promise ->
      val base = input(o.base)
      val sound = o.sound?.let(::input)
      work.execute {
        try {
          make(VideoJob.plans(base, o), base, sound, o, promise)
        } catch (e: Throwable) {
          promise.reject(CodedException("COMPOSE", e.message ?: "failed", e))
        }
      }
    }

    /** What a video really is (size, frames, codec), for the owner's camera report. */
    AsyncFunction("videoInfo") { uri: String, promise: Promise ->
      run(promise, "INFO") { Album.info(input(uri)) }
    }

    /** Android 10+: the phone's gallery without any permission. */
    Function("hasAlbum") { Album.supported }

    /** «ألبوم الكاميرا»: a copy in the phone's gallery (album «Kayf»), as it is. */
    AsyncFunction("saveToAlbum") { uri: String, mime: String, takenAt: Double, promise: Promise ->
      run(promise, "ALBUM") { Album.save(ctx, input(uri), mime, takenAt.toLong()) }
    }

    /** The sound of an audio or video file, start..start+length, as a small AAC file. */
    AsyncFunction("clipAudio") { uri: String, startMs: Double, lengthMs: Double, promise: Promise ->
      val f = input(uri)
      main.post {
        try {
          VideoJob.audio(ctx, f, startMs.toLong(), lengthMs.toLong(), output("m4a")) { r, e ->
            if (r != null) promise.resolve(r) else promise.reject(CodedException("AUDIO", e?.message ?: "failed", e))
          }
        } catch (e: Throwable) {
          promise.reject(CodedException("AUDIO", e.message ?: "failed", e))
        }
      }
    }

    /** The drawing: strokes as text, "color|width|x,y x,y…" separated by ";". */
    View(StrokesView::class) {
      Prop("done") { v: StrokesView, s: String -> v.setDone(s) }
      Prop("live") { v: StrokesView, s: String -> v.setLive(s) }
    }
  }
}
