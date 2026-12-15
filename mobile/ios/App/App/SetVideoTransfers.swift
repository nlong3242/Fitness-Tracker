import AVFoundation
import UIKit

/* Set videos to and from the backup (R2), for SetVideo.swift. The page gets
   the links from the server (it has the login) and hands them over; the
   files never pass through the web view.

   Uploads go through a background URLSession: iOS carries them on with the
   app in the background or closed, and relaunches the app in the
   background when they're done (AppDelegate hands over the session's
   completion handler). Each is told through uploaded(tag, ok, status),
   held until someone listens (a relaunch finishes before the page is up).

   - The file is first linked (not copied) to a staging folder, so
     replacing or deleting the video meanwhile can't upset the upload;
     the staged link goes once it's done.
   - Wi-Fi only: the request may not use mobile data or an expensive
     network, so it waits for Wi-Fi. The link expires after 6 hours, so
     one that waited longer fails (403) and the page asks again.

   Downloads (another phone's video) run in the foreground with progress,
   then the file is kept under the key in the set videos' folder.

   Main thread throughout (the sessions call back on the main queue). */
final class SetVideoTransfers: NSObject, URLSessionDataDelegate, URLSessionDownloadDelegate {
    static let shared = SetVideoTransfers()
    static let sessionId = "com.tsu2track.app.set-video-uploads"

    // Set by SetVideo.swift's load(); until then results wait in `held`.
    var uploaded: ((_ tag: SetVideoUploadTag, _ ok: Bool, _ status: Int) -> Void)? {
        didSet {
            guard let uploaded = uploaded else { return }
            let waiting = held
            held = []
            for item in waiting { uploaded(item.tag, item.ok, item.status) }
        }
    }
    // AppDelegate: iOS's handler for a background relaunch, called once
    // the session's events are all delivered.
    var backgroundDone: (() -> Void)?

    private var held: [(tag: SetVideoUploadTag, ok: Bool, status: Int)] = []
    private lazy var uploads: URLSession = {
        let config = URLSessionConfiguration.background(withIdentifier: SetVideoTransfers.sessionId)
        config.isDiscretionary = false
        config.sessionSendsLaunchEvents = true
        return URLSession(configuration: config, delegate: self, delegateQueue: .main)
    }()
    private lazy var downloads: URLSession = {
        return URLSession(configuration: .default, delegate: self, delegateQueue: .main)
    }()
    private var downloading: [Int: Download] = [:]

    private struct Download {
        let key: String
        let progress: (Double) -> Void
        let done: (_ bytes: Int?) -> Void
    }

    private override init() {
        super.init()
    }

    // Makes the background session (again, after a relaunch for it), and
    // deletes staged files no upload is using (left by a crash).
    func connect() {
        uploads.getAllTasks { tasks in
            let inUse = Set(tasks.compactMap { SetVideoUploadTag(text: $0.taskDescription)?.staged })
            DispatchQueue.main.async {
                guard let staging = SetVideoTransfers.stagingFolder(),
                      let names = try? FileManager.default.contentsOfDirectory(atPath: staging.path) else { return }
                // Staged over an hour ago (the time is in its name): never
                // one being staged just now.
                let old = Int(Date().timeIntervalSince1970) - 3600
                for name in names where !inUse.contains(name) {
                    let parts = name.split(separator: "-")
                    let staged = parts.count > 1 ? Int(parts[1]) ?? 0 : 0
                    if staged < old { try? FileManager.default.removeItem(at: staging.appendingPathComponent(name)) }
                }
            }
        }
    }

    // MARK: - Uploads

    /* Starts uploading the key's video to url (a presigned PUT). False if
       the key has no video or it couldn't be staged. */
    func upload(key: String, uploadId: Int64, url: URL, wifiOnly: Bool) -> Bool {
        guard let file = (try? SetVideoStore.app())?.file(for: key), let staging = SetVideoTransfers.stagingFolder() else {
            return false
        }
        // Its staging time in the name: a hard link shares the video's own dates.
        let staged = "up-\(Int(Date().timeIntervalSince1970))-\(UUID().uuidString).mov"
        let target = staging.appendingPathComponent(staged)
        do {
            try FileManager.default.linkItem(at: file, to: target)
        } catch {
            guard (try? FileManager.default.copyItem(at: file, to: target)) != nil else { return false }
        }
        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue("video/quicktime", forHTTPHeaderField: "Content-Type")
        request.allowsCellularAccess = !wifiOnly
        request.allowsExpensiveNetworkAccess = !wifiOnly
        let task = uploads.uploadTask(with: request, fromFile: target)
        task.taskDescription = SetVideoUploadTag(key: key, uploadId: uploadId, staged: staged).text
        task.resume()
        // An earlier upload of this key (a replaced video) stops.
        cancel(keys: [key], except: uploadId)
        return true
    }

    // The keys being uploaded now (also those carried over a relaunch).
    func uploadingKeys(_ then: @escaping ([String]) -> Void) {
        uploads.getAllTasks { tasks in
            let keys = Set(tasks.filter { $0.state == .running || $0.state == .suspended }
                .compactMap { SetVideoUploadTag(text: $0.taskDescription)?.key })
            DispatchQueue.main.async { then(keys.sorted()) }
        }
    }

    // Videos deleted or replaced: their uploads stop (and say so, not ok),
    // all but the upload `except` (the one just started).
    func cancel(keys: [String], except: Int64? = nil) {
        let gone = Set(keys)
        guard !gone.isEmpty else { return }
        uploads.getAllTasks { tasks in
            for task in tasks {
                guard let tag = SetVideoUploadTag(text: task.taskDescription), gone.contains(tag.key),
                      tag.uploadId != except else { continue }
                task.cancel()
            }
        }
    }

    private static func stagingFolder() -> URL? {
        guard let caches = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else {
            return nil
        }
        let folder = caches.appendingPathComponent("set-video-uploads", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    // MARK: - Downloads

    /* The video at url (a presigned GET) kept under key. progress(0–1) as
       it comes; done(bytes) once kept, done(nil) if it couldn't be. */
    func download(key: String, url: URL, progress: @escaping (Double) -> Void, done: @escaping (Int?) -> Void) {
        let task = downloads.downloadTask(with: url)
        downloading[task.taskIdentifier] = Download(key: key, progress: progress, done: done)
        task.resume()
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
                    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        // Bigger than the server takes: stopped, not downloaded whole and
        // then thrown away (the phone's space). Ends as a failed download.
        if totalBytesWritten > Int64(SetVideoBackupPlan.maxBytes) {
            downloadTask.cancel()
            return
        }
        guard let download = downloading[downloadTask.taskIdentifier], totalBytesExpectedToWrite > 0 else { return }
        download.progress(min(0.99, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)))
    }

    // The file is only there during this call: moved out at once.
    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let download = downloading.removeValue(forKey: downloadTask.taskIdentifier) else { return }
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            download.done(nil)
            return
        }
        let temp = FileManager.default.temporaryDirectory.appendingPathComponent("down-\(UUID().uuidString).mov")
        do {
            try FileManager.default.moveItem(at: location, to: temp)
            // Kept only if it's a video of a size the server takes: no
            // bigger, and with a picture (Refactor Plan 2, S2-04).
            let size = (try? temp.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            guard SetVideoLink.keeps(downloadedBytes: size),
                  !AVURLAsset(url: temp).tracks(withMediaType: .video).isEmpty else {
                try? FileManager.default.removeItem(at: temp)
                download.done(nil)
                return
            }
            try SetVideoStore.app().store(temp, as: download.key, copy: false)
            let bytes = (try? SetVideoStore.app().file(for: download.key))
                .flatMap { try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize } ?? 0
            download.done(bytes)
        } catch {
            try? FileManager.default.removeItem(at: temp)
            download.done(nil)
        }
    }

    // MARK: - Either finished

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if session === downloads {
            // A download that failed before its file came (no network).
            if let download = downloading.removeValue(forKey: task.taskIdentifier) { download.done(nil) }
            return
        }
        guard let tag = SetVideoUploadTag(text: task.taskDescription) else { return }
        if let staging = SetVideoTransfers.stagingFolder() {
            try? FileManager.default.removeItem(at: staging.appendingPathComponent(tag.staged))
        }
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        let ok = error == nil && (200..<300).contains(status)
        if let uploaded = uploaded {
            uploaded(tag, ok, status)
        } else {
            held.append((tag, ok, status))
        }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let handler = backgroundDone
        backgroundDone = nil
        handler?()
    }
}
