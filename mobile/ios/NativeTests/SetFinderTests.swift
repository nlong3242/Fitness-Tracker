import XCTest
@testable import NativeLogic

/* Where the trim screen's handles start (App/App/Logic/SetFinder.swift):
   made-up clips for each rule, and two real ones from the gym. */
final class SetFinderTests: XCTestCase {

    // MARK: - Made-up clips

    /* A clip on an 8 × 14 grid of squares, two samples a second. Each part
       says what moves from one second to another:
       phone: everything (the phone is moving);
       set: the bench, rows 4–9 × columns 2–5, about 2 squares in 3;
       bigSet: very close to the camera, rows 1–12, every column;
       walk: close to the camera along the bottom, rows 9–13;
       far: two or three squares (filmed from far away); farLight: one, half the time;
       slowSet: the same squares, fewer of them moving (slow last reps);
       blips: a few squares of the top row every 3 s (the rest of the gym). */
    enum Part { case phone, set, slowSet, bigSet, walk, blips, far, farLight }
    static let cols = 8, rows = 14

    static func clip(_ seconds: Double, _ parts: [(Part, Double, Double)]) -> [[Bool]] {
        let n = Int((seconds * 2).rounded())
        return (0..<n).map { i in
            (0..<(cols * rows)).map { k in
                parts.contains { p in
                    Double(i) >= p.1 * 2 && Double(i) < p.2 * 2 && on(p.0, k, i)
                }
            }
        }
    }

    static func on(_ part: Part, _ k: Int, _ i: Int) -> Bool {
        let r = k / cols, c = k % cols
        let some = (k + i) % 3 != 0
        switch part {
        case .phone: return true
        case .set: return (4...9).contains(r) && (2...5).contains(c) && some
        case .slowSet: return (4...9).contains(r) && (2...5).contains(c) && (k + i) % 5 == 0
        case .bigSet: return (1...12).contains(r) && some
        case .walk: return (9...13).contains(r) && some
        case .blips: return i % 6 == 0 && r == 0 && c <= 4
        case .far: return (r == 8 && c == 3) || (r == 7 && c == 3) || (r == 8 && c == 2 && i % 4 != 0)
        case .farLight: return r == 8 && c == 3 && i % 2 == 0
        }
    }

    func handles(_ seconds: Double, _ parts: [(Part, Double, Double)]) -> SetVideoExportPlan.Range? {
        return SetFinder.handles(SetFinder.find(Self.clip(seconds, parts)), duration: seconds)
    }

    // MARK: - Frames to samples

    func testTheTinyFrameKeepsThePicturesShape() {
        XCTAssertEqual(SetFinder.columns, 8)
        XCTAssertEqual(SetFinder.sampleHeight(shownWidth: 1920, shownHeight: 1080), 36, "landscape")
        XCTAssertEqual(SetFinder.sampleHeight(shownWidth: 1080, shownHeight: 1920), 114, "portrait")
        XCTAssertEqual(SetFinder.sampleHeight(shownWidth: -1080, shownHeight: 1920), 114, "turned by the track")
        XCTAssertEqual(SetFinder.sampleHeight(shownWidth: 1000, shownHeight: 10), SetFinder.square, "at least a square")
        XCTAssertEqual(SetFinder.sampleHeight(shownWidth: 0, shownHeight: 1080), 64, "size unknown")
    }

    func testAPictureShownWithNoHeightCountsAsSquare() {
        XCTAssertEqual(PoseCheck.aspect(shownWidth: 1080, shownHeight: 0), 1)
        XCTAssertEqual(PoseCheck.aspect(shownWidth: 1080, shownHeight: -1920), 0.5625)
    }

    // 8 × 8 grey frames: one square.
    private let still = [UInt8](repeating: 0, count: 64)
    private let moved = [UInt8](repeating: 200, count: 64)

    func testEveryPairOfFramesIsASample() throws {
        let samples = try XCTUnwrap(SetFinder.samples([still, moved, moved], width: 8, height: 8))
        XCTAssertEqual(samples, [[true], [false]])
    }

    func testAMissingFrameIsNoChange() throws {
        let samples = try XCTUnwrap(SetFinder.samples([still, nil, moved], width: 8, height: 8))
        XCTAssertEqual(samples, [[false], [true]], "the gap keeps its place in time")
        let first = try XCTUnwrap(SetFinder.samples([nil, still, moved], width: 8, height: 8))
        XCTAssertEqual(first, [[false], [true]], "a missing first frame is the first one there")
    }

    func testNoFramesNoSamples() throws {
        XCTAssertNil(SetFinder.samples([nil, nil], width: 8, height: 8))
        XCTAssertNil(SetFinder.samples([], width: 8, height: 8))
        XCTAssertEqual(try XCTUnwrap(SetFinder.samples([still], width: 8, height: 8)).count, 0, "one frame: no pair yet")
    }

    func testPhoneSetDownAndPickedUp() {
        let found = SetFinder.find(Self.clip(70, [(.phone, 0, 4), (.set, 30, 60), (.phone, 67, 70)]))
        XCTAssertEqual(found.setDown, 4)
        XCTAssertEqual(found.pickedUp, 67)
    }

    func testLongGetReadyIsLeftOut() {
        // Set down at 4 s, nearly a minute of getting ready, the set 60–90 s.
        let found = SetFinder.find(Self.clip(100, [(.phone, 0, 4), (.blips, 4, 97), (.set, 60, 90), (.phone, 97, 100)]))
        XCTAssertEqual(found.setStart, 59.5)
        XCTAssertEqual(found.setEnd, 90)
        XCTAssertEqual(handles(100, [(.phone, 0, 4), (.blips, 4, 97), (.set, 60, 90), (.phone, 97, 100)]),
                       SetVideoExportPlan.Range(start: 57.5, end: 93), "2 s before, 3 s after")
    }

    func testEarlySetNeverStartsBeforeSetDown() {
        XCTAssertEqual(handles(50, [(.phone, 0, 4), (.set, 6, 40), (.phone, 47, 50)]),
                       SetVideoExportPlan.Range(start: 4, end: 43))
        // The plan's example: set down at 6 s, the set from 8 s: start at 6 s, nothing cut off.
        XCTAssertEqual(handles(50, [(.phone, 0, 6), (.set, 8, 40), (.phone, 47, 50)]),
                       SetVideoExportPlan.Range(start: 6, end: 43))
    }

    func testWalkingAwayCloseToTheCameraIsNotTheSet() {
        XCTAssertEqual(handles(70, [(.phone, 0, 4), (.walk, 4, 12), (.set, 30, 60), (.phone, 67, 70)]),
                       SetVideoExportPlan.Range(start: 27.5, end: 63))
    }

    func testWalkingBackToThePhoneIsCutFromTheEnd() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 4), (.set, 30, 60), (.walk, 60, 63), (.phone, 64, 70)]
        XCTAssertEqual(SetFinder.find(Self.clip(70, parts)).setEnd, 60)
        XCTAssertEqual(handles(70, parts), SetVideoExportPlan.Range(start: 27.5, end: 63))
    }

    // Set down, then moved again for a better frame (reported on the phone:
    // the second move was taken for the set).
    func testMovingThePhoneAgainIsStillSettingItDown() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 3), (.phone, 8, 10), (.bigSet, 10, 11.5), (.set, 30, 60), (.phone, 67, 70)]
        let found = SetFinder.find(Self.clip(70, parts))
        XCTAssertEqual(found.setDown, 11.5, "after the second move and its wobble")
        XCTAssertEqual(found.setStart, 29.5)
        XCTAssertEqual(handles(70, parts), SetVideoExportPlan.Range(start: 27.5, end: 63))
        XCTAssertEqual(SetFinder.find(Self.clip(70, [(.phone, 0, 3), (.phone, 8, 10), (.phone, 67, 70)])).setDown, 10)
    }

    func testCheckingThePhoneBeforePickingItUpIsPickingUp() {
        let found = SetFinder.find(Self.clip(70, [(.phone, 0, 4), (.set, 20, 45), (.phone, 55, 56), (.phone, 67, 70)]))
        XCTAssertEqual(found.pickedUp, 55)
        XCTAssertEqual(found.setEnd, 45)
    }

    // The end isn't cut off at a pause inside the set (reported on the phone).
    func testABreatherBeforeTheLastRepsKeepsThem() {
        XCTAssertEqual(handles(90, [(.phone, 0, 4), (.set, 30, 55), (.set, 61, 70), (.phone, 85, 90)]),
                       SetVideoExportPlan.Range(start: 27.5, end: 73))
    }

    func testTwoBreathersKeepTheWholeSet() {
        XCTAssertEqual(handles(100, [(.phone, 0, 4), (.set, 30, 45), (.set, 51, 60), (.set, 66, 75), (.phone, 92, 100)]),
                       SetVideoExportPlan.Range(start: 27.5, end: 78))
    }

    func testSlowLastRepsAreKept() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 4), (.set, 30, 58), (.slowSet, 58, 70), (.phone, 85, 90)]
        XCTAssertEqual(SetFinder.find(Self.clip(90, parts)).setEnd, 69.5)
        XCTAssertEqual(handles(90, parts), SetVideoExportPlan.Range(start: 27.5, end: 72.5))
    }

    func testMovementLongAfterTheSetIsNotJoined() {
        // Over 10 s later (putting the weight away): not part of the set.
        XCTAssertEqual(handles(100, [(.phone, 0, 4), (.set, 30, 60), (.set, 72, 75), (.phone, 92, 100)]),
                       SetVideoExportPlan.Range(start: 27.5, end: 63))
    }

    func testSetCoveringTheFrameStartsAtSetDownPlus5() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 4), (.bigSet, 6, 50), (.phone, 57, 60)]
        XCTAssertTrue(SetFinder.find(Self.clip(60, parts)).areaCoversFrame)
        XCTAssertEqual(handles(60, parts), SetVideoExportPlan.Range(start: 9, end: 53))
    }

    // Nothing else stands out: walking from or to the phone is still not the
    // set (reported on the phone: the handles opened on the walk back).
    func testOnlyTheWalksAreNoSet() {
        XCTAssertNil(SetFinder.find(Self.clip(60, [(.phone, 0, 4), (.walk, 51, 57), (.phone, 57, 60)])).setStart)
        XCTAssertEqual(handles(60, [(.phone, 0, 4), (.walk, 51, 57), (.phone, 57, 60)]),
                       SetVideoExportPlan.Range(start: 9, end: 57))
        XCTAssertEqual(handles(60, [(.phone, 0, 4), (.walk, 4, 10), (.phone, 57, 60)]),
                       SetVideoExportPlan.Range(start: 9, end: 57))
        XCTAssertEqual(handles(60, [(.phone, 0, 4), (.set, 30, 45), (.walk, 51, 57), (.phone, 57, 60)]),
                       SetVideoExportPlan.Range(start: 27.5, end: 48), "a set as well: the set")
    }

    // Warming up at the bench moved more than the set after it (reported on
    // the phone: the handles opened on the warm-up).
    func testTheSetAfterAWarmUpAndABreakIsTheSet() {
        XCTAssertEqual(handles(90, [(.phone, 0, 4), (.set, 10, 40), (.set, 52, 68), (.phone, 85, 90)]),
                       SetVideoExportPlan.Range(start: 49.5, end: 71))
        XCTAssertEqual(handles(90, [(.phone, 0, 4), (.set, 10, 40), (.set, 52, 58), (.phone, 85, 90)]),
                       SetVideoExportPlan.Range(start: 7.5, end: 43), "a short burst after it isn't")
    }

    func testNoSetStartsAtSetDownPlus5() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 4), (.blips, 4, 57), (.phone, 57, 60)]
        XCTAssertNil(SetFinder.find(Self.clip(60, parts)).setStart)
        XCTAssertEqual(handles(60, parts), SetVideoExportPlan.Range(start: 9, end: 57))
    }

    func testHeldByHandTakesTheLast60Seconds() {
        XCTAssertEqual(SetFinder.find(Self.clip(90, [(.phone, 0, 90)])), SetFinder.Found())
        XCTAssertEqual(handles(90, [(.phone, 0, 90)]), SetVideoExportPlan.Range(start: 30, end: 90))
        XCTAssertEqual(SetFinder.handles(SetFinder.Found(), duration: 40), SetVideoExportPlan.Range(start: 0, end: 40))
    }

    func testNoPhoneMovementStillFindsTheSet() {
        // A video already trimmed in Photos: no set down, no pick up.
        XCTAssertEqual(handles(40, [(.set, 10, 30)]), SetVideoExportPlan.Range(start: 7.5, end: 33))
    }

    func testOver2MinutesKeepsTheEnd() {
        let range = handles(180, [(.phone, 0, 4), (.set, 20, 170), (.phone, 177, 180)])
        XCTAssertEqual(range, SetVideoExportPlan.Range(start: 53, end: 173))
    }

    func testA4m30RecordingOpensAroundTheSet() {
        let range = handles(270, [(.phone, 0, 5), (.set, 100, 160), (.phone, 265, 270)])
        XCTAssertEqual(range, SetVideoExportPlan.Range(start: 97.5, end: 163))
        XCTAssertLessThanOrEqual(range?.seconds ?? 999, SetVideoExportPlan.maxSeconds)
    }

    func testNothingToFindIn() {
        XCTAssertEqual(SetFinder.find([]), SetFinder.Found())
        XCTAssertNil(SetFinder.handles(SetFinder.Found(), duration: 0))
    }

    // MARK: - Frames to squares

    func testChangedSquares() {
        // 16 × 8 grey frames: two squares; only the right one changes.
        let a = [UInt8](repeating: 100, count: 16 * 8)
        var b = a
        for y in 0..<8 { for x in 8..<16 { b[y * 16 + x] = 120 } }
        XCTAssertEqual(SetFinder.changedSquares(a, b, width: 16, height: 8), [false, true])
        // A small flicker isn't a change.
        let c = a.map { $0 &+ 5 }
        XCTAssertEqual(SetFinder.changedSquares(a, c, width: 16, height: 8), [false, false])
        // Leftover edge pixels are left out: 20 × 10 is still 2 × 1 squares.
        XCTAssertEqual(SetFinder.changedSquares([UInt8](repeating: 0, count: 200), [UInt8](repeating: 0, count: 200), width: 20, height: 10).count, 2)
    }

    // MARK: - Report

    func testReportHoldsWhatTheTestsReadBack() {
        let samples = Self.real(Self.squat)
        let found = SetFinder.find(samples)
        let lines = SetFinder.report(samples, found: found, duration: 73.49).split(separator: "\n").map(String.init)
        XCTAssertEqual(lines[0], "set-finder 1")
        XCTAssertEqual(lines[3], "set down 8.5, picked up 72.0")
        XCTAssertEqual(lines[5], "handles 44.5-72.0")
        XCTAssertEqual(lines[6], "samples \(samples.count)")
        // The samples read back as a real clip, to the same answer.
        let hex = lines.dropFirst(7).joined(separator: "\n")
        XCTAssertEqual(hex, Self.squat.trimmingCharacters(in: .whitespacesAndNewlines))
        XCTAssertEqual(SetFinder.find(Self.real(hex)), found)
        XCTAssertEqual(SetFinder.hex([true, false, false, true, true]), "98")
        let none = SetFinder.report([], found: SetFinder.Found(), duration: 0).split(separator: "\n")
        XCTAssertEqual(none[4], "set -")
        XCTAssertEqual(none[5], "handles -")
    }

    // MARK: - Real clips

    /* Real sets: 64 × 114 grey frames twice a second, 8 × 14 squares, each
       sample 28 hex digits (4 squares each, row by row). The timings are the
       person's own. All come from the phone (SetFinder.report, a long press
       on the trim screen), so they're exactly what the app sees. Don't
       swap in a computer's reading of the video: the phone shrinks frames
       its own way and sees less movement (a faint set ~2 points less of the
       picture), so a borderline clip comes out differently there. */
    static func real(_ hex: String) -> [[Bool]] {
        return hex.split(separator: "\n").map { line in
            line.flatMap { ch -> [Bool] in
                let v = Int(String(ch), radix: 16) ?? 0
                return [v & 8 != 0, v & 4 != 0, v & 2 != 0, v & 1 != 0]
            }
        }
    }

    func testRealLatPulldown() {
        // From the phone. Phone down ~2 s, set 0:56–1:22, picked up ~1:27; 88.4 s long.
        let found = SetFinder.find(Self.real(Self.latPulldown))
        XCTAssertEqual(found.setDown, 4.5, "after the wobble as it settles")
        XCTAssertEqual(found.pickedUp, 86.5)
        XCTAssertEqual(found.setStart, 52.5, "a little of getting ready")
        let range = SetFinder.handles(found, duration: 88.37)
        XCTAssertEqual(range, SetVideoExportPlan.Range(start: 50.5, end: 86.5))
    }

    func testRealSquat() {
        // From the phone. Phone down ~5 s, set 0:47–1:09, picked up ~1:13; 73.5 s long.
        let found = SetFinder.find(Self.real(Self.squat))
        XCTAssertEqual(found.setDown, 8.5, "after the wobble as it settles")
        XCTAssertEqual(found.pickedUp, 72)
        XCTAssertEqual(found.setStart, 46.5)
        let range = SetFinder.handles(found, duration: 73.49)
        XCTAssertEqual(range, SetVideoExportPlan.Range(start: 44.5, end: 72))
    }

    // Walking away close to the phone and back to it, both bigger than the
    // set further off (reported on the phone: the walk away was taken).
    func testWalkingToTheBenchAndBackDoNotOutscoreASmallerSet() {
        let parts: [(Part, Double, Double)] = [(.phone, 0, 4), (.bigSet, 5, 13), (.set, 40, 55), (.bigSet, 72, 80), (.phone, 81, 85)]
        let found = SetFinder.find(Self.clip(85, parts))
        XCTAssertEqual(found.setStart, 39.5)
        XCTAssertEqual(found.setEnd, 55)
        XCTAssertEqual(handles(85, parts), SetVideoExportPlan.Range(start: 37.5, end: 58))
    }

    // On a tripod: no Set down or Picked up; walking off after starting the
    // recording and back to stop it is left out the same way.
    func testOnATripodTheWalksAtEitherEndAreLeftOut() {
        XCTAssertEqual(handles(60, [(.bigSet, 0, 8), (.set, 20, 45), (.bigSet, 52, 60)]),
                       SetVideoExportPlan.Range(start: 17.5, end: 48))
        XCTAssertEqual(handles(60, [(.bigSet, 0, 12), (.set, 25, 40), (.bigSet, 48, 60)]),
                       SetVideoExportPlan.Range(start: 22.5, end: 43))
        XCTAssertEqual(handles(60, [(.phone, 0, 0.5), (.bigSet, 1, 12), (.set, 25, 40), (.bigSet, 48, 60)]),
                       SetVideoExportPlan.Range(start: 22.5, end: 43), "tapping record")
        XCTAssertEqual(handles(60, [(.walk, 0, 5), (.set, 20, 50), (.walk, 55, 60)]),
                       SetVideoExportPlan.Range(start: 17.5, end: 53))
    }

    // A video already trimmed to the set: no phone movement, the handles
    // open on (nearly) all of it.
    func testAnAlreadyTrimmedVideoKeepsItAll() {
        XCTAssertEqual(handles(25, [(.set, 0, 25)]), SetVideoExportPlan.Range(start: 0, end: 25))
        XCTAssertEqual(handles(30, [(.set, 1, 28)]), SetVideoExportPlan.Range(start: 0, end: 30))
        XCTAssertEqual(handles(25, [(.bigSet, 0, 25)]), SetVideoExportPlan.Range(start: 0, end: 25),
                       "a set filling the picture isn't moved 5 s on: there's no Set down")
        XCTAssertEqual(handles(4, [(.set, 0, 4)]), SetVideoExportPlan.Range(start: 0, end: 4), "too short for a set: all of it")
        XCTAssertEqual(handles(30, [(.set, 0, 26), (.phone, 27, 30)]), SetVideoExportPlan.Range(start: 0, end: 27))
    }

    // Filmed from far away: too few squares for the whole picture to count
    // (reported on the phone: the handles opened at set down + 5 s).
    func testFarAwayTheSetIsFoundInItsFewSquares() {
        let found = SetFinder.find(Self.clip(90, [(.phone, 0, 4), (.farLight, 30, 40), (.far, 55, 80), (.phone, 87, 90)]))
        XCTAssertEqual(found.setStart, 54, "the lighter warm-up before is left out")
        XCTAssertEqual(found.setEnd, 80)
    }

    func testFarAwayAFewSecondsIsNoSet() {
        XCTAssertNil(SetFinder.find(Self.clip(90, [(.phone, 0, 4), (.far, 55, 58), (.phone, 87, 90)])).setStart)
    }

    func testRealFarAway() {
        // From the phone. Flexing ~33–47 s, then the set (reps ~55–81 s), picked up ~86 s.
        let found = SetFinder.find(Self.real(Self.farAway))
        XCTAssertEqual(found.setDown, 6)
        XCTAssertEqual(found.pickedUp, 86.5)
        XCTAssertEqual(found.setStart, 54)
        XCTAssertEqual(found.setEnd, 84)
        XCTAssertEqual(SetFinder.handles(found, duration: 88.83), SetVideoExportPlan.Range(start: 52, end: 86.5))
    }

    func testRealWalkingPastThePhone() {
        // From the phone (IMG_6735). Walking away right past the phone, a
        // smaller set further back, walking back past it.
        let found = SetFinder.find(Self.real(Self.walkingPastThePhone))
        XCTAssertEqual(found.setDown, 7.5)
        XCTAssertEqual(found.pickedUp, 82)
        XCTAssertEqual(found.setStart, 47)
        XCTAssertEqual(found.setEnd, 76)
        XCTAssertEqual(SetFinder.handles(found, duration: 83.57), SetVideoExportPlan.Range(start: 45, end: 79))
    }

    func testRealPhoneMovedAgain() {
        // From the phone (IMG_6848). Set down, then moved again for a better
        // frame; Set down is after the second move and its wobble. Set
        // 0:53–1:17: the start opens 11 s early (getting ready at the bench).
        let found = SetFinder.find(Self.real(Self.phoneMovedAgain))
        XCTAssertEqual(found.setDown, 11.5)
        XCTAssertEqual(found.pickedUp, 82.5)
        XCTAssertEqual(found.setStart, 42)
        XCTAssertEqual(found.setEnd, 80)
        XCTAssertEqual(SetFinder.handles(found, duration: 83.93), SetVideoExportPlan.Range(start: 40, end: 82.5))
    }

    func testRealLongFaintSetIsMissedOnThePhone() {
        // From the phone. A cable set filmed from the floor, set 0:38–1:10,
        // moving only 2–8 % of the picture: under the 8 % floor, so it's no
        // candidate and the setup is taken. A known limit, kept as the phone
        // does it: a lower floor finds this set but cuts the one in
        // testRealSetLookingLikeTheGetReady (the pose tracker is the next step).
        let found = SetFinder.find(Self.real(Self.longFaintSet))
        XCTAssertEqual(found.setDown, 3)
        XCTAssertEqual(found.pickedUp, 77)
        XCTAssertEqual(found.setStart, 4)
        XCTAssertEqual(found.setEnd, 32.5)
        XCTAssertEqual(SetFinder.handles(found, duration: 78.53), SetVideoExportPlan.Range(start: 3, end: 35.5))
    }

    func testRealSetLookingLikeTheGetReady() {
        // From the phone. A cable set from the floor, set 0:26–0:49, after
        // ~20 s at the cable getting ready: both move the same few squares
        // (the arms) the same amount. Only the walk back passed the bar and
        // was taken; now there's no set, and the handles keep all of it.
        let found = SetFinder.find(Self.real(Self.lookingLikeTheGetReady))
        XCTAssertEqual(found.setDown, 4)
        XCTAssertEqual(found.pickedUp, 54.5)
        XCTAssertNil(found.setStart)
        XCTAssertEqual(SetFinder.handles(found, duration: 55.62), SetVideoExportPlan.Range(start: 9, end: 54.5))
    }

    func testRealSetAfterABusierWarmUp() {
        // From the phone. A cable set from the floor in a busy gym, set
        // 0:53–1:15, after ~30 s at the same cable moving more, then a break.
        let found = SetFinder.find(Self.real(Self.afterABusierWarmUp))
        XCTAssertEqual(found.setDown, 4.5)
        XCTAssertEqual(found.pickedUp, 78.5)
        XCTAssertEqual(found.setStart, 53.5)
        XCTAssertEqual(found.setEnd, 77, "walking back to the phone through the set area")
        XCTAssertEqual(SetFinder.handles(found, duration: 80.03), SetVideoExportPlan.Range(start: 51.5, end: 78.5))
    }

    // From the phone (shared through a chat app, 576 × 1024).
    static let latPulldown = """
ffffffffffeffefffeffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ff7e7ffffcfeffffffffffffffbf
fc5effffffffffffffffffffffff
ffffffffffffffffffffbfffffff
7fffff7f7fffffffffff7f3f7b7f
ffffffff7fffffffffffffeff3f7
78787878783033777b7b72477f07
0000000030707070606040003030
0000000020707030303030103070
0000000000303030303010103030
0000000000f0f070303000000000
0000000000707030100000d0e020
0000000000303030302000000000
0000000000f0f030303000f06000
0000000000307020000000000000
0000000000707030000000700000
0000000000103000000000000000
0000000000003020000000000000
0000000000003020000000000000
0000000000103020000000000000
0000000020f0f070000000100000
0000000000f0f070000000000000
0000000000103020000000000000
0000000000003010000000000000
0000000000203010000000000000
0000000000001000000000000000
0000000000001000000000000000
0000000000001000000000000000
0000000000003000000000000000
0000000000001000000000000000
0000000000003000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000103010000000000000
0000000000307030000000100000
0000000000303070200000102000
0000000000303030000000000000
0000000000103030030000000000
0000000000003032000000000000
0000000000003123000000000000
0000000000002121000000000000
0000000000102121010000000000
0000000000002101010000002000
0000000000002101000000000000
0000000000002101000000000000
0000000000000001000000000000
0000000000002021010000000000
0000000000303121000000003030
0000000000203000000000000000
0000000000000000000000000000
0000000000000000010000000000
0000000000200000000000000000
0000000000200000000000000000
0000000000202020000000001030
0000000000002020000000002000
000000000070f323010000000000
0000000000f0f333010100000000
0000000000203333030300000000
0000000000002223030300000000
0000000000202203020000000000
0000000000002000000000000000
0000000000000020000000000000
0000000000303031303000206000
0000000000303030303000b83000
0000000000303031303000303000
0000000000103831102000600000
0000000000003010000000000000
0000000000001011001000000000
0000000000303030303010300000
0000000000103030301000600000
0000000000103830001000100000
0000000000383820000000000000
0000000008200000000000000000
0000000000200000000000000000
0000000000000000000000000000
0000000008000030303000000000
0000000038302021303000000030
0000000020001000020000000000
0000000028001000120000000000
0000000038201000000000000000
0000000038303023020000000000
0000000020200203020200000000
0000000020000202020000000000
0000000020202602020202070300
0000000020200202020200000000
0000000030000003000000000200
0000000028000623020202030000
0000000020000003020200000000
0000000008000003020000000000
0000000020000001000000000000
0000000038300020000000000000
0000000038302000000000000000
0000000030101000000000000000
0000000038302000000000001800
0000000028000000000000001000
0000000010202000000000000000
0000000028000000000000000000
0000000030300000000000000000
0000000000000030020000000000
0000000000000000020000000000
0000000010000000000000000000
0000000000000000000000001000
0000000020003031302000001010
0000000038303030303000103078
0000000028303030101000100000
0000000038301030000000000030
0000000000000000000000000010
0000000000000000000000100000
0000000000002000000000000000
0000000000000002000000000000
0000000028202202020200000000
0000000000300213033300000030
00000000183030333a3100407000
0000000008383a3b3b3110300000
0000000000383a3b3b1300000000
0000000000787a3b030302020703
000000000078fe3f020200000000
0000000000283e3f020000000000
0000000000383e3e0a0200000000
0000000000003e2d030000000000
0000000000203839080000000000
0000000000282838420000000000
0000000000183838680000000000
0000000000003820000000000000
0000000000383838080000000000
0000000000000600000000000000
0000000000283e3e2e0600000000
0000000000003e3f0e060e070300
0000000000383c3d0e0600000000
000000000038383c0c0400000000
000000000000383c0c0400000000
00000000002038390a0200000000
000000000038383e0e0200000000
000000000018383c0a0200000000
0000000000002020000000000000
000000000038383c080000000000
000000000038383c000000000000
0000000000003838080000000000
0000000000203838080000000000
000000000038383a0c0000000000
000000000038783e080400000000
000000000028683e060600000000
0000000000003a3f060702000000
0000000000303a3f0b0302000000
0000000000383a3b0b0300000000
0000000000383a3b0b0300000000
0000000000282a2f030300000000
0000000000002207030300000000
0000000000003a3f020302000000
0000000000303c3c080100000000
00000000003838380a0100000002
0000000000383e3e0a0000000202
0000000000282e2a020300000302
0000000000000207030300020000
0000000000303e3f0e0606000002
0000000000707e3b0c0400000003
0000000000787e3b0e0606000002
0000000000383e3b0e0604020606
0000000000003a331e3200000000
0000000000383a3f3e347c040400
000000001838123f3e3404747000
00000000081032371e1c44c42000
0000000008303233060404061c00
0000000008301034040000000000
00000000183032373636040c3c00
0000000018303032367600000000
00000000383032377e7e14040000
0000000030f0f077767664347038
fcfc7878f8f07277eef8f0f0f0f0
3c3c787cfcfc7e7feefefeffcffc
ffffffffffbfffffffffffffffff
ffffffffffffffffffffffffffff
"""

    // From the phone.
    static let squat = """
c3fff5fcffffffffffffffffffff
ffffffffffffffffffffffffffff
fffffffffffffffffffffffcffff
fffffffff7ffffffffffffffffff
ffffffffffffffffebff1797cdf5
fffffffff5f1f1ffffffffffffff
e3e4c7c7ffffffffffffffffffdf
a78fffdfdffffffffffffffdffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffbfff
e3cb5ffff7bfffffffffffffffff
fffffffffefefffffffeffffffff
76fefffefefefcf8f8fcfccccc8e
100c1c3e1c5858183c5c7f1c19bc
10001010387878587cd87e3ebc76
101818383878707878e8fcfff783
1e3e3e7e7c3c3c3878f8fe7b7078
3c387c481c1c1c18180818180c0e
00000c080c1c0c08180000000000
00000808181c1c1818080c0c0607
0000000010100808000000183c7e
0000000000181808000000387040
000000080018080800000070000c
0008081838381818181818f8fcc4
040c0c1c38383818180832707020
0000000008383838080002830000
00000000001018181c0c0c0a0070
000000000060380c0f0c00040400
00000000043c3c1c0e084fcf00df
00000000040c0c00080000000000
00000000000c0406020000000000
00000000003c3c1e0f0263c1f0f0
000808183838381808000c1e1f3c
080c0c383830381c0e0810200804
000000000000380c020000381c0f
0000000000003000000000000000
0000000000003000000000000000
000000000000181f07021e020000
000000000020181f0700001c0080
0000000000001804070000000000
0000000000001000020000000402
000000000060100502000030381c
000000000030100d020000606070
0000000000001008000000006060
000000000000000f020000000000
0000000000000009220000002020
0000000000000000200000000000
0000000000000000000000000000
0000000000000008000000000000
0000000000000008000000000000
0000000000000000000000000000
000000000020181c040000203030
000000000000000c000000000000
00000000000000000000004060e0
0000000000001000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000008000000000000
000000000070381c04000e7c0000
0000000000701c1c0000007c0000
0000000000101c0c000000c08000
000000000000180c000000000000
000000000000080c000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
000000004070180c000020c08000
0000000040501000000000000000
000000004000180c000000000000
0000000000001000000000000000
000000004000180d020000000000
0000000000001000000000000000
0000000040000001000000000000
000000000000180f020000000000
000000000000180e020000000000
0000000000000000000000000000
0000000000001018000000000000
0000000000001818000000000000
0000000040000000000000000000
0000000040000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000040001008000000000000
0000000040c0500c020000000000
0000000000c0d03e020020000000
0000000000c0f81e020020000000
0000000040405000000000000000
0000000000001000000000000000
000000000000000c000000000000
000000004000981c000000000000
000000004080bc1e000006000000
0000000040f4dcfe1a00f8808000
0000000000d0dc8c220000000000
0000000040f4dcfe380018c00000
0000000040f0fcfe3e000e048000
000000000000181c240004000000
0000000040d0fcfe12003e008000
0000000000f4fcfe3a0028808000
000000000060d484020000000000
0000000040f4dcde382078c00000
0000000040b0fcbf36000e048000
000000004000101c040000000000
0000000040d09c1e16003e808000
0000000040f4dcfe1a0038808000
0000000000200c04020000000000
0000000020f0dcdc180008000000
0000000040f4dcbe1200b8808000
000000000000181e06001e000000
0000000040a09c1e16001f000000
0000000040fcdcfe1a00f8808000
0000000000f4fcde9a0000008000
0000000000f0fcdc980000808000
0000000020f0dccc100000000000
0000000040d0fcbe1600be008000
000000004000101c040000000000
000000000000181c04000c000000
0000000040fcfcbe1200ba818000
0000000020f4fcde1a0008c00000
0000000000000404020000000000
000000000070dccc180000000000
0000000020f0dccc100000000000
0000000040f0dcbe1200b0808000
000000004000981e06001e040000
000000000000181e04000c000000
000000004020180f070200000000
000000000040d83c060200000000
000000000040581c060000000000
000000000070781c070600c0e0f0
000000000050781c16040e7e3c3e
3f3e3e7e7c787c3c1f0a0f190100
7f7efefc7e7c7c3c1e7efee68000
00383e3c3c3c3c1c1e1e1f77f1e2
32303e3c3c3c3c3c3c7c7e76fcfe
ffffffffffffffffffffffffffff
"""

    // IMG_6843, from the phone: on the floor, the person far down the gym (a few
    // squares wide), flexing ~33–47 s before the set; 88.8 s long.
    static let farAway = """
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
fbf7ffffffffffffffffffffffff
ffffff9fdfdfdfffffffffffffff
3f1f1f1f0f1f1f1f0f0f1fdf3fff
ffffffffffffbfffff7f1fffffff
fffffffffffffffffffffffffffe
40707e3f3ebe9e9c9c9cbfcf8fff
001f1f0e041c1c1c0c0c0f1f3f3f
0000000000008c1c0c0c0c0c0000
0000000000001c1c0c040004060e
000000000000080c0c0c04000000
000000000000080c0c0c08181818
0000000000000008080800080800
0000000000000008080800000000
0000000000000000000000000000
0000000000000008000000000000
0000000000000008000000000000
0000000000000008080000000000
0000000000000008080000000000
0000000000000000080000000000
0000000000000000080000000000
0000000000000000080000000000
0000000000000000080800000000
0000000000000008080800000000
0000000000000008180808000000
0000000000000000080800000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000008080000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000010000000000000
0000000000000010000000000000
0000000000000000000000000000
0000000000000000180800000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000180000000000
0000000000000000080000000000
0000000000000010000000000000
0000000000000010000000000000
0000000000000000000000000000
0000000000004000000000000000
0000000000000010000000000000
0000000000000010000000000000
0000000000000010000000000000
0000000000000010000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000100000000000
0000000000000010000000000000
0000000000000010100000000000
0000000000000010100000000000
0000000000000010100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000010100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000010100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000000000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000000000000000
0000000000000010180000000000
0000000000000010100000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000100000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000010100000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010200000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010000000000000
0000000000000010380000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010200000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010100000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000004000000000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000010300000000000
0000000000000010300000000000
0000000000000010100000000000
0000000000000010100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000000100000000000
0000000000000010100000000000
0000000000000010100000000000
0000000000000018181800080000
0000000000101c181c1c1c1c3e3e
00000000000c0c8c0c0c1e181818
00000000101c9c1c0c0c0f1e3c7e
60707f3f3e3e9e1c0c1c1eff1f07
f9ff7f7fffbfbfffffdfffff7fff
ffffffff3f7f7fffffbfffffefff
ffffffffffffffffffffdfffffff
"""

    // IMG_6955, from the phone: on the floor, a cable set side-on in the
    // middle distance, set 0:38–1:10, walking back through the set area; 78.5 s long.
    static let longFaintSet = """
ffffffffffffff83e9cff9f9e38f
fffffffffffffffcfcfef3e7e9ff
fffffffffffffffffffffffffdff
ffffff7ffffffffffff0e7e1cfbf
dfdffffffffffeffffe0ffffd0ff
9f1f9ddddf9ffeff3f000000051f
9f8f0dcd0f8fc4c7870000000007
0200808000000040000ee39f3f7f
000000000000004000f80118c0c3
78f8f0b080000040c0dcfcffffff
f0f0f8f0f060e0e0f0ffffffffff
fcf8f8f8fc7c70707fffff3e3f0f
787cfefcfc1e3efc7f70f1fcffff
00041e3e3e3c1656020000000000
0c1c183e3e3c3e72300000000000
0c3c3838383830707f0000000000
00303070703030783800100e0f07
0020707070702060400000000000
0020707070702060300000000000
0000203870602060300000000000
0000007830302000000000000000
0000203030200000000000000000
0000003030702000000000000000
0000003010100000000000000000
0000203030300000000000000000
0000203030302000000000000000
0000203030200000000000000000
0000303030200000000000000000
0000003030300000000000000000
0000203030200000000000000000
0000003030200000000000000000
0000000030302000000000000000
0000201000000000000000000000
0000201010000000000000000000
0000203830300000000000000000
0000203820302020300000000000
0000203030703020300000000000
0000303030303030100000000000
0000303830301000000000000000
0000103830100000000000000000
0000103830100040000000000000
0000101830303040000000000000
00000018301000c0000000000000
00000018381030f0300000000000
0000101818301090100000000000
00001038301010800000000000be
0000101818101000000000000000
0000001010101010100000000000
0000003038303010000000000000
0000003810101000000000000000
0000001010101010000000000000
0000001810101000000000000000
0000001010101000000000000000
0000001018101090100000000000
0000003018181080000000000000
0000003810000080000000000000
0000001810000080000000000000
0000001010000080000000000000
00000000000000c0000000000000
0000000000000040000000000000
0000000000000040000000000000
0000000000000000000000000000
0000001010000000000000000000
0000001810101030100000000000
0000001810101030000000000000
0000001010100000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000040000000000000
0000000000000040000000000000
00000000001000c0000000000000
00000010100000c0000000000000
0000001010100080000000000000
0000000000000080000000000000
0000001010101000000000000000
0000001010000000000000000000
0000001010101000000000000000
0000001812121000100000000000
000000101a03130000000004ffff
000000101a131310000000000000
0000001012110000000000000000
000000001a130300000000000000
000000001a030300000000000000
0000000010000000000000000000
0000001013130300000000000000
0000000012130200000000000000
0000000012130300000000000000
000000001a030300000000000000
0000001012020000000000000000
000000101b130300000000000000
0000000012330300000000000000
0000001012330200000000000000
000000001a130300000000000000
000000101a020000000000000000
000000101a030300000000000000
000000001a130300000000000000
0000000010100000000000000000
000000001b130300000000000000
000000101a030300000000000000
000000101a130200000000000000
000000001a130300000000000000
0000000012330000000000000000
0000001012330300000000000000
000000101a130300000000000000
000000101a020000000000000000
000000101a020000000000000000
000000001a030300000000000000
000000001a130200000000000000
0000000002100000000000000000
0000000012100000000000000000
0000001012130300000000000000
000000001a130300000000000000
0000001012000000000000000000
000000101a030000000000000000
000000101a100000000000000000
000000101a020300000000000000
0000000012130200000000000000
0000001010100000000000000000
0000001812100000000000000000
0000001012100000000000000000
000000101a130300000000000000
000000101a130000000000000000
0000000000000000000000000000
000000101a130200000000000000
0000000018000000000000000000
0000000018000000000000000000
000000001a000000000000000000
000000001a0b0200000000000000
0000000012180000000000000000
0000000010100000000000000000
0000000010100000000000000000
0000000010100000000000000000
000000101b130300000000000000
000000101a121000000000000000
0000103838303030300000000000
0000203830303030300000000000
0100303030302020000000000000
0100183030302000000000000000
0100003030300000000000000000
0100003030707060600000000000
01e0e0f0f07070707e0000000000
016078f0f0606020383000000000
61f0f0f0f0e0e0e0feec3e1f0e00
fdf8f8f8f0e0e0e0fffffdfffffd
efffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
"""

    // IMG_6957, from the phone: on the floor, ~20 s getting ready at a
    // cable, then the set 0:26–0:49 facing the phone, moving the same squares; 55.6 s long.
    static let lookingLikeTheGetReady = """
fefffdfdfdfffffbffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffe7
fffffffffffbfbffefffffffffff
ffffffffffffffffffffffbf9f9f
feff7dfcfcfdfffdfffcffffffff
bffffffefffdf8f9fcffff7c7e7c
fffffefcfcfcfcfefc7f3701038f
000000983c3c1c1c1c1f0700001f
0000000c0e0e0c0c0c0c00000000
000000000e0e0c0c0c0400000000
000000000e0e0c00000000000000
000000000e0e0c00000000000000
000000000e0c0c00000000000000
000000000c040000000000000000
0000000006040c00000000000000
0000000004060800000000000000
000000000c0e0800000000000000
0000000008060000000000000000
00000000040e0000000000000000
000000000c0c0000000000000000
000000000c0e0c00000000000000
000000000c0e0800000000000000
00000000050f0800000000000000
000000000c010000000000000000
000000000c080800000000000000
000000000c080800000000000000
00000000040c0800000000000000
000000000c0c0c00000000000000
00000000040e0c00000000000000
000000000c0c0000000000000000
000000000c0c0c04000000000000
000000000e040000000000000000
000000000e0c0c0c000000000000
000000000e0c0c0c0c0c00000000
000000040c0c0c0c0c0e00000000
000000040e0e0e06040600000000
0000000006040404040400000000
0000000006040404000000000000
0000000004040404040000000000
0000000006040404040000000000
000000000c040404040400000000
000000000e040604040000000000
0000000007040404040000000000
0000000006040400000000000000
0000000000040000000000000000
0000000000040000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000006040404000000000000
0000000004040004000000000000
0000000006040404040000000000
0000000004060404040000000000
0000000004060404040000000000
0000000004040400000000000000
0000000000060400000000000000
0000000004060000000000000000
0000000004060400000000000000
0000000000060000000000000000
0000000000060400000000000000
0000000004040400000000000000
0000000004060400000000000000
0000000004040000000000000000
0000000006060404000000000000
0000000000060400000000000000
0000000001040400000000000000
0000000004060400000000000000
0000000004060404000000000000
0000000000000000000000000000
0000000004060000000000000000
0000000000060400000000000000
0000000004040400000000000000
0000000004060400000000000000
0000000000060000200000000000
0000000006040000200000000000
0000000004060020200000000000
0000000000060020300000000000
0000000000060020300000000000
0000000000060430100000000000
0000000000040410100000000000
0000000004040410100000000000
0000000000060030300000000000
0000000004060030200000000000
0000000006042020200000000000
0000000005072060600000000000
0000000000066060604000000000
000000000406c0c0c08000000000
000000000486c2c0c04000000000
0000000000848680808000000000
0000000004040400000000000000
0000000004040400000000000000
0000000004060400000000606008
0000000005070000000000000000
0000000004040000000000000000
0000000004060000000000000000
0000000000020404000000000000
0000000006060404000000000000
000000000e0e0c0c0c0c00000000
000000040e0e0c0c0c0e00000000
000000040c0c0c0c0c0c00000000
000000000c0c0808000000000000
000000000c0c0c00000000000000
000000000c0c0c0c080800000000
000000000c0c0c08081800000000
0000001c7c3c1c18181f0f000000
0018183c3e3e3c1c181f0b0e1800
fffffefefcfcf8d8989eefff3110
fefefcfcfcfcf8fefcedffffe7ef
ffffffffffffffffffffffffffff
"""

    // IMG_6960, from the phone: on the floor in a busy gym, ~30 s at a cable moving
    // more than the set, an 18 s break, the set 0:53–1:15; 80.0 s long.
    static let afterABusierWarmUp = """
fffffffffffffffffffffffc7ebf
fffffffffffffffffffff3f7ffff
fffffffffffffffffffffffdffff
ffffffffffffffffff9feff3fbf5
ffffffffffffffffffffffffffff
ffdfffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffdffeeeeffee7fffffe
fcfcfc7c78fbfffffffffef0f8e0
00003070787070707470f80860f8
78787c3838383030727040000000
fefe7c0c383830303e1000000000
0000000000303020040000000000
0000000000303808000000000000
0000000000383808000000000000
0000000000383808000000000000
000000000010300a000000000000
0000000000101004040000000000
0000000000001000060200000000
00000000000012060602000b0e06
0000000000101604060200060e06
0000000000101c0c060604040400
0000000000303c2f060606000000
0000000000303834043600000000
0000000000301814043000000000
0000000010181800160200000000
0000000000000006060200000000
0000000000000006061600000000
0000000008000436163700000000
00000000381096b697be02000000
000000003810d6c78393000b0303
000000003810c2c7838300030303
0000000000000303030300000000
0000000038101313030300000000
0000000000000303010100000000
0000000008000303010100000000
0000000038105343010000000000
0000000038100001010000000000
000000000810100041c000000000
0000000008004040c0c000000000
000000000000404041c000000000
0000000028607040400040404040
0000000030607032302040404040
0000000000103032100000000040
0000000020003000000000000000
0000000018000010000000000000
0000000028206040000000000000
0000000038206072504040400000
000000003810f0f0f0d000000000
000000003810f0f0d0d000000000
001010203810b192808000000000
0000000010103031010000000000
0000000038103103010000000000
0030303838103001010000000000
1030383838303331301000000000
0000000000000303010100000000
0010302038103733010100000000
0000000030103737130100000000
0000000018103337010100000000
0000000018100703010100000000
0000000038000203000000001800
0000000038000203000000001810
0000000008000203000000000000
0000000010000203000000000000
0000000000000203010000000000
0000000008003333010100000000
0000000030103333010300000000
0000000038101313010100000000
0000000008003313111100000000
0000000038383b3b303100206000
000000003838393320300028f838
0000000008301101000000181830
0000000038303111000000080838
0000000010301100000000001818
0000000010101102000000000000
0000000018101103000000001808
0000000018181103000000000000
0000000018101103010000000800
0000000000000103000000000000
0000000000008181808000000000
000000000000c1c1c08000000000
0000000000004141c0c040000000
0000000008003163604040000000
0000000000000163410000000000
0000000000000101410000000000
0000000000000101000000000000
0000000000000043410000000000
0000000000000103000000000000
0000000000000101000000000000
0000000000000001000000000000
0000000000000001000000000000
0000000000000001010000000000
0000000018103123000000000800
0000000008101161010000000000
0000000008102141400040000000
0000000018307071706040000000
0000000030307071517000081838
000000003838717b595800181810
0000000008303171405000000000
0000000000001101000000000000
0000000000000001000000000000
0000000000000003000000000000
0000000000101101010000000000
0000000000100101000000000000
0000000000000001000000000010
00000000000010030d0800000000
0000000000000101050000000000
0000000000000101050400000000
0000000000000101040000000000
0000000000001001040400000000
00000000183811333e3800003878
00000000183831383e3000380000
00000000007879383a3010200000
0000000000003811100000000000
000000002078793b3b0000000000
0000000000183939320000000000
0000000000383919100000000000
0000000000183839290000000000
000000000018393b390000000000
0000000000183939380000000000
0000000000183939380000000000
0000000000003933100000000000
000000000018381b380000000000
0000000000001013010000000000
000000000018393b390000000000
0000000000183939380000000000
000000000038393b380000000000
0000000000183839380000000000
0000000000001811100000000000
0000000000001913030000000000
000000000018391b3b0000000000
0000000000001119000000000000
0000000020787939380000000000
0000000020707813020000000000
0000000000607011030000000000
000000002078793b190000000000
0000000000183939380000000000
0000000000183939180000000000
0000000000787839380000000000
0000000000000111000000000000
0000000000286119000000000000
0000000000192b1b110100030300
0000000000010313030300030300
00000000007a7f1f030302030707
00000000207e7e3f3a0200000001
00000000001e3e3f1b0200000000
00000000093f3f3f3f1a00000000
0000000018383f3f3e36033b7b3f
00000000081814373e3600003000
00000000080810171c1000000000
00000000183010371c1000000030
000000001830183d141400603818
000000001c18183f373000303070
000000001c183a3f373708303070
0000000030303636767310383838
0000302078f0f07666727878fcfc
7c7c7c7c7c787c7e6e6e7f7fd0f0
ffbfbfbfffffffffffffffffffff
ffffffffffffffffffffffffffff
"""

    // IMG_6735, from the phone: walking away right past the phone, a smaller
    // set further back, walking back past it; 83.6 s long.
    static let walkingPastThePhone = """
ffffffffffffffffff7f3f7fffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
ffffffffffffffffffffe3fbffff
fffffffffffffffffbfffff7fcfe
ffffffffffffffff7bffffffffff
ffffffffffffffffffffffffffff
fffffffffffffffffffffffffffd
ffdfdffffffffff7ffffffffffff
bfdfffffffffffffffffffffffff
ffffff7f3f7f7fffffcfdfdfffff
ff7fffffffffffffffffffffffff
7f7f3f3f0e0f0f0303030f0f3f1d
7e3e3e3e0e0e0e0606060f1f1939
7e7e3e3e0e0c0c04040404101030
3e3e3e3e3e3e0e0e0e0e0e0c0c11
7f7f7f7f3f4e1e1e1e1e3f3f7e7f
7f773f3f3f181c1c1e1cfc3e7d7e
000000063c780c0c0e1c3d1f1f3f
000000000c080e0e0e0f0f060606
0000000000000008060307000000
000000000840000e060602020000
0000003f3f3f1e1e1e0f3f1f3333
0000163f3f7e3f0e1e1f3f1f3f3f
0000020d05060e0f0f0f0f060f0f
0000000707000303030303030000
0000000307030303030303070703
0000000303030301000000020000
0000000203000201000001000000
0000000200000001000000010101
0000000000000000000000000000
0000000203000200000000000000
0000000202000201000000000000
0000000002020000000000000000
0000000007060201010100000103
0000000003030303010300010600
0000000000000303010301020000
0000000000400303030301000000
0000000003030303030203010000
0000000007060201000002020000
0000000000000000000000000000
0000000002020000000000000000
0000000002020000000000000000
0000000002000000000000000000
0000000002020203030100020000
0000000002020203010102020000
0000000002000202000000000000
0000000000000202000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000002400000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000400000000000000000
0000000000020000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000020000000000
0000000000000000020000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000400000000000000000
0000000000400000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000002420000000000000000
0000000000400000000000000000
0000000000400000000000000000
0000000000400000000000000000
0000000000000000000000000000
0000000000000000000000000000
0000000000400000000000000000
0000000000000000000000000000
0000000002420000000000000000
0000000002000000000000000000
0000000000400000000000000000
0000000000400002020002000000
0000000000000002000000000000
0000000000000002010000000000
0000000002000000000000000000
0000000002060202000000040000
0000000002020202000001040000
0000000006060e03020002000000
0000000207470703030203020000
0000000000440002030202020000
0000000000000000000000000000
00000000000008000000081c1c1c
0000000000000c080000081c1c1c
0000000000000c080000081c0000
00000000000018080000081c081c
000000000000000200080000041c
0000000000000000000000000000
00000000000000000000000c1c1c
0000000000000c080000080c1c1c
0000000000000c080000000c0000
0000000000401808000008181c1c
00000000004000000008000c1c1c
0000000000000000000000000000
0000000000000000000800000000
00000000004008000008081c0000
0000000000401c080000001c0000
0000000000000c080000081c1c00
0000000000000c00000008181818
0000000000000000000000000c1c
0000000000000000000000000000
0000000000000000000800000000
0000000000400c08000008080000
0000000000400000000000000000
0000000000000808000008181c08
0000000000000c00000008180018
0000000000000000000800041c1c
0000000000040000000000000000
0000000000040000000804000000
00000000000008000000081c1c00
0000000000000c080000081c1c00
0000000000000c0a0000081c0800
000000000000080000000810181c
00000000004008000000001c1810
000000000000000000000000000c
0000000000000000000000000000
0000000000040000000800000000
0000000000000c000000081c0000
0000000000000c08000000180000
00000000000008080000001c0800
0000000000400800000000001008
0000000000400800000000100018
0000000000000800000000181800
0000000000000000000000000c1c
0000000000000000000000000000
0000000000400203000002000000
0000000000000002000002000000
0000000000000000000002000000
000000000044000000000c000000
00000000000008000000081c1c1c
0000000000000c080000081c1c1c
0000000000000c0a000008080000
0000000000000008000000000000
0000000000040c0b01000a080000
0000000000000a0b000006000000
0000000000060c08000008000000
0000000000060e02030507000000
0000000000460606020004040000
0000000000020306020401070703
0000000000000e02000000070300
0000000000040702020001010303
0000000207070703030601010000
0000000307070303010006060000
0000000001030303030303030703
0000010303030301010301070f0f
030303070707030309010f030001
7f7f7f3f3f0f0f0f0f070f1fff87
1f3f7f3fffffffffffffffb7150d
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
"""

    // IMG_6848, from the phone: set down, then moved again for a better
    // frame; 83.9 s long.
    static let phoneMovedAgain = """
ffffffffffffffffffffffffffff
ffffffffffffffffffffffffffff
fffffffffffffffffffffffffbff
ffffffffff7fffffffffffffffff
3e3efcf8f8fffffef7ffffffffff
3efefcf8f8f8f978f8fcffffffff
fcf8f0f0f0f8e0e0e0e0f8f8e2f9
fcfcf8f8f8f8f1f0f0e0f8e0ceef
f0f0f0f0f8f8f878f8ecfcfcdcdc
00000000181c3d3868686cbe9696
00000000081c1d1c0c0c00000400
000000000008090c0c0c04000000
000000000818391c1c1c1c3c1000
00000018183839181818103c3e1e
3e3e3e1c3c3c3e3e3c1c3e1f1010
0ece1e5efe7fffffffff7effffff
9fdffffff7ffffffffff7f7fffff
5edefcfcecfe7ff7ffff7ffefeff
1f3f3e3c7cfeffffff7f7cfcfeff
fffefefcfcfefffe7e7cfcfeffff
387878f8f8f87a707078fcff7f6f
f8f8f8f0f0f0f0707078fc704040
c0000030387879fbfdfc7c3c7e7e
0000000038f87878383828383c3c
0000000010183a38181800180020
00000000003a3b38100000000020
0000000000383a10020000180000
0000000000021a10000000000000
0000000000181a10081000380000
0000000000181a18181000000000
0000000000101210000000000000
0000000000181810000000000000
0000000000181a18000000000000
0000000000383a18000000000000
0000000000383a10000000000000
00000000077f7f39010000000000
0000000007171f19010100380000
0000000000021b030303020b1101
0000000000000a02070703010000
0000000000000e06060602020000
0000000000000806020200000000
0000000000001000000000000000
0000000000000000000000000000
0000000000001000000000000000
0000000000101838100000100000
0000000000183838080800180000
00000000003838181a0a000c0800
0000000000101802020202020000
0000000000081a1e060703030000
0000000000081a02060602010103
0000000000001002030000080000
0000000000000202030100000000
0000000000121b00010100000000
00000000157f7f3a030300010303
00000000107f7b3a011b00000000
00000000081a0310010100000000
0000000000181010011000000000
0000000000131b18011000000100
0000000007070700011000000809
0000000004020300001000000000
000000000c000210000000000000
0000000004001218000000000000
0000000014000210101800000000
000000001c081a18181800000000
0000000010000000000000000000
0000000008000008000000000000
0000000010000200000000000000
0000000008000200000000000000
000000001c031318000000000000
0000000000001218000000000000
000000000c000200000000000000
000000001c001218080000000000
0000000000000200000000000000
000000001c100000000000000000
000000000c020200000000000008
000000001c101200000000000008
0000000010000200000000000000
0000080818101218000000000000
000000001c101010000000000000
000008081c100000000000000000
0000000008000200000000000000
0000000000001210000000000000
0000000008000000000000000000
0000000008001218080000000000
000000001c000000000000000000
0000000010001000000000000000
0000000018101210000000000000
000000000f0f1f19000000000000
000008181c1b1300010000000000
000000001c17131b0b0100000000
00000000000203038f8703010103
000000001000060ac3c102000000
0000000018101e1edada02000000
000000001c18181858580008183c
000000000c1818183810000c0800
000000001c18181828000000001c
0000000008100018000000000c00
0000000018001000060202020000
0000000008000400000000000008
000000001810161a02000000080c
000000001c18121a060202000018
000000000c18160a020202000000
0000000008001a0f070700000000
000000000c000803030302020000
000000000c181008000100000000
0000000000000000020200000000
0000000000000000020200000000
00000000000000180a0800000000
000000001c181818181800003c18
00000000041c181c1c1808180000
00000000001c3c1c0c0800000000
00000000001c1404000800000000
0000000000000000000000000000
00000000001c3c1c000000000000
0000000000001011010000000000
00000000001c1c1d050100000000
0000000000081c17070302000000
00000000001c1c1e020302000000
00000000001c1c1c020000000000
0000000000081c1c040000000000
0000000000141c1c060000000000
000000000014101c000000000000
0000000000141c1c160000000000
0000000000081c1c200000000000
00000000001c1c3c664000000000
00000000001c1c7c744000000000
0000000000085cdcc0c000000000
00000000001c9cdc848000000000
00000000001c9c9c808000000000
00000000000c1c1c040000000000
00000000001c1c1c040000000000
0000000000001800000000000000
00000000001c1c1c000000000000
0000000000081010000000000000
0000000000001018000000000000
00000000001c1c1c040000000000
0000000000000800000000000000
00000000001c1c1c020000000000
0000000000000000000000000000
0000000000081c14000000000000
0000000000081c14000000000000
00000000001c1c1c040000000000
0000000000141808000000000000
00000000001c1c1c020000000000
0000000000000000020000000000
00000000000c141c000000000000
0000000000041410000000000000
00000000001c1c1c040000000000
00000000001c181c000000000000
00000000001c181c1c1800000000
00000000041c181c1c1818180000
000000001c181818181800000000
0000000004180818081800000000
0000000004180008000000000000
0000000004100008000000000000
0000000000181818000000000000
0000000004080800000000000000
000000000c180808080800000000
000000000c180818101000000000
0000000004181818181800080800
0000000000181818183808383000
0000000018181818103008000018
3c3c3c3c1c3c1c1c1c1c2c0c0c00
1c3e3c1a1c1f1f1f161e1f7e1e1a
3f3f3f1f1f0f0f0f3f1f0f87039f
fffffffcfffffffeffffffffffff
"""
}
