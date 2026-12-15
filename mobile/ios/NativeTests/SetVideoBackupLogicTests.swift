import XCTest
@testable import NativeLogic

/* SetVideoBackupLogic: what a video needs before it's backed up, and the
   tag an upload carries over the app closing. */
final class SetVideoBackupLogicTests: XCTestCase {
    private let mb = 1024 * 1024

    // Refactor Plan 2, S2-03 and S2-04.
    func testVideosGoOnlyToR2OverHttps() {
        let signed = "https://abc123.r2.cloudflarestorage.com/fitness/set-videos/u1/s2/x.mov?X-Amz-Signature=ff"
        XCTAssertEqual(SetVideoLink.url(signed)?.absoluteString, signed)
        XCTAssertNotNil(SetVideoLink.url("HTTPS://ABC.R2.CloudflareStorage.com/k"), "case doesn't matter")
        XCTAssertNil(SetVideoLink.url("http://abc123.r2.cloudflarestorage.com/k"), "not over plain http")
        XCTAssertNil(SetVideoLink.url("https://evil.example.com/k"))
        XCTAssertNil(SetVideoLink.url("https://abc.r2.cloudflarestorage.com.evil.com/k"), "only R2's own host")
        XCTAssertNil(SetVideoLink.url("https://r2.cloudflarestorage.com/k"), "an account id first")
        XCTAssertNil(SetVideoLink.url("https://x@abc.r2.cloudflarestorage.com/k"))
        XCTAssertNil(SetVideoLink.url("https://abc.r2.cloudflarestorage.com:8443/k"))
        XCTAssertNil(SetVideoLink.url(nil))
        XCTAssertNil(SetVideoLink.url("not a url"))
    }

    func testADownloadIsKeptOnlyIfSomethingAndNotTooBig() {
        XCTAssertTrue(SetVideoLink.keeps(downloadedBytes: 26 * mb))
        XCTAssertTrue(SetVideoLink.keeps(downloadedBytes: SetVideoBackupPlan.maxBytes))
        XCTAssertFalse(SetVideoLink.keeps(downloadedBytes: SetVideoBackupPlan.maxBytes + 1))
        XCTAssertFalse(SetVideoLink.keeps(downloadedBytes: 0))
    }

    // Refactor Plan 2, S2-09.
    func testOnlyTheAppsOwnTempFilesAreLeftovers() {
        for name in ["set-video-1F2E.mov", "picked-AB.mp4", "again-AB.mov", "kept-AB.mov", "down-AB.mov",
                     "share-AB", "set-finder-20261216-1012.txt", "poses-20261216-1012.json"] {
            XCTAssertTrue(SetVideoTemp.isLeftover(name), name)
        }
        for name in ["WebKit", "com.apple.dyld", "up-1734300000-AB.mov", "CFNetworkDownload_x.tmp", "video.mov"] {
            XCTAssertFalse(SetVideoTemp.isLeftover(name), name)
        }
    }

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

    // MARK: - ProgressThrottle

    func testProgressIsSentEvery2Percent() {
        var throttle = ProgressThrottle()
        XCTAssertNil(throttle.next(0.01), "under 2 % is skipped")
        XCTAssertEqual(throttle.next(0.02), 0.02)
        XCTAssertNil(throttle.next(0.03))
        XCTAssertEqual(throttle.next(0.05), 0.05)
        XCTAssertNil(throttle.next(0.04), "a step back is skipped")
    }

    func testProgressNeverReaches100() {
        var throttle = ProgressThrottle()
        XCTAssertEqual(throttle.next(1.0), 0.99)
        XCTAssertNil(throttle.next(1.5))
    }

    func testOddProgressCountsAsNone() {
        var throttle = ProgressThrottle()
        XCTAssertNil(throttle.next(.nan))
        XCTAssertNil(throttle.next(-0.5))
        XCTAssertEqual(throttle.sent, 0)
    }
}
