import Foundation

/* The pose check: body tracking (MediaPipe's pose model, run by the app)
   checks the set SetFinder found from movement, and finds it where
   movement got it wrong. "Algorithms Explained" and the plan's "Pose check"
   section have the why; the numbers were tuned on the computer, on the same
   real clips as the tests.

   1. You: the person seen most in one place, at one size, between Set down
      and Picked up; each frame, the pose nearest that.
   2. Rhythm: your joints, measured from your torso, repeating every
      1.5–6 s while the torso stays put.
   3. Reps: in the longest stretch of rhythm, the joint that repeats most,
      its turns down and up; the set runs from the first rep to the last.
   4. Together with SetFinder (combine): agreeing, the set starts no more
      than 2 s before the first rep; disagreeing, the reps are the set and
      SetFinder finds its edges; no set from movement, the reps start it. */
public enum PoseCheck {
    /// The joints used, in MediaPipe's numbering: nose, shoulders, elbows,
    /// wrists, hips, knees, ankles. A pose holds these 13, in this order.
    public static let joints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
    static let torso = [1, 2, 7, 8]                         // shoulders and hips
    static let moving = [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] // all but the shoulders

    static let seenLevel = 0.3      // a joint counts for the body's place and height
    static let jointLevel = 0.5     // ...and for the rhythm
    static let near = 0.25          // the same person: this many body heights away at most...
    static let size = 0.3           // ...and this close in size (log of the ratio)
    static let pickDistance = 0.6   // a pose this near your place (body heights + size) is you
    static let stillTorso = 0.3     // body heights the torso may drift in a window and still count
    static let minSwing = 0.1       // body heights a joint must move in a window
    static let rhythmLevel = 0.8    // how well it repeats (1 = exactly)
    static let joinSeconds = 4.0    // a dip in the rhythm mid-set (IMG_6957: twice, ~2 s each)
    static let windowSeconds = 8.0
    static let shortestRep = 1.5    // seconds, for the rhythm
    static let longestRep = 6.0
    static let minSetSeconds = 8.0
    static let swingShare = 0.35    // a turn: the joint came back this share of its usual swing
    static let keepShare = 0.5      // a rep: at least half the usual size...
    static let gapTimes = 1.6       // ...no more than this many reps' time after the last
    static let minRepSeconds = 1.0
    static let maxRepSeconds = 8.0
    static let minReps = 3
    static let lead = 2.0           // the set starts at most this long before the first rep
    static let walkSeconds = 10.0   // a closer look: you missing in the middle (this far in from each end)...
    static let missingShare = 0.15  // ...this often
    static let youMargin = 0.25     // the box around you: this much of your height more each side
    static let wholePicture = 0.8   // a box this big is the whole picture

    public struct Point: Equatable {
        public var x: Double      // 0–1 across the upright picture
        public var y: Double      // 0–1 down it
        public var seen: Double   // 0–1, how sure the model is the joint is in view

        public init(x: Double, y: Double, seen: Double) {
            self.x = x
            self.y = y
            self.seen = seen
        }
    }

    public struct Frame {
        public var time: Double
        public var poses: [[Point]]   // each the 13 joints

        public init(time: Double, poses: [[Point]]) {
            self.time = time
            self.poses = poses
        }
    }

    public struct Found: Equatable {
        public var start: Double
        public var end: Double
        public var reps: Int        // 0: only the rhythm, no reps counted

        public init(start: Double, end: Double, reps: Int) {
            self.start = start
            self.end = end
            self.reps = reps
        }
    }

    /// A part of the picture, 0–1 of its width and height.
    public struct Box: Equatable {
        public var x: Double
        public var y: Double
        public var width: Double
        public var height: Double

        public init(x: Double, y: Double, width: Double, height: Double) {
            self.x = x
            self.y = y
            self.width = width
            self.height = height
        }
    }

    // MARK: - Where to look

    // Width over height of a picture shown this size (upright); 1 when it
    // can't be read.
    public static func aspect(shownWidth: Double, shownHeight: Double) -> Double {
        return abs(shownHeight) > 0 ? abs(shownWidth) / abs(shownHeight) : 1
    }

    /* Far away, the set area is a few squares: pose looks at a box 3 times
       its size (at least 0.4 of the picture high) around it, so the person
       is big enough to be found. nil: the whole picture. aspect: width over
       height of the upright picture; columns: squares across. */
    public static func zoom(_ area: [Bool], columns: Int, aspect: Double) -> Box? {
        guard columns > 0, aspect > 0, area.count >= columns else { return nil }
        let rows = area.count / columns
        var x0 = columns, x1 = -1, y0 = rows, y1 = -1
        for (k, on) in area.enumerated() where on && k < rows * columns {
            x0 = min(x0, k % columns)
            x1 = max(x1, k % columns)
            y0 = min(y0, k / columns)
            y1 = max(y1, k / columns)
        }
        guard x1 >= 0 else { return nil }
        let left = Double(x0) / Double(columns), right = Double(x1 + 1) / Double(columns)
        let top = Double(y0) / Double(rows), bottom = Double(y1 + 1) / Double(rows)
        let side = max((right - left) * aspect, bottom - top) * 3   // in picture heights
        if side > 0.8 { return nil }
        let s = max(side, 0.4)
        let width = min(1, s / aspect), height = min(1, s)
        let x = max(0, min(1 - width, (left + right) / 2 - width / 2))
        let y = max(0, min(1 - height, (top + bottom) / 2 - height / 2))
        return Box(x: x, y: y, width: width, height: height)
    }

    /* A closer look at you: the model finds people by their face first, so
       a hand or a handle in front of it at the top of every rep loses you
       (IMG_6957: you in 21 of 46 frames of the set, 46 of 46 zoomed in).
       No reps found (pose: what check found) and you missing in at least
       15 % of the middle (10 s in from each end, clear of the walks): the
       box around you, for the app to look again at just that. nil: no
       need, or you're most of the picture already. */
    public static func closerLook(_ frames: [Frame], aspect: Double, from: Double, to: Double, pose: Found?) -> Box? {
        if let pose = pose, pose.reps > 0 { return nil }
        guard let picked = you(frames, aspect: aspect, from: from, to: to) else { return nil }
        let middle = frames.indices.filter { frames[$0].time >= from + walkSeconds && frames[$0].time <= to - walkSeconds }
        guard !middle.isEmpty else { return nil }
        let missing = middle.filter { picked[$0] == nil }.count
        if Double(missing) / Double(middle.count) < missingShare { return nil }
        return youBox(frames, picked, aspect: aspect, from: from, to: to)
    }

    /// Where your joints are (2–98 % of them), a quarter of your height more each side.
    static func youBox(_ frames: [Frame], _ picked: [Pick?], aspect: Double, from: Double, to: Double) -> Box? {
        var xs: [Double] = [], ys: [Double] = []
        for (i, pick) in picked.enumerated() where frames[i].time >= from && frames[i].time <= to {
            guard let pick = pick else { continue }
            for point in pick.pose where point.seen > seenLevel {
                xs.append(point.x)
                ys.append(point.y)
            }
        }
        guard xs.count >= 20 else { return nil }
        let x0 = percentile(xs, 0.02), x1 = percentile(xs, 0.98), y0 = percentile(ys, 0.02), y1 = percentile(ys, 0.98)
        let margin = (y1 - y0) * youMargin
        let x = max(0, x0 - margin / aspect), y = max(0, y0 - margin)
        let box = Box(x: x, y: y, width: min(1, x1 + margin / aspect) - x, height: min(1, y1 + margin) - y)
        return box.width * box.height > wholePicture ? nil : box
    }

    // MARK: - The set from the poses

    /// The set as pose sees it between from and to: its reps, else its rhythm.
    /// aspect: width over height of the upright picture.
    public static func check(_ frames: [Frame], aspect: Double, fps: Double, from: Double, to: Double) -> Found? {
        guard let picked = you(frames, aspect: aspect, from: from, to: to) else { return nil }
        let sig = signals(picked, aspect: aspect)
        let r = rhythm(frames, sig, fps: fps)
        guard let set = rhythmSet(frames, r, fps: fps, from: from, to: to) else { return nil }
        if let counted = reps(frames, sig, r, set) { return counted }
        return Found(start: set.start, end: set.end, reps: 0)
    }

    /// SetFinder's find and the pose check's together (duration: the clip's).
    public static func combine(_ found: SetFinder.Found, samples: [[Bool]], pose: Found?, duration: Double) -> SetFinder.Found {
        guard let pose = pose, pose.start <= pose.end else { return found }
        var f = found
        if let start = found.setStart, let end = found.setEnd {
            if !(pose.end < start || pose.start > end) {
                if pose.start - lead > start { f.setStart = pose.start - lead }
                return f
            }
            f = SetFinder.find(samples, core: pose.start...pose.end)
            f.setStart = min(f.setStart ?? pose.start, pose.start)
            f.setEnd = max(f.setEnd ?? pose.end, pose.end)
            return f
        }
        f.setStart = pose.start
        f.setEnd = found.pickedUp ?? duration
        return f
    }

    // MARK: - You

    struct Body {
        var cx: Double   // torso's middle, in picture heights from the left
        var cy: Double
        var h: Double    // from the highest joint seen to the lowest
    }

    struct Pick {
        var pose: [Point]
        var body: Body
    }

    static func body(_ p: [Point], aspect: Double) -> Body? {
        guard p.count == joints.count else { return nil }
        let t = torso.filter { p[$0].seen > seenLevel }
        guard t.count >= 2 else { return nil }
        let ys = p.filter { $0.seen > seenLevel }.map { $0.y }
        let cx = t.reduce(0.0) { $0 + p[$1].x } / Double(t.count) * aspect
        let cy = t.reduce(0.0) { $0 + p[$1].y } / Double(t.count)
        return Body(cx: cx, cy: cy, h: max((ys.max() ?? 0) - (ys.min() ?? 0), 0.05))
    }

    static func you(_ frames: [Frame], aspect: Double, from: Double, to: Double) -> [Pick?]? {
        var all: [(i: Int, b: Body)] = []
        for (i, f) in frames.enumerated() where f.time >= from && f.time <= to {
            for p in f.poses { if let b = body(p, aspect: aspect) { all.append((i, b)) } }
        }
        guard !all.isEmpty else { return nil }
        let same = { (x: Body, y: Body) -> Bool in
            hypot(x.cx - y.cx, x.cy - y.cy) < near * min(x.h, y.h) && abs(log(x.h / y.h)) < size
        }
        var ref = all[0].b, best = -1.0
        for c in all {
            var s = 0.0, last = -1
            for q in all where q.i != last && same(c.b, q.b) {
                s += q.b.h.squareRoot()
                last = q.i
            }
            if s > best {
                best = s
                ref = c.b
            }
        }
        let close = all.filter { same(ref, $0.b) }
        ref = Body(cx: median(close.map { $0.b.cx }), cy: median(close.map { $0.b.cy }), h: median(close.map { $0.b.h }))
        return frames.map { (f: Frame) -> Pick? in
            var pick: Pick?, nearest = Double.infinity
            for p in f.poses {
                guard let b = body(p, aspect: aspect) else { continue }
                let d = hypot(b.cx - ref.cx, b.cy - ref.cy) / ref.h + abs(log(b.h / ref.h))
                if d < pickDistance && d < nearest {
                    nearest = d
                    pick = Pick(pose: p, body: b)
                }
            }
            return pick
        }
    }

    // MARK: - Rhythm

    struct Signals {
        var s: [[Double]]   // each moving joint's x and y from the torso, then the torso's height; body heights
        var cx: [Double]    // the torso across
    }

    static func signals(_ picked: [Pick?], aspect: Double) -> Signals {
        let h = median(picked.compactMap { $0?.body.h })
        var s: [[Double]] = []
        for j in moving {
            for across in [true, false] {
                s.append(picked.map { (pick: Pick?) -> Double in
                    guard let pick = pick, pick.pose[j].seen > jointLevel else { return .nan }
                    return across ? (pick.pose[j].x * aspect - pick.body.cx) / h : (pick.pose[j].y - pick.body.cy) / h
                })
            }
        }
        s.append(picked.map { $0.map { $0.body.cy / h } ?? .nan })
        let cx = picked.map { $0.map { $0.body.cx / h } ?? .nan }
        return Signals(s: s.map(median3), cx: cx)
    }

    static func median3(_ v: [Double]) -> [Double] {
        v.indices.map { i in
            let w = [i - 1, i, i + 1].filter { v.indices.contains($0) && v[$0].isFinite }.map { v[$0] }.sorted()
            return w.count >= 2 ? w[w.count / 2] : .nan
        }
    }

    struct Beat {
        var score: Double
        var key: Int        // which signal repeats best; -1 none
    }

    static func rhythm(_ frames: [Frame], _ sig: Signals, fps: Double) -> [Beat] {
        let n = frames.count, half = Int((windowSeconds / 2 * fps).rounded())
        let shortest = Int((shortestRep * fps).rounded()), longest = Int((longestRep * fps).rounded())
        return (0..<n).map { (i: Int) -> Beat in
            let lo = max(0, i - half), hi = min(n - 1, i + half), win = Double(hi - lo + 1)
            let xs = Array(sig.cx[lo...hi])
            if Double(xs.filter { $0.isFinite }.count) < win * 0.5
                || percentile(xs, 0.9) - percentile(xs, 0.1) > stillTorso { return Beat(score: 0, key: -1) }
            var best = 0.0, key = -1
            for (k, whole) in sig.s.enumerated() {
                let v = Array(whole[lo...hi]), ok = v.filter { $0.isFinite }
                if Double(ok.count) < win * 0.6 { continue }
                if percentile(ok, 0.9) - percentile(ok, 0.1) < minSwing { continue }
                let m = ok.reduce(0, +) / Double(ok.count)
                let x = v.map { $0.isFinite ? $0 - m : 0 }
                var den = x.reduce(0) { $0 + $1 * $1 }
                if den == 0 { den = 1 }
                for lag in shortest...longest where lag < x.count {
                    var c = 0.0
                    for j in 0..<(x.count - lag) { c += x[j] * x[j + lag] }
                    c = c / den * Double(x.count) / Double(x.count - lag)
                    if c > best {
                        best = c
                        key = k
                    }
                }
            }
            return Beat(score: best, key: key)
        }
    }

    struct RhythmSet {
        var start: Double
        var end: Double
        var a: Int
        var b: Int
    }

    /// The longest stretch of rhythm between from and to, its gaps up to 4 s
    /// joined; rhythm shows about half a window before the first rep and
    /// after the last, so its ends are pulled in.
    static func rhythmSet(_ frames: [Frame], _ r: [Beat], fps: Double, from: Double, to: Double) -> RhythmSet? {
        var runs: [(a: Int, b: Int)] = []
        for (i, beat) in r.enumerated() {
            let t = frames[i].time
            if t < from || t > to || beat.score < rhythmLevel { continue }
            if let last = runs.last, Double(i - last.b) <= joinSeconds * fps { runs[runs.count - 1].b = i } else { runs.append((i, i)) }
        }
        var best: (a: Int, b: Int)?
        for run in runs where Double(run.b - run.a + 1) / fps >= minSetSeconds {
            if best == nil || run.b - run.a > best!.b - best!.a { best = run }
        }
        guard let set = best else { return nil }
        let pull = windowSeconds / 2 - 1
        return RhythmSet(start: max(from, frames[set.a].time + pull), end: min(to, frames[set.b].time - pull), a: set.a, b: set.b)
    }

    // MARK: - Reps

    static func reps(_ frames: [Frame], _ sig: Signals, _ r: [Beat], _ set: RhythmSet) -> Found? {
        var tally: [Int: Double] = [:]
        for i in set.a...set.b where r[i].key >= 0 { tally[r[i].key, default: 0] += r[i].score }
        guard let key = tally.keys.sorted(by: { tally[$0]! != tally[$1]! ? tally[$0]! > tally[$1]! : $0 < $1 }).first else { return nil }
        let t = frames.map { $0.time }
        var v = sig.s[key]
        // Gaps filled with straight lines.
        var last = -1
        for i in v.indices where v[i].isFinite {
            if last >= 0 {
                for j in stride(from: last + 1, to: i, by: 1) { v[j] = v[last] + (v[i] - v[last]) * Double(j - last) / Double(i - last) }
            } else {
                for j in 0..<i { v[j] = v[i] }
            }
            last = i
        }
        guard last >= 0 else { return nil }
        for j in stride(from: last + 1, to: v.count, by: 1) { v[j] = v[last] }
        let inside = v.indices.filter { t[$0] >= set.start && t[$0] <= set.end }.map { v[$0] }
        let swing = swingShare * (percentile(inside, 0.9) - percentile(inside, 0.1))
        // The turns: a top once it has fallen far enough from it, a bottom once risen.
        var turns: [Int] = []
        var direction = 0, top = 0, bottom = 0
        for i in v.indices.dropFirst() {
            if v[i] >= v[top] { top = i }       // held still at a turn: it turns when it leaves
            if v[i] <= v[bottom] { bottom = i }
            if direction >= 0 && v[top] - v[i] >= swing {
                turns.append(top)
                direction = -1
                bottom = i
            } else if direction <= 0 && v[i] - v[bottom] >= swing {
                turns.append(bottom)
                direction = 1
                top = i
            }
        }
        struct Cycle { var a: Int; var b: Int; var size: Double; var seconds: Double; var k: Int }
        var cycles: [Cycle] = []
        var k = 0
        while k + 2 < turns.count {
            let a = turns[k], b = turns[k + 2], seconds = t[b] - t[a]
            let size = (abs(v[turns[k + 1]] - v[a]) + abs(v[turns[k + 1]] - v[b])) / 2
            if seconds >= minRepSeconds && seconds <= maxRepSeconds { cycles.append(Cycle(a: a, b: b, size: size, seconds: seconds, k: k)) }
            k += 1
        }
        let middle = cycles.filter { t[$0.a] >= set.start - 1 && t[$0.b] <= set.end + 1 }
        guard let first = middle.first else { return nil }
        let usual = median(middle.map { $0.size }), period = median(middle.map { $0.seconds }), phase = first.k % 2
        var chains: [[Cycle]] = []
        for c in cycles where c.size >= keepShare * usual && c.seconds <= 2.5 * period && c.k % 2 == phase {
            if let chain = chains.last, let end = chain.last, t[c.a] - t[end.b] <= (gapTimes - 1) * period {
                chains[chains.count - 1].append(c)
            } else {
                chains.append([c])
            }
        }
        let overlap = { (chain: [Cycle]) -> Double in
            max(0, min(set.end, t[chain.last!.b]) - max(set.start, t[chain.first!.a]))
        }
        var best: [Cycle]?
        for chain in chains where chain.count >= minReps {
            if best == nil || overlap(chain) > overlap(best!) { best = chain }
        }
        guard let chain = best else { return nil }
        return Found(start: t[chain.first!.a], end: t[chain.last!.b], reps: chain.count)
    }

    // MARK: - Helpers

    /// The value q of the way up the finite values, sorted (the lower one between two).
    static func percentile(_ v: [Double], _ q: Double) -> Double {
        let x = v.filter { $0.isFinite }.sorted()
        return x.isEmpty ? .nan : x[Int((Double(x.count - 1) * q).rounded(.down))]
    }

    static func median(_ v: [Double]) -> Double { percentile(v, 0.5) }
}
