import Foundation

/* The parts of the set video camera screen (SetVideoCamera.swift) that
   need no camera, so `swift test` can check them on a Mac. */

/* The elapsed time over the camera while recording, as Apple's camera
   shows it: "00:00", "01:05", and hours only past one ("1:02:03"). */
public enum RecordingClock {
    public static func text(seconds: Double) -> String {
        let total = max(0, Int(seconds.isFinite ? seconds : 0))
        let h = total / 3600, m = (total % 3600) / 60, s = total % 60
        if h > 0 { return String(format: "%d:%02d:%02d", h, m, s) }
        return String(format: "%02d:%02d", m, s)
    }
}

/* Which way up the recording is saved. The camera screen itself stays
   upright (portrait), so the video takes the way the phone is held when
   recording starts, as Apple's camera does.

   The angle is the one AVCaptureConnection.videoRotationAngle wants:
   portrait 90, phone turned with its top to the left ("landscapeLeft" in
   UIDeviceOrientation) 0, to the right 180, upside down 270. Face up or
   down, or not known, keep the last way it was held. */
public enum CameraTurn: Equatable {
    case portrait, portraitUpsideDown, landscapeLeft, landscapeRight, flatOrUnknown

    public static func angle(for turn: CameraTurn, last: Double = 90) -> Double {
        switch turn {
        case .portrait: return 90
        case .landscapeLeft: return 0
        case .landscapeRight: return 180
        case .portraitUpsideDown: return 270
        case .flatOrUnknown: return last
        }
    }
}

/* The longest recording: the trim screen keeps at most 2:00 of it
   (SetVideoExportPlan.maxSeconds), so this only leaves room for a long
   get-ready and a slow walk back to the phone. */
public enum SetVideoCameraLimits {
    public static let maxRecordingSeconds: Double = 10 * 60
}

/* The zoom chips over the camera (".5  1×  2  3"), as in Apple's camera.

   Shown zoom ("1×") isn't the camera's own zoom factor: on a phone with
   an ultra wide lens the camera is one "virtual" camera whose factor 1 is
   the ultra wide, so 1× (the main lens) is its first switch-over factor
   (2 there) and the ultra wide is 0.5×. Each later switch-over is where a
   telephoto lens takes over (6 → 3×, 10 → 5×). Without an ultra wide,
   factor 1 is 1× and a switch-over is a telephoto (2 → 2×).

   Chips: 0.5× with an ultra wide, 1×, 2× (the main lens cropped, as
   Apple's has), and each telephoto, up to the most the camera zooms.
   One lens only (the front camera, an iPhone SE): no chips, pinch only.
   The chip for the zoom now shows it ("1.4×"); the others their lens
   ("2"). */
public struct CameraZoom: Equatable {
    public let base: Double       // the camera's factor shown as 1×
    public let lowest: Double     // shown
    public let highest: Double    // shown
    public let chips: [Double]    // shown, smallest first; empty: none

    public static let mostShown: Double = 10

    public init(startsUltraWide: Bool, switchOvers: [Double], minFactor: Double = 1, maxFactor: Double) {
        // Locals first: the closures below can't read self before every
        // property is set.
        let firstSwitch = switchOvers.first ?? 2
        let base = startsUltraWide ? firstSwitch : 1
        let lowest = max(minFactor, 1) / base
        let highest = max(1, min(maxFactor / base, CameraZoom.mostShown))
        self.base = base
        self.lowest = lowest
        self.highest = highest
        let lenses = switchOvers.count + 1
        guard lenses > 1 else { chips = []; return }
        let teles = (startsUltraWide ? Array(switchOvers.dropFirst()) : switchOvers).map { CameraZoom.tenths($0 / base) }
        var shown = [1.0, 2.0] + teles
        if startsUltraWide { shown.append(CameraZoom.tenths(lowest)) }
        chips = Array(Set(shown.filter { $0 >= lowest - 0.001 && $0 <= highest + 0.001 })).sorted()
    }

    // The camera's factor for a shown zoom, kept in range.
    public func factor(shown: Double) -> Double {
        min(max(shown, lowest), highest) * base
    }

    public func shown(factor: Double) -> Double {
        factor / base
    }

    // The chip that stands for the zoom now: the biggest not above it.
    public func selected(shown: Double) -> Int? {
        guard !chips.isEmpty else { return nil }
        let now = CameraZoom.tenths(shown)
        return chips.lastIndex(where: { $0 <= now + 0.001 }) ?? 0
    }

    public func label(chip index: Int, shown: Double) -> String {
        if index == selected(shown: shown) { return CameraZoom.text(CameraZoom.tenths(shown)) + "×" }
        let value = CameraZoom.text(chips[index])
        return value.hasPrefix("0.") ? String(value.dropFirst()) : value
    }

    static func tenths(_ value: Double) -> Double {
        (value * 10).rounded() / 10
    }

    // 1 → "1", 0.5 → "0.5", 2.5 → "2.5".
    static func text(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
    }
}
