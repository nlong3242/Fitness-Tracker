import UIKit
import AVFoundation
import Photos

/* How a set video is read from Photos, by the trim screen and later by the
   processor: they must agree, or the processed file is cut from another
   version of the video than the one the handles were put on. iCloud ones
   are downloaded; the edited version, as Photos shows it. */
extension PHVideoRequestOptions {
    static func setVideo() -> PHVideoRequestOptions {
        let options = PHVideoRequestOptions()
        options.isNetworkAccessAllowed = true
        options.deliveryMode = .highQualityFormat
        options.version = .current
        return options
    }
}

/* Works through the set videos waiting to be processed (SetVideoJobs),
   one at a time, in the background: the trim screen's Save adds a job and
   closes at once, and the set shows its video as "processing" until this
   is done.

   Each job's stretch goes through SetVideoExport into the set videos'
   folder (SetVideoStore) under the job's key as it is by then (a draft
   may have become its set meanwhile). A video already there for the key
   (Replace) stays until the new one is ready.

   - Sent to the background: iOS gives a little time to finish
     (beginBackgroundTask); if that runs out, the export stops and the try
     is given back, to carry on when the app is next opened or comes back.
   - The app closed mid-way: the job is still on disk and runs again at
     the next launch (resumeAtLaunch); one out of tries is dropped.
   - done(key, saved, hasVideo) after each: hasVideo says whether the key
     still has a video (an older one kept when the new one failed).

   Main thread throughout. */
final class SetVideoProcessor {
    static let shared = SetVideoProcessor()

    var done: ((_ key: String, _ saved: Bool, _ hasVideo: Bool) -> Void)?

    private var current: String?          // the job running
    private var export: SetVideoExport?
    private var stoppedByIOS = false
    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid
    private var watching = false

    private init() {}

    private var jobs: SetVideoJobs? { return try? SetVideoJobs.app() }

    // Keys with a video on its way.
    func processingKeys() -> [String] {
        return jobs?.keys() ?? []
    }

    // At launch: those out of tries are dropped (and said so), the rest start.
    func resumeAtLaunch() {
        watchForeground()
        guard let jobs = jobs else { return }
        for job in jobs.sortOut().dropped { report(job.key, saved: false) }
        next()
    }

    // A new job has been added.
    func added() {
        watchForeground()
        next()
    }

    // Videos deleted: their jobs go, and the one running stops.
    func cancel(keys: [String]) {
        guard let jobs = jobs else { return }
        let gone = jobs.remove(keys: keys)
        if let running = current, gone.contains(where: { $0.id == running }) {
            export?.cancel()
        }
    }

    // A draft's job follows it to its set.
    func rename(from: String, to: String) -> Bool {
        return jobs?.rename(from: from, to: to) ?? false
    }

    private func watchForeground() {
        guard !watching else { return }
        watching = true
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.next()
        }
    }

    // MARK: - One job

    private func next() {
        guard current == nil, let jobs = jobs, let job = jobs.all().first else { return }
        guard let started = jobs.startTry(job.id) else { return }
        if started.tries > SetVideoJobs.maxTries {
            jobs.finish(job.id)
            report(job.key, saved: false)
            next()
            return
        }
        current = job.id
        stoppedByIOS = false
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "set-video") { [weak self] in
            // Out of background time: stop, and carry on next time.
            guard let self = self else { return }
            self.stoppedByIOS = true
            self.export?.cancel()
            // Apple requires it ended here; finished() then finds it ended.
            self.endBackgroundTask()
        }
        asset(for: job, in: jobs) { [weak self] asset in
            guard let self = self else { return }
            guard self.current == job.id else { return }
            guard let asset = asset else {
                self.finished(job, file: nil)
                return
            }
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("kept-\(UUID().uuidString).mov")
            self.export = SetVideoExport.run(asset: asset, start: job.start, end: job.end, turns: job.turns ?? 0, to: out) { result in
                DispatchQueue.main.async {
                    if case .success(let file) = result { self.finished(job, file: file) } else { self.finished(job, file: nil) }
                }
            }
        }
    }

    // What the job reads: its own file, or the video in Photos.
    private func asset(for job: SetVideoJob, in jobs: SetVideoJobs, then: @escaping (AVAsset?) -> Void) {
        if let url = jobs.source(of: job) {
            then(AVURLAsset(url: url))
            return
        }
        guard let id = job.assetId,
              let photo = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
            then(nil)
            return
        }
        let options = PHVideoRequestOptions.setVideo()
        PHImageManager.default().requestAVAsset(forVideo: photo, options: options) { video, _, _ in
            DispatchQueue.main.async { then(video) }
        }
    }

    private func finished(_ job: SetVideoJob, file: URL?) {
        export = nil
        current = nil
        // Ended before anything below can call next(), which starts the
        // next job's task in the same property (a defer here ended the new
        // task and leaked this one, and iOS then killed the app in the
        // background: Refactor Plan 2, Q4-01).
        endBackgroundTask()
        guard let jobs = jobs else { return }
        // The job as it is now: renamed, or deleted meanwhile.
        guard let now = jobs.job(job.id) else {
            if let file = file { try? FileManager.default.removeItem(at: file) }
            next()
            return
        }
        if let file = file {
            let kept = (try? SetVideoStore.app().store(file, as: now.key, copy: false)) != nil
            if !kept { try? FileManager.default.removeItem(at: file) }
            jobs.finish(now.id)
            report(now.key, saved: kept)
        } else if stoppedByIOS {
            jobs.giveBackTry(now.id)
            return   // until the app is opened again
        } else if now.tries >= SetVideoJobs.maxTries || (now.file == nil && now.assetId == nil) {
            jobs.finish(now.id)
            report(now.key, saved: false)
        }
        // A try left: next() runs it again.
        next()
    }

    private func endBackgroundTask() {
        guard backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTask)
        backgroundTask = .invalid
    }

    private func report(_ key: String, saved: Bool) {
        let hasVideo = (try? SetVideoStore.app().file(for: key)) != nil
        done?(key, saved, hasVideo)
    }
}
