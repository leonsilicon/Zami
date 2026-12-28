import Photos
import UIKit

/// Saves a file the web app holds, as Zam's iOS app does (its MediaSaverPlugin): images and
/// videos go to the photo library. Anything else, and what Photos may not or cannot take, is
/// put where the user chooses in the system's own sheet. (Zam keeps those in Documents, open
/// to the Files app; here that directory holds expo-sqlite's databases, with the session.)
final class ZamiMediaSaver: NSObject, UIDocumentPickerDelegate {
  enum Failure: LocalizedError {
    case badData, noWindow, cancelled

    var errorDescription: String? {
      switch self {
      case .badData: return "The file's data isn't base64"
      case .noWindow: return "There is no window to ask in"
      case .cancelled: return "The file wasn't saved"
      }
    }
  }

  typealias Completion = (Error?) -> Void

  /// The sheets that are open: UIKit keeps only a weak reference to their delegates.
  private static var open: Set<ZamiMediaSaver> = []

  private let completion: Completion

  private init(completion: @escaping Completion) {
    self.completion = completion
  }

  /// `completion` is called once, on any queue.
  static func save(
    base64: String,
    name: String,
    mimeType: String,
    presenter: @escaping () -> UIViewController?,
    completion: @escaping Completion
  ) {
    guard let data = Data(base64Encoded: base64) else { return completion(Failure.badData) }
    let file: URL
    do {
      // In a directory of its own: the sheet and Photos take the file's name from it.
      let directory = FileManager.default.temporaryDirectory
        .appendingPathComponent(UUID().uuidString, isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      file = directory.appendingPathComponent(name)
      try data.write(to: file)
    } catch {
      return completion(error)
    }
    let finish: Completion = { error in
      try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
      completion(error)
    }
    let ask = {
      DispatchQueue.main.async { choosePlace(for: file, from: presenter(), completion: finish) }
    }

    let isVideo = mimeType.hasPrefix("video/")
    guard isVideo || mimeType.hasPrefix("image/") else { return ask() }
    PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
      guard status == .authorized || status == .limited else { return ask() }
      PHPhotoLibrary.shared().performChanges {
        PHAssetCreationRequest.forAsset()
          .addResource(with: isVideo ? .video : .photo, fileURL: file, options: nil)
      } completionHandler: { saved, _ in
        // Photos refuses some formats (SVG, BMP).
        if saved { finish(nil) } else { ask() }
      }
    }
  }

  private static func choosePlace(
    for file: URL, from presenter: UIViewController?, completion: @escaping Completion
  ) {
    guard let presenter else { return completion(Failure.noWindow) }
    let saver = ZamiMediaSaver(completion: completion)
    open.insert(saver)
    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
    picker.delegate = saver
    presenter.present(picker, animated: true)
  }

  private func end(_ error: Error?) {
    guard Self.open.remove(self) != nil else { return }
    completion(error)
  }

  func documentPicker(_ picker: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    end(nil)
  }

  func documentPickerWasCancelled(_ picker: UIDocumentPickerViewController) {
    end(Failure.cancelled)
  }
}
