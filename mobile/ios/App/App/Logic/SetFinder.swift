import Foundation

/* Where the trim screen's handles start: around the set in a video of it.

   The phone stands still while it films, so what moves in the picture is
   almost always the person. The video is sampled twice a second as tiny
   grey frames (about 64 px wide); each pair of frames next to each other
   gives a sample: which 8 × 8 px squares of the picture changed.

   - Nearly every square changing means the phone itself is moving: the
     opening stretch of that ends at Set down, the closing one starts at
     Picked up. Moving it again within 15 s (a better frame) and the
     wobble as it settles still count as setting it down.
   - In between, the set is the stretch of steady movement with the most
     of it (gaps under 4 s joined, at least 5 s long), measured against the
     clip's own quiet level. The 10 s after Set down and before Picked up (or the
     clip's start and end, on a tripod: walking to the bench and back,
     close to the phone) don't count
     towards the most.
     If nothing passes (filmed from far away, the person a few squares
     wide), the same is looked for in just the busiest squares.
   - The squares busy during it are the set area (the bench). The start is
     moved back to when movement in those squares began, and the end on to
     when it stopped (over pauses up to 10 s: a breather before the last
     reps doesn't cut them off); a tail with as much movement elsewhere
     (walking back to the phone) is cut.

   SetFinderSampler.swift takes the frames; everything here is plain numbers so
   `swift test` checks it (NativeTests/SetFinderTests.swift, with made-up
   clips and two real ones). */
public enum SetFinder {
    public static let samplesPerSecond = 2.0
    /// The squares, in pixels of the tiny frame.
    public static let square = 8
    /// The tiny frame's width in pixels (the picture as it's shown, scaled down).
    public static let sampleWidth = 64
    /// Squares across a frame.
    public static var columns: Int { return sampleWidth / square }
    /// A square has changed when its pixels differ by this much on average (0–255 grey).
    public static let changeLevel = 6.0

    static let phoneMovingShare = 0.85   // of all squares
    static let edgeSeconds = 3.0         // phone movement must start or end this near the clip's edge
    static let movingGapSamples = 2      // short pauses inside a stretch of phone movement
    static let nudgeSeconds = 15.0       // phone moved again this soon after set down (or before pick-up)
    static let settlingShare = 0.4       // the wobble right after set down, of all squares
    static let hotShare = 0.5            // far away: squares at least half as busy as the busiest; half of them moving
    static let hotMinSeconds = 5.0       // ...and the busiest moved at least this long
    static let walkSeconds = 10.0        // after Set down (or the start) and before Picked up (or the end): not scored
    static let touchSamples = 2          // a stretch this near Set down or Picked up runs out of or into it
    static let laterGapSeconds = 10.0    // a later stretch after this long a break...
    static let laterShare = 0.5          // ...with this share of the most movement is the set
    static let smoothing = 2             // samples either side
    static let quietPercentile = 0.2     // the set area's quiet level, for its end
    /// The whole picture's quiet level (and the set area's, for its start):
    /// a long, faint set can fill most of the clip, and then a higher
    /// percentile lands inside the set and puts the bar above it.
    static let stillPercentile = 0.1
    static let quietTimes = 2.0
    static let minLevel = 0.08           // share of all squares
    static let maxLevel = 0.12           // so a set filling most of the clip still counts
    static let joinGapSeconds = 4.0
    static let minSetSeconds = 5.0
    static let areaShare = 0.25          // of the set's samples, for a square to be in the set area
    static let areaMinLevel = 0.15       // share of the set area's squares
    static let backGapSamples = 2
    static let backMaxSeconds = 60.0
    static let forwardGapSeconds = 10.0  // pauses inside the set, after its busiest stretch
    static let areaCoversFrameShare = 0.5

    // MARK: - Frames to samples

    /* The tiny frame's height for a picture shown this size (upright): as
       tall as keeps its shape, at least a square; sampleWidth when the size
       can't be read. */
    public static func sampleHeight(shownWidth: Double, shownHeight: Double) -> Int {
        let w = abs(shownWidth), h = abs(shownHeight)
        return w > 0 ? max(square, Int((Double(sampleWidth) * h / w).rounded())) : sampleWidth
    }

    /* The video's grey frames (in time order, nil where one couldn't be
       had) → a sample per pair, the squares that changed. A missing frame
       stands in as the one before (no change), so every sample keeps its
       place in time. nil when no frame came at all. */
    public static func samples(_ frames: [[UInt8]?], width: Int, height: Int) -> [[Bool]]? {
        guard let firstFrame = frames.first(where: { $0 != nil }) ?? nil else { return nil }
        var samples = [[Bool]]()
        var previous = firstFrame
        for (i, frame) in frames.enumerated() {
            let now = frame ?? previous
            if i > 0 { samples.append(changedSquares(previous, now, width: width, height: height)) }
            previous = now
        }
        return samples
    }

    /* Which squares changed between two grey frames of the same size
       (row by row, width × height bytes). Squares that don't fit whole at
       the right or bottom edge are left out. */
    public static func changedSquares(_ a: [UInt8], _ b: [UInt8], width: Int, height: Int) -> [Bool] {
        let cols = width / square, rows = height / square
        guard cols > 0, rows > 0, a.count >= width * height, b.count >= width * height else { return [] }
        var out = [Bool]()
        out.reserveCapacity(cols * rows)
        for r in 0..<rows {
            for c in 0..<cols {
                var sum = 0
                for y in 0..<square {
                    let row = (r * square + y) * width + c * square
                    for x in 0..<square {
                        sum += abs(Int(a[row + x]) - Int(b[row + x]))
                    }
                }
                out.append(Double(sum) / Double(square * square) > changeLevel)
            }
        }
        return out
    }

    // MARK: - Finding

    /* What was found, in seconds from the video's start. Sample i compares
       frames i and i + 1, so it covers i / 2 s to (i + 1) / 2 s. */
    public struct Found: Equatable {
        public var setDown: Double?
        public var pickedUp: Double?
        public var setStart: Double?
        public var setEnd: Double?
        /// The set's squares cover most of the picture (very close to the camera).
        public var areaCoversFrame = false
        /// The set area: for each square (row by row), busy in a quarter of the set. Empty with no set.
        public var area: [Bool] = []

        public init(setDown: Double? = nil, pickedUp: Double? = nil, setStart: Double? = nil,
                    setEnd: Double? = nil, areaCoversFrame: Bool = false, area: [Bool] = []) {
            self.setDown = setDown
            self.pickedUp = pickedUp
            self.setStart = setStart
            self.setEnd = setEnd
            self.areaCoversFrame = areaCoversFrame
            self.area = area
        }
    }

    /* chosen: a set found elsewhere (PoseCheck), in seconds. Then only its
       set area and edges are found here. */
    public static func find(_ samples: [[Bool]], core chosen: ClosedRange<Double>? = nil) -> Found {
        let n = samples.count
        guard n > 0, let squares = samples.first?.count, squares > 0 else { return Found() }
        let r = samplesPerSecond
        let share = samples.map { Double($0.filter { $0 }.count) / Double(squares) }
        let moving = share.map { $0 >= phoneMovingShare }
        let edge = Int(edgeSeconds * r)

        var found = Found()
        var lo = 0, hi = n - 1

        let nudge = Int(nudgeSeconds * r)
        // Set down: the end of the opening stretch of phone movement.
        if let first = moving.prefix(edge).firstIndex(of: true) {
            var last = first, i = first
            while i < n && i - last <= movingGapSamples {
                if moving[i] { last = i }
                i += 1
            }
            // Moved again soon after (a better frame): still being set down.
            while let k = (last + 1..<min(n, last + nudge + 1)).first(where: { moving[$0] }) {
                last = k
                i = k
                while i < n && i - last <= movingGapSamples {
                    if moving[i] { last = i }
                    i += 1
                }
            }
            // Then the wobble as it settles.
            while last + 1 < n && share[last + 1] >= settlingShare { last += 1 }
            if last >= n - 1 { return Found() }   // moving all along: held by hand
            found.setDown = Double(last + 1) / r
            lo = last + 1
        }
        // Picked up: the start of the closing stretch.
        if let lastMoving = moving.suffix(edge).lastIndex(of: true) {
            var first = lastMoving, i = lastMoving
            while i >= lo && first - i <= movingGapSamples {
                if moving[i] { first = i }
                i -= 1
            }
            // Moved shortly before too (checking it): already being picked up.
            while let k = stride(from: first - 1, through: max(lo, first - nudge), by: -1).first(where: { moving[$0] }) {
                first = k
                i = k
                while i >= lo && first - i <= movingGapSamples {
                    if moving[i] { first = i }
                    i -= 1
                }
            }
            if first > lo {
                found.pickedUp = Double(first) / r
                hi = first - 1
            }
        }
        guard lo <= hi else { return found }

        // The set: the busiest stretch of steady movement.
        // Smoothed only within lo...hi: the phone moving mustn't spill in.
        let inner = { (v: [Double]) -> [Double] in v.indices.map { lo...hi ~= $0 ? v[$0] : 0 } }
        let smooth = smoothed(inner(share))
        let level = max(minLevel, min(maxLevel, percentile(Array(share[lo...hi]), stillPercentile) * quietTimes))
        // Walking away after setting the phone down and back to pick it up
        // can be bigger than a set further off: their 10 s don't score. On a
        // tripod (no Set down or Picked up) the clip's start and end stand in.
        let walk = Int(walkSeconds * r)
        let from = lo + walk
        let to = hi - walk
        // A stretch running out of Set down or into Picked up and all inside
        // their 10 s is that walk, never the set, even with nothing else to
        // pick (a set too faint to stand out: the walk back was taken).
        let walking = { (run: ClosedRange<Int>) -> Bool in
            (found.setDown != nil && run.lowerBound <= lo + touchSamples && run.upperBound < from)
                || (found.pickedUp != nil && run.upperBound >= hi - touchSamples && run.lowerBound > to)
        }
        let candidate = { (run: ClosedRange<Int>) -> Bool in
            Double(run.upperBound - run.lowerBound + 1) / r >= minSetSeconds && !walking(run)
        }
        var core: ClosedRange<Int>
        if let chosen = chosen {
            let a = max(lo, Int((chosen.lowerBound * r).rounded()))
            let b = min(hi, Int((chosen.upperBound * r).rounded()) - 1)
            guard a <= b else { return found }
            core = a...b
        } else {
            var signal = smooth
            var runs = stretches(smooth, lo: lo, hi: hi, level: level, gap: Int(joinGapSeconds * r)).filter(candidate)
            if runs.isEmpty {
                // Nothing in the whole picture: maybe far from the phone, a few
                // squares wide. Look again at just the busiest squares.
                var counts = [Int](repeating: 0, count: squares)
                for i in lo...hi { for (k, on) in samples[i].enumerated() where on && k < squares { counts[k] += 1 } }
                let top = counts.max() ?? 0
                guard Double(top) >= hotMinSeconds * r else { return found }
                let hot = counts.map { Double($0) >= Double(top) * hotShare }
                let hotSize = Double(hot.filter { $0 }.count)
                signal = smoothed(inner(samples.map { s -> Double in
                    var on = 0
                    for (k, v) in s.enumerated() where v && k < squares && hot[k] { on += 1 }
                    return Double(on) / hotSize
                }))
                // Against those squares' own quiet level too: busy all along (the
                // arms of someone standing at a cable the whole clip), the bar goes
                // past all of them and nothing is the set.
                let hotLevel = max(hotShare, percentile(Array(signal[lo...hi]), stillPercentile) * quietTimes)
                runs = stretches(signal, lo: lo, hi: hi, level: hotLevel, gap: Int(joinGapSeconds * r)).filter(candidate)
            }
            let score = { (run: ClosedRange<Int>) -> Double in total(signal, from: max(run.lowerBound, from), to: min(run.upperBound, to)) }
            guard let busiest = runs.max(by: { score($0) < score($1) }) else { return found }
            core = busiest
            // A later stretch after a real break, with at least half as much
            // movement, is the set: getting ready or warming up can move more
            // (reported on the phone: the handles opened on the warm-up). The
            // break counts from the stretch just before, so a set split by
            // breathers stays one.
            let best = score(core)
            for j in runs.indices.dropFirst() where runs[j].lowerBound > core.upperBound
                && runs[j].lowerBound - runs[j - 1].upperBound > Int(laterGapSeconds * r)
                && score(runs[j]) >= best * laterShare {
                core = runs[j]
            }
        }

        // The set area: squares busy in at least a quarter of the set.
        var counts = [Int](repeating: 0, count: squares)
        for i in core { for (k, on) in samples[i].enumerated() where on && k < squares { counts[k] += 1 } }
        let length = Double(core.count)
        let area = counts.map { Double($0) / length >= areaShare }
        let areaSize = area.filter { $0 }.count
        found.areaCoversFrame = Double(areaSize) / Double(squares) > areaCoversFrameShare
        found.area = area

        var start = core.lowerBound, end = core.upperBound
        if areaSize > 0 {
            let inArea = samples.map { s -> Double in
                var on = 0
                for (k, v) in s.enumerated() where v && k < squares && area[k] { on += 1 }
                return Double(on) / Double(areaSize)
            }
            let areaSmooth = smoothed(inner(inArea))
            let areaLevel = max(areaMinLevel, percentile(Array(inArea[lo...hi]), quietPercentile) * quietTimes)
            // Back to when movement in the set area began, against its quiet
            // level away from the set: the first reps can be lighter than the
            // rest, and a set filling most of the clip would set the bar.
            let away = (lo...hi).filter { !core.contains($0) }.map { inArea[$0] }
            let startLevel = max(areaMinLevel, percentile(away, stillPercentile) * quietTimes)
            var i = start
            let limit = Int(backMaxSeconds * r)
            while i > lo && core.lowerBound - i < limit {
                i -= 1
                if areaSmooth[i] >= startLevel { start = i } else if start - i > backGapSamples { break }
            }
            // On to when it stopped: the busiest stretch breaks at a pause
            // (a breather before the last reps, slow last reps), so the
            // set area's movement carries the end over pauses up to 10 s,
            // never past Picked up. A bit late beats cutting the set off.
            var j = end
            while j < hi {
                j += 1
                if areaSmooth[j] >= areaLevel { end = j } else if j - end > Int(forwardGapSeconds * r) { break }
            }
            // A tail with as much movement outside it as in it is walking
            // to the phone (or nothing at all).
            while end > start {
                var inside = 0, outside = 0
                for (k, v) in samples[end].enumerated() where v && k < squares {
                    if area[k] { inside += 1 } else { outside += 1 }
                }
                if outside >= inside { end -= 1 } else { break }
            }
        }
        found.setStart = Double(start) / r
        found.setEnd = Double(end + 1) / r
        return found
    }

    // MARK: - Handles

    /* Where the handles start, from what was found:
       - a set: 2 s before it (never before Set down) to 3 s after it
         (never past Picked up); if its squares cover most of the picture,
         not before Set down + 5 s, as walking away and the set look alike;
       - Set down but no set: Set down + 5 s to Picked up (or the end);
       - nothing: the last 60 s.
       Over 2:00 keeps the end and pulls the start in. */
    public static func handles(_ f: Found, duration: Double) -> SetVideoExportPlan.Range? {
        guard duration.isFinite, duration > 0 else { return nil }
        let down = f.setDown ?? 0
        let up = min(duration, f.pickedUp ?? duration)
        var start: Double, end: Double
        if let s = f.setStart, let e = f.setEnd {
            start = max(down, s - 2)
            // Clear of setting the phone down; an already trimmed video
            // (no Set down) keeps its start.
            if f.areaCoversFrame && f.setDown != nil { start = max(start, down + 5) }
            end = min(up, e + 3)
        } else if f.setDown != nil {
            start = down + 5
            end = up
        } else {
            start = duration - 60
            end = duration
        }
        if end - start < SetVideoExportPlan.minSeconds {
            // Rules that leave nothing (Set down + 5 s past Picked up): all between.
            start = down
            end = up
        }
        return SetVideoExportPlan.range(start: start, end: end, duration: duration)
            ?? SetVideoExportPlan.range(start: 0, end: duration, duration: duration)
    }

    // MARK: - Report

    /* What the finder saw and made of it, as text sent from the phone to
       check on a computer (SetVideoTrim.swift: a long press on the line
       under the video). The samples are what SetFinderTests' real clips
       hold: one a line, 4 squares a hex digit, row by row. The frames are
       read here as nowhere else (the phone's own decoder and scaling), so
       these, not a computer's reading of the video, are what to test with. */
    public static func report(_ samples: [[Bool]], found: Found, duration: Double) -> String {
        let seconds = { (v: Double?) -> String in v.map { String($0) } ?? "-" }
        let range = handles(found, duration: duration)
        var lines = [
            "set-finder 1",
            "duration \(duration)",
            "squares \(samples.first?.count ?? 0)",
            "set down \(seconds(found.setDown)), picked up \(seconds(found.pickedUp))",
            found.setStart == nil ? "set -"
                : "set \(seconds(found.setStart))-\(seconds(found.setEnd))" + (found.areaCoversFrame ? ", covering the frame" : ""),
            "handles " + (range.map { "\($0.start)-\($0.end)" } ?? "-"),
            "samples \(samples.count)"
        ]
        lines += samples.map(hex)
        return lines.joined(separator: "\n") + "\n"
    }

    /// One sample as hex: 4 squares a digit, the first the highest bit.
    public static func hex(_ sample: [Bool]) -> String {
        let digits = Array("0123456789abcdef")
        var out = ""
        var i = 0
        while i < sample.count {
            var v = 0
            for b in 0..<4 { v = v << 1 | (i + b < sample.count && sample[i + b] ? 1 : 0) }
            out.append(digits[v])
            i += 4
        }
        return out
    }

    // MARK: - Helpers

    static func smoothed(_ v: [Double]) -> [Double] {
        return v.indices.map { i in
            let a = max(0, i - smoothing), b = min(v.count - 1, i + smoothing)
            return v[a...b].reduce(0, +) / Double(b - a + 1)
        }
    }

    static func percentile(_ v: [Double], _ p: Double) -> Double {
        guard !v.isEmpty else { return 0 }
        let sorted = v.sorted()
        return sorted[min(sorted.count - 1, Int(Double(sorted.count) * p))]
    }

    /// Stretches of samples at or above the level, gaps of at most `gap` samples joined.
    static func stretches(_ v: [Double], lo: Int, hi: Int, level: Double, gap: Int) -> [ClosedRange<Int>] {
        var out = [ClosedRange<Int>]()
        var s = -1, e = -1
        for i in lo...hi where v[i] >= level {
            if s >= 0 && i - e <= gap {
                e = i
            } else {
                if s >= 0 { out.append(s...e) }
                s = i
                e = i
            }
        }
        if s >= 0 { out.append(s...e) }
        return out
    }

    static func total(_ v: [Double], from: Int, to: Int) -> Double {
        guard from <= to else { return 0 }
        return (from...to).reduce(0) { $0 + v[$1] }
    }
}
