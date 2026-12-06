import XCTest
@testable import NativeLogic

/* The trim screen's handles, length text and drag steps
   (App/App/Logic/SetVideoTrimLogic.swift). */
final class SetVideoTrimLogicTests: XCTestCase {

    func testStartsWhereItsTold() {
        let s = TrimSelection(start: 33, end: 83, duration: 140)
        XCTAssertEqual(s.start, 33)
        XCTAssertEqual(s.end, 83)
        XCTAssertEqual(s.seconds, 50)
        XCTAssertTrue(s.canSave)
    }

    func testStaysInsideTheVideo() {
        let s = TrimSelection(start: -4, end: 900, duration: 140)
        XCTAssertEqual(s.start, 0)
        XCTAssertEqual(s.end, 140)
        XCTAssertEqual(TrimSelection(nil, duration: 30).range, SetVideoExportPlan.Range(start: 0, end: 30))
    }

    func testHandlesNeverCrossOrMeet() {
        var s = TrimSelection(start: 10, end: 20, duration: 60)
        s.moveStart(to: 25)
        XCTAssertEqual(s.start, 19.5, "half a second before the end at most")
        s.moveEnd(to: 5)
        XCTAssertEqual(s.end, 20, "half a second after the start at least")
        s.moveStart(to: -3)
        XCTAssertEqual(s.start, 0)
        s.moveEnd(to: 99)
        XCTAssertEqual(s.end, 60)
    }

    func testOver2MinutesCantBeSaved() {
        let s = TrimSelection(start: 0, end: 167, duration: 200)
        XCTAssertFalse(s.canSave)
        XCTAssertTrue(s.tooLong)
        XCTAssertEqual(s.lengthText, "2:47 / 2:00 max")
        XCTAssertTrue(TrimSelection(start: 10, end: 130, duration: 200).canSave, "exactly 2:00 is fine")
    }

    func testLengthText() {
        XCTAssertEqual(TrimSelection(start: 0, end: 42.9, duration: 60).lengthText, "0:42 / 2:00 max")
        XCTAssertEqual(TrimSelection.clock(725), "12:05")
        XCTAssertEqual(TrimSelection.clock(.nan), "0:00")
    }

    func testAVeryShortVideoCanStillBeSaved() {
        let s = TrimSelection(start: 0, end: 0.3, duration: 0.3)
        XCTAssertEqual(s.seconds, 0.3, accuracy: 0.0001)
        XCTAssertTrue(s.canSave)
    }

    func testSlowDragsTakeFineSteps() {
        XCTAssertEqual(TrimSelection.dragSeconds(points: 10, velocity: 400, secondsPerPoint: 0.5), 5)
        XCTAssertEqual(TrimSelection.dragSeconds(points: 10, velocity: 60, secondsPerPoint: 0.5), 1.25)
        XCTAssertEqual(TrimSelection.dragSeconds(points: -10, velocity: -400, secondsPerPoint: 0.5), -5)
        XCTAssertEqual(TrimSelection.dragSeconds(points: .nan, velocity: 0, secondsPerPoint: 0.5), 0)
    }
}
