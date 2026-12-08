import UIKit
import AVFoundation
import MediaPipeTasksVision

/* Body tracking for the trim screen (PoseCheck has the rules). Started as
   the screen opens, next to SetFinderSampler: it reads the whole video at
   2 frames a second, 384 px wide, and finds the poses in each frame as it
   comes (keeping only the 13 joints, not the pictures). finish, once
   SetFinder has found Set down, Picked up and the set area, waits for the
   last frame; far away (a small set area), it reads that stretch again,
   zoomed in; then PoseCheck.check. done comes on the main queue, not at
   all if cancelled. Nothing found, or the model can't start: no pose set,
   and the trim keeps SetFinder's. */
final class PoseFinder {
    static let fps = SetFinder.samplesPerSecond
    static let width = 384

    struct Result {
        var pose: PoseCheck.Found?
        var frames: [PoseCheck.Frame] = []   // Set down to Picked up, as checked
        var zoom: PoseCheck.Box?             // far away: the set area's box
        var closer: PoseCheck.Box?           // you went missing: the box around you
        var aspect = 1.0
        var seconds = 0.0                    // from opening to the answer
        var problem: String?
    }

    private let asset: AVAsset
    private let began = Date()
    private let queue = DispatchQueue(label: "pose-finder")   // everything below
    // Two copies of the model, each on its own queue, take every other
    // frame: the phone has the cores, and each frame is looked at on its own
    // (image mode), so which copy looks makes no difference to the poses.
    private let workers = [DispatchQueue(label: "pose-finder-1"), DispatchQueue(label: "pose-finder-2")]
    private let lock = NSLock()
    private var cancelled = false
    private var generators: [AVAssetImageGenerator] = []

    private var landmarkers: [PoseLandmarker] = []   // set before the first frame, then only read
    private var problem: String?
    private var aspect = 1.0
    private var duration = 0.0
    private var times: [Double] = []
    private var poses: [[[PoseCheck.Point]]?] = []
    private var answered = 0
    private var whenRead: [() -> Void] = []

    private init(asset: AVAsset) {
        self.asset = asset
    }

    static func start(asset: AVAsset) -> PoseFinder {
        let finder = PoseFinder(asset: asset)
        finder.queue.async { finder.readAll() }
        return finder
    }

    func cancel() {
        lock.lock()
        cancelled = true
        let all = generators
        lock.unlock()
        all.forEach { $0.cancelAllCGImageGeneration() }
    }

    private var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    private func generator(maximumWidth: Int?) -> AVAssetImageGenerator? {
        lock.lock()
        defer { lock.unlock() }
        if cancelled { return nil }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        if let width = maximumWidth {
            generator.maximumSize = CGSize(width: Double(width), height: Double(width) / aspect)
        }
        let tolerance = CMTime(seconds: 0.1, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance
        generators.append(generator)
        return generator
    }

    // MARK: - The whole video (on queue)

    private func readAll() {
        duration = asset.duration.seconds
        guard let track = asset.tracks(withMediaType: .video).first, duration.isFinite, duration > 0 else {
            problem = "no video"
            return finishReading()
        }
        let shown = track.naturalSize.applying(track.preferredTransform)
        aspect = abs(shown.height) > 0 ? abs(shown.width) / abs(shown.height) : 1
        guard let model = Bundle.main.path(forResource: "pose_landmarker_full", ofType: "task") else {
            problem = "no model"
            return finishReading()
        }
        let options = PoseLandmarkerOptions()
        options.baseOptions.modelAssetPath = model
        options.runningMode = .image
        options.numPoses = 4
        options.minPoseDetectionConfidence = 0.4
        options.minPosePresenceConfidence = 0.4
        options.minTrackingConfidence = 0.4
        do {
            landmarkers = try workers.map { _ in try PoseLandmarker(options: options) }
        } catch {
            problem = "model: \(error.localizedDescription)"
            return finishReading()
        }
        let count = max(1, Int(duration * Self.fps))
        times = (0..<count).map { Double($0) / Self.fps }
        poses = [[[PoseCheck.Point]]?](repeating: nil, count: count)
        guard let reader = generator(maximumWidth: Self.width) else { return }
        let requested = times.map { NSValue(time: CMTime(seconds: $0, preferredTimescale: 600)) }
        reader.generateCGImagesAsynchronously(forTimes: requested) { [self] at, image, _, _, _ in
            let i = Int((at.seconds * Self.fps).rounded())
            self.track(image, in: nil, slot: i) { found in
                if i >= 0 && i < self.poses.count, let found = found { self.poses[i] = found }
                self.answered += 1
                if self.answered == requested.count { self.finishReading() }
            }
        }
    }

    private func finishReading() {
        let waiting = whenRead
        whenRead = []
        answered = -1   // read
        waiting.forEach { $0() }
    }

    /// The poses in a picture (nil: none read) on one of the workers; then, on queue.
    private func track(_ image: CGImage?, in box: PoseCheck.Box?, slot: Int, then: @escaping ([[PoseCheck.Point]]?) -> Void) {
        let k = abs(slot) % workers.count
        workers[k].async {
            var found: [[PoseCheck.Point]]?
            if let image = image, !self.isCancelled, k < self.landmarkers.count {
                found = self.detect(image, in: box, with: self.landmarkers[k])
            }
            self.queue.async { then(found) }
        }
    }

    /// The poses in a picture, or in a part of it (box), as 0–1 of the whole picture.
    private func detect(_ image: CGImage, in box: PoseCheck.Box?, with landmarker: PoseLandmarker) -> [[PoseCheck.Point]] {
        var picture = image
        if let box = box {
            let w = Double(image.width), h = Double(image.height)
            let part = CGRect(x: box.x * w, y: box.y * h, width: box.width * w, height: box.height * h).integral
            guard let cropped = image.cropping(to: part) else { return [] }
            picture = cropped
        }
        guard let input = try? MPImage(uiImage: UIImage(cgImage: picture)),
              let result = try? landmarker.detect(image: input) else { return [] }
        return result.landmarks.compactMap { pose -> [PoseCheck.Point]? in
            guard pose.count > PoseCheck.joints.max() ?? 0 else { return nil }
            return PoseCheck.joints.map { (j: Int) -> PoseCheck.Point in
                let mark = pose[j]
                var x = Double(mark.x), y = Double(mark.y)
                if let box = box {
                    x = box.x + x * box.width
                    y = box.y + y * box.height
                }
                return PoseCheck.Point(x: x, y: y, seen: mark.visibility?.doubleValue ?? 0)
            }
        }
    }

    // MARK: - The answer

    func finish(found: SetFinder.Found, done: @escaping (Result) -> Void) {
        queue.async {
            let go = { self.check(found, done: done) }
            if self.answered < 0 { go() } else { self.whenRead.append(go) }
        }
    }

    // On queue, everything read.
    private func check(_ found: SetFinder.Found, done: @escaping (Result) -> Void) {
        guard !isCancelled else { return }
        var result = Result(aspect: aspect, problem: problem)
        let from = found.setDown ?? 0, to = found.pickedUp ?? duration
        let window = times.indices.filter { times[$0] >= from && times[$0] <= to }
        guard problem == nil, !window.isEmpty else { return answer(result, done) }
        let columns = SetFinderSampler.width / SetFinder.square
        result.zoom = PoseCheck.zoom(found.area, columns: columns, aspect: aspect)
        // Then, with no reps and you often missing (a face hidden mid-rep),
        // a closer look at just you; its set, if it finds one.
        let checkFrames = { (frames: [PoseCheck.Frame]) in
            result.frames = frames
            result.pose = PoseCheck.check(frames, aspect: self.aspect, fps: Self.fps, from: from, to: to)
            guard let box = PoseCheck.closerLook(frames, aspect: self.aspect, from: from, to: to, pose: result.pose) else {
                return self.answer(result, done)
            }
            result.closer = box
            self.look(at: window, in: box) { closer in
                if let pose = PoseCheck.check(closer, aspect: self.aspect, fps: Self.fps, from: from, to: to) {
                    result.pose = pose
                    result.frames = closer
                }
                self.answer(result, done)
            }
        }
        // Far away: that stretch again, only the set area, read bigger.
        guard let box = result.zoom else {
            return checkFrames(window.map { PoseCheck.Frame(time: times[$0], poses: poses[$0] ?? []) })
        }
        look(at: window, in: box, then: checkFrames)
    }

    /* The frames at those indices again, only the box, read just big
       enough for the box to come out 384 px wide, as on the PC where these
       looks were tuned (the model works at 256 px; reading 4K frames whole
       was most of the wait). Then, on queue. */
    private func look(at window: [Int], in box: PoseCheck.Box, then: @escaping ([PoseCheck.Frame]) -> Void) {
        let width = Int((Double(Self.width) / max(box.width, 0.05)).rounded(.up))
        guard let reader = generator(maximumWidth: width) else { return }
        var found = [[[PoseCheck.Point]]](repeating: [], count: window.count)
        var left = window.count
        let requested = window.map { NSValue(time: CMTime(seconds: times[$0], preferredTimescale: 600)) }
        reader.generateCGImagesAsynchronously(forTimes: requested) { [self] at, image, _, _, _ in
            let t = at.seconds
            let k = window.firstIndex(where: { abs(self.times[$0] - t) < 0.01 })
            self.track(image, in: box, slot: k ?? 0) { poses in
                if let k = k, let poses = poses { found[k] = poses }
                left -= 1
                if left == 0 && !self.isCancelled {
                    then(window.indices.map { PoseCheck.Frame(time: self.times[window[$0]], poses: found[$0]) })
                }
            }
        }
    }

    private func answer(_ result: Result, _ done: @escaping (Result) -> Void) {
        var result = result
        result.seconds = Date().timeIntervalSince(began)
        DispatchQueue.main.async { if !self.isCancelled { done(result) } }
    }

    // MARK: - For a computer

    /// What pose found, for SetFinder.report.
    static func report(_ result: Result) -> String {
        let one = { (v: Double) in String(format: "%.1f", v) }
        var lines = ["pose " + (result.problem.map { "couldn't run: \($0)" }
            ?? result.pose.map { "\(one($0.start))-\(one($0.end)), \($0.reps) reps" } ?? "-")]
        lines.append("pose frames \(result.frames.count), a person in \(result.frames.filter { !$0.poses.isEmpty }.count)")
        let box = { (b: PoseCheck.Box?) -> String in b.map { b in [b.x, b.y, b.width, b.height].map { String(format: "%.3f", $0) }.joined(separator: ",") } ?? "-" }
        lines.append("pose zoom " + box(result.zoom))
        lines.append("pose closer " + box(result.closer))
        lines.append("pose seconds \(one(result.seconds))")
        return lines.joined(separator: "\n") + "\n"
    }

    /// The poses as the computer's prototype reads them (joints: PoseCheck.joints).
    static func json(_ result: Result, duration: Double) -> Data? {
        let frames: [[String: Any]] = result.frames.map { f in
            ["t": (f.time * 1000).rounded() / 1000,
             "poses": f.poses.map { pose in pose.map { [($0.x * 10000).rounded() / 10000, ($0.y * 10000).rounded() / 10000, ($0.seen * 1000).rounded() / 1000] } }]
        }
        var all: [String: Any] = ["joints": PoseCheck.joints, "duration": duration, "W": 1000 * result.aspect, "H": 1000,
                                  "fps": fps, "model": "full", "frames": frames]
        if let b = result.zoom { all["zoom"] = [b.x, b.y, b.width, b.height] }
        if let b = result.closer { all["closer"] = [b.x, b.y, b.width, b.height] }
        if let p = result.pose { all["pose"] = [p.start, p.end, Double(p.reps)] }
        return try? JSONSerialization.data(withJSONObject: all)
    }
}
