import XCTest
@testable import NativeLogic

/* The Lock Screen card's data and wording (App/App/Logic/
   LiveWorkoutState.swift): what the web app sends, read; and what the
   card says resting, ready and with every set logged. */
final class LiveWorkoutStateTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var ms: Double { now.timeIntervalSince1970 * 1000 }

    // As the web app sends it: Push Day, Bench (1 of 4), set 2 of 3 next.
    private func sent(_ changes: [String: Any] = [:]) -> [String: Any] {
        var d: [String: Any] = [
            "workoutName": "Push Day", "exerciseId": 55, "exerciseName": "Barbell Bench Press",
            "exerciseNumber": 1, "exerciseCount": 4, "exercisesDone": [false, false, true, false],
            "setLabel": "2", "setsDone": 1, "setCount": 3, "target": "82.5 kg × 5"
        ]
        for (k, v) in changes { d[k] = v }
        return d
    }

    private func state(_ changes: [String: Any] = [:]) throws -> LiveWorkoutState {
        return try XCTUnwrap(LiveWorkoutState.from(sent(changes)))
    }

    private func resting() throws -> LiveWorkoutState {
        return try state(["restStartedAt": ms - 17_000, "restEndsAt": ms + 163_000])
    }

    // MARK: - Reading what's sent

    func testReadsWhatTheWebAppSends() throws {
        let s = try resting()
        XCTAssertEqual(s.workoutName, "Push Day")
        XCTAssertEqual(s.exerciseId, 55)
        XCTAssertEqual(s.exerciseNumber, 1)
        XCTAssertEqual(s.exerciseCount, 4)
        XCTAssertEqual(s.setLabel, "2")
        XCTAssertEqual(s.setsDone, 1)
        XCTAssertEqual(s.restEndsAt, now.addingTimeInterval(163))
        XCTAssertEqual(s.restStartedAt, now.addingTimeInterval(-17))
    }

    func testNumbersOfAnyKindAreRead() throws {
        let s = try state(["exerciseId": NSNumber(value: 55.0), "setCount": NSNumber(value: Int64(3))])
        XCTAssertEqual(s.exerciseId, 55)
        XCTAssertEqual(s.setCount, 3)
    }

    func testNothingUsableIsRefused() {
        XCTAssertNil(LiveWorkoutState.from([:]))
        for key in ["workoutName", "exerciseId", "exerciseName", "exerciseCount", "exerciseNumber"] {
            var d = sent()
            d.removeValue(forKey: key)
            XCTAssertNil(LiveWorkoutState.from(d), "without \(key)")
        }
        XCTAssertNil(LiveWorkoutState.from(sent(["workoutName": "   "])), "a blank name")
        XCTAssertNil(LiveWorkoutState.from(sent(["exerciseNumber": 5])), "exercise 5 of 4")
        XCTAssertNil(LiveWorkoutState.from(sent(["exerciseNumber": 0])), "exercise 0")
    }

    func testOddValuesAreKeptSensible() throws {
        let s = try state(["setsDone": 9, "target": "  ", "setLabel": "", "exercisesDone": [true]])
        XCTAssertEqual(s.setsDone, 3, "no more done than there are sets")
        XCTAssertNil(s.target, "a blank target is none")
        XCTAssertNil(s.setLabel, "a blank label: all logged")
        XCTAssertEqual(s.exercisesDone, [true, false, false, false], "one per exercise")
    }

    func testARestThatEndsBeforeItStartsIsNone() throws {
        let s = try state(["restStartedAt": ms, "restEndsAt": ms - 1000])
        XCTAssertNil(s.restEndsAt)
        XCTAssertNil(s.restStartedAt)
    }

    func testCodableForTheCard() throws {
        // iOS sends the state to the card as JSON: it must come back the same.
        let s = try resting()
        let back = try JSONDecoder().decode(LiveWorkoutState.self, from: JSONEncoder().encode(s))
        XCTAssertEqual(back, s)
    }

    // MARK: - Resting

    func testRestingSays() throws {
        let s = try resting()
        XCTAssertTrue(s.resting(at: now))
        XCTAssertEqual(s.head(at: now), "Resting · Exercise 1 of 4")
        XCTAssertEqual(s.setLine(at: now), "Set 2 of 3 next")
        XCTAssertEqual(s.targetLine(at: now), "82.5 kg × 5")
    }

    func testOnceTheRestIsOverItsReady() throws {
        let s = try resting()
        let later = now.addingTimeInterval(200)
        XCTAssertFalse(s.resting(at: later))
        XCTAssertEqual(s.head(at: later), "Exercise 1 of 4")
    }

    // MARK: - Ready

    func testReadySays() throws {
        let s = try state()
        XCTAssertFalse(s.resting(at: now))
        XCTAssertEqual(s.head(at: now), "Exercise 1 of 4")
        XCTAssertEqual(s.setLine(at: now), "Set 2 of 3")
        XCTAssertEqual(s.targetLine(at: now), "target 82.5 kg × 5")
        XCTAssertEqual(s.logButton, "Log set 2 ›")
        XCTAssertEqual(s.setChip, "2/3")
    }

    func testOneSidedSetsAreNamedAsOnTheRows() throws {
        let s = try state(["setLabel": "L2"])
        XCTAssertEqual(s.setLine(at: now), "Set L2 of 3")
        XCTAssertEqual(s.logButton, "Log set L2 ›")
        XCTAssertEqual(s.setChip, "L2/3")
    }

    func testNoTargetWithoutLastTime() throws {
        let s = try state(["target": NSNull()])
        XCTAssertNil(s.targetLine(at: now))
    }

    func testEverySetLogged() throws {
        let s = try state(["setLabel": NSNull(), "setsDone": 3])
        XCTAssertEqual(s.setLine(at: now), "All 3 sets logged")
        XCTAssertNil(s.targetLine(at: now), "nothing left to aim at")
        XCTAssertEqual(s.logButton, "Open workout ›")
        XCTAssertEqual(s.setChip, "3/3")
        XCTAssertEqual(s.pips, [.done, .done, .done])
        let one = try state(["setLabel": NSNull(), "setsDone": 1, "setCount": 1])
        XCTAssertEqual(one.setLine(at: now), "The set is logged")
    }

    // MARK: - Squares and strip

    func testASquarePerSet() throws {
        XCTAssertEqual(try state().pips, [.done, .now, .todo])
        XCTAssertEqual(try state(["setCount": 20, "setsDone": 0, "setLabel": "1"]).pips.count, 8, "at most 8")
        XCTAssertEqual(try state(["setCount": 0, "setsDone": 0]).pips, [])
    }

    func testASegmentPerExercise() throws {
        XCTAssertEqual(try state().segments, [.now, .todo, .done, .todo])
        XCTAssertEqual(try state(["exerciseNumber": 3]).segments, [.todo, .todo, .now, .todo],
                       "the one showing is 'now' even when done")
    }

    // MARK: - −15 / +15

    func testPlus15MovesTheEndAndKeepsTheStart() throws {
        let move = try XCTUnwrap(try resting().movingRest(by: 15, at: now))
        XCTAssertEqual(move.endsAt, now.addingTimeInterval(178))
        XCTAssertEqual(move.length, 195, accuracy: 0.001, "3:00 rest, now 3:15")
        XCTAssertEqual(move.state.restEndsAt, now.addingTimeInterval(178))
        XCTAssertEqual(move.state.restStartedAt, now.addingTimeInterval(-17), "the bar keeps its start")
        XCTAssertTrue(move.state.resting(at: now))
    }

    func testMinus15() throws {
        let move = try XCTUnwrap(try resting().movingRest(by: -15, at: now))
        XCTAssertEqual(move.state.restEndsAt, now.addingTimeInterval(148))
        XCTAssertEqual(move.length, 165, accuracy: 0.001)
        XCTAssertEqual(move.state.restStartedAt, now.addingTimeInterval(-17))
    }

    func testMinus15PastTheEndEndsTheRest() throws {
        let nearlyOver = try state(["restStartedAt": ms - 170_000, "restEndsAt": ms + 10_000])
        let move = try XCTUnwrap(nearlyOver.movingRest(by: -15, at: now))
        XCTAssertNil(move.state.restEndsAt, "the card is ready")
        XCTAssertNil(move.state.restStartedAt)
        XCTAssertEqual(move.state.logButton, "Log set 2 ›")
        XCTAssertEqual(move.endsAt, now.addingTimeInterval(-5), "the app still gets the end, and ends the rest itself")
    }

    func testNotRestingNothingMoves() throws {
        XCTAssertNil(try state().movingRest(by: 15, at: now))
        XCTAssertNil(try resting().movingRest(by: 15, at: now.addingTimeInterval(500)), "already over")
    }

    func testTheWebAppGetsMilliseconds() throws {
        let s = try resting()
        let move = try XCTUnwrap(s.movingRest(by: 15, at: now))
        let sent = move.forWebApp(from: s.restEndsAt!, after: nil)
        XCTAssertEqual(sent["endsAt"], ms + 178_000)
        XCTAssertEqual(sent["totalMs"], 195_000)
        XCTAssertEqual(sent["from"], ms + 163_000, "the rest it moved")
    }

    func testSeveralTapsMoveTheRestTheWebAppHas() throws {
        let s = try resting()
        let first = try XCTUnwrap(s.movingRest(by: 15, at: now))
        let waiting = first.forWebApp(from: s.restEndsAt!, after: nil)
        let second = try XCTUnwrap(first.state.movingRest(by: 15, at: now))
        let sent = second.forWebApp(from: first.state.restEndsAt!, after: waiting)
        XCTAssertEqual(sent["endsAt"], ms + 193_000, "+30 in all")
        XCTAssertEqual(sent["from"], ms + 163_000, "from the end before the first tap")
    }

    func testAMoveLeftFromAnotherRestDoesntCount() throws {
        let s = try resting()
        let old: [String: Double] = ["endsAt": ms - 400_000, "totalMs": 90_000, "from": ms - 415_000]
        let move = try XCTUnwrap(s.movingRest(by: -15, at: now))
        XCTAssertEqual(move.forWebApp(from: s.restEndsAt!, after: old)["from"], ms + 163_000)
    }

    // MARK: - « / »

    // The four exercises, as the web app sends them with the card.
    private let list: [[String: Any]] = [
        ["id": 55, "name": "Barbell Bench Press", "setLabel": "2", "setsDone": 1, "setCount": 3, "target": "82.5 kg × 5"],
        ["id": 60, "name": "Arnold Press", "setLabel": "L1", "setsDone": 0, "setCount": 2, "target": "14 kg × 10"],
        ["id": 61, "name": "Assisted Dip", "setLabel": NSNull(), "setsDone": 3, "setCount": 3],
        ["id": 62, "name": "Barbell Curl", "setLabel": "1", "setsDone": 0, "setCount": 0]
    ]

    func testTheListIsRead() throws {
        let s = try state(["exercises": list])
        XCTAssertEqual(s.exercises.map { $0.id }, [55, 60, 61, 62])
        XCTAssertEqual(s.exercises[1], LiveExercise(id: 60, name: "Arnold Press", setLabel: "L1", setsDone: 0, setCount: 2, target: "14 kg × 10"))
        XCTAssertNil(s.exercises[2].setLabel)
        XCTAssertNil(s.exercises[2].target)
    }

    func testAListThatDoesntFitIsDropped() throws {
        XCTAssertEqual(try state(["exercises": Array(list.prefix(3))]).exercises, [], "one missing")
        XCTAssertEqual(try state(["exercises": list, "exerciseNumber": 2]).exercises, [], "the one showing isn't there")
        let broken: [[String: Any]] = [["name": "No id"]] + Array(list.dropFirst())
        XCTAssertEqual(try state(["exercises": broken]).exercises, [], "one unreadable")
        XCTAssertEqual(try state().exercises, [], "none sent")
    }

    func testOnShowsTheNextExercise() throws {
        let s = try resting().with(list: list)
        let on = try XCTUnwrap(s.browsing(by: 1))
        XCTAssertEqual(on.exerciseId, 60)
        XCTAssertEqual(on.exerciseName, "Arnold Press")
        XCTAssertEqual(on.exerciseNumber, 2)
        XCTAssertEqual(on.setLine(at: now), "Set L1 of 2 next")
        XCTAssertEqual(on.targetLine(at: now), "14 kg × 10")
        XCTAssertEqual(on.head(at: now), "Resting · Exercise 2 of 4")
        XCTAssertEqual(on.restEndsAt, s.restEndsAt, "the rest stays")
        XCTAssertEqual(on.workoutName, "Push Day")
        XCTAssertEqual(on.link.absoluteString, "tsu2track://live?exercise=60", "tapping opens the one shown")
        XCTAssertEqual(on.segments, [.todo, .now, .done, .todo])
        XCTAssertEqual(try XCTUnwrap(on.browsing(by: -1)), s, "and back")
    }

    func testOnAnExerciseWithEverySetLogged() throws {
        let done = try XCTUnwrap(try state().with(list: list).browsing(by: 2))
        XCTAssertEqual(done.setLine(at: now), "All 3 sets logged")
        XCTAssertEqual(done.logButton, "Open workout ›")
    }

    func testNotPastEitherEnd() throws {
        let first = try state().with(list: list)
        XCTAssertFalse(first.canGoBack)
        XCTAssertTrue(first.canGoOn)
        XCTAssertNil(first.browsing(by: -1))
        let last = try XCTUnwrap(first.browsing(by: 3))
        XCTAssertTrue(last.canGoBack)
        XCTAssertFalse(last.canGoOn)
        XCTAssertNil(last.browsing(by: 1))
    }

    func testWithoutTheListNoBrowsing() throws {
        let s = try state()
        XCTAssertFalse(s.canGoBack)
        XCTAssertFalse(s.canGoOn)
        XCTAssertNil(s.browsing(by: 1))
    }

    func testTheListFitsTheCard() throws {
        // iOS refuses a card's data over 4 KB: the most exercises, long names.
        let long = (1...LiveWorkoutState.maxExercises).map { i -> [String: Any] in
            ["id": 1000 + i, "name": "Single-Arm Cable Rear Delt Fly " + String(i), "setLabel": "L10", "setsDone": 9, "setCount": 10,
             "target": "1250.5 kg × 999 m · 1:02:03"]
        }
        var d = sent(["exerciseId": 1001, "exerciseCount": LiveWorkoutState.maxExercises, "exercises": long,
                      "restStartedAt": ms, "restEndsAt": ms + 60_000])
        d["exercisesDone"] = Array(repeating: true, count: LiveWorkoutState.maxExercises)
        let s = try XCTUnwrap(LiveWorkoutState.from(d))
        XCTAssertEqual(s.exercises.count, LiveWorkoutState.maxExercises)
        XCTAssertLessThan(try JSONEncoder().encode(s).count, 4096)
        XCTAssertEqual(try state(["exerciseCount": 21, "exercises": Array(repeating: list[0], count: 21)]).exercises, [],
                       "more than that: no list")
    }

    // MARK: - The Dynamic Island

    func testTheIslandsHeadFitsBesideTheCamera() throws {
        let s = try resting()
        XCTAssertEqual(s.islandHead(at: now), "Resting · 1/4")
        XCTAssertEqual(s.islandHead(at: now.addingTimeInterval(500)), "Exercise 1/4", "the rest is over")
        XCTAssertEqual(try state().islandHead(at: now), "Exercise 1/4")
    }

    func testTheCompactIslandNamesTheExerciseInAWord() throws {
        func short(_ name: String) throws -> String {
            return try state(["exerciseName": name]).shortName
        }
        XCTAssertEqual(try short("Barbell Bench Press"), "Bench")
        XCTAssertEqual(try short("Incline Dumbbell Press"), "Press")
        XCTAssertEqual(try short("Single-Arm Cable Rear Delt Fly"), "Rear")
        XCTAssertEqual(try short("Squat"), "Squat")
        XCTAssertEqual(try short("Leg Day"), "Leg", "no long word: the first")
    }

    // MARK: - The server (Log set at the rest's end)

    private let key = String(repeating: "a", count: 40) + "_-Z"

    func testTheAddressIsReadFromTheWebApp() throws {
        let address = try XCTUnwrap(LiveCardAddress.from(["base": "https://app.example.com/", "key": key]))
        XCTAssertEqual(address.cardURL?.absoluteString, "https://app.example.com/live-card/" + key)
        XCTAssertNotNil(LiveCardAddress.from(["base": "http://100.110.203.64:8080", "key": key], allowHttp: true), "a dev build's server")
        XCTAssertNil(LiveCardAddress.from(["base": "http://100.110.203.64:8080", "key": key]), "not over http in a release build")
        XCTAssertNil(LiveCardAddress.from(["base": "https://x@app.example.com", "key": key]))
        XCTAssertNil(LiveCardAddress.from(nil))
        XCTAssertNil(LiveCardAddress.from(["base": "https://app.example.com", "key": "short"]))
        XCTAssertNil(LiveCardAddress.from(["base": "https://app.example.com", "key": String(repeating: "a", count: 42) + "/"]), "not in a path")
        XCTAssertNil(LiveCardAddress.from(["base": "ftp://app.example.com", "key": key]))
        XCTAssertNil(LiveCardAddress.from(["base": "not a url", "key": key]))
    }

    func testRestingTheServerGetsTheEndAndTheReadyLook() throws {
        let s = try resting()
        let body = try s.serverBody(pushToken: Data([0xab, 0x01, 0xff]), at: now)
        XCTAssertEqual(body["pushToken"] as? String, "ab01ff")
        XCTAssertEqual(body["restEndsAt"] as? Double, ms + 163_000)
        let json = try XCTUnwrap(body["readyState"] as? String)
        let ready = try JSONDecoder().decode(LiveWorkoutState.self, from: Data(json.utf8))
        XCTAssertNil(ready.restEndsAt, "ready: no rest")
        XCTAssertNil(ready.restStartedAt)
        XCTAssertEqual(ready.logButton, "Log set 2 ›")
        XCTAssertEqual(ready, s.ready)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(body), "sent as JSON")
    }

    func testNotRestingNothingIsToBeSent() throws {
        for s in [try state(), try resting()] {
            let at = s.restEndsAt == nil ? now : now.addingTimeInterval(500)
            let body = try s.serverBody(pushToken: nil, at: at)
            XCTAssertTrue(body["restEndsAt"] is NSNull)
            XCTAssertTrue(body["readyState"] is NSNull)
            XCTAssertTrue(body["pushToken"] is NSNull, "no address from iOS yet")
            XCTAssertTrue(JSONSerialization.isValidJSONObject(body))
        }
    }

    func testTheReadyLookFitsTheServersLimit() throws {
        // The server takes at most 4000 characters (LiveCardRequest).
        let long = (1...LiveWorkoutState.maxExercises).map { i -> [String: Any] in
            ["id": 1000 + i, "name": "Single-Arm Cable Rear Delt Fly " + String(i), "setLabel": "L10", "setsDone": 9,
             "setCount": 10, "target": "1250.5 kg × 999 m · 1:02:03"]
        }
        var d = sent(["exerciseId": 1001, "exerciseCount": LiveWorkoutState.maxExercises, "exercises": long,
                      "restStartedAt": ms, "restEndsAt": ms + 60_000])
        d["exercisesDone"] = Array(repeating: true, count: LiveWorkoutState.maxExercises)
        let s = try XCTUnwrap(LiveWorkoutState.from(d))
        let json = try XCTUnwrap(try s.serverBody(pushToken: nil, at: now)["readyState"] as? String)
        XCTAssertLessThanOrEqual(json.count, 4000)
    }

    // MARK: - The link back into the app

    func testTheLinkOpensThisExercise() throws {
        let s = try state()
        XCTAssertEqual(s.link.absoluteString, "tsu2track://live?exercise=55")
        XCTAssertEqual(LiveWorkoutLink.exerciseId(from: s.link), 55)
    }

    func testOtherLinksAreNotOurs() {
        for text in ["https://example.com/live?exercise=5", "tsu2track://home?exercise=5",
                     "tsu2track://live", "tsu2track://live?exercise=abc", "tsu2track://live?exercise=-3"] {
            XCTAssertNil(LiveWorkoutLink.exerciseId(from: URL(string: text)!), text)
        }
    }
}

private extension LiveWorkoutState {
    // The same card, with the four exercises' list (tests above).
    func with(list: [[String: Any]]) -> LiveWorkoutState {
        var copy = self
        copy.exercises = list.compactMap(LiveExercise.from)
        return copy
    }
}
