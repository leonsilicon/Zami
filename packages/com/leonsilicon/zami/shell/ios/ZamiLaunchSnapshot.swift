import ExpoModulesCore
import UIKit
import WebKit

/// What the page shows when the shell takes a picture of it (launch-snapshot.ts).
struct ZamiLaunchView: Record {
  /// Names what the page shows (an account's room): a picture of the same thing stands in for it.
  @Field var key: String = ""
  /// Whether the page is all of what a launch opens on, not just its chrome.
  @Field var whole: Bool = false
  /// Whether the window shows the page as a launch does: not over a keyboard.
  @Field var shown: Bool = false
  /// Names how the app looks (its theme): a picture of another look is forgotten.
  @Field var look: String = ""
  /// The top of the web view and of the page's chrome, from the top of the window (points).
  @Field var contentTop: Double = 0
  @Field var chromeTop: Double?
  /// The page's colour (0xAARRGGBB), which stands in for what a picture doesn't show.
  @Field var background: Double = 0
}

/// A picture of the app's window as a launch opens on it, shown from the launch's first
/// frame: before React Native has started, and so before there's a web view for the launch
/// frame to be drawn in (launch-frame.ts). The shell takes one whenever the page saves what
/// the next launch opens on, and takes it off once the web view has painted the same thing.
///
/// A picture whose page has since changed keeps its chrome: what's above the web view and
/// what's below `chromeTop` (the tab bar) is shown, over the page's colour.
final class ZamiLaunchSnapshot {
  static let shared = ZamiLaunchSnapshot()

  private struct Info: Codable {
    var key: String
    var look: String
    var whole: Bool
    var contentTop: Double
    var chromeTop: Double?
    var background: Double
    var width: Double
    var height: Double
    var scale: Double
  }

  /// A launch shows the picture no longer than this: the shell takes it off long before.
  private static let timeout: TimeInterval = 8
  /// How old a picture taken as the app was left may be when the page's save arrives.
  private static let pendingAge: TimeInterval = 5
  /// How long taking the picture off waits for the web view to show what it has drawn.
  private static let presentationTimeout: TimeInterval = 1

  /// In the caches: it's a copy of the screen, which the app draws again without it.
  private let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("zami-launch", isDirectory: true)
  private var imageURL: URL { directory.appendingPathComponent("snapshot.png") }
  private var infoURL: URL { directory.appendingPathComponent("snapshot.json") }
  /// The files are read and written in order, off the main thread (but for a launch's read).
  private let files = DispatchQueue(label: "com.leonsilicon.zami.shell.launch-snapshot", qos: .utility)

  private var installed = false
  private weak var window: UIWindow?
  private weak var overlay: UIView?
  private var hiding = false
  private var keyboardVisible = false
  /// The window as the app was left, for a page saved once it's in the background.
  private var pending: (image: UIImage, date: Date)?
  /// Lets the app be suspended again, once the page it saves as it's left has its picture.
  private var endLeaving: (() -> Void)?

  /// Watches for the app's window, to show the picture in it as it first appears. (Main thread.)
  func install() {
    guard !installed else { return }
    installed = true
    let center = NotificationCenter.default
    center.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: nil) { [weak self] note in
      guard let self, self.window == nil, let window = note.object as? UIWindow, Self.isAppWindow(window) else { return }
      self.window = window
      self.show(in: window)
    }
    center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in
      self?.leave()
    }
    center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
      self?.forgetPending()
    }
    center.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: nil) { [weak self] _ in
      self?.keyboardVisible = true
    }
    center.addObserver(forName: UIResponder.keyboardDidHideNotification, object: nil, queue: nil) { [weak self] _ in
      self?.keyboardVisible = false
    }
  }

  /// React Native's window, not a keyboard's or an alert's.
  private static func isAppWindow(_ window: UIWindow) -> Bool {
    if let appWindow = UIApplication.shared.delegate?.window ?? nil { return appWindow === window }
    return window.windowLevel == .normal && window.rootViewController != nil
  }

  // MARK: A launch

  private func show(in window: UIWindow) {
    guard overlay == nil, let info = readInfo(), let data = try? Data(contentsOf: imageURL),
      let image = UIImage(data: data, scale: info.scale)
    else { return }
    // A window of another size (the device turned, or shares the screen) isn't what it shows.
    let bounds = window.bounds
    guard abs(info.width - bounds.width) < 1, abs(info.height - bounds.height) < 1 else { return }

    let overlay = UIView(frame: bounds)
    // Touches go to the app underneath.
    overlay.isUserInteractionEnabled = false
    // Over React Native's root view, whichever is added to the window last.
    overlay.layer.zPosition = 1_000_000
    if info.whole {
      overlay.addSubview(Self.picture(image, of: bounds, in: bounds))
    } else if let chromeTop = info.chromeTop, chromeTop > info.contentTop, chromeTop < bounds.height {
      overlay.backgroundColor = Self.color(info.background)
      let top = CGRect(x: 0, y: 0, width: bounds.width, height: info.contentTop)
      let chrome = CGRect(x: 0, y: chromeTop, width: bounds.width, height: bounds.height - chromeTop)
      overlay.addSubview(Self.picture(image, of: bounds, in: top))
      overlay.addSubview(Self.picture(image, of: bounds, in: chrome))
    } else {
      return
    }
    window.addSubview(overlay)
    self.overlay = overlay
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) { [weak self, weak overlay] in
      if let overlay, self?.overlay === overlay { self?.hide() }
    }
  }

  /// The part of `image` (a picture of `bounds`) that's in `rect`, where it was.
  private static func picture(_ image: UIImage, of bounds: CGRect, in rect: CGRect) -> UIView {
    let clip = UIView(frame: rect)
    clip.clipsToBounds = true
    let view = UIImageView(image: image)
    view.frame = bounds.offsetBy(dx: -rect.minX, dy: -rect.minY)
    clip.addSubview(view)
    return clip
  }

  private static func color(_ argb: Double) -> UIColor {
    let value = UInt32(truncatingIfNeeded: Int64(argb))
    let channel = { (shift: UInt32) in CGFloat((value >> shift) & 0xff) / 255 }
    return UIColor(red: channel(16), green: channel(8), blue: channel(0), alpha: 1)
  }

  /// Takes the picture off, once the web view shows what its page has drawn. (Main thread.)
  func hide() {
    guard let overlay, !hiding else { return }
    hiding = true
    let remove = { [weak self, weak overlay] in
      guard let self, self.hiding else { return }
      self.hiding = false
      guard let overlay, self.overlay === overlay else { return }
      self.overlay = nil
      // What's underneath is the same thing drawn again; where it isn't, it fades in.
      UIView.animate(withDuration: 0.12, animations: { overlay.alpha = 0 }, completion: { _ in
        overlay.removeFromSuperview()
      })
    }
    // The page has drawn in the web view's own process. The window shows that after the web
    // view's next update, which a picture of the web view waits for.
    guard let webView = window.flatMap(Self.webView(in:)) else { return remove() }
    let configuration = WKSnapshotConfiguration()
    configuration.rect = CGRect(x: 0, y: 0, width: 1, height: 1)
    webView.takeSnapshot(with: configuration) { _, _ in remove() }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.presentationTimeout, execute: remove)
  }

  private static func webView(in view: UIView) -> WKWebView? {
    if let webView = view as? WKWebView { return webView }
    for subview in view.subviews {
      if let webView = webView(in: subview) { return webView }
    }
    return nil
  }

  // MARK: While the app runs

  /// The window as it's on screen now, or nil while it isn't what a launch looks like: under
  /// a launch's picture, or with the web view shortened by the keyboard.
  private func capture() -> UIImage? {
    guard overlay == nil, !keyboardVisible, let window, window.bounds.width > 0, window.bounds.height > 0 else {
      return nil
    }
    let format = UIGraphicsImageRendererFormat(for: window.traitCollection)
    format.opaque = true
    var drawn = false
    let image = UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
      drawn = window.drawHierarchy(in: window.bounds, afterScreenUpdates: false)
    }
    return drawn ? image : nil
  }

  /// The app is being left: keeps its window for the page it saves on the way out, for as
  /// long as that may take and no longer (a picture of the window is many megabytes).
  private func leave() {
    forgetPending()
    guard let image = capture() else { return }
    let date = Date()
    pending = (image, date)
    endLeaving = ZamiBackgroundTime.begin("launch snapshot")
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.pendingAge) { [weak self] in
      if self?.pending?.date == date { self?.forgetPending() }
    }
  }

  private func forgetPending() {
    pending = nil
    endLeaving?()
    endLeaving = nil
  }

  /// Keeps a picture of the window for the next launch, if it shows `view` whole; true if it
  /// took one. Without a new picture, the one that's kept stands in for a page that shows the
  /// same thing, and otherwise keeps only its chrome, or goes if the app looks different now.
  /// (Main thread.)
  func save(_ view: ZamiLaunchView) -> Bool {
    var image: UIImage?
    if view.whole && view.shown {
      if UIApplication.shared.applicationState == .active {
        image = capture()
      } else if let pending, Date().timeIntervalSince(pending.date) < Self.pendingAge {
        image = pending.image
      }
    }
    forgetPending()
    guard let image else {
      changeFiles {
        guard var info = self.readInfo() else { return }
        if info.look != view.look {
          // (Not even its chrome is how the app looks now.)
          try? FileManager.default.removeItem(at: self.infoURL)
          try? FileManager.default.removeItem(at: self.imageURL)
        } else if info.whole, !(view.whole && info.key == view.key) {
          info.whole = false
          self.write(info)
        }
      }
      return false
    }
    let info = Info(
      key: view.key, look: view.look, whole: true, contentTop: view.contentTop, chromeTop: view.chromeTop,
      background: view.background, width: image.size.width, height: image.size.height, scale: image.scale)
    changeFiles {
      guard let data = image.pngData() else { return }
      try? FileManager.default.createDirectory(at: self.directory, withIntermediateDirectories: true)
      // The picture goes first: until its description follows, the old one's size still fits or doesn't.
      guard (try? data.write(to: self.imageURL, options: .atomic)) != nil else { return }
      self.write(info)
    }
    return true
  }

  /// Forgets the picture: the account signed out. (Main thread.)
  func clear() {
    forgetPending()
    changeFiles {
      try? FileManager.default.removeItem(at: self.infoURL)
      try? FileManager.default.removeItem(at: self.imageURL)
    }
  }

  /// Changes the files, off the main thread, even if the app is on its way to the background.
  private func changeFiles(_ change: @escaping () -> Void) {
    let end = ZamiBackgroundTime.begin("launch snapshot")
    files.async {
      change()
      end()
    }
  }

  private func readInfo() -> Info? {
    guard let data = try? Data(contentsOf: infoURL) else { return nil }
    return try? JSONDecoder().decode(Info.self, from: data)
  }

  private func write(_ info: Info) {
    guard let data = try? JSONEncoder().encode(info) else { return }
    try? data.write(to: infoURL, options: .atomic)
  }
}

/// Starts watching for the app's window before the app has one.
public class ZamiShellAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func subscriberDidRegister() {
    ZamiLaunchSnapshot.shared.install()
  }
}
