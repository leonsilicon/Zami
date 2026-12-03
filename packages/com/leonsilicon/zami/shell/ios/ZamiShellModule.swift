import ExpoModulesCore

/// Serves Zam's web app (the app bundle's `zami-web/`) to the app's WebView at
/// zami://localhost (see ZamiWebApp), and keeps the picture a launch opens on (see
/// ZamiLaunchSnapshot).
public class ZamiShellModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ZamiShell")

    OnCreate {
      ZamiWebApp.shared.install()
    }

    Function("webAppURL") { () -> String? in
      ZamiWebApp.shared.root == nil ? nil : "\(ZamiWebApp.scheme)://\(ZamiWebApp.host)/"
    }

    Function("setStartScript") { (script: String) in
      ZamiWebApp.shared.install()
      ZamiWebApp.shared.startScript = script
    }

    // The picture a launch shows until the web view has painted: see ZamiLaunchSnapshot.
    AsyncFunction("saveLaunchSnapshot") { (view: ZamiLaunchView) -> Bool in
      ZamiLaunchSnapshot.shared.save(view)
    }.runOnQueue(.main)

    AsyncFunction("clearLaunchSnapshot") {
      ZamiLaunchSnapshot.shared.clear()
    }.runOnQueue(.main)

    AsyncFunction("hideLaunchSnapshot") {
      ZamiLaunchSnapshot.shared.hide()
    }.runOnQueue(.main)
  }
}
