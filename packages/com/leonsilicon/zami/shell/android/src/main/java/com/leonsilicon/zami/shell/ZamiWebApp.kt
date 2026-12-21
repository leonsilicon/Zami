package com.leonsilicon.zami.shell

import android.content.Context
import android.content.res.AssetManager
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.reactnativecommunity.webview.RNCWebViewClient
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.io.SequenceInputStream
import java.util.Collections
import java.util.UUID

/**
 * Zam's web app, bundled in the app's assets as `zami-web/`, served at https://localhost:
 * the origin Zam's own Android app (Capacitor) uses, a secure context with its own storage.
 *
 * react-native-webview's WebViewClient asks [RNCWebViewClient.requestInterceptor] about each
 * request before the network (patches/react-native-webview); this answers the ones for that
 * origin. Paths that aren't files get index.html, as SvelteKit's static adapter expects, and
 * every HTML page loads two scripts before its own: `/__zami/start.js` (the shell's bootstrap)
 * and `/__zami/launch.js` (the launch frame, called with the page the app last saved: see
 * [ZamiLaunchPage]).
 *
 * Any frame in the web view can load a script from here, whatever its origin: a room's widget
 * too. The launch page holds names and messages, so launch.js has it only for the page it was
 * linked from: each page gets a ticket of its own in the link, good for one request.
 */
object ZamiWebApp : RNCWebViewClient.RequestInterceptor {
  const val ORIGIN = "https://localhost"
  private const val HOST = "localhost"
  private const val ROOT = "zami-web"
  private const val START_SCRIPT_PATH = "/__zami/start.js"
  private const val LAUNCH_SCRIPT_PATH = "/__zami/launch.js"

  /** Pages that haven't asked for their launch page yet: more than are ever loading at once. */
  private const val MAX_TICKETS = 4

  /**
   * What the app's pages run before their own code: the bootstrap, and the function that
   * draws a launch page.
   */
  class Scripts(val start: ByteArray, val launch: ByteArray)

  private val TYPES = mapOf(
    "html" to "text/html",
    "js" to "text/javascript",
    "mjs" to "text/javascript",
    "css" to "text/css",
    "json" to "application/json",
    "webmanifest" to "application/manifest+json",
    "wasm" to "application/wasm",
    "svg" to "image/svg+xml",
    "txt" to "text/plain",
    "map" to "application/json",
  )

  @Volatile var scripts: Scripts? = null
  @Volatile private var context: Context? = null
  private val tickets = ArrayDeque<String>()

  private fun issueTicket(): String = UUID.randomUUID().toString().also { ticket ->
    synchronized(tickets) {
      tickets.addLast(ticket)
      if (tickets.size > MAX_TICKETS) tickets.removeFirst()
    }
  }

  private fun redeem(ticket: String?): Boolean =
    ticket != null && synchronized(tickets) { tickets.remove(ticket) }

  fun install(context: Context) {
    if (this.context != null) return
    this.context = context
    RNCWebViewClient.requestInterceptor = this
  }

  fun available(): Boolean = open("$ROOT/index.html")?.use { true } ?: false

  override fun intercept(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    val url = request.url
    if (url.scheme != "https" || url.host != HOST) return null
    val path = url.path?.takeIf { it.isNotEmpty() } ?: "/"
    if (path == START_SCRIPT_PATH) return script(scripts?.start?.inputStream())
    if (path == LAUNCH_SCRIPT_PATH) {
      val page = if (redeem(url.query)) context?.let { ZamiLaunchPage.read(it) } else null
      return script(scripts?.launch?.let { launchScript(it, page) })
    }
    val (file, stream) = resolve(path, request)
      ?: return response("text/plain", "Not found".byteInputStream(), 404, "Not Found")
    val type = contentType(file)
    if (type == "text/html" && scripts != null) {
      val html = stream.use { it.readBytes().toString(Charsets.UTF_8) }
      // (Its ticket is good once.)
      return response(
        type,
        ByteArrayInputStream(withScripts(html, issueTicket()).toByteArray()),
        cacheControl = "no-store",
      )
    }
    return response(type, stream)
  }

  /** The asset for [path]: the file itself, a directory's index.html, or (for a page) index.html. */
  private fun resolve(path: String, request: WebResourceRequest): Pair<String, InputStream>? {
    val relative = path.trim('/')
    if (relative.split('/').any { it == ".." }) return null
    val accept = request.requestHeaders["Accept"] ?: request.requestHeaders["accept"]
    val isPage = request.isForMainFrame || accept?.contains("text/html") == true
    return sequenceOf(
      relative.takeIf { it.isNotEmpty() && !path.endsWith('/') },
      if (relative.isEmpty()) "index.html" else "$relative/index.html",
      "index.html".takeIf { isPage },
    ).filterNotNull().firstNotNullOfOrNull { name -> open("$ROOT/$name")?.let { name to it } }
  }

  /** (A directory can't be opened, so it isn't one of the files.) */
  private fun open(path: String): InputStream? =
    try {
      context?.assets?.open(path, AssetManager.ACCESS_STREAMING)
    } catch (_: IOException) {
      null
    }

  /**
   * [launch] called with a launch page, or with null. JSON is a JavaScript expression, so it
   * goes in as it is.
   */
  private fun launchScript(launch: ByteArray, page: ByteArray?): InputStream {
    val parts =
      listOf(launch, "(".toByteArray(), page ?: "null".toByteArray(), ");".toByteArray())
    return SequenceInputStream(Collections.enumeration(parts.map { it.inputStream() }))
  }

  private fun script(body: InputStream?) =
    response("text/javascript", body ?: ByteArrayInputStream(ByteArray(0)), cacheControl = "no-store")

  private fun contentType(path: String): String {
    val ext = path.substringAfterLast('.', "").lowercase()
    return TYPES[ext] ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
  }

  private fun withScripts(html: String, ticket: String): String {
    val tags =
      "<script src=\"$START_SCRIPT_PATH\"></script><script src=\"$LAUNCH_SCRIPT_PATH?$ticket\"></script>"
    val head = Regex("<head>", RegexOption.IGNORE_CASE).find(html) ?: return tags + html
    return html.substring(0, head.range.last + 1) + tags + html.substring(head.range.last + 1)
  }

  private fun response(
    type: String,
    body: InputStream,
    status: Int = 200,
    reason: String = "OK",
    cacheControl: String = "no-cache",
  ): WebResourceResponse {
    val textual = type.startsWith("text/") || type == "application/json" || type == "application/manifest+json"
    return WebResourceResponse(
      type,
      if (textual) "utf-8" else null,
      status,
      reason,
      mapOf("Cache-Control" to cacheControl, "Access-Control-Allow-Origin" to ORIGIN),
      body,
    )
  }
}
