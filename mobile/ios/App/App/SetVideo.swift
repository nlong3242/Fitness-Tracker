import Foundation
import UIKit
import AVFoundation
import AVKit
import PhotosUI
import UniformTypeIdentifiers
import Capacitor

/* Videos of sets, kept on the phone only (the server never sees them).
   frontend/src/utils/setVideo.js calls it as the "SetVideo" plugin.

   Each video is one file in the app's own folder, Documents/set-videos/
   (SetVideoStore.swift), named after its key: the set's id ("123.mov"),
   or a draft key for a row not saved yet, renamed to the set's id once it
   saves. Nothing goes to Photos by itself: share opens the share
   sheet, whose "Save Video" puts it there (NSPhotoLibraryAddUsageDescription).

   Keys are letters, digits, "-" and "_" only (no paths); anything else is
   refused with "bad-key".

   - status → { camera, microphone }: each "granted", "denied" or "prompt".
   - record { key } → { saved, reason? }: our camera screen
     (SetVideoCamera.swift, so music keeps playing), 1080p, up to 10
     minutes, Retake / Use Video after, then the trim screen. Asks for the
     camera (and microphone) first if not asked yet. saved false with
     reason "cancelled", "denied" (camera refused: Settings is the way
     back), "no-camera" or "failed".
   - pick { key } → { saved, reason? }: Apple's photo picker, videos only.
     Needs no Photos permission. reason "cancelled" or "failed". Once one
     is chosen, "pickProgress" events { key, fraction } (0 at once, then
     as Photos hands it over, an iCloud download included) until the trim
     screen opens.

   Recorded or picked, every video then goes through the trim screen
   (SetVideoTrim.swift: the handles start around the set, at most 2:00),
   and Save keeps only that stretch, processed to at most 1080p30 HEVC
   (SetVideoExport.swift). The original is never kept: a recording is
   deleted, a picked one stays in Photos. Cancel on the trim screen saves
   nothing ("cancelled").
   - play { key } → { played }: full screen, starts at once, muted (its
     sound on pauses the music: SetVideoPlayerController); false if the
     key has no video.
   - share { key, name? } → { completed, activity? }: the share sheet with
     the file, called name ("Bench Press - Set 2 - 7 Dec 2026") rather
     than its key, which names the account.
   - rename { from, to } → { renamed }: a draft's video moved to its set.
     An existing video under "to" is replaced.
   - remove { keys }: their files deleted (missing ones are skipped).
   - list → { videos: [{ key, bytes }], totalBytes }. */
@objc(SetVideoPlugin)
public class SetVideoPlugin: CAPPlugin, CAPBridgedPlugin,
    PHPickerViewControllerDelegate {
    public let identifier = "SetVideoPlugin"
    public let jsName = "SetVideo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rename", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise)
    ]

    // The record/pick in progress: its call and the key it saves under.
    // One at a time (a second while one is open is refused with "busy").
    private var pendingCall: CAPPluginCall?
    private var pendingKey: String?
    // Watches a picked video being handed over, for pickProgress.
    private var pickProgress: NSKeyValueObservation?
    // From the trim screen opening until its video is kept or dropped.
    private var trimming = false

    // MARK: - Files (SetVideoStore.swift does the work; tested there)

    private static func validKey(_ key: String?) -> String? {
        return SetVideoStore.validKey(key)
    }

    private static func file(for key: String) -> URL? {
        return (try? SetVideoStore.app())?.file(for: key)
    }

    private static func store(_ source: URL, as key: String, copy: Bool) throws {
        try SetVideoStore.app().store(source, as: key, copy: copy)
    }

    // MARK: - Permissions

    private static func statusText(_ status: AVAuthorizationStatus) -> String {
        switch status {
        case .notDetermined: return "prompt"
        case .authorized: return "granted"
        default: return "denied"
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve([
            "camera": SetVideoPlugin.statusText(AVCaptureDevice.authorizationStatus(for: .video)),
            "microphone": SetVideoPlugin.statusText(AVCaptureDevice.authorizationStatus(for: .audio))
        ])
    }

    // Apple's camera and microphone questions, one after the other (each
    // asked only once; after that this just answers as status does):
    // Settings › Permissions and the first start's intro.
    @objc func askAccess(_ call: CAPPluginCall) {
        AVCaptureDevice.requestAccess(for: .video) { _ in
            AVCaptureDevice.requestAccess(for: .audio) { _ in
                call.resolve([
                    "camera": SetVideoPlugin.statusText(AVCaptureDevice.authorizationStatus(for: .video)),
                    "microphone": SetVideoPlugin.statusText(AVCaptureDevice.authorizationStatus(for: .audio))
                ])
            }
        }
    }

    // MARK: - Record

    @objc func record(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        guard AVCaptureDevice.default(for: .video) != nil else {
            call.resolve(["saved": false, "reason": "no-camera"])
            return
        }
        // Both questions up front, so neither interrupts the recording.
        // A refused microphone still records, silently.
        AVCaptureDevice.requestAccess(for: .video) { cameraOk in
            AVCaptureDevice.requestAccess(for: .audio) { _ in
                DispatchQueue.main.async {
                    guard cameraOk else {
                        call.resolve(["saved": false, "reason": "denied"])
                        return
                    }
                    self.presentCamera(call, key: key)
                }
            }
        }
    }

    private func presentCamera(_ call: CAPPluginCall, key: String) {
        guard pendingCall == nil, !trimming else { call.reject("busy"); return }
        guard let presenter = bridge?.viewController else { call.resolve(["saved": false, "reason": "failed"]); return }
        pendingCall = call
        pendingKey = key
        let camera = SetVideoCameraController { [weak self] outcome in
            guard let self = self, let call = self.pendingCall, let key = self.pendingKey else { return }
            self.pendingCall = nil
            self.pendingKey = nil
            switch outcome {
            case .cancelled:
                call.resolve(["saved": false, "reason": "cancelled"])
            case .failed:
                call.resolve(["saved": false, "reason": "failed"])
            case .recorded(let url):
                self.trim(url, call: call, key: key)
            }
        }
        presenter.present(camera, animated: true)
    }

    // MARK: - Pick

    @objc func pick(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        DispatchQueue.main.async {
            guard self.pendingCall == nil, !self.trimming else { call.reject("busy"); return }
            guard let presenter = self.bridge?.viewController else { call.resolve(["saved": false, "reason": "failed"]); return }
            var config = PHPickerConfiguration()
            config.filter = .videos
            config.selectionLimit = 1
            // The video as it is, not converted to a more compatible format.
            config.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            self.pendingCall = call
            self.pendingKey = key
            presenter.present(picker, animated: true)
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pendingCall, let key = pendingKey else { return }
        pendingCall = nil
        pendingKey = nil
        guard let provider = results.first?.itemProvider,
              provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) else {
            call.resolve(["saved": false, "reason": results.isEmpty ? "cancelled" : "failed"])
            return
        }
        // Photos copies the video out to the app (downloading it from iCloud
        // first if need be): the slow part. The page shows how far it is.
        notifyListeners("pickProgress", data: ["key": key, "fraction": 0.0])
        // The file handed over is deleted when this callback returns: moved
        // out to a file of our own inside it, which the trim screen reads
        // and which is deleted once the kept stretch is saved.
        trimming = true
        let progress = provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
            var own: URL?
            if let url = url {
                let ext = url.pathExtension.isEmpty ? "mov" : url.pathExtension.lowercased()
                let target = FileManager.default.temporaryDirectory.appendingPathComponent("picked-\(UUID().uuidString).\(ext)")
                if (try? FileManager.default.moveItem(at: url, to: target)) != nil
                    || (try? FileManager.default.copyItem(at: url, to: target)) != nil {
                    own = target
                }
            }
            DispatchQueue.main.async {
                self.pickProgress?.invalidate()
                self.pickProgress = nil
                guard let own = own else {
                    self.trimming = false
                    call.resolve(["saved": false, "reason": "failed"])
                    return
                }
                self.trim(own, call: call, key: key)
            }
        }
        // At most every 2 %, so the page isn't flooded.
        var sent = 0.0
        pickProgress = progress.observe(\.fractionCompleted) { [weak self] p, _ in
            let fraction = min(1, max(0, p.fractionCompleted))
            guard fraction - sent >= 0.02 else { return }
            sent = fraction
            self?.notifyListeners("pickProgress", data: ["key": key, "fraction": fraction])
        }
    }

    // MARK: - Trim and keep

    /* The trim screen for a video of our own (a recording, or a picked
       one copied out of Photos), then the chosen stretch processed and
       kept under key. The source file is deleted either way. Main thread. */
    private func trim(_ source: URL, call: CAPPluginCall, key: String) {
        trimming = true
        let done = { (result: [String: Any]) in
            try? FileManager.default.removeItem(at: source)
            self.trimming = false
            call.resolve(result)
        }
        guard bridge?.viewController != nil else { done(["saved": false, "reason": "failed"]); return }
        var screen: SetVideoTrimController?
        screen = SetVideoTrimController(asset: AVURLAsset(url: source)) { outcome in
            guard let trimScreen = screen else { return }
            switch outcome {
            case .cancelled:
                screen = nil
                done(["saved": false, "reason": "cancelled"])
            case .save(let range):
                let out = FileManager.default.temporaryDirectory.appendingPathComponent("kept-\(UUID().uuidString).mov")
                SetVideoExport.run(asset: AVURLAsset(url: source), start: range.start, end: range.end, to: out, progress: { fraction in
                    DispatchQueue.main.async { trimScreen.showSaving(fraction) }
                }) { result in
                    DispatchQueue.main.async {
                        var saved = false
                        if case .success(let file) = result {
                            saved = (try? SetVideoPlugin.store(file, as: key, copy: false)) != nil
                            if !saved { try? FileManager.default.removeItem(at: file) }
                        }
                        screen = nil
                        trimScreen.close {
                            done(saved ? ["saved": true] : ["saved": false, "reason": "failed"])
                        }
                    }
                }
            }
        }
        if let trimScreen = screen { presentWhenFree(trimScreen) }
    }

    /* Presents once nothing else is on screen over the app (the camera or
       the picker may still be closing). */
    private func presentWhenFree(_ screen: UIViewController, tries: Int = 0) {
        guard let presenter = bridge?.viewController else { return }
        if presenter.presentedViewController == nil {
            presenter.present(screen, animated: true)
        } else if tries >= 30 {
            // Still something up after 3 s: over whatever is on top.
            var top = presenter
            while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
            top.present(screen, animated: true)
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                self.presentWhenFree(screen, tries: tries + 1)
            }
        }
    }

    // MARK: - Play and share

    @objc func play(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        DispatchQueue.main.async {
            guard let url = SetVideoPlugin.file(for: key), let presenter = self.bridge?.viewController else {
                call.resolve(["played": false])
                return
            }
            // Muted over the music; its sound on pauses the music until
            // it's off again or the player closes (SetVideoPlayerController).
            MixingAudio.activate()
            let screen = SetVideoPlayerController(url: url)
            presenter.present(screen, animated: true) {
                screen.player?.play()
                call.resolve(["played": true])
            }
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        DispatchQueue.main.async {
            guard let kept = SetVideoPlugin.file(for: key), let presenter = self.bridge?.viewController else {
                call.resolve(["completed": false])
                return
            }
            // Shared under the page's name, not the key ("a7-123" names the
            // account): a linked copy in its own folder, deleted afterwards.
            var url = kept
            var holder: URL?
            if let name = SetVideoStore.shareName(call.getString("name")),
               let copy = try? SetVideoStore.app().shareCopy(of: key, named: name, in: FileManager.default.temporaryDirectory) {
                url = copy
                holder = copy.deletingLastPathComponent()
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // An iPad shows it as a popover, which needs an anchor.
            if let popover = sheet.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            sheet.completionWithItemsHandler = { activity, completed, _, _ in
                if let holder = holder { try? FileManager.default.removeItem(at: holder) }
                var result: [String: Any] = ["completed": completed]
                if let activity = activity { result["activity"] = activity.rawValue }
                call.resolve(result)
            }
            presenter.present(sheet, animated: true)
        }
    }

    // MARK: - Keep, delete, list

    @objc func rename(_ call: CAPPluginCall) {
        guard let from = SetVideoPlugin.validKey(call.getString("from")),
              let to = SetVideoPlugin.validKey(call.getString("to")) else { call.reject("bad-key"); return }
        do {
            let renamed = try SetVideoStore.app().rename(from: from, to: to)
            call.resolve(["renamed": renamed])
        } catch {
            call.resolve(["renamed": false])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let keys = (call.getArray("keys", String.self) ?? []).compactMap { SetVideoPlugin.validKey($0) }
        (try? SetVideoStore.app())?.remove(keys)
        call.resolve()
    }

    @objc func list(_ call: CAPPluginCall) {
        guard let listed = (try? SetVideoStore.app())?.list() else {
            call.resolve(["videos": [] as [Any], "totalBytes": 0])
            return
        }
        call.resolve([
            "videos": listed.videos.map { ["key": $0.key, "bytes": $0.bytes] as [String: Any] },
            "totalBytes": listed.totalBytes
        ])
    }
}
