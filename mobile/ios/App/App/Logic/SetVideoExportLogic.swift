import Foundation

/* The numbers behind turning a set video into its kept file
   (SetVideoExport.swift): at most 1080p, 30 fps and 2:00, HEVC at about
   4.5 Mbps for a full 1080p30 picture, AAC sound. Foundation only, so
   `swift test` checks them on a Mac (NativeTests/SetVideoExportLogicTests). */
public enum SetVideoExportPlan {
    /// Longest video kept, in seconds.
    public static let maxSeconds: Double = 120
    /// Highest frame rate kept.
    public static let maxFps: Double = 30
    /// The picture's long and short sides at most (1080p either way up).
    public static let maxLongSide = 1920
    public static let maxShortSide = 1080
    /// Video bits a second at a full 1080p30 picture; smaller pictures or
    /// lower frame rates get proportionally fewer, never under the floor.
    public static let fullBitrate = 4_500_000
    public static let minBitrate = 1_000_000
    /// AAC sound, at most stereo.
    public static let audioBitrate = 128_000
    public static let maxAudioChannels = 2
    /// A selection shorter than this is nothing to save.
    public static let minSeconds: Double = 0.5

    /* The picture as it's seen (a portrait recording is stored sideways
       with a quarter turn to show it upright: quarterTurns odd swaps width
       and height), scaled down to fit 1080p and never up, sides even (the
       encoder wants that). scale is what the stored picture is multiplied
       by. */
    public struct Size: Equatable {
        public let width: Int
        public let height: Int
        public let scale: Double
    }

    public static func outputSize(naturalWidth: Double, naturalHeight: Double, quarterTurns: Int) -> Size {
        let w0 = abs(naturalWidth), h0 = abs(naturalHeight)
        guard w0.isFinite, h0.isFinite, w0 >= 2, h0 >= 2 else {
            return Size(width: maxLongSide, height: maxShortSide, scale: 1)
        }
        let sideways = ((quarterTurns % 4) + 4) % 2 == 1
        let w = sideways ? h0 : w0, h = sideways ? w0 : h0
        let long = max(w, h), short = min(w, h)
        let scale = min(1, Double(maxLongSide) / long, Double(maxShortSide) / short)
        return Size(width: even(w * scale), height: even(h * scale), scale: scale)
    }

    private static func even(_ v: Double) -> Int {
        // Down, not to the nearest: never a pixel more than the picture
        // (the tiny extra stops 1439.99999 from a scale becoming 1438).
        return max(2, Int((v / 2 + 1e-6).rounded(.down)) * 2)
    }

    /* The quarter turns in a track's preferredTransform (a and b of its
       matrix): 0 upright, 1 a quarter turn clockwise (a portrait iPhone
       recording), 2 upside down, 3 the other way. */
    public static func quarterTurns(a: Double, b: Double) -> Int {
        let angle = atan2(b, a) * 180 / Double.pi
        let turns = Int((angle / 90).rounded())
        return ((turns % 4) + 4) % 4
    }

    /* A turn chosen on the trim screen (the rotate button), on top of the
       way the video already shows: quarter turns clockwise, 0…3. turned
       moves on by one (after 3, back to 0). */
    public static func turned(_ quarterTurns: Int) -> Int {
        return (((quarterTurns + 1) % 4) + 4) % 4
    }

    /* The picture turned by that many quarter turns clockwise, as the
       matrix a video composition wants (x' = a x + c y + tx,
       y' = b x + d y + ty, y down): the upright picture (width × height,
       before any scaling) lands back on 0,0, its sides swapped when the
       turns are odd. */
    public struct Turn: Equatable {
        public let a, b, c, d, tx, ty: Double
    }

    public static func turn(quarterTurns: Int, width: Double, height: Double) -> Turn {
        switch ((quarterTurns % 4) + 4) % 4 {
        case 1: return Turn(a: 0, b: 1, c: -1, d: 0, tx: height, ty: 0)
        case 2: return Turn(a: -1, b: 0, c: 0, d: -1, tx: width, ty: height)
        case 3: return Turn(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: width)
        default: return Turn(a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0)
        }
    }

    /// The kept frame rate: the original's, at most 30 (30 if unknown).
    public static func frameRate(source: Double) -> Double {
        guard source.isFinite, source > 0 else { return maxFps }
        return min(maxFps, source)
    }

    /// Video bits a second for a picture this size at this frame rate.
    public static func videoBitrate(width: Int, height: Int, fps: Double) -> Int {
        let full = Double(maxLongSide * maxShortSide) * maxFps
        let this = Double(max(0, width) * max(0, height)) * max(0, min(fps, maxFps))
        let bits = Double(fullBitrate) * this / full
        return max(minBitrate, min(fullBitrate, Int(bits.rounded())))
    }

    /// Sound channels kept: the original's, at most stereo (1 if unknown).
    public static func audioChannels(source: Int) -> Int {
        return max(1, min(maxAudioChannels, source))
    }

    /// About how big the kept file is, in bytes.
    public static func estimatedBytes(seconds: Double, videoBitrate: Int, hasAudio: Bool = true) -> Int {
        guard seconds.isFinite, seconds > 0 else { return 0 }
        let bits = Double(videoBitrate + (hasAudio ? audioBitrate : 0)) * seconds
        return Int((bits / 8).rounded())
    }

    /* The stretch of the video kept: inside the video, at most 2:00 (a
       longer one keeps its end and pulls the start in), nil if under half
       a second. Seconds from the video's start. */
    public struct Range: Equatable {
        public let start: Double
        public let end: Double
        public var seconds: Double { return end - start }
    }

    public static func range(start: Double, end: Double, duration: Double) -> Range? {
        guard duration.isFinite, duration > 0 else { return nil }
        let s0 = start.isFinite ? start : 0
        let e0 = end.isFinite ? end : duration
        let e = min(duration, max(0, e0))
        var s = min(e, max(0, s0))
        if e - s > maxSeconds { s = e - maxSeconds }
        guard e - s >= minSeconds else { return nil }
        return Range(start: s, end: e)
    }
}
