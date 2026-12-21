package com.leonsilicon.zami.shell

import android.app.Activity
import android.content.Context
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * Follows the app's activity for [ZamiLaunchSnapshot]: the picture is put over its window as
 * it's created, before React Native has anything to draw in it.
 */
class ZamiShellPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(
      object : ReactActivityLifecycleListener {
        override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
          ZamiLaunchSnapshot.show(activity)
        }

        override fun onResume(activity: Activity) {
          ZamiLaunchSnapshot.onResume()
        }

        override fun onPause(activity: Activity) {
          ZamiLaunchSnapshot.onPause(activity)
        }
      },
    )
}
