package expo.modules.kayfupdater

import androidx.core.content.FileProvider

/** Own subclass so it never clashes with another library's FileProvider. */
class UpdateFileProvider : FileProvider()
