import Foundation

/// The page the next launch opens on (launch-frame.ts): a copy of the app's DOM, as JSON,
/// which the page saves as the app is left. It's kept in a file and served from it
/// (ZamiWebApp), so nothing holds it while the app runs.
final class ZamiLaunchPage {
  static let shared = ZamiLaunchPage()

  /// In the caches: it's a copy of the screen, which the app draws again without it.
  private let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("zami-launch", isDirectory: true)
    .appendingPathComponent("page.json")
  /// Reads and writes go in the order they were asked for: a page that loads right after a
  /// save gets what was saved.
  private let queue = DispatchQueue(label: "com.leonsilicon.zami.shell.launch-page", qos: .userInitiated)

  func read() -> Data? {
    queue.sync {
      guard let page = try? Data(contentsOf: url), !page.isEmpty else { return nil }
      return page
    }
  }

  /// Keeps `page`; nil forgets the one that's kept. The app may be on its way to the
  /// background: it's given the time to finish.
  func write(_ page: String?) throws {
    try ZamiBackgroundTime.whileFinishing("launch page") {
      try queue.sync {
        guard let page else {
          try? FileManager.default.removeItem(at: url)
          return
        }
        try FileManager.default.createDirectory(
          at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        // (Whole or not at all: half a page wouldn't be a script.)
        try Data(page.utf8).write(to: url, options: .atomic)
      }
    }
  }
}
