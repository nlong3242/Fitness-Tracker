import XCTest
@testable import NativeLogic

/* SetVideoBackupLogic: what a video needs before it's backed up, and the
   tag an upload carries over the app closing. */
final class SetVideoBackupLogicTests: XCTestCase {
    private let mb = 1024 * 1024

    func testATrimScreenVideoUploadsAsItIs() {
        // 1080p30 HEVC at ~4.6 Mbps: a 45 s set is ~26 MB.
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 26 * mb, seconds: 45), .upload)
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 69 * mb, seconds: 120), .upload, "a full 2:00")
    }

    func testAnOldRawRecordingIsProcessedFirst() {
        // 1080p H.264 straight from the camera, ~16 Mbps.
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 60 * mb, seconds: 30), .process)
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 81 * mb, seconds: 120), .process, "over 80 MB")
    }

    func testOver2MinutesStaysOnThePhone() {
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 10 * mb, seconds: 121.5), .tooLong)
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 10 * mb, seconds: 121), .upload, "2:00 and its rounding")
        XCTAssertEqual(SetVideoBackupPlan.tooLong.rawValue, "too-long")
    }

    func testALengthThatCantBeReadIsLeftAlone() {
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 10 * mb, seconds: 0), .unreadable)
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 10 * mb, seconds: .nan), .unreadable)
        XCTAssertEqual(SetVideoBackupPlan.of(bytes: 0, seconds: 30), .unreadable)
    }

    func testTheUploadTagRoundTrips() {
        let tag = SetVideoUploadTag(key: "a7-123", uploadId: 42, staged: "up-ABC.mov")
        XCTAssertEqual(tag.text, "a7-123|42|up-ABC.mov")
        XCTAssertEqual(SetVideoUploadTag(text: tag.text), tag)
    }

    func testAnythingElseIsNotAnUploadTag() {
        XCTAssertNil(SetVideoUploadTag(text: nil))
        XCTAssertNil(SetVideoUploadTag(text: "a7-123|x|f.mov"))
        XCTAssertNil(SetVideoUploadTag(text: "a7-123|0|f.mov"))
        XCTAssertNil(SetVideoUploadTag(text: "a7-123|4"))
        XCTAssertNil(SetVideoUploadTag(text: "|4|f.mov"))
        XCTAssertNil(SetVideoUploadTag(text: "a7-1|4|../x.mov"), "never a path")
    }
}
