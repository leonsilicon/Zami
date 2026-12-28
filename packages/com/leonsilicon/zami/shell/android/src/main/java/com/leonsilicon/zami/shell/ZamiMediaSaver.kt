package com.leonsilicon.zami.shell

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.annotation.RequiresApi
import java.io.File

/**
 * Saves a file the web app holds, as Zam's Android app does (its MediaSaverPlugin): to the
 * device's Downloads. Before Android 10 that needs a permission, so there it goes to the
 * app's own Downloads directory.
 */
object ZamiMediaSaver {
  fun save(context: Context, base64: String, name: String, mimeType: String) {
    val bytes = Base64.decode(base64, Base64.DEFAULT)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      saveToDownloads(context, bytes, name, mimeType)
    } else {
      saveToAppDownloads(context, bytes, name)
    }
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun saveToDownloads(context: Context, bytes: ByteArray, name: String, mimeType: String) {
    val resolver = context.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
      put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
      // Other apps don't see it until it's whole.
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val downloads = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val uri = checkNotNull(resolver.insert(downloads, values)) { "Downloads can't be written to" }
    try {
      checkNotNull(resolver.openOutputStream(uri)) { "The file can't be written to" }
        .use { it.write(bytes) }
      val whole = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
      resolver.update(uri, whole, null, null)
    } catch (error: Exception) {
      resolver.delete(uri, null, null)
      throw error
    }
  }

  private fun saveToAppDownloads(context: Context, bytes: ByteArray, name: String) {
    val directory = checkNotNull(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)) {
      "The device's storage isn't available"
    }
    val plain = File(directory, name)
    val file = generateSequence(1) { it + 1 }
      .map { File(directory, "${plain.nameWithoutExtension} ($it)${name.removePrefix(plain.nameWithoutExtension)}") }
      .let { numbered -> sequenceOf(plain) + numbered }
      .first { !it.exists() }
    file.writeBytes(bytes)
  }
}
