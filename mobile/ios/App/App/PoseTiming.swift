import UIKit
import AVFoundation
import MediaPipeTasksVision

/* A test, not a feature (Set Video Sync Plan, "Pose check"): how long
   MediaPipe's body tracking takes on this phone for one clip, the way the
   pose check would run it. Between Set down and Picked up, 2 frames a
   second, 384 px wide, the full model, once on the graphics chip and once
   on the processor. done comes on the main queue with a summary and the
   poses (the same JSON the computer's prototype reads), nil if cancelled. */
final class PoseTiming {
    static let fps = 2.0
    static let width = 384

    private let generator: AVAssetImageGenerator
    private let lock = NSLock()
    private var cancelled = false

    private init(generator: AVAssetImageGenerator) {
        self.generator = generator
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
        generator.cancelAllCGImageGeneration()
    }

    private var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    struct Pass {
        var name = ""
        var setUp = 0.0      // seconds to load the model
        var seconds = 0.0    // seconds for every frame
        var seen = 0         // frames with at least one person
        var error: String?
    }

    static func run(asset: AVAsset, from: Double, to: Double, done: @escaping (String, Data?) -> Void) -> PoseTiming {
        let generator = AVAssetImageGenerator(asset: asset)
        let timing = PoseTiming(generator: generator)
        let duration = asset.duration.seconds
        let start = max(0, from), end = min(duration.isFinite ? duration : 0, to)
        guard let model = Bundle.main.path(forResource: "pose_landmarker_full", ofType: "task") else {
            DispatchQueue.main.async { done("The pose model isn't in this build.", nil) }
            return timing
        }
        guard let track = asset.tracks(withMediaType: .video).first, end > start else {
            DispatchQueue.main.async { done("No video to look at.", nil) }
            return timing
        }
        let shown = track.naturalSize.applying(track.preferredTransform)
        let w = abs(shown.width), h = abs(shown.height)
        let height = w > 0 ? Int((Double(width) * Double(h) / Double(w)).rounded()) : width
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: width, height: height)
        let tolerance = CMTime(seconds: 0.1, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        let seconds = stride(from: start, to: end, by: 1 / fps).map { $0 }
        let times = seconds.map { NSValue(time: CMTime(seconds: $0, preferredTimescale: 600)) }
        var images = [CGImage?](repeating: nil, count: times.count)
        var answered = 0
        let queue = DispatchQueue(label: "pose-timing")
        let began = Date()
        generator.generateCGImagesAsynchronously(forTimes: times) { requested, image, _, _, _ in
            queue.async {
                if let i = seconds.firstIndex(where: { abs($0 - requested.seconds) < 0.01 }) { images[i] = image }
                answered += 1
                guard answered == times.count else { return }
                let decode = Date().timeIntervalSince(began)
                guard !timing.isCancelled else { return }
                var poses: [[[[Double]]]] = []
                let gpu = PoseTiming.pass(.GPU, name: "graphics chip", model: model, images: images, keep: &poses)
                guard !timing.isCancelled else { return }
                var unused: [[[[Double]]]] = []
                let cpu = PoseTiming.pass(.CPU, name: "processor", model: model, images: images, keep: &unused)
                guard !timing.isCancelled else { return }
                let text = PoseTiming.summary(frames: times.count, got: images.compactMap { $0 }.count,
                                              from: start, to: end, decode: decode, passes: [gpu, cpu])
                let json = PoseTiming.json(seconds: seconds, poses: poses.isEmpty ? unused : poses,
                                           duration: duration, height: height, summary: text)
                DispatchQueue.main.async { done(text, json) }
            }
        }
        return timing
    }

    private static func pass(_ delegate: Delegate, name: String, model: String, images: [CGImage?], keep: inout [[[[Double]]]]) -> Pass {
        var pass = Pass(name: name)
        let loading = Date()
        let options = PoseLandmarkerOptions()
        options.baseOptions.modelAssetPath = model
        options.baseOptions.delegate = delegate
        options.runningMode = .image
        options.numPoses = 4
        options.minPoseDetectionConfidence = 0.4
        options.minPosePresenceConfidence = 0.4
        options.minTrackingConfidence = 0.4
        let landmarker: PoseLandmarker
        do {
            landmarker = try PoseLandmarker(options: options)
        } catch {
            pass.error = error.localizedDescription
            return pass
        }
        pass.setUp = Date().timeIntervalSince(loading)
        var found: [[[[Double]]]] = []
        let running = Date()
        for image in images {
            var frame: [[[Double]]] = []
            if let image = image, let picture = try? MPImage(uiImage: UIImage(cgImage: image)),
               let result = try? landmarker.detect(image: picture) {
                frame = result.landmarks.map { pose in
                    pose.map { [Double($0.x), Double($0.y), $0.visibility?.doubleValue ?? 0] }
                }
            }
            if !frame.isEmpty { pass.seen += 1 }
            found.append(frame)
        }
        pass.seconds = Date().timeIntervalSince(running)
        keep = found
        return pass
    }

    private static func summary(frames: Int, got: Int, from: Double, to: Double, decode: Double, passes: [Pass]) -> String {
        let one = { (v: Double) in String(format: "%.1f", v) }
        var lines = [
            "Pose timing, \(UIDevice.current.model) on iOS \(UIDevice.current.systemVersion)",
            "\(one(from))–\(one(to)) s: \(frames) frames at \(Int(fps)) a second, \(width) px wide",
            "Reading the frames: \(one(decode)) s (\(got) read)",
        ]
        for pass in passes {
            if let error = pass.error {
                lines.append("\(pass.name.capitalized): couldn't start (\(error))")
            } else {
                let each = frames > 0 ? pass.seconds / Double(frames) * 1000 : 0
                lines.append("\(pass.name.capitalized): \(one(pass.seconds)) s, \(Int(each.rounded())) ms a frame, "
                    + "a person in \(pass.seen) of \(frames) (model loaded in \(one(pass.setUp)) s)")
            }
        }
        return lines.joined(separator: "\n")
    }

    // The poses as the computer's prototype reads them: 0–1 of the picture.
    private static func json(seconds: [Double], poses: [[[[Double]]]], duration: Double, height: Int, summary: String) -> Data? {
        let frames: [[String: Any]] = seconds.enumerated().map { i, t in
            ["t": (t * 1000).rounded() / 1000, "poses": i < poses.count ? poses[i] : []]
        }
        let all: [String: Any] = ["duration": duration, "W": width, "H": height, "fps": fps,
                                  "model": "full", "summary": summary, "frames": frames]
        return try? JSONSerialization.data(withJSONObject: all)
    }
}
