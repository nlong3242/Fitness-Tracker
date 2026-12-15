import XCTest
@testable import NativeLogic

final class PoseCheckTests: XCTestCase {
    // MARK: - Made-up clips

    /* A standing person half the picture high (nose to ankles), the
       picture 9:16, 2 frames a second; curling (wrists up 0.1 of the
       picture and back, a rep every 3 s) from curl.lowerBound to
       curl.upperBound. */
    static let standing: [(Double, Double)] = [(0, 0.27), (-0.05, 0.35), (0.05, 0.35), (-0.07, 0.45), (0.07, 0.45),
        (-0.07, 0.55), (0.07, 0.55), (-0.03, 0.55), (0.03, 0.55), (-0.03, 0.65), (0.03, 0.65), (-0.03, 0.75), (0.03, 0.75)]

    static func person(_ t: Double, x: Double = 0.5, scale: Double = 1, up: Double = 0,
                       curl: ClosedRange<Double>? = nil) -> [PoseCheck.Point] {
        standing.enumerated().map { (i: Int, joint: (Double, Double)) -> PoseCheck.Point in
            var y = 0.5 + (joint.1 - 0.5) * scale + up
            if let curl = curl, i == 5 || i == 6, curl.contains(t) {
                y -= 0.1 * scale * (1 - cos(2 * Double.pi * (t - curl.lowerBound) / 3)) / 2
            }
            return PoseCheck.Point(x: x + joint.0 * scale, y: y, seen: 0.9)
        }
    }

    static func clip(_ seconds: Int, _ people: [(Double) -> [PoseCheck.Point]]) -> [PoseCheck.Frame] {
        (0..<seconds * 2).map { (i: Int) -> PoseCheck.Frame in
            let t = Double(i) / 2
            return PoseCheck.Frame(time: t, poses: people.map { $0(t) })
        }
    }

    static let aspect = 9.0 / 16

    func testCurlsAreTheSet() {
        let frames = Self.clip(70, [{ Self.person($0, curl: 20...50) }])
        // From the first rep; the last one (back down at 50) isn't counted,
        // and the end is left to SetFinder.
        XCTAssertEqual(PoseCheck.check(frames, aspect: Self.aspect, fps: 2, from: 0, to: 70), PoseCheck.Found(start: 20, end: 47, reps: 9))
    }

    func testNobodyStandingStillOrWalkingIsNoSet() {
        XCTAssertNil(PoseCheck.check(Self.clip(70, []), aspect: Self.aspect, fps: 2, from: 0, to: 70))
        XCTAssertNil(PoseCheck.check(Self.clip(70, [{ Self.person($0) }]), aspect: Self.aspect, fps: 2, from: 0, to: 70))
        let walking = Self.clip(70, [{ Self.person($0, x: 0.1 + 0.8 * $0 / 70) }])
        XCTAssertNil(PoseCheck.check(walking, aspect: Self.aspect, fps: 2, from: 0, to: 70))
        XCTAssertNil(PoseCheck.check([], aspect: Self.aspect, fps: 2, from: 0, to: 70))
    }

    func testSomeoneElseFurtherOffIsNotYou() {
        // Smaller, higher up, swaying and curling all along.
        let frames = Self.clip(70, [
            { Self.person($0, curl: 20...50) },
            { Self.person($0, x: 0.2 + 0.1 * sin($0 / 3), scale: 0.4, up: -0.2, curl: 0...70) },
        ])
        XCTAssertEqual(PoseCheck.check(frames, aspect: Self.aspect, fps: 2, from: 0, to: 70), PoseCheck.Found(start: 20, end: 47, reps: 9))
    }

    // MARK: - Together with SetFinder

    func testAgreeingTheSetStartsNearTheFirstRep() {
        let motion = SetFinder.Found(setDown: 5, pickedUp: 70, setStart: 10, setEnd: 60)
        var trimmed = motion
        trimmed.setStart = 18
        XCTAssertEqual(PoseCheck.combine(motion, samples: [], pose: PoseCheck.Found(start: 20, end: 55, reps: 10), duration: 75), trimmed)
        // Pose's reps starting earlier than movement: movement's start stays.
        XCTAssertEqual(PoseCheck.combine(motion, samples: [], pose: PoseCheck.Found(start: 9, end: 40, reps: 8), duration: 75), motion)
        XCTAssertEqual(PoseCheck.combine(motion, samples: [], pose: nil, duration: 75), motion)
    }

    func testNoSetFromMovementTheRepsStartIt() {
        let motion = SetFinder.Found(setDown: 5, pickedUp: 70)
        let together = PoseCheck.combine(motion, samples: [], pose: PoseCheck.Found(start: 30, end: 50, reps: 6), duration: 75)
        XCTAssertEqual(together, SetFinder.Found(setDown: 5, pickedUp: 70, setStart: 30, setEnd: 70))
        XCTAssertEqual(SetFinder.handles(together, duration: 75), SetVideoExportPlan.Range(start: 28, end: 70))
        // No Picked up: to the end.
        XCTAssertEqual(PoseCheck.combine(SetFinder.Found(), samples: [], pose: PoseCheck.Found(start: 30, end: 50, reps: 6), duration: 75).setEnd, 75)
    }

    // MARK: - Zooming in

    func testASmallSetAreaIsZoomedInOn() {
        // Three squares, as filming from far away (IMG_6843's): 8 × 14 squares.
        var area = [Bool](repeating: false, count: 8 * 14)
        for (column, row) in [(3, 7), (2, 8), (3, 8)] { area[row * 8 + column] = true }
        let box = PoseCheck.zoom(area, columns: 8, aspect: Self.aspect)
        XCTAssertEqual(box?.x ?? -1, 0, accuracy: 0.0001)
        XCTAssertEqual(box?.y ?? -1, 0.357143, accuracy: 0.0001)
        XCTAssertEqual(box?.width ?? -1, 0.761905, accuracy: 0.0001)
        XCTAssertEqual(box?.height ?? -1, 0.428571, accuracy: 0.0001)
    }

    func testABigOrNoSetAreaIsTheWholePicture() {
        var area = [Bool](repeating: false, count: 8 * 14)
        for row in 4...8 { for column in 2...5 { area[row * 8 + column] = true } }
        XCTAssertNil(PoseCheck.zoom(area, columns: 8, aspect: Self.aspect))
        XCTAssertNil(PoseCheck.zoom([Bool](repeating: false, count: 8 * 14), columns: 8, aspect: Self.aspect))
        XCTAssertNil(PoseCheck.zoom([], columns: 8, aspect: Self.aspect))
    }

    func testSetFinderSharesItsSetArea() {
        let found = SetFinder.find(SetFinderTests.real(SetFinderTests.farAway))
        XCTAssertEqual(found.area.count, 112)
        XCTAssertEqual(found.area.filter { $0 }.count, 3, "far away: a few squares")
        XCTAssertNotNil(PoseCheck.zoom(found.area, columns: SetFinder.columns, aspect: Self.aspect))
    }

    // MARK: - Real clips (fixtures in PoseCheckFixtures.swift; set times the person's own)

    struct PoseFixture {
        var start: Double
        var fps: Double
        var width: Double
        var height: Double
        var text: String

        var frames: [PoseCheck.Frame] {
            text.split(separator: "\n").enumerated().map { (i: Int, line: Substring) -> PoseCheck.Frame in
                let poses: [[PoseCheck.Point]] = line == "-" ? [] : line.split(separator: " ").map { (word: Substring) -> [PoseCheck.Point] in
                    let digits = Array(word)
                    return (0..<13).map { (j: Int) -> PoseCheck.Point in
                        let c = Array(digits[j * 7..<j * 7 + 7])
                        let number = { (from: Int, count: Int) in Double(Int(String(c[from..<from + count]), radix: 16) ?? 0) }
                        return PoseCheck.Point(x: number(0, 3) / 4095 * 2 - 0.5, y: number(3, 3) / 4095 * 2 - 0.5, seen: number(6, 1) / 15)
                    }
                }
                return PoseCheck.Frame(time: start + Double(i) / fps, poses: poses)
            }
        }
    }

    /* The pose check on a real clip, as the app runs it (PoseFinder):
       between SetFinder's Set down and Picked up; if it asks for a closer
       look, the closer frames (when the test has them) and their set if
       they find one; then the handles together. */
    func checked(_ poses: PoseFixture, _ motion: String, duration: Double, closer: PoseFixture? = nil)
        -> (pose: PoseCheck.Found?, found: SetFinder.Found, handles: SetVideoExportPlan.Range?, box: PoseCheck.Box?) {
        let samples = SetFinderTests.real(motion)
        let found = SetFinder.find(samples)
        let from = found.setDown ?? 0, to = found.pickedUp ?? duration, aspect = poses.width / poses.height
        var pose = PoseCheck.check(poses.frames, aspect: aspect, fps: poses.fps, from: from, to: to)
        let box = PoseCheck.closerLook(poses.frames, aspect: aspect, from: from, to: to, pose: pose)
        if box != nil, let closer = closer,
           let closerPose = PoseCheck.check(closer.frames, aspect: aspect, fps: closer.fps, from: from, to: to) {
            pose = closerPose
        }
        let together = PoseCheck.combine(found, samples: samples, pose: pose, duration: duration)
        return (pose, together, SetFinder.handles(together, duration: duration), box)
    }

    func assertBox(_ box: PoseCheck.Box?, _ x: Double, _ y: Double, _ width: Double, _ height: Double, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(box?.x ?? -1, x, accuracy: 0.0001, file: file, line: line)
        XCTAssertEqual(box?.y ?? -1, y, accuracy: 0.0001, file: file, line: line)
        XCTAssertEqual(box?.width ?? -1, width, accuracy: 0.0001, file: file, line: line)
        XCTAssertEqual(box?.height ?? -1, height, accuracy: 0.0001, file: file, line: line)
    }

    func assertSet(_ found: PoseCheck.Found?, _ start: Double, _ end: Double, reps: Int, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(found?.start ?? -1, start, accuracy: 0.001, file: file, line: line)
        XCTAssertEqual(found?.end ?? -1, end, accuracy: 0.001, file: file, line: line)
        XCTAssertEqual(found?.reps, reps, file: file, line: line)
    }

    func testRealFarAwayStartsAtTheReps() {
        // IMG_6843: set 0:55–1:21. Movement opened at 52 on flexing before it.
        let r = checked(Self.farAway, SetFinderTests.farAway, duration: 88.83)
        assertSet(r.pose, 57.49, 78.99, reps: 6)
        XCTAssertEqual(r.found.setStart ?? -1, 55.49, accuracy: 0.001)
        XCTAssertEqual(r.found.setEnd, 84, "the end stays movement's")
        XCTAssertEqual(r.handles?.start ?? -1, 53.49, accuracy: 0.001)
        XCTAssertEqual(r.handles?.end, 86.5)
    }

    func testRealLongFaintSetIsFoundByItsReps() {
        // IMG_6955: set 0:38–1:10. Movement took the setup (3–35.5): too
        // faint as the phone sees it. Pose's reps are the set, movement finds
        // its edges.
        let r = checked(Self.longFaintSet, SetFinderTests.longFaintSet, duration: 78.53)
        assertSet(r.pose, 46.99, 66.49, reps: 6)
        XCTAssertEqual(r.found.setStart, 41)
        XCTAssertEqual(r.found.setEnd, 72)
        XCTAssertEqual(r.handles, SetVideoExportPlan.Range(start: 39, end: 75))
    }

    func testRealWalkingPastThePhoneAgrees() {
        // IMG_6735: set 0:47–1:16; movement had it already.
        let r = checked(Self.walkingPastThePhone, SetFinderTests.walkingPastThePhone, duration: 83.57)
        assertSet(r.pose, 47.49, 70.99, reps: 6)
        XCTAssertEqual(r.handles, SetVideoExportPlan.Range(start: 45, end: 79))
    }

    func testRealClipsWithoutRepsKeepMovementsSet() {
        // Too few clear reps at 2 frames a second: movement's set stands, as
        // before. (The lat pulldown's short rhythm, 49–54.5 s, overlaps
        // movement's set and starts before it: no change.)
        let cases: [(PoseFixture, String, Double, SetVideoExportPlan.Range)] = [
            (Self.latPulldown, SetFinderTests.latPulldown, 88.37, SetVideoExportPlan.Range(start: 50.5, end: 86.5)),
            (Self.squat, SetFinderTests.squat, 73.49, SetVideoExportPlan.Range(start: 44.5, end: 72)),
            (Self.phoneMovedAgain, SetFinderTests.phoneMovedAgain, 83.93, SetVideoExportPlan.Range(start: 40, end: 82.5)),
            (Self.afterABusierWarmUp, SetFinderTests.afterABusierWarmUp, 80.03, SetVideoExportPlan.Range(start: 51.5, end: 78.5)),
        ]
        for (poses, motion, duration, handles) in cases {
            let r = checked(poses, motion, duration: duration)
            XCTAssertEqual(r.pose?.reps ?? 0, 0)
            XCTAssertEqual(r.handles, handles)
        }
    }

    // MARK: - A closer look

    func testAFaceHiddenAtTheTopOfEveryRepGetsACloserLook() {
        // Curls 20–50 s; at the top of each rep (1–2 s into it) the model
        // loses the person: no reps, so a look at the box around them.
        let frames = (0..<140).map { (i: Int) -> PoseCheck.Frame in
            let t = Double(i) / 2
            let into = (t - 20).truncatingRemainder(dividingBy: 3)
            let hidden = t >= 20 && t <= 50 && into >= 1 && into < 2
            return PoseCheck.Frame(time: t, poses: hidden ? [] : [Self.person(t, curl: 20...50)])
        }
        let pose = PoseCheck.check(frames, aspect: Self.aspect, fps: 2, from: 0, to: 70)
        XCTAssertNil(pose)
        // Joints 0.43–0.57 across, 0.27–0.75 down; a quarter of 0.48 more each side.
        assertBox(PoseCheck.closerLook(frames, aspect: Self.aspect, from: 0, to: 70, pose: pose), 0.216667, 0.15, 0.566667, 0.72)
        // Reps found, or always in view: no closer look.
        XCTAssertNil(PoseCheck.closerLook(frames, aspect: Self.aspect, from: 0, to: 70, pose: PoseCheck.Found(start: 20, end: 47, reps: 9)))
        let seen = Self.clip(70, [{ Self.person($0, curl: 20...50) }])
        XCTAssertNil(PoseCheck.closerLook(seen, aspect: Self.aspect, from: 0, to: 70, pose: nil))
    }

    func testRealSetWithTheFaceHiddenIsFoundCloser() {
        // IMG_6957: a cable set from the floor, 0:26–0:49, the hand and handle
        // in front of the face at the top of each rep; ~20 s of getting ready
        // at the same cable, as busy. Movement keeps both (9–54.5); the first
        // look finds you in under half the set's frames, the closer one in all.
        let first = checked(Self.lookingLikeTheGetReady, SetFinderTests.lookingLikeTheGetReady, duration: 55.62)
        XCTAssertNil(first.pose)
        XCTAssertEqual(first.handles, SetVideoExportPlan.Range(start: 9, end: 54.5))
        assertBox(first.box, 0.406451, 0.202808, 0.520676, 0.515751)
        let r = checked(Self.lookingLikeTheGetReady, SetFinderTests.lookingLikeTheGetReady, duration: 55.62,
                        closer: Self.lookingLikeTheGetReadyCloser)
        assertSet(r.pose, 29.49, 41.99, reps: 4)
        XCTAssertEqual(r.handles?.start ?? -1, 27.49, accuracy: 0.001)
        XCTAssertEqual(r.handles?.end, 54.5)
    }

    func testRealClipsAskForACloserLookOnlyWhenYouGoMissing() {
        // The squat loses you crouching (no reps either way): a look, no change.
        let squat = checked(Self.squat, SetFinderTests.squat, duration: 73.49)
        assertBox(squat.box, 0.032351, 0.247741, 0.905993, 0.410256)
        XCTAssertEqual(squat.handles, SetVideoExportPlan.Range(start: 44.5, end: 72))
        let cases: [(PoseFixture, String, Double)] = [
            (Self.latPulldown, SetFinderTests.latPulldown, 88.37),
            (Self.farAway, SetFinderTests.farAway, 88.83),
            (Self.walkingPastThePhone, SetFinderTests.walkingPastThePhone, 83.57),
            (Self.phoneMovedAgain, SetFinderTests.phoneMovedAgain, 83.93),
            (Self.longFaintSet, SetFinderTests.longFaintSet, 78.53),
            (Self.afterABusierWarmUp, SetFinderTests.afterABusierWarmUp, 80.03),
        ]
        for (poses, motion, duration) in cases { XCTAssertNil(checked(poses, motion, duration: duration).box) }
    }
}
