package expo.modules.kayfmedia

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Joins / trims AAC recordings by copying their packets (about 21 ms each), so
 * it is instant and loses no quality. All inputs come from our own recorder
 * with the same settings.
 */
object AudioCut {
  fun run(inputs: List<File>, startMs: Long, endMs: Long, out: File): Long {
    require(inputs.isNotEmpty()) { "nothing to join" }
    val startUs = startMs * 1000
    val endUs = if (endMs <= 0) Long.MAX_VALUE else endMs * 1000
    val muxer = MediaMuxer(out.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    var track = -1
    var offsetUs = 0L // where this input begins on the joined timeline
    var firstUs = -1L
    var lastUs = 0L
    val buffer = ByteBuffer.allocate(256 * 1024)
    val info = MediaCodec.BufferInfo()
    var ok = false
    try {
      for (file in inputs) {
        val x = MediaExtractor()
        try {
          x.setDataSource(file.path)
          val i = (0 until x.trackCount).firstOrNull {
            x.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
          } ?: continue
          val format = x.getTrackFormat(i)
          x.selectTrack(i)
          if (track < 0) {
            track = muxer.addTrack(format)
            muxer.start()
          }
          val packetUs = 1024L * 1_000_000 / format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          var base = -1L
          var end = offsetUs
          while (true) {
            val size = x.readSampleData(buffer, 0)
            if (size < 0) break
            if (base < 0) base = x.sampleTime
            val at = offsetUs + (x.sampleTime - base)
            end = at + packetUs
            if (at >= startUs && at < endUs) {
              if (firstUs < 0) firstUs = at
              info.set(0, size, at - firstUs, MediaCodec.BUFFER_FLAG_KEY_FRAME)
              muxer.writeSampleData(track, buffer, info)
              lastUs = end
            }
            x.advance()
          }
          offsetUs = end
        } finally {
          x.release()
        }
      }
      if (firstUs < 0) throw IllegalStateException("nothing left after the cut")
      ok = true
    } finally {
      try {
        if (track >= 0 && firstUs >= 0) muxer.stop()
      } finally {
        muxer.release()
        if (!ok) out.delete()
      }
    }
    return (lastUs - firstUs) / 1000
  }
}
