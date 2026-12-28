package com.leonsilicon.zami.shell

import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Serves Zam's web app (the app's `zami-web/` assets) to its WebView (see [ZamiWebApp]), and
 * keeps the picture a launch opens on (see [ZamiLaunchSnapshot]).
 */
class ZamiShellModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("ZamiShell")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { ZamiWebApp.install(it) }
    }

    Function("webAppURL") {
      val context = appContext.reactContext?.applicationContext ?: return@Function null
      ZamiWebApp.install(context)
      if (ZamiWebApp.available()) ZamiWebApp.ORIGIN + "/" else null
    }

    Function("setScripts") { start: String, launch: String ->
      appContext.reactContext?.applicationContext?.let { ZamiWebApp.install(it) }
      ZamiWebApp.scripts = ZamiWebApp.Scripts(start.toByteArray(), launch.toByteArray())
    }

    // The page a launch opens on: see ZamiLaunchPage.
    AsyncFunction("setLaunchPage") { page: String? ->
      appContext.reactContext?.applicationContext?.let { ZamiLaunchPage.write(it, page) }
      Unit
    }

    Function("launchPage") {
      appContext.reactContext?.applicationContext
        ?.let { ZamiLaunchPage.read(it) }
        ?.toString(Charsets.UTF_8)
    }

    // A file the web app saves: see ZamiMediaSaver.
    AsyncFunction("saveMedia") { base64: String, name: String, mimeType: String ->
      val context = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
      ZamiMediaSaver.save(context, base64, name, mimeType)
    }

    // The picture a launch shows until the web view has painted: see ZamiLaunchSnapshot.
    AsyncFunction("saveLaunchSnapshot") { view: ZamiLaunchView, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      main.post {
        ZamiLaunchSnapshot.save(appContext.currentActivity, context, view) { promise.resolve(it) }
      }
    }

    AsyncFunction("clearLaunchSnapshot") {
      appContext.reactContext?.applicationContext?.let { context ->
        main.post { ZamiLaunchSnapshot.clear(context) }
      }
      Unit
    }

    AsyncFunction("hideLaunchSnapshot") {
      main.post { ZamiLaunchSnapshot.hide() }
      Unit
    }
  }
}
