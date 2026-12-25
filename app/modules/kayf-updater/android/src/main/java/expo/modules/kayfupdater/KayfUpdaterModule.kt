package expo.modules.kayfupdater

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest

/**
 * Verifies and installs updates of this same app.
 *
 * Authenticity is checked in JS (SHA-256 + Ed25519 signature made by CI).
 * Here we only make sure the file is this app and newer; Android itself
 * refuses to install an update signed with a different key.
 *
 * Downloads run in Android's system DownloadManager, so they continue when the
 * app is closed, show the system download notification and resume after a lost
 * connection, with no extra permission. The finished file is then copied into
 * the app's private cache, and only that private copy is verified and installed.
 */
class KayfUpdaterModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("KayfUpdater")

    AsyncFunction("sha256File") Coroutine { fileUri: String ->
      withContext(Dispatchers.IO) { sha256Hex(fileFromUri(fileUri)) }
    }

    AsyncFunction("inspectApk") Coroutine { fileUri: String ->
      withContext(Dispatchers.IO) { inspect(fileFromUri(fileUri)) }
    }

    Function("canRequestPackageInstalls") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.packageManager.canRequestPackageInstalls()
      } else {
        true
      }
    }

    Function("openInstallPermissionSettings") {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
      } else {
        Intent(Settings.ACTION_SECURITY_SETTINGS)
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    // ---- background download (system DownloadManager) ----

    Function("startDownload") { url: String, authorization: String?, fileName: String, title: String ->
      requireSafeName(fileName)
      if (!url.startsWith("https://")) throw UpdaterException("BAD_URL", "Updates are downloaded over HTTPS only")
      val dir = downloadDir()
      File(dir, fileName).delete() // DownloadManager would otherwise pick another name
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(title)
        .setMimeType("application/vnd.android.package-archive")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalFilesDir(context, DOWNLOAD_SUBDIR, fileName)
        .setAllowedOverMetered(true)
        .setAllowedOverRoaming(true)
      if (!authorization.isNullOrEmpty()) request.addRequestHeader("Authorization", authorization)
      downloadManager().enqueue(request).toDouble()
    }

    Function("downloadStatus") { id: Double ->
      val cursor: android.database.Cursor? = downloadManager().query(DownloadManager.Query().setFilterById(id.toLong()))
      cursor?.use { c ->
        if (!c.moveToFirst()) {
          mapOf<String, Any?>("status" to "missing")
        } else {
        val status = when (c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))) {
          DownloadManager.STATUS_PENDING -> "pending"
          DownloadManager.STATUS_RUNNING -> "running"
          DownloadManager.STATUS_PAUSED -> "paused"
          DownloadManager.STATUS_SUCCESSFUL -> "successful"
          else -> "failed"
        }
        mapOf<String, Any?>(
          "status" to status,
          "downloaded" to c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)).toDouble(),
          "total" to c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)).toDouble(),
          "reason" to c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)).toDouble(),
        )
        }
      } ?: mapOf<String, Any?>("status" to "missing")
    }

    Function("cancelDownload") { id: Double ->
      downloadManager().remove(id.toLong()) // also deletes its file
      true
    }

    /** Moves a finished download into the private cache and returns the private file URI. */
    AsyncFunction("adoptDownload") Coroutine { id: Double, fileName: String ->
      requireSafeName(fileName)
      withContext(Dispatchers.IO) {
        val source = File(downloadDir(), fileName)
        if (!source.isFile) throw UpdaterException("NO_FILE", "The downloaded file was not found")
        val target = File(privateDir().apply { mkdirs() }, fileName)
        FileInputStream(source).use { input -> FileOutputStream(target).use { input.copyTo(it, 64 * 1024) } }
        downloadManager().remove(id.toLong())
        source.delete()
        Uri.fromFile(target).toString()
      }
    }

    /** Deletes every update file (both folders), except the private file named `keep`. */
    AsyncFunction("clearUpdateFiles") Coroutine { keep: String? ->
      withContext(Dispatchers.IO) {
        downloadDir().listFiles()?.forEach { it.delete() }
        privateDir().listFiles()?.forEach { if (it.name != keep) it.delete() }
        true
      }
    }

    AsyncFunction("installApk") Coroutine { fileUri: String ->
      val file = fileFromUri(fileUri)
      // Re-check right before handing the file to the system installer.
      val result = withContext(Dispatchers.IO) { inspect(file) }
      if (result["samePackage"] != true) throw UpdaterException("WRONG_PACKAGE", "The update is for another app")
      if (result["isNewer"] != true) throw UpdaterException("NOT_NEWER", "The update is not newer than the installed app")

      val uri = FileProvider.getUriForFile(context, "${context.packageName}.kayf.updates", file)
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      withContext(Dispatchers.Main) { context.startActivity(intent) }
      true
    }
  }

  // ---------------------------------------------------------------------------

  private fun fileFromUri(fileUri: String): File {
    val path = Uri.parse(fileUri).path ?: throw UpdaterException("BAD_PATH", "Invalid file path")
    val file = File(path).canonicalFile
    // Only files inside our own private updates folder are accepted.
    val allowed = privateDir().canonicalFile
    if (!file.path.startsWith(allowed.path + File.separator)) {
      throw UpdaterException("BAD_PATH", "The update must be in the updates folder")
    }
    if (!file.isFile) throw UpdaterException("NO_FILE", "The update file was not found")
    return file
  }

  private fun privateDir() = File(context.cacheDir, "kayf-updates")

  private fun downloadDir(): File =
    context.getExternalFilesDir(DOWNLOAD_SUBDIR) ?: throw UpdaterException("NO_STORAGE", "Storage is not available")

  private fun downloadManager() = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

  private fun requireSafeName(name: String) {
    if (!Regex("^[A-Za-z0-9._-]{1,80}\\.apk$").matches(name)) throw UpdaterException("BAD_PATH", "Invalid file name")
  }

  private fun sha256Hex(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    FileInputStream(file).use { input ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun inspect(file: File): Map<String, Any?> {
    val archive = archivePackageInfo(context.packageManager, file)
      ?: throw UpdaterException("BAD_APK", "The file is not a valid app")
    val installed = installedPackageInfo()
    return mapOf(
      "packageName" to archive.packageName,
      "versionCode" to versionCodeOf(archive).toDouble(),
      "installedVersionCode" to versionCodeOf(installed).toDouble(),
      "samePackage" to (archive.packageName == context.packageName),
      "isNewer" to (versionCodeOf(archive) > versionCodeOf(installed)),
    )
  }

  @Suppress("DEPRECATION")
  private fun archivePackageInfo(pm: PackageManager, file: File): PackageInfo? {
    val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(file.path, PackageManager.PackageInfoFlags.of(0L))
    } else {
      pm.getPackageArchiveInfo(file.path, 0)
    }
    info?.applicationInfo?.let {
      it.sourceDir = file.path
      it.publicSourceDir = file.path
    }
    return info
  }

  @Suppress("DEPRECATION")
  private fun installedPackageInfo(): PackageInfo {
    val pm = context.packageManager
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0L))
    } else {
      pm.getPackageInfo(context.packageName, 0)
    }
  }

  @Suppress("DEPRECATION")
  private fun versionCodeOf(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
}

private const val DOWNLOAD_SUBDIR = "kayf-updates"

class UpdaterException(code: String, message: String) : CodedException(code, message, null)
