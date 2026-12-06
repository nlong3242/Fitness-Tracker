import Foundation

/* The trim screen's selection (SetVideoTrim.swift): the two handles, kept
   inside the video and at least half a second apart, the length shown
   against the 2:00 most, and how far a drag moves a handle. */
public struct TrimSelection: Equatable {
    public private(set) var start: Double
    public private(set) var end: Double
    public let duration: Double

    public init(start: Double, end: Double, duration: Double) {
        let d = duration.isFinite ? max(0, duration) : 0
        self.duration = d
        let gap = min(SetVideoExportPlan.minSeconds, d)
        let e = min(d, max(gap, end.isFinite ? end : d))
        self.end = e
        self.start = min(e - gap, max(0, start.isFinite ? start : 0))
    }

    public init(_ range: SetVideoExportPlan.Range?, duration: Double) {
        self.init(start: range?.start ?? 0, end: range?.end ?? duration, duration: duration)
    }

    public var seconds: Double { return end - start }

    /// Save works up to 2:00 (and from half a second).
    public var canSave: Bool {
        return seconds <= SetVideoExportPlan.maxSeconds + 0.001 && seconds >= min(SetVideoExportPlan.minSeconds, duration)
    }

    public var tooLong: Bool { return !canSave && seconds > SetVideoExportPlan.maxSeconds }

    /// "0:42 / 2:00 max"
    public var lengthText: String {
        return "\(TrimSelection.clock(seconds)) / \(TrimSelection.clock(SetVideoExportPlan.maxSeconds)) max"
    }

    public mutating func moveStart(to t: Double) {
        guard t.isFinite else { return }
        let gap = min(SetVideoExportPlan.minSeconds, duration)
        start = min(end - gap, max(0, t))
    }

    public mutating func moveEnd(to t: Double) {
        guard t.isFinite else { return }
        let gap = min(SetVideoExportPlan.minSeconds, duration)
        end = max(start + gap, min(duration, t))
    }

    public var range: SetVideoExportPlan.Range {
        return SetVideoExportPlan.Range(start: start, end: end)
    }

    /* Seconds a drag of `points` moves a handle, the strip showing
       `secondsPerPoint`: a quarter as far when the finger moves slowly
       (under 150 points a second), for fine steps, as in Photos. */
    public static let slowDrag = 150.0
    public static let fineFactor = 0.25

    public static func dragSeconds(points: Double, velocity: Double, secondsPerPoint: Double) -> Double {
        guard points.isFinite, secondsPerPoint.isFinite else { return 0 }
        let factor = abs(velocity) < slowDrag ? fineFactor : 1
        return points * secondsPerPoint * factor
    }

    /// "0:42", "2:47", "12:05": whole seconds, rounded down.
    public static func clock(_ seconds: Double) -> String {
        let total = max(0, Int(seconds.isFinite ? seconds : 0))
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}
