import XCTest
@testable import NativeLogic

/* SetVideoJobs (App/App/Logic/SetVideoJobs.swift): set videos waiting to
   be processed, kept over the app closing. Each test gets its own folder. */
final class SetVideoJobsTests: XCTestCase {
    private var root: URL!
    private var jobs: SetVideoJobs!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("set-video-jobs-tests-\(UUID().uuidString)", isDirectory: true)
        jobs = SetVideoJobs(folder: root.appendingPathComponent("jobs", isDirectory: true))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    // A recording as the camera hands it over.
    private func recording(_ name: String = "take.MOV") throws -> URL {
        let incoming = root.appendingPathComponent("incoming", isDirectory: true)
        try FileManager.default.createDirectory(at: incoming, withIntermediateDirectories: true)
        let url = incoming.appendingPathComponent(name)
        try Data(repeating: 1, count: 20).write(to: url)
        return url
    }

    func testTheAppsFolderIsLeftOutOfBackup() throws {
        let backedUp = root.appendingPathComponent("app-like", isDirectory: true)
        _ = SetVideoJobs(folder: backedUp, excludeFromBackup: true)
        let values = try backedUp.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
    }

    private func filesInFolder() -> [String] {
        return ((try? FileManager.default.contentsOfDirectory(atPath: jobs.folder.path)) ?? []).filter { $0 != "jobs.json" }
    }

    func testAFileIsMovedInAndKeptWithItsRange() throws {
        let take = try recording()
        let job = try jobs.add(key: "a7-5", file: take, start: 33, end: 83)
        XCTAssertFalse(FileManager.default.fileExists(atPath: take.path), "moved in, not copied")
        XCTAssertEqual(job.file, "\(job.id).mov")
        XCTAssertNil(job.assetId)
        XCTAssertNotNil(jobs.source(of: job))
        XCTAssertEqual(jobs.all(), [job])
        XCTAssertEqual(job.start, 33)
        XCTAssertEqual(job.end, 83)
    }

    func testAPhotosVideoIsKeptByItsId() throws {
        let job = try jobs.add(key: "a7-5", assetId: "ABC/L0/001", start: 1, end: 9)
        XCTAssertNil(job.file)
        XCTAssertEqual(job.assetId, "ABC/L0/001")
        XCTAssertTrue(filesInFolder().isEmpty, "nothing copied")
    }

    func testItSurvivesTheAppClosing() throws {
        let job = try jobs.add(key: "a7-5", file: try recording(), start: 0, end: 10)
        let reopened = SetVideoJobs(folder: jobs.folder)
        XCTAssertEqual(reopened.all(), [job])
        XCTAssertEqual(reopened.sortOut().waiting, [job])
    }

    func testANewVideoForTheSameKeyReplacesTheWaitingOne() throws {
        let first = try jobs.add(key: "a7-5", file: try recording("one.mov"), start: 0, end: 10)
        let second = try jobs.add(key: "a7-5", file: try recording("two.mov"), start: 5, end: 15)
        XCTAssertEqual(jobs.all(), [second])
        XCTAssertEqual(filesInFolder(), [second.file!], "the first one's file is gone")
        XCTAssertNil(jobs.job(first.id))
    }

    func testRenameFollowsTheDraftToItsSet() throws {
        try jobs.add(key: "a7-draft-x", file: try recording(), start: 0, end: 10)
        XCTAssertTrue(jobs.rename(from: "a7-draft-x", to: "a7-12"))
        XCTAssertEqual(jobs.keys(), ["a7-12"])
        XCTAssertFalse(jobs.rename(from: "a7-nothing", to: "a7-13"))
    }

    func testRenameOntoAWaitingKeyReplacesIt() throws {
        let old = try jobs.add(key: "a7-12", file: try recording("old.mov"), start: 0, end: 10)
        let draft = try jobs.add(key: "a7-draft-x", file: try recording("new.mov"), start: 0, end: 10)
        XCTAssertTrue(jobs.rename(from: "a7-draft-x", to: "a7-12"))
        XCTAssertEqual(jobs.all().map { $0.id }, [draft.id])
        XCTAssertEqual(jobs.keys(), ["a7-12"])
        XCTAssertNil(jobs.job(old.id))
        XCTAssertEqual(filesInFolder(), [draft.file!])
    }

    func testRemoveDropsTheJobsAndTheirFiles() throws {
        try jobs.add(key: "a7-1", file: try recording("a.mov"), start: 0, end: 10)
        let kept = try jobs.add(key: "a7-2", assetId: "X", start: 0, end: 10)
        let gone = jobs.remove(keys: ["a7-1", "a7-99"])
        XCTAssertEqual(gone.map { $0.key }, ["a7-1"])
        XCTAssertEqual(jobs.all(), [kept])
        XCTAssertTrue(filesInFolder().isEmpty)
    }

    func testTriesAreCountedAndGivenBack() throws {
        let job = try jobs.add(key: "a7-1", assetId: "X", start: 0, end: 10)
        XCTAssertEqual(jobs.startTry(job.id)?.tries, 1)
        jobs.giveBackTry(job.id)
        XCTAssertEqual(jobs.job(job.id)?.tries, 0, "iOS ending the background time doesn't count")
        XCTAssertNil(jobs.startTry("gone"))
    }

    func testOutOfTriesIsDroppedAtLaunch() throws {
        let job = try jobs.add(key: "a7-1", file: try recording(), start: 0, end: 10)
        let other = try jobs.add(key: "a7-2", assetId: "X", start: 0, end: 10)
        for _ in 0..<SetVideoJobs.maxTries { _ = jobs.startTry(job.id) }
        let sorted = jobs.sortOut()
        XCTAssertEqual(sorted.dropped.map { $0.key }, ["a7-1"])
        XCTAssertEqual(sorted.waiting, [other])
        XCTAssertEqual(jobs.all(), [other])
        XCTAssertTrue(filesInFolder().isEmpty)
    }

    func testAMissingFileIsDroppedAtLaunch() throws {
        let job = try jobs.add(key: "a7-1", file: try recording(), start: 0, end: 10)
        try FileManager.default.removeItem(at: jobs.source(of: job)!)
        XCTAssertEqual(jobs.sortOut().dropped.map { $0.key }, ["a7-1"])
        XCTAssertTrue(jobs.all().isEmpty)
    }

    func testStrayFilesAreTidiedAtLaunch() throws {
        let job = try jobs.add(key: "a7-1", file: try recording(), start: 0, end: 10)
        try Data([1]).write(to: jobs.folder.appendingPathComponent("left-over.mov"))
        _ = jobs.sortOut()
        XCTAssertEqual(filesInFolder(), [job.file!])
    }

    func testFinishDeletesTheJobAndItsFile() throws {
        let job = try jobs.add(key: "a7-1", file: try recording(), start: 0, end: 10)
        jobs.finish(job.id)
        XCTAssertTrue(jobs.all().isEmpty)
        XCTAssertTrue(filesInFolder().isEmpty)
    }

    func testTheTrimScreensTurnIsKept() throws {
        let turned = try jobs.add(key: "a7-1", assetId: "X", start: 0, end: 10, turns: 3)
        let plain = try jobs.add(key: "a7-2", assetId: "Y", start: 0, end: 10)
        let reopened = SetVideoJobs(folder: jobs.folder)
        XCTAssertEqual(reopened.job(turned.id)?.turns, 3)
        XCTAssertNil(reopened.job(plain.id)?.turns, "no turn: none written")
    }

    func testAListFromBeforeTurnsStillReads() throws {
        let old = #"[{"id":"j1","key":"a7-1","assetId":"X","start":0,"end":10,"tries":1}]"#
        try Data(old.utf8).write(to: jobs.folder.appendingPathComponent("jobs.json"))
        XCTAssertEqual(jobs.all().count, 1)
        XCTAssertNil(jobs.all().first?.turns)
    }

    func testAnUnreadableListIsEmpty() throws {
        try Data("not json".utf8).write(to: jobs.folder.appendingPathComponent("jobs.json"))
        XCTAssertTrue(jobs.all().isEmpty)
    }
}
