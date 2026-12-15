import UIKit
import AVFoundation

/* Looks through a video for SetFinder: tiny grey frames (64 px wide,
   SetFinder.samplesPerSecond a second), each pair turned into the squares
   that changed, then SetFinder.find. done comes on a background queue
   with the samples too (for SetFinder.report), not at all if cancelled. */
final class SetFinderSampler {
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

    static func run(asset: AVAsset, done: @escaping (SetFinder.Found, [[Bool]]) -> Void) -> SetFinderSampler {
        let generator = AVAssetImageGenerator(asset: asset)
        let sampler = SetFinderSampler(generator: generator)
        let duration = asset.duration.seconds
        guard let track = asset.tracks(withMediaType: .video).first, duration.isFinite, duration > 0 else {
            DispatchQueue.global().async { done(SetFinder.Found(), []) }
            return sampler
        }
        // The picture as it's seen (upright), 64 px wide.
        let shown = track.naturalSize.applying(track.preferredTransform)
        let width = SetFinder.sampleWidth
        let height = SetFinder.sampleHeight(shownWidth: Double(shown.width), shownHeight: Double(shown.height))
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: width * 2, height: height * 2)
        let tolerance = CMTime(seconds: 0.1, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        let step = 1 / SetFinder.samplesPerSecond
        let count = max(1, Int(duration / step))
        let times = (0..<count).map { NSValue(time: CMTime(seconds: Double($0) * step, preferredTimescale: 600)) }
        var frames = [[UInt8]?](repeating: nil, count: count)
        var answered = 0
        let queue = DispatchQueue(label: "set-finder-sampler")
        generator.generateCGImagesAsynchronously(forTimes: times) { requested, image, _, _, _ in
            let gray = image.flatMap { SetFinderSampler.gray($0, width: width, height: height) }
            queue.async {
                let i = Int((requested.seconds / step).rounded())
                if i >= 0 && i < count { frames[i] = gray }
                answered += 1
                guard answered == count, !sampler.isCancelled else { return }
                guard let samples = SetFinder.samples(frames, width: width, height: height) else {
                    done(SetFinder.Found(), [])
                    return
                }
                done(SetFinder.find(samples), samples)
            }
        }
        return sampler
    }

    // A picture drawn into width × height grey bytes, row by row.
    private static func gray(_ image: CGImage, width: Int, height: Int) -> [UInt8]? {
        var bytes = [UInt8](repeating: 0, count: width * height)
        let drawn: Bool = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: width, height: height,
                                          bitsPerComponent: 8, bytesPerRow: width,
                                          space: CGColorSpaceCreateDeviceGray(),
                                          bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            context.interpolationQuality = .low
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn ? bytes : nil
    }
}
