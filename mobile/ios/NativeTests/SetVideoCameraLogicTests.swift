import XCTest
@testable import NativeLogic

/* The camera screen's clock and which way up a recording is saved
   (App/App/Logic/SetVideoCameraLogic.swift). */
final class SetVideoCameraLogicTests: XCTestCase {

    // MARK: - Clock

    func testClockShowsMinutesAndSeconds() {
        XCTAssertEqual(RecordingClock.text(seconds: 0), "00:00")
        XCTAssertEqual(RecordingClock.text(seconds: 5.9), "00:05", "whole seconds, not rounded up")
        XCTAssertEqual(RecordingClock.text(seconds: 65), "01:05")
        XCTAssertEqual(RecordingClock.text(seconds: 3599), "59:59")
    }

    func testClockShowsHoursOnlyPastOne() {
        XCTAssertEqual(RecordingClock.text(seconds: 3600), "1:00:00")
        XCTAssertEqual(RecordingClock.text(seconds: 3723), "1:02:03")
    }

    func testClockNeverShowsNonsense() {
        XCTAssertEqual(RecordingClock.text(seconds: -3), "00:00")
        XCTAssertEqual(RecordingClock.text(seconds: .nan), "00:00")
        XCTAssertEqual(RecordingClock.text(seconds: .infinity), "00:00")
    }

    // MARK: - Which way up

    func testEachWayThePhoneIsHeld() {
        XCTAssertEqual(CameraTurn.angle(for: .portrait), 90)
        XCTAssertEqual(CameraTurn.angle(for: .landscapeLeft), 0)
        XCTAssertEqual(CameraTurn.angle(for: .landscapeRight), 180)
        XCTAssertEqual(CameraTurn.angle(for: .portraitUpsideDown), 270)
    }

    func testFlatOrUnknownKeepsTheLastWay() {
        XCTAssertEqual(CameraTurn.angle(for: .flatOrUnknown), 90, "upright when nothing is known yet")
        XCTAssertEqual(CameraTurn.angle(for: .flatOrUnknown, last: 180), 180)
    }

    // MARK: - Longest recording

    func testRecordingLeavesRoomAroundA2MinuteSet() {
        XCTAssertEqual(SetVideoCameraLimits.maxRecordingSeconds, 600)
        XCTAssertGreaterThan(SetVideoCameraLimits.maxRecordingSeconds, SetVideoExportPlan.maxSeconds)
    }

    // MARK: - Zoom chips

    func testProPhoneWithUltraWideAndA3xTelephoto() {
        // iPhone 13/14 Pro: triple camera, ultra wide at 1, wide at 2, tele at 6.
        let zoom = CameraZoom(startsUltraWide: true, switchOvers: [2, 6], maxFactor: 123)
        XCTAssertEqual(zoom.base, 2)
        XCTAssertEqual(zoom.chips, [0.5, 1, 2, 3])
        XCTAssertEqual(zoom.lowest, 0.5)
        XCTAssertEqual(zoom.highest, 10, "never past 10× shown")
        XCTAssertEqual(zoom.factor(shown: 1), 2, "1× is the main lens")
        XCTAssertEqual(zoom.factor(shown: 0.5), 1)
        XCTAssertEqual(zoom.factor(shown: 3), 6)
        XCTAssertEqual(zoom.shown(factor: 2), 1)
    }

    func testFiveTimesTelephoto() {
        // iPhone 15/16 Pro Max: tele from factor 10.
        XCTAssertEqual(CameraZoom(startsUltraWide: true, switchOvers: [2, 10], maxFactor: 30).chips, [0.5, 1, 2, 5])
    }

    func testUltraWideAndMainOnly() {
        // iPhone 11-16: dual wide.
        let zoom = CameraZoom(startsUltraWide: true, switchOvers: [2], maxFactor: 10)
        XCTAssertEqual(zoom.chips, [0.5, 1, 2])
        XCTAssertEqual(zoom.highest, 5, "the camera's 10 is 5× shown")
    }

    func testMainAndTelephotoWithoutUltraWide() {
        // iPhone 8 Plus / X / XS: dual camera, tele at 2: one 2× chip.
        let zoom = CameraZoom(startsUltraWide: false, switchOvers: [2], maxFactor: 16)
        XCTAssertEqual(zoom.base, 1)
        XCTAssertEqual(zoom.chips, [1, 2])
        XCTAssertEqual(zoom.lowest, 1)
    }

    func testOneLensHasNoChips() {
        // The front camera, an iPhone SE.
        let zoom = CameraZoom(startsUltraWide: false, switchOvers: [], maxFactor: 16)
        XCTAssertEqual(zoom.chips, [])
        XCTAssertNil(zoom.selected(shown: 1))
        XCTAssertEqual(zoom.highest, 10, "pinch still zooms")
    }

    func testChipsOnlyUpToTheMostTheCameraZooms() {
        XCTAssertEqual(CameraZoom(startsUltraWide: true, switchOvers: [2, 6], maxFactor: 3).chips, [0.5, 1],
                       "a camera that stops at 1.5× gets no 2× or 3×")
    }

    func testZoomIsKeptInRange() {
        let zoom = CameraZoom(startsUltraWide: true, switchOvers: [2, 6], maxFactor: 123)
        XCTAssertEqual(zoom.factor(shown: 0.1), 1)
        XCTAssertEqual(zoom.factor(shown: 50), 20)
    }

    func testTheSelectedChipShowsTheZoomNow() {
        let zoom = CameraZoom(startsUltraWide: true, switchOvers: [2, 6], maxFactor: 123)
        XCTAssertEqual(zoom.selected(shown: 1), 1)
        XCTAssertEqual(zoom.selected(shown: 1.43), 1)
        XCTAssertEqual(zoom.selected(shown: 0.7), 0)
        XCTAssertEqual(zoom.selected(shown: 1.99), 2, "rounds to 2.0, so the 2 chip")
        XCTAssertEqual(zoom.selected(shown: 8), 3)
        XCTAssertEqual((0..<4).map { zoom.label(chip: $0, shown: 1) }, [".5", "1×", "2", "3"])
        XCTAssertEqual((0..<4).map { zoom.label(chip: $0, shown: 1.43) }, [".5", "1.4×", "2", "3"])
        XCTAssertEqual((0..<4).map { zoom.label(chip: $0, shown: 0.5) }, ["0.5×", "1", "2", "3"])
        XCTAssertEqual(CameraZoom(startsUltraWide: false, switchOvers: [5], maxFactor: 25)
                        .label(chip: 1, shown: 2.5), "2.5×", "between 2 and 5: the 2 chip")
    }
}
