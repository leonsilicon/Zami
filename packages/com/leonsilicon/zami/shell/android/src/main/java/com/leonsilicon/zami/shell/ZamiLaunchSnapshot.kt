package com.leonsilicon.zami.shell

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

/** What the page shows when the shell takes a picture of it (launch-snapshot.ts). */
class ZamiLaunchView : Record {
  /** Names what the page shows (an account's room): a picture of the same thing stands in for it. */
  @Field var key: String = ""

  /** Whether the page is all of what a launch opens on, not just its chrome. */
  @Field var whole: Boolean = false

  /** Whether the window shows the page as a launch does: not over a keyboard. */
  @Field var shown: Boolean = false

  /** Names how the app looks (its theme): a picture of another look is forgotten. */
  @Field var look: String = ""

  /** The top of the web view and of the page's chrome, from the top of the window (dp). */
  @Field var contentTop: Double = 0.0

  @Field var chromeTop: Double? = null

  /** The page's colour (0xAARRGGBB), which stands in for what a picture doesn't show. */
  @Field var background: Double = 0.0
}

/**
 * A picture of the app's window as a launch opens on it, shown from the launch's first
 * frame: before React Native has started, and so before there's a web view for the launch
 * frame to be drawn in (launch-frame.ts). The shell takes one whenever the page saves what
 * the next launch opens on, and takes it off once the web view has painted the same thing.
 *
 * A picture whose page has since changed keeps its chrome: what's above the web view and
 * what's below `chromeTop` (the tab bar) is shown, over the page's colour.
 */
object ZamiLaunchSnapshot {
  private class Info(
    val key: String,
    val look: String,
    val whole: Boolean,
    /** Pixels from the top of the window. */
    val contentTop: Int,
    val chromeTop: Int?,
    val background: Int,
    val width: Int,
    val height: Int,
  ) {
    fun json(): String = JSONObject()
      .put("key", key)
      .put("look", look)
      .put("whole", whole)
      .put("contentTop", contentTop)
      .put("chromeTop", chromeTop ?: JSONObject.NULL)
      .put("background", background)
      .put("width", width)
      .put("height", height)
      .toString()

    fun copy(whole: Boolean) = Info(key, look, whole, contentTop, chromeTop, background, width, height)

    companion object {
      fun parse(text: String): Info? = try {
        val json = JSONObject(text)
        Info(
          json.getString("key"),
          json.getString("look"),
          json.getBoolean("whole"),
          json.getInt("contentTop"),
          if (json.isNull("chromeTop")) null else json.getInt("chromeTop"),
          json.getInt("background"),
          json.getInt("width"),
          json.getInt("height"),
        )
      } catch (error: Exception) {
        null
      }
    }
  }

  /** A launch shows the picture no longer than this: the shell takes it off long before. */
  private const val TIMEOUT_MS = 8000L

  /** How old a picture taken as the app was left may be when the page's save arrives. */
  private const val PENDING_AGE_MS = 5000L

  /** How long taking the picture off waits for the web view to show what it has drawn. */
  private const val PRESENTATION_TIMEOUT_MS = 1000L

  private val main = Handler(Looper.getMainLooper())

  /** The files are read and written in order, off the main thread (but for a launch's read). */
  private val files = Executors.newSingleThreadExecutor()

  private var overlay: WeakReference<View>? = null
  private var hiding = false
  private var resumed = false

  /** The window as the app was left, for a page saved once it's in the background. */
  private var pending: Pair<Bitmap, Long>? = null

  /** In the caches: it's a copy of the screen, which the app draws again without it. */
  private fun directory(context: Context) = File(context.cacheDir, "zami-launch")
  private fun imageFile(context: Context) = File(directory(context), "snapshot.png")
  private fun infoFile(context: Context) = File(directory(context), "snapshot.json")

  private fun readInfo(context: Context): Info? = try {
    Info.parse(infoFile(context).readText())
  } catch (error: Exception) {
    null
  }

  private fun write(context: Context, info: Info) {
    try {
      directory(context).mkdirs()
      val temporary = File(directory(context), "snapshot.json.tmp")
      temporary.writeText(info.json())
      temporary.renameTo(infoFile(context))
    } catch (error: Exception) {
      // Without it, the next launch shows no picture.
    }
  }

  // A launch

  /** Shows the picture over the activity's window, as the activity is created. */
  fun show(activity: Activity) {
    if (overlay?.get() != null) return
    val context = activity.applicationContext
    val info = readInfo(context) ?: return
    // A window of another size (the device turned, or shares the screen) isn't what it shows.
    val (width, height) = windowSize(activity)
    if (abs(info.width - width) > 1 || abs(info.height - height) > 1) return
    val chromeTop = info.chromeTop
    if (!info.whole && (chromeTop == null || chromeTop <= info.contentTop || chromeTop >= info.height)) return
    val picture = decode(imageFile(context)) ?: return
    val view = Picture(activity, picture, info)
    // Over everything the activity puts in its window. Touches go to the app underneath.
    view.elevation = 1_000_000f
    (activity.window.decorView as? ViewGroup)?.addView(
      view,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
    ) ?: return
    overlay = WeakReference(view)
    main.postDelayed({ if (overlay?.get() === view) hide() }, TIMEOUT_MS)
  }

  private fun decode(file: File): Bitmap? = try {
    BitmapFactory.decodeFile(file.path)
  } catch (error: Throwable) {
    // (No memory for it: the launch goes on without a picture.)
    null
  }

  private fun windowSize(activity: Activity): Pair<Int, Int> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val bounds = activity.windowManager.currentWindowMetrics.bounds
      return bounds.width() to bounds.height()
    }
    val metrics = android.util.DisplayMetrics()
    @Suppress("DEPRECATION")
    activity.windowManager.defaultDisplay.getRealMetrics(metrics)
    return metrics.widthPixels to metrics.heightPixels
  }

  /** The picture, or its chrome over the page's colour. */
  private class Picture(context: Context, val picture: Bitmap, val info: Info) : View(context) {
    override fun onDraw(canvas: Canvas) {
      if (info.whole) {
        canvas.drawBitmap(picture, null, Rect(0, 0, width, height), null)
        return
      }
      canvas.drawColor(info.background or (0xff shl 24))
      val chromeTop = info.chromeTop ?: return
      for (part in listOf(Rect(0, 0, info.width, info.contentTop), Rect(0, chromeTop, info.width, info.height))) {
        canvas.drawBitmap(picture, part, part, null)
      }
    }
  }

  /** Takes the picture off, once the web view shows what its page has drawn. (Main thread.) */
  fun hide() {
    val view = overlay?.get() ?: return
    if (hiding) return
    hiding = true
    val remove = Runnable {
      if (!hiding) return@Runnable
      hiding = false
      if (overlay?.get() !== view) return@Runnable
      overlay = null
      // What's underneath is the same thing drawn again; where it isn't, it fades in.
      view.animate().alpha(0f).setDuration(120).withEndAction {
        (view.parent as? ViewGroup)?.removeView(view)
      }.start()
    }
    // The page has drawn; the web view puts that on screen with its next frame.
    val webView = (view.parent as? ViewGroup)?.let { findWebView(it) }
    if (webView == null) {
      remove.run()
      return
    }
    webView.postVisualStateCallback(
      0,
      object : WebView.VisualStateCallback() {
        override fun onComplete(requestId: Long) {
          // (Its next frame is drawn with the window's.)
          webView.postOnAnimation(remove)
        }
      },
    )
    main.postDelayed(remove, PRESENTATION_TIMEOUT_MS)
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view !is ViewGroup) return null
    for (index in 0 until view.childCount) {
      findWebView(view.getChildAt(index))?.let { return it }
    }
    return null
  }

  // While the app runs

  fun onResume() {
    resumed = true
    pending = null
  }

  /** The app is being left: its window, for a page that's saved once it's in the background. */
  fun onPause(activity: Activity) {
    resumed = false
    capture(activity) { picture ->
      if (picture == null || resumed) return@capture
      val left = picture to SystemClock.elapsedRealtime()
      pending = left
      // (For the page's save, which comes at once. A picture of the window is many megabytes.)
      main.postDelayed({ if (pending === left) pending = null }, PENDING_AGE_MS)
    }
  }

  /** The window as it's on screen now, or null under a launch's picture. */
  private fun capture(activity: Activity, done: (Bitmap?) -> Unit) {
    // (A window's pixels can be copied from Android 8 on.)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      done(null)
      return
    }
    val decor = activity.window?.decorView
    if (overlay?.get() != null || decor == null || decor.width <= 0 || decor.height <= 0) {
      done(null)
      return
    }
    try {
      val picture = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
      PixelCopy.request(
        activity.window,
        picture,
        { result -> done(if (result == PixelCopy.SUCCESS) picture else null) },
        main,
      )
    } catch (error: Throwable) {
      // (Its surface is gone, or there's no memory for a picture of it.)
      done(null)
    }
  }

  /**
   * Keeps a picture of the window for the next launch, if it shows `view` whole; answers
   * whether it took one. Without a new picture, the one that's kept stands in for a page
   * that shows the same thing, and otherwise keeps only its chrome, or goes if the app looks
   * different now. (Main thread.)
   */
  fun save(activity: Activity?, context: Context, view: ZamiLaunchView, done: (Boolean) -> Unit) {
    val left = pending
    pending = null
    val keep = { picture: Bitmap? ->
      if (picture == null) {
        files.execute {
          val info = readInfo(context)
          if (info != null && info.look != view.look) {
            // (Not even its chrome is how the app looks now.)
            infoFile(context).delete()
            imageFile(context).delete()
          } else if (info != null && info.whole && !(view.whole && info.key == view.key)) {
            write(context, info.copy(whole = false))
          }
        }
        done(false)
      } else {
        val density = context.resources.displayMetrics.density
        val info = Info(
          view.key,
          view.look,
          true,
          (view.contentTop * density).roundToInt(),
          view.chromeTop?.let { (it * density).roundToInt() },
          view.background.toLong().toInt(),
          picture.width,
          picture.height,
        )
        files.execute {
          try {
            directory(context).mkdirs()
            val temporary = File(directory(context), "snapshot.png.tmp")
            temporary.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            // The picture goes first: until its description follows, the old one's still fits or doesn't.
            if (temporary.renameTo(imageFile(context))) write(context, info)
          } catch (error: Exception) {
            // The picture that was kept stays.
          }
        }
        done(true)
      }
    }
    if (!view.whole || !view.shown) keep(null)
    else if (resumed && activity != null) capture(activity, keep)
    else keep(left?.takeIf { SystemClock.elapsedRealtime() - it.second < PENDING_AGE_MS }?.first)
  }

  /** Forgets the picture: the account signed out. (Main thread.) */
  fun clear(context: Context) {
    pending = null
    files.execute {
      infoFile(context).delete()
      imageFile(context).delete()
    }
  }
}
