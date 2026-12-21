import UIKit

/// Time to finish what's being saved as the app is left: iOS suspends the app a moment after
/// it goes to the background, whatever is still being written.
enum ZamiBackgroundTime {
  /// Holds the app's suspension off until the returned function is called (or iOS insists).
  static func begin(_ name: String) -> () -> Void {
    let task = Task(name)
    return { task.end() }
  }

  static func whileFinishing<Result>(_ name: String, _ work: () throws -> Result) rethrows -> Result {
    let end = begin(name)
    defer { end() }
    return try work()
  }

  /// (UIKit's background tasks can be begun and ended from any thread.)
  private final class Task {
    private let lock = NSLock()
    private var id = UIBackgroundTaskIdentifier.invalid
    private var ended = false

    init(_ name: String) {
      let id = UIApplication.shared.beginBackgroundTask(withName: "zami: \(name)") { [self] in end() }
      let expired = lock.withLock { () -> Bool in
        if !ended { self.id = id }
        return ended
      }
      if expired { UIApplication.shared.endBackgroundTask(id) }
    }

    func end() {
      let id: UIBackgroundTaskIdentifier = lock.withLock {
        ended = true
        defer { self.id = .invalid }
        return self.id
      }
      if id != .invalid { UIApplication.shared.endBackgroundTask(id) }
    }
  }
}
