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
}
