package com.leonsilicon.zami.shell

import android.content.Context
import java.io.File
import java.io.IOException

/**
 * The page the next launch opens on (launch-frame.ts): a copy of the app's DOM, as JSON,
 * which the page saves as the app is left. It's kept in a file and served from it
 * ([ZamiWebApp]), so nothing holds it while the app runs.
 */
object ZamiLaunchPage {
  /** In the caches: it's a copy of the screen, which the app draws again without it. */
  private fun file(context: Context) = File(File(context.cacheDir, "zami-launch"), "page.json")

  /** The page, or null without one. A write that has begun is waited for. */
  @Synchronized
  fun read(context: Context): ByteArray? = try {
    file(context).readBytes().takeIf { it.isNotEmpty() }
  } catch (error: IOException) {
    null
  }

  /** Keeps [page]; null forgets the one that's kept. */
  @Synchronized
  fun write(context: Context, page: String?) {
    val file = file(context)
    if (page == null) {
      file.delete()
      return
    }
    file.parentFile?.mkdirs()
    // (Whole or not at all: half a page wouldn't be a script.)
    val temporary = File(file.path + ".tmp")
    temporary.writeText(page)
    if (!temporary.renameTo(file)) throw IOException("Couldn't replace ${file.path}")
  }
}
