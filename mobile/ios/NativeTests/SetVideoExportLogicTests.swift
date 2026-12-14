import XCTest
@testable import NativeLogic

/* What a set video is turned into before it's kept: size, frame rate,
   bitrate, sound and the stretch kept
   (App/App/Logic/SetVideoExportLogic.swift). */
final class SetVideoExportLogicTests: XCTestCase {
    typealias Plan = SetVideoExportPlan

    // MARK: - Size

    func test4KLandscapeComesDownTo1080p() {
        XCTAssertEqual(Plan.outputSize(naturalWidth: 3840, naturalHeight: 2160, quarterTurns: 0),
                       Plan.Size(width: 1920, height: 1080, scale: 0.5))
    }

    func test4KPortraitStaysPortrait() {
        // An iPhone stores a portrait video sideways with a quarter turn.
        XCTAssertEqual(Plan.outputSize(naturalWidth: 3840, naturalHeight: 2160, quarterTurns: 1),
                       Plan.Size(width: 1080, height: 1920, scale: 0.5))
        XCTAssertEqual(Plan.outputSize(naturalWidth: 3840, naturalHeight: 2160, quarterTurns: 3),
                       Plan.Size(width: 1080, height: 1920, scale: 0.5))
        XCTAssertEqual(Plan.outputSize(naturalWidth: 3840, naturalHeight: 2160, quarterTurns: 2),
                       Plan.Size(width: 1920, height: 1080, scale: 0.5), "upside down is still landscape")
    }

    func test1080pAndSmallerKeepTheirSize() {
        XCTAssertEqual(Plan.outputSize(naturalWidth: 1920, naturalHeight: 1080, quarterTurns: 1),
                       Plan.Size(width: 1080, height: 1920, scale: 1))
        XCTAssertEqual(Plan.outputSize(naturalWidth: 1280, naturalHeight: 720, quarterTurns: 0),
                       Plan.Size(width: 1280, height: 720, scale: 1), "never scaled up")
    }

    func testOtherShapesFitInside1080p() {
        // 4:3: the short side is the limit.
        XCTAssertEqual(Plan.outputSize(naturalWidth: 4032, naturalHeight: 3024, quarterTurns: 0).width, 1440)
        XCTAssertEqual(Plan.outputSize(naturalWidth: 4032, naturalHeight: 3024, quarterTurns: 0).height, 1080)
        // Very wide: the long side is the limit.
        let wide = Plan.outputSize(naturalWidth: 3840, naturalHeight: 1080, quarterTurns: 0)
        XCTAssertEqual(wide.width, 1920)
        XCTAssertEqual(wide.height, 540)
    }

    func testSidesAreEvenAndNeverMoreThanThePicture() {
        let odd = Plan.outputSize(naturalWidth: 1279, naturalHeight: 719, quarterTurns: 0)
        XCTAssertEqual(odd.width, 1278)
        XCTAssertEqual(odd.height, 718)
    }

    func testNonsenseSizeFallsBackTo1080p() {
        XCTAssertEqual(Plan.outputSize(naturalWidth: 0, naturalHeight: 0, quarterTurns: 0),
                       Plan.Size(width: 1920, height: 1080, scale: 1))
        XCTAssertEqual(Plan.outputSize(naturalWidth: .nan, naturalHeight: 1080, quarterTurns: 0).width, 1920)
    }

    // MARK: - Which way up

    func testQuarterTurnsFromTheTrackTransform() {
        XCTAssertEqual(Plan.quarterTurns(a: 1, b: 0), 0, "upright")
        XCTAssertEqual(Plan.quarterTurns(a: 0, b: 1), 1, "portrait iPhone recording")
        XCTAssertEqual(Plan.quarterTurns(a: -1, b: 0), 2, "upside down")
        XCTAssertEqual(Plan.quarterTurns(a: 0, b: -1), 3, "the other way")
    }

    // MARK: - Frame rate and bitrate

    func testFrameRateIsAtMost30() {
        XCTAssertEqual(Plan.frameRate(source: 60), 30)
        XCTAssertEqual(Plan.frameRate(source: 120), 30)
        XCTAssertEqual(Plan.frameRate(source: 29.97), 29.97, accuracy: 0.001)
        XCTAssertEqual(Plan.frameRate(source: 24), 24)
    }

    func testUnknownFrameRateIs30() {
        XCTAssertEqual(Plan.frameRate(source: 0), 30)
        XCTAssertEqual(Plan.frameRate(source: .nan), 30)
    }

    func testBitrateFollowsTheSizeAndFrameRate() {
        XCTAssertEqual(Plan.videoBitrate(width: 1920, height: 1080, fps: 30), 4_500_000)
        XCTAssertEqual(Plan.videoBitrate(width: 1080, height: 1920, fps: 30), 4_500_000, "portrait the same")
        XCTAssertEqual(Plan.videoBitrate(width: 1280, height: 720, fps: 30), 2_000_000)
        XCTAssertEqual(Plan.videoBitrate(width: 1920, height: 1080, fps: 24), 3_600_000)
        XCTAssertEqual(Plan.videoBitrate(width: 1440, height: 1080, fps: 30), 3_375_000)
    }

    func testBitrateHasAFloorAndACeiling() {
        XCTAssertEqual(Plan.videoBitrate(width: 640, height: 360, fps: 30), 1_000_000)
        XCTAssertEqual(Plan.videoBitrate(width: 1920, height: 1080, fps: 60), 4_500_000, "60 fps is never kept")
    }

    func testSoundIsAtMostStereo() {
        XCTAssertEqual(Plan.audioChannels(source: 1), 1)
        XCTAssertEqual(Plan.audioChannels(source: 2), 2)
        XCTAssertEqual(Plan.audioChannels(source: 4), 2, "an iPhone's spatial audio comes down to stereo")
        XCTAssertEqual(Plan.audioChannels(source: 0), 1)
    }

    // MARK: - File size

    func testAMinuteIsAbout35MB() {
        let bytes = Plan.estimatedBytes(seconds: 60, videoBitrate: 4_500_000)
        XCTAssertEqual(bytes, 34_710_000)
        XCTAssertLessThan(bytes, 38_000_000)
    }

    func testAFull2MinutesFitsUnderTheServers80MB() {
        let bytes = Plan.estimatedBytes(seconds: Plan.maxSeconds, videoBitrate: Plan.fullBitrate)
        XCTAssertLessThan(bytes, 80 * 1_000_000)
    }

    func testNoSoundOrNoTime() {
        XCTAssertEqual(Plan.estimatedBytes(seconds: 8, videoBitrate: 1_000_000, hasAudio: false), 1_000_000)
        XCTAssertEqual(Plan.estimatedBytes(seconds: 0, videoBitrate: 4_500_000), 0)
        XCTAssertEqual(Plan.estimatedBytes(seconds: .nan, videoBitrate: 4_500_000), 0)
    }

    // MARK: - The stretch kept

    func testARangeInsideTheVideoIsKept() {
        XCTAssertEqual(Plan.range(start: 33, end: 83, duration: 140), Plan.Range(start: 33, end: 83))
    }

    func testARangeIsClampedToTheVideo() {
        XCTAssertEqual(Plan.range(start: -5, end: 200, duration: 100), Plan.Range(start: 0, end: 100))
        XCTAssertEqual(Plan.range(start: .nan, end: .nan, duration: 90), Plan.Range(start: 0, end: 90))
    }

    func testOver2MinutesKeepsTheEndAndPullsTheStartIn() {
        // A 4:30 recording kept whole would be too long.
        XCTAssertEqual(Plan.range(start: 0, end: 270, duration: 270), Plan.Range(start: 150, end: 270))
        XCTAssertEqual(Plan.range(start: 0, end: 170, duration: 300)?.seconds, 120)
    }

    func testExactly2MinutesIsFine() {
        XCTAssertEqual(Plan.range(start: 10, end: 130, duration: 200), Plan.Range(start: 10, end: 130))
    }

    func testTooShortOrBackwardsIsNothing() {
        XCTAssertNil(Plan.range(start: 40, end: 40.2, duration: 100))
        XCTAssertNil(Plan.range(start: 50, end: 10, duration: 100))
        XCTAssertNil(Plan.range(start: 0, end: 10, duration: 0))
    }

    // MARK: - The trim screen's turn

    func testEachTapTurnsOnAndBackToNone() {
        XCTAssertEqual([0, 1, 2, 3].map(Plan.turned), [1, 2, 3, 0])
    }

    // Where a point of the picture lands.
    private func place(_ t: Plan.Turn, _ x: Double, _ y: Double) -> [Double] {
        return [t.a * x + t.c * y + t.tx, t.b * x + t.d * y + t.ty]
    }

    func testNoTurnLeavesThePictureAlone() {
        let t = Plan.turn(quarterTurns: 0, width: 1920, height: 1080)
        XCTAssertEqual(place(t, 0, 0), [0, 0])
        XCTAssertEqual(place(t, 1920, 1080), [1920, 1080])
        XCTAssertEqual(Plan.turn(quarterTurns: 4, width: 1920, height: 1080), t)
    }

    func testAQuarterTurnClockwise() {
        // A sideways (landscape) picture turned to portrait, 1080 × 1920:
        // its top left goes to the top right, its top right to the bottom right.
        let t = Plan.turn(quarterTurns: 1, width: 1920, height: 1080)
        XCTAssertEqual(place(t, 0, 0), [1080, 0])
        XCTAssertEqual(place(t, 1920, 0), [1080, 1920])
        XCTAssertEqual(place(t, 0, 1080), [0, 0])
        XCTAssertEqual(place(t, 1920, 1080), [0, 1920])
    }

    func testUpsideDown() {
        let t = Plan.turn(quarterTurns: 2, width: 1920, height: 1080)
        XCTAssertEqual(place(t, 0, 0), [1920, 1080])
        XCTAssertEqual(place(t, 1920, 1080), [0, 0])
    }

    func testAQuarterTurnTheOtherWay() {
        // Top left to the bottom left, top right to the top left.
        let t = Plan.turn(quarterTurns: 3, width: 1920, height: 1080)
        XCTAssertEqual(place(t, 0, 0), [0, 1920])
        XCTAssertEqual(place(t, 1920, 0), [0, 0])
        XCTAssertEqual(place(t, 1920, 1080), [1080, 0])
        XCTAssertEqual(Plan.turn(quarterTurns: -1, width: 1920, height: 1080), t)
    }

    func testAPortraitRecordingTurnedOnceMoreIsLandscape() {
        // Stored 1920 × 1080 with a quarter turn (portrait), plus one: 1920 wide.
        let size = Plan.outputSize(naturalWidth: 1920, naturalHeight: 1080, quarterTurns: 1 + 1)
        XCTAssertEqual(size, Plan.Size(width: 1920, height: 1080, scale: 1))
        XCTAssertEqual(Plan.outputSize(naturalWidth: 1920, naturalHeight: 1080, quarterTurns: 0 + 3).width, 1080)
    }
}
