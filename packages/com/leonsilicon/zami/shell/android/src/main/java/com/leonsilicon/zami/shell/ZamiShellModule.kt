package com.leonsilicon.zami.shell

import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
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

    Function("setStartScript") { script: String ->
      appContext.reactContext?.applicationContext?.let { ZamiWebApp.install(it) }
      ZamiWebApp.startScript = script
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
