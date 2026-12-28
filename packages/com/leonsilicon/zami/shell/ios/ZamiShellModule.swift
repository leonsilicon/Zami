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

    Function("setScripts") { (start: String, launch: String) in
      ZamiWebApp.shared.install()
      ZamiWebApp.shared.scripts = .init(start: Data(start.utf8), launch: Data(launch.utf8))
    }

    // The page a launch opens on: see ZamiLaunchPage.
    AsyncFunction("setLaunchPage") { (page: String?) in
      try ZamiLaunchPage.shared.write(page)
    }

    Function("launchPage") { () -> String? in
      ZamiLaunchPage.shared.read().flatMap { String(data: $0, encoding: .utf8) }
    }

    // A file the web app saves: see ZamiMediaSaver.
    AsyncFunction("saveMedia") { (base64: String, name: String, mimeType: String, promise: Promise) in
      ZamiMediaSaver.save(
        base64: base64, name: name, mimeType: mimeType,
        presenter: { [weak self] in self?.appContext?.utilities?.currentViewController() },
        completion: { error in
          if let error {
            promise.reject("ERR_SAVE_MEDIA", error.localizedDescription)
          } else {
            promise.resolve()
          }
        })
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
