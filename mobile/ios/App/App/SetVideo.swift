import Foundation
import UIKit
import AVFoundation
import AVKit
import PhotosUI
import UniformTypeIdentifiers
import Capacitor

/* Videos of sets, kept on the phone (and, with backup on, copied to the
   server's storage: SetVideoTransfers.swift, frontend/src/utils/
   setVideoBackup.js). frontend/src/utils/setVideo.js calls it as the
   "SetVideo" plugin.

   Each video is one file in the app's own folder, Documents/set-videos/
   (SetVideoStore.swift), named after its key: the set's id ("123.mov"),
   or a draft key for a row not saved yet, renamed to the set's id once it
   saves. Nothing goes to Photos by itself: share opens the share
   sheet, whose "Save Video" puts it there (NSPhotoLibraryAddUsageDescription).

   Keys are letters, digits, "-" and "_" only (no paths); anything else is
   refused with "bad-key".

   - status → { camera, microphone, photos }: each "granted", "denied" or
     "prompt" (photos "granted" includes Limited Access: enough here).
   - askAccess → the same, after Apple's camera and microphone questions.
   - askPhotos → the same, after Apple's Photos question.
   - record { key } → { saved, reason? }: our camera screen
     (SetVideoCamera.swift, so music keeps playing), 1080p, up to 10
     minutes, Retake / Use Video after, then the trim screen. Asks for the
     camera (and microphone) first if not asked yet. saved false with
     reason "cancelled", "denied" (camera refused: Settings is the way
     back), "no-camera" or "failed".
   - pick { key } → { saved, reason? }: Apple's photo picker, videos only.
     Asks for Photos access first (once). With it, the chosen video is
     read straight from Photos, nothing copied, so the trim screen opens
     at once and only the stretch kept is ever read. Without it (refused,
     or a video outside Limited Access), Photos copies the whole video out
     first, as before. reason "cancelled" or "failed". Once one is chosen,
     "pickProgress" events { key, fraction } (0 at once, then as it comes
     over, an iCloud download included, 1 when the trim screen opens).

   Recorded or picked, every video then goes through the trim screen
   (SetVideoTrim.swift: the handles start around the set, at most 2:00).
   Save closes it at once and answers { saved: true, processing: true }:
   only that stretch is then processed to at most 1080p30 HEVC in the
   background (SetVideoProcessing.swift; kept over the app closing), and
   "processed" { key, saved, hasVideo } says when it's done (hasVideo:
   the key still has a video, an older one if the new one failed). Sent
   even if the page wasn't listening yet (a launch finishing or dropping
   one left from last time). The original is never kept: a recording is
   deleted once processed, a picked one stays in Photos. Cancel on the
   trim screen saves nothing ("cancelled").
   - play { key } → { played }: full screen, starts at once, muted (its
     sound on pauses the music: SetVideoPlayerController); false if the
     key has no video.
   - share { key, name? } → { completed, activity? }: the share sheet with
     the file, called name ("Bench Press - Set 2 - 7 Dec 2026") rather
     than its key, which names the account.
   - rename { from, to } → { renamed }: a draft's video moved to its set
     (one still processing too). An existing video under "to" is replaced.
   - remove { keys }: their files deleted, and any still processing
     stopped (missing ones are skipped).
   - list → { videos: [{ key, bytes, processing? }], totalBytes }: those
     still processing are listed too (bytes 0 unless an older video is
     there meanwhile).

   Backup (below): describe, reprocess, upload, uploading, download, and
   the "uploaded" and "downloadProgress" events. */
@objc(SetVideoPlugin)
public class SetVideoPlugin: CAPPlugin, CAPBridgedPlugin,
    PHPickerViewControllerDelegate {
    public let identifier = "SetVideoPlugin"
    public let jsName = "SetVideo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rename", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "describe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reprocess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "upload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "uploading", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "download", returnType: CAPPluginReturnPromise)
    ]

    // The record/pick in progress: its call and the key it saves under.
    // One at a time (a second while one is open is refused with "busy").
    private var pendingCall: CAPPluginCall?
    private var pendingKey: String?
    // Watches a picked video being handed over, for pickProgress.
    private var pickProgress: NSKeyValueObservation?
    // From the trim screen opening until its video is kept or dropped.
    private var trimming = false

    // Videos left processing from last time carry on (or are said dropped).
    override public func load() {
        // Files a killed app left in tmp, before anything that makes them
        // can run (SetVideoTemp).
        let temp = FileManager.default.temporaryDirectory
        for name in (try? FileManager.default.contentsOfDirectory(atPath: temp.path)) ?? [] where SetVideoTemp.isLeftover(name) {
            try? FileManager.default.removeItem(at: temp.appendingPathComponent(name))
        }
        DispatchQueue.main.async {
            SetVideoProcessor.shared.done = { [weak self] key, saved, hasVideo in
                self?.notifyListeners("processed", data: ["key": key, "saved": saved, "hasVideo": hasVideo], retainUntilConsumed: true)
            }
            SetVideoProcessor.shared.resumeAtLaunch()
            // Uploads finished (also while the app was closed): held until
            // the page listens.
            SetVideoTransfers.shared.uploaded = { [weak self] tag, ok, status in
                self?.notifyListeners("uploaded", data: ["key": tag.key, "uploadId": Int(tag.uploadId), "ok": ok, "status": status],
                                      retainUntilConsumed: true)
            }
            SetVideoTransfers.shared.connect()
        }
    }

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

    // Photos: Limited Access is enough (what was chosen is readable).
    private static func photosText(_ status: PHAuthorizationStatus) -> String {
        switch status {
        case .notDetermined: return "prompt"
        case .authorized, .limited: return "granted"
        default: return "denied"
        }
    }

    private static var photosStatus: PHAuthorizationStatus {
        return PHPhotoLibrary.authorizationStatus(for: .readWrite)
    }

    private static func allStatus() -> [String: Any] {
        return [
            "camera": statusText(AVCaptureDevice.authorizationStatus(for: .video)),
            "microphone": statusText(AVCaptureDevice.authorizationStatus(for: .audio)),
            "photos": photosText(photosStatus)
        ]
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(SetVideoPlugin.allStatus())
    }

    // Apple's Photos question (asked only once): Settings › Permissions,
    // the first start's intro, and the first pick.
    @objc func askPhotos(_ call: CAPPluginCall) {
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in
            call.resolve(SetVideoPlugin.allStatus())
        }
    }

    // Apple's camera and microphone questions, one after the other (each
    // asked only once; after that this just answers as status does):
    // Settings › Permissions and the first start's intro.
    @objc func askAccess(_ call: CAPPluginCall) {
        AVCaptureDevice.requestAccess(for: .video) { _ in
            AVCaptureDevice.requestAccess(for: .audio) { _ in
                call.resolve(SetVideoPlugin.allStatus())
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
                self.trim(.file(url), call: call, key: key)
            }
        }
        presenter.present(camera, animated: true)
    }

    // MARK: - Pick

    @objc func pick(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        // Photos access first (asked once; answered at once after that).
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in
            DispatchQueue.main.async { self.presentPicker(call, key: key) }
        }
    }

    private func presentPicker(_ call: CAPPluginCall, key: String) {
        guard pendingCall == nil, !trimming else { call.reject("busy"); return }
        guard let presenter = bridge?.viewController else { call.resolve(["saved": false, "reason": "failed"]); return }
        // From the photo library itself, so the choice comes with its
        // asset id (read in place below, if access allows).
        var config = PHPickerConfiguration(photoLibrary: .shared())
        config.filter = .videos
        config.selectionLimit = 1
        // The video as it is, not converted to a more compatible format.
        config.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        pendingCall = call
        pendingKey = key
        presenter.present(picker, animated: true)
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pendingCall, let key = pendingKey else { return }
        pendingCall = nil
        pendingKey = nil
        guard let result = results.first,
              result.itemProvider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) else {
            call.resolve(["saved": false, "reason": results.isEmpty ? "cancelled" : "failed"])
            return
        }
        trimming = true
        notifyListeners("pickProgress", data: ["key": key, "fraction": 0.0])
        // Straight from Photos when access allows; else a copy.
        let status = SetVideoPlugin.photosStatus
        if let id = result.assetIdentifier, status == .authorized || status == .limited,
           let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject {
            readInPlace(asset, id: id, provider: result.itemProvider, call: call, key: key)
        } else {
            copyOut(result.itemProvider, call: call, key: key)
        }
    }

    /* The video read where it is in Photos: nothing copied (an iCloud-only
       one is downloaded first, with progress). Falls back to a copy if
       Photos won't hand it over this way. */
    private func readInPlace(_ asset: PHAsset, id: String, provider: NSItemProvider, call: CAPPluginCall, key: String) {
        let options = PHVideoRequestOptions()
        options.isNetworkAccessAllowed = true
        options.deliveryMode = .highQualityFormat
        options.version = .current
        var sent = 0.0
        options.progressHandler = { [weak self] progress, _, _, _ in
            let fraction = min(0.99, max(0, progress))
            guard fraction - sent >= 0.02 else { return }
            sent = fraction
            self?.notifyListeners("pickProgress", data: ["key": key, "fraction": fraction])
        }
        PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { video, _, _ in
            DispatchQueue.main.async {
                guard let video = video, !video.tracks(withMediaType: .video).isEmpty else {
                    self.copyOut(provider, call: call, key: key)
                    return
                }
                self.notifyListeners("pickProgress", data: ["key": key, "fraction": 1.0])
                self.trim(.photos(id: id, asset: video), call: call, key: key)
            }
        }
    }

    /* Photos copies the whole video out to the app (downloading it from
       iCloud first if need be): the slow way, without Photos access. The
       file handed over is deleted when this callback returns: moved out
       to a file of our own inside it, which the trim screen reads and
       which is deleted once the kept stretch is saved. */
    private func copyOut(_ provider: NSItemProvider, call: CAPPluginCall, key: String) {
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
                self.notifyListeners("pickProgress", data: ["key": key, "fraction": 1.0])
                self.trim(.file(own), call: call, key: key)
            }
        }
        // At most every 2 %, so the page isn't flooded.
        var sent = 0.0
        pickProgress = progress.observe(\.fractionCompleted) { [weak self] p, _ in
            let fraction = min(0.99, max(0, p.fractionCompleted))
            guard fraction - sent >= 0.02 else { return }
            sent = fraction
            self?.notifyListeners("pickProgress", data: ["key": key, "fraction": fraction])
        }
    }

    // MARK: - Trim and keep

    /* What the trim screen shows: a file of our own (a recording, or a
       picked one copied out of Photos; deleted once done with) or a video
       read in place in Photos (its asset id kept for later steps). */
    enum TrimSource {
        case file(URL)
        case photos(id: String, asset: AVAsset)

        var asset: AVAsset {
            switch self {
            case .file(let url): return AVURLAsset(url: url)
            case .photos(_, let asset): return asset
            }
        }

        func discard() {
            if case .file(let url) = self { try? FileManager.default.removeItem(at: url) }
        }
    }

    /* The trim screen, then the chosen stretch processed and kept under
       key. Main thread. */
    private func trim(_ source: TrimSource, call: CAPPluginCall, key: String) {
        trimming = true
        let asset = source.asset
        let done = { (result: [String: Any]) in
            source.discard()
            self.trimming = false
            call.resolve(result)
        }
        guard bridge?.viewController != nil else { done(["saved": false, "reason": "failed"]); return }
        var screen: SetVideoTrimController?
        screen = SetVideoTrimController(asset: asset) { outcome in
            guard let trimScreen = screen else { return }
            switch outcome {
            case .cancelled:
                screen = nil
                done(["saved": false, "reason": "cancelled"])
            case .save(let range, let turns):
                // Kept as a job (its file moved in, or Photos' id), processed
                // in the background; the screen closes at once.
                var queued = false
                if let jobs = try? SetVideoJobs.app() {
                    switch source {
                    case .file(let url):
                        queued = (try? jobs.add(key: key, file: url, start: range.start, end: range.end, turns: turns)) != nil
                    case .photos(let id, _):
                        queued = (try? jobs.add(key: key, assetId: id, start: range.start, end: range.end, turns: turns)) != nil
                    }
                }
                screen = nil
                trimScreen.close {
                    done(queued ? ["saved": true, "processing": true] : ["saved": false, "reason": "failed"])
                    if queued { SetVideoProcessor.shared.added() }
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

    // The processor's jobs are only touched on the main thread.
    @objc func rename(_ call: CAPPluginCall) {
        guard let from = SetVideoPlugin.validKey(call.getString("from")),
              let to = SetVideoPlugin.validKey(call.getString("to")) else { call.reject("bad-key"); return }
        DispatchQueue.main.async {
            let file = (try? SetVideoStore.app().rename(from: from, to: to)) ?? false
            let job = SetVideoProcessor.shared.rename(from: from, to: to)
            call.resolve(["renamed": file || job])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let keys = (call.getArray("keys", String.self) ?? []).compactMap { SetVideoPlugin.validKey($0) }
        DispatchQueue.main.async {
            SetVideoProcessor.shared.cancel(keys: keys)
            SetVideoTransfers.shared.cancel(keys: keys)
            (try? SetVideoStore.app())?.remove(keys)
            call.resolve()
        }
    }

    // MARK: - Backup (SetVideoTransfers.swift; the rules in SetVideoBackupLogic)

    /* describe { keys } → { videos: [{ key, bytes, seconds, plan }] }:
       what each needs before it's backed up (plan "upload", "process",
       "too-long" or "unreadable"). Missing keys are left out. */
    @objc func describe(_ call: CAPPluginCall) {
        let keys = (call.getArray("keys", String.self) ?? []).compactMap { SetVideoPlugin.validKey($0) }
        DispatchQueue.global(qos: .utility).async {
            var videos: [[String: Any]] = []
            let store = try? SetVideoStore.app()
            for key in keys {
                guard let url = store?.file(for: key) else { continue }
                let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                let seconds = CMTimeGetSeconds(AVURLAsset(url: url).duration)
                let plan = SetVideoBackupPlan.of(bytes: bytes, seconds: seconds)
                videos.append(["key": key, "bytes": bytes, "seconds": seconds.isFinite ? seconds : 0, "plan": plan.rawValue])
            }
            call.resolve(["videos": videos])
        }
    }

    /* reprocess { key } → { processing }: a video kept before processing
       existed, made smaller (all of it) as a trim-screen one is. The old
       file stays until the new one is ready; "processed" says when. */
    @objc func reprocess(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        DispatchQueue.main.async {
            guard let file = SetVideoPlugin.file(for: key) else { call.resolve(["processing": false]); return }
            let seconds = CMTimeGetSeconds(AVURLAsset(url: file).duration)
            let copy = FileManager.default.temporaryDirectory.appendingPathComponent("again-\(UUID().uuidString).\(file.pathExtension.isEmpty ? "mov" : file.pathExtension)")
            guard seconds.isFinite, seconds > 0,
                  (try? FileManager.default.linkItem(at: file, to: copy)) != nil || (try? FileManager.default.copyItem(at: file, to: copy)) != nil,
                  let jobs = try? SetVideoJobs.app(),
                  (try? jobs.add(key: key, file: copy, start: 0, end: seconds)) != nil else {
                try? FileManager.default.removeItem(at: copy)
                call.resolve(["processing": false])
                return
            }
            SetVideoProcessor.shared.added()
            call.resolve(["processing": true])
        }
    }

    /* upload { key, uploadId, url, wifiOnly } → { started }: the video PUT
       to url in the background; "uploaded" { key, uploadId, ok, status }
       when done (status 403: the link ran out waiting, ask again). */
    @objc func upload(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        // Only R2's own https address (SetVideoLink).
        guard let url = SetVideoLink.url(call.getString("url")),
              let uploadId = call.getDouble("uploadId").map({ Int64($0) }), uploadId > 0 else {
            call.reject("bad-upload")
            return
        }
        let wifiOnly = call.getBool("wifiOnly") ?? true
        DispatchQueue.main.async {
            call.resolve(["started": SetVideoTransfers.shared.upload(key: key, uploadId: uploadId, url: url, wifiOnly: wifiOnly)])
        }
    }

    // uploading → { keys }: those with an upload under way.
    @objc func uploading(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            SetVideoTransfers.shared.uploadingKeys { keys in call.resolve(["keys": keys]) }
        }
    }

    /* download { key, url } → { saved, bytes? }: another phone's video kept
       under key, "downloadProgress" { key, fraction } on the way. */
    @objc func download(_ call: CAPPluginCall) {
        guard let key = SetVideoPlugin.validKey(call.getString("key")) else { call.reject("bad-key"); return }
        guard let url = SetVideoLink.url(call.getString("url")) else {
            call.reject("bad-url")
            return
        }
        DispatchQueue.main.async {
            var sent = 0.0
            SetVideoTransfers.shared.download(key: key, url: url, progress: { [weak self] fraction in
                guard fraction - sent >= 0.02 else { return }
                sent = fraction
                self?.notifyListeners("downloadProgress", data: ["key": key, "fraction": fraction])
            }, done: { bytes in
                if let bytes = bytes { call.resolve(["saved": true, "bytes": bytes]) } else { call.resolve(["saved": false]) }
            })
        }
    }

    @objc func list(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let listed = (try? SetVideoStore.app())?.list() ?? (videos: [], totalBytes: 0)
            let processing = Set(SetVideoProcessor.shared.processingKeys())
            var videos = listed.videos.map { v -> [String: Any] in
                var item: [String: Any] = ["key": v.key, "bytes": v.bytes]
                if processing.contains(v.key) { item["processing"] = true }
                return item
            }
            let stored = Set(listed.videos.map { $0.key })
            for key in processing.sorted() where !stored.contains(key) {
                videos.append(["key": key, "bytes": 0, "processing": true])
            }
            call.resolve(["videos": videos, "totalBytes": listed.totalBytes])
        }
    }
}
