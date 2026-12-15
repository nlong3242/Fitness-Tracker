import Foundation

/* What the Lock Screen card for the workout in progress shows (Live
   Activity: LiveWorkout.swift starts and updates it, the LiveWorkout
   extension draws it, design B2 in "Live Activity Plan.md"). The web app
   sends it whole each time something changes (frontend/src/utils/
   liveActivity.js); from(_:) reads that.

   Foundation only, so `swift test` checks it on a Mac; the app and the
   extension both compile it. */
public struct LiveWorkoutState: Codable, Hashable {
    public var workoutName: String
    public var exerciseId: Int
    public var exerciseName: String
    public var exerciseNumber: Int          // 1-based, of exerciseCount
    public var exerciseCount: Int
    public var exercisesDone: [Bool]        // per exercise: every set logged
    public var setLabel: String?            // the set up next, "2" or "L2"; nil: all logged
    public var setsDone: Int                // logged (on that side, one-sided)
    public var setCount: Int
    public var target: String?              // last time's numbers, "82.5 kg × 5"
    public var restStartedAt: Date?
    public var restEndsAt: Date?
    /* Every exercise, in order, for « / » (LiveCardIntents.swift); empty
       if the web app didn't send them all (« / » then do nothing). */
    public var exercises: [LiveExercise]

    // At most this many exercises are sent: iOS caps a card's data at 4 KB.
    public static let maxExercises = 20

    public init(workoutName: String, exerciseId: Int, exerciseName: String, exerciseNumber: Int,
                exerciseCount: Int, exercisesDone: [Bool], setLabel: String?, setsDone: Int,
                setCount: Int, target: String?, restStartedAt: Date?, restEndsAt: Date?,
                exercises: [LiveExercise] = []) {
        self.workoutName = workoutName
        self.exerciseId = exerciseId
        self.exerciseName = exerciseName
        self.exerciseNumber = exerciseNumber
        self.exerciseCount = exerciseCount
        self.exercisesDone = exercisesDone
        self.setLabel = setLabel
        self.setsDone = setsDone
        self.setCount = setCount
        self.target = target
        self.restStartedAt = restStartedAt
        self.restEndsAt = restEndsAt
        self.exercises = exercises
    }

    /* From the web app's call (numbers arrive as any number type, times as
       ms since 1970). nil without a name, an exercise or a sensible count. */
    public static func from(_ d: [String: Any]) -> LiveWorkoutState? {
        func int(_ k: String) -> Int? { LiveExercise.int(d, k) }
        func text(_ k: String) -> String? { LiveExercise.text(d, k) }
        func date(_ k: String) -> Date? {
            guard let ms = (d[k] as? NSNumber)?.doubleValue, ms > 0 else { return nil }
            return Date(timeIntervalSince1970: ms / 1000)
        }
        guard let name = text("workoutName"), let exerciseId = int("exerciseId"),
              let exerciseName = text("exerciseName"),
              let count = int("exerciseCount"), count > 0,
              let number = int("exerciseNumber"), number >= 1, number <= count else { return nil }
        let done = (d["exercisesDone"] as? [Any] ?? []).map { ($0 as? NSNumber)?.boolValue ?? false }
        var rest: (Date?, Date?) = (date("restStartedAt"), date("restEndsAt"))
        if let s = rest.0, let e = rest.1, e <= s { rest = (nil, nil) }
        if rest.1 == nil { rest.0 = nil }
        let setCount = max(0, int("setCount") ?? 0)
        // All of them or none: « / » need to know where each one is.
        let sent = (d["exercises"] as? [Any] ?? []).compactMap { ($0 as? [String: Any]).flatMap(LiveExercise.from) }
        let exercises = sent.count == count && count <= maxExercises
            && sent[number - 1].id == exerciseId ? sent : []
        return LiveWorkoutState(
            workoutName: name, exerciseId: exerciseId, exerciseName: exerciseName,
            exerciseNumber: number, exerciseCount: count,
            exercisesDone: Array((done + Array(repeating: false, count: max(0, count - done.count))).prefix(count)),
            setLabel: text("setLabel"), setsDone: min(max(0, int("setsDone") ?? 0), setCount),
            setCount: setCount, target: text("target"),
            restStartedAt: rest.0 ?? rest.1.map { $0.addingTimeInterval(-60) }, restEndsAt: rest.1,
            exercises: exercises)
    }

    // MARK: - « / »

    // Whether « (back) and » (on) lead anywhere.
    public var canGoBack: Bool { exercises.count == exerciseCount && exerciseNumber > 1 }
    public var canGoOn: Bool { exercises.count == exerciseCount && exerciseNumber < exerciseCount }

    /* The card on the exercise `step` away (-1 «, +1 »): its name, set and
       target; the workout, the strip and the rest stay. nil past either
       end, or without the list. */
    public func browsing(by step: Int) -> LiveWorkoutState? {
        guard exercises.count == exerciseCount else { return nil }
        let index = exerciseNumber - 1 + step
        guard exercises.indices.contains(index) else { return nil }
        let e = exercises[index]
        var moved = self
        moved.exerciseNumber = index + 1
        moved.exerciseId = e.id
        moved.exerciseName = e.name
        moved.setLabel = e.setLabel
        moved.setsDone = e.setsDone
        moved.setCount = e.setCount
        moved.target = e.target
        return moved
    }

    // MARK: - −15 / +15

    /* The card's −15 / +15 (LiveCardIntents.swift), as the app's own −/+
       move the rest (frontend/src/components/restTimer.js adjustRest):
       the end moves, and so does the length, so the bar keeps its start.
       Taken to now or before, the rest is over and the card is ready.
       nil when not resting. */
    public func movingRest(by seconds: Int, at now: Date) -> RestMove? {
        guard let end = restEndsAt, end > now else { return nil }
        let start = restStartedAt ?? end.addingTimeInterval(-60)
        let newEnd = end.addingTimeInterval(TimeInterval(seconds))
        let length = max(0.001, end.timeIntervalSince(start) + TimeInterval(seconds))
        var moved = self
        if newEnd > now {
            moved.restEndsAt = newEnd
            moved.restStartedAt = newEnd.addingTimeInterval(-length)
        } else {
            moved.restEndsAt = nil
            moved.restStartedAt = nil
        }
        return RestMove(endsAt: newEnd, length: length, state: moved)
    }

    // MARK: - What the card says

    // Resting while the rest's end is still ahead.
    public func resting(at now: Date) -> Bool {
        guard let end = restEndsAt else { return false }
        return end > now
    }

    // Top right: "Resting · Exercise 1 of 4" or "Exercise 1 of 4".
    public func head(at now: Date) -> String {
        let place = "Exercise \(exerciseNumber) of \(exerciseCount)"
        return resting(at: now) ? "Resting · \(place)" : place
    }

    // The expanded Dynamic Island's, beside the camera: "Resting · 1/4", "Exercise 1/4".
    public func islandHead(at now: Date) -> String {
        let place = "\(exerciseNumber)/\(exerciseCount)"
        return resting(at: now) ? "Resting · \(place)" : "Exercise \(place)"
    }

    /* The compact Dynamic Island's, ready: the exercise in a word, as the
       pill fits ("Barbell Bench Press" → "Bench"): the first word of 4
       letters or more that isn't the equipment, else the first word. */
    public var shortName: String {
        let words = exerciseName.split(separator: " ").map(String.init)
        let equipment: Set<String> = ["barbell", "dumbbell", "dumbbells", "cable", "machine", "smith", "single-arm", "seated", "standing", "incline", "decline"]
        return words.first(where: { $0.count >= 4 && !equipment.contains($0.lowercased()) })
            ?? words.first ?? exerciseName
    }

    // Under the name: "Set 2 of 3 next" resting, "Set 2 of 3" ready,
    // "All 3 sets logged" once none is left.
    public func setLine(at now: Date) -> String {
        guard let label = setLabel else {
            return setCount == 1 ? "The set is logged" : "All \(setCount) sets logged"
        }
        let line = "Set \(label) of \(setCount)"
        return resting(at: now) ? "\(line) next" : line
    }

    // After it: the target, "target 82.5 kg × 5" when ready, bare resting.
    public func targetLine(at now: Date) -> String? {
        guard let target = target, setLabel != nil else { return nil }
        return resting(at: now) ? target : "target \(target)"
    }

    // The button: "Log set 2 ›", or "Open workout ›" once all are logged.
    public var logButton: String {
        guard let label = setLabel else { return "Open workout ›" }
        return "Log set \(label) ›"
    }

    // The Dynamic Island's chip: "2/3", "L2/3"; "3/3" once all are logged.
    public var setChip: String {
        return "\(setLabel ?? String(setCount))/\(setCount)"
    }

    public enum Mark: Equatable { case done, now, todo }

    // A square per set (at most 8): logged, the one up next, still to go.
    public var pips: [Mark] {
        let shown = min(setCount, 8)
        return (0..<shown).map { i in
            if i < setsDone { return .done }
            return i == setsDone && setLabel != nil ? .now : .todo
        }
    }

    // The strip on top, a segment per exercise (at most 12): this one "now".
    public var segments: [Mark] {
        let shown = min(exerciseCount, 12)
        return (0..<shown).map { i in
            if i == exerciseNumber - 1 { return .now }
            return i < exercisesDone.count && exercisesDone[i] ? .done : .todo
        }
    }

    // Where Log set (and a tap on the card) goes: the app, on this exercise.
    public var link: URL {
        return URL(string: "\(LiveWorkoutLink.scheme)://live?exercise=\(exerciseId)")!
    }
}

/* One exercise of the workout, as the card shows it (« / »). */
public struct LiveExercise: Codable, Hashable {
    public var id: Int
    public var name: String
    public var setLabel: String?            // up next, "2" or "L2"; nil: all logged
    public var setsDone: Int
    public var setCount: Int
    public var target: String?

    public init(id: Int, name: String, setLabel: String?, setsDone: Int, setCount: Int, target: String?) {
        self.id = id
        self.name = name
        self.setLabel = setLabel
        self.setsDone = setsDone
        self.setCount = setCount
        self.target = target
    }

    // From the web app: { id, name, setLabel, setsDone, setCount, target }.
    public static func from(_ d: [String: Any]) -> LiveExercise? {
        guard let id = int(d, "id"), let name = text(d, "name") else { return nil }
        let setCount = max(0, int(d, "setCount") ?? 0)
        return LiveExercise(id: id, name: name, setLabel: text(d, "setLabel"),
                            setsDone: min(max(0, int(d, "setsDone") ?? 0), setCount),
                            setCount: setCount, target: text(d, "target"))
    }

    static func int(_ d: [String: Any], _ k: String) -> Int? { (d[k] as? NSNumber)?.intValue }
    static func text(_ d: [String: Any], _ k: String) -> String? {
        guard let s = d[k] as? String else { return nil }
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }
}

/* A rest moved on the card: for the web app (its rest timer keeps the end
   and the length, even once over: it then ends the rest itself) and the
   card's new state. */
public struct RestMove: Equatable {
    public let endsAt: Date
    public let length: TimeInterval
    public let state: LiveWorkoutState

    /* As the web app takes it (ms since 1970, and ms): { endsAt, totalMs,
       from }. from is the rest's end as the web app has it, so it only
       moves that rest: the card's end before the move (`end`), or, when
       taps are waiting already, theirs before the first (`earlier`, if it
       led to `end`; one left from another rest doesn't). */
    public func forWebApp(from end: Date, after earlier: [String: Double]?) -> [String: Double] {
        let endMs = (end.timeIntervalSince1970 * 1000).rounded()
        let chained = earlier.flatMap { abs(($0["endsAt"] ?? 0) - endMs) < 2 ? $0["from"] : nil }
        return ["endsAt": (endsAt.timeIntervalSince1970 * 1000).rounded(),
                "totalMs": (length * 1000).rounded(),
                "from": chained ?? endMs]
    }
}

// The card's link back into the app: tsu2track://live?exercise=55.
public enum LiveWorkoutLink {
    public static let scheme = "tsu2track"

    // The exercise in one of these links, or nil for any other URL.
    public static func exerciseId(from url: URL) -> Int? {
        guard url.scheme?.lowercased() == scheme, url.host == "live",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let value = items.first(where: { $0.name == "exercise" })?.value,
              let id = Int(value), id > 0 else { return nil }
        return id
    }
}

// MARK: - The server (Log set at the rest's end, with the phone locked)

/* Where the card's rest goes (LiveCardSync.swift): the app's server and
   the card's key, which the web app asks for (POST /live-card) and sends
   with the card. The server sends Apple the card's ready look at the
   rest's end (LiveCardService). */
public struct LiveCardAddress: Codable, Equatable {
    public let base: String
    public let key: String

    public init(base: String, key: String) {
        self.base = base
        self.key = key
    }

    /* From the web app's { base, key }: an https address (http too only in
       a debug build, for a dev server: allowHttp) and a 43-character key.
       The page names it, and the phone's URLSession isn't bound by the
       page's CSP (Refactor Plan 2, S2-03). */
    public static func from(_ value: Any?, allowHttp: Bool = false) -> LiveCardAddress? {
        guard let d = value as? [String: Any], let base = d["base"] as? String, let key = d["key"] as? String,
              key.count == 43, key.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }),
              let url = URL(string: base), url.scheme == "https" || (allowHttp && url.scheme == "http"),
              url.host != nil, url.user == nil else { return nil }
        return LiveCardAddress(base: base, key: key)
    }

    // PUT / DELETE here: {base}/live-card/{key}.
    public var cardURL: URL? {
        var trimmed = base
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        return URL(string: "\(trimmed)/live-card/\(key)")
    }
}

extension LiveWorkoutState {
    // The card once the rest is over: the same, ready (Log set).
    public var ready: LiveWorkoutState {
        var copy = self
        copy.restStartedAt = nil
        copy.restEndsAt = nil
        return copy
    }

    /* What the server is sent: Apple's address for the card (hex; null
       until iOS gives one), and while resting the rest's end (ms) and the
       ready look as iOS reads a card (JSON); not resting, both null, so
       nothing is sent at the old end. */
    public func serverBody(pushToken: Data?, at now: Date) throws -> [String: Any] {
        var body: [String: Any] = ["pushToken": pushToken.map(LiveWorkoutState.hex) ?? NSNull()]
        if resting(at: now), let end = restEndsAt {
            body["restEndsAt"] = (end.timeIntervalSince1970 * 1000).rounded()
            body["readyState"] = String(decoding: try JSONEncoder().encode(ready), as: UTF8.self)
        } else {
            body["restEndsAt"] = NSNull()
            body["readyState"] = NSNull()
        }
        return body
    }

    public static func hex(_ data: Data) -> String {
        return data.map { String(format: "%02x", $0) }.joined()
    }
}
