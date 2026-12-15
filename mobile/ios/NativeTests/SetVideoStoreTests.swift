import XCTest
@testable import NativeLogic

/* SetVideoStore (App/App/Logic/SetVideoStore.swift): the set videos'
   files. Each test gets its own empty folder, so they never share files. */
final class SetVideoStoreTests: XCTestCase {
    private var root: URL!
    private var store: SetVideoStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("set-video-tests-\(UUID().uuidString)", isDirectory: true)
        store = SetVideoStore(folder: root.appendingPathComponent("set-videos", isDirectory: true))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    // A file outside the store, as the camera or the picker hands one over.
    private func source(_ name: String, bytes: Int = 10) throws -> URL {
        let incoming = root.appendingPathComponent("incoming", isDirectory: true)
        try FileManager.default.createDirectory(at: incoming, withIntermediateDirectories: true)
        let url = incoming.appendingPathComponent(name)
        try Data(repeating: 7, count: bytes).write(to: url)
        return url
    }

    private func names() throws -> [String] {
        return try FileManager.default.contentsOfDirectory(atPath: store.folder.path).sorted()
    }

    // MARK: - Keeping a file without a copy

    func testStoredWithoutACopyTheFileIsMovedNotCopied() throws {
        let picked = try source("picked.MOV", bytes: 42)
        try store.store(picked, as: "a7-5", copy: false)
        XCTAssertEqual(try names(), ["a7-5.mov"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: picked.path), "moved, not copied")
        XCTAssertEqual(store.list().totalBytes, 42)
    }

    func testTakeReplacesTheSetsOldVideo() throws {
        try store.store(try source("first.mp4", bytes: 5), as: "a7-5", copy: false)
        try store.store(try source("second.mov", bytes: 9), as: "a7-5", copy: false)
        XCTAssertEqual(try names(), ["a7-5.mov"])
        XCTAssertEqual(store.list().totalBytes, 9)
    }

    // MARK: - Keys

    func testKeysAreSetIdsOrDraftKeys() {
        XCTAssertEqual(SetVideoStore.validKey("123"), "123")
        XCTAssertEqual(SetVideoStore.validKey("draft-4f2a_9"), "draft-4f2a_9")
        XCTAssertEqual(SetVideoStore.validKey(String(repeating: "a", count: 100))?.count, 100)
    }

    func testKeysThatCouldNameAPathAreRefused() {
        for bad in [nil, "", "../123", "a/b", "a\\b", "..", ".", "12.mov", "a b", "é", "1\u{0}", String(repeating: "a", count: 101)] {
            XCTAssertNil(SetVideoStore.validKey(bad), "accepted \(String(describing: bad))")
        }
    }

    // MARK: - Sharing under a readable name

    func testShareNameKeepsAReadableName() {
        XCTAssertEqual(SetVideoStore.shareName("Barbell Bench Press - Set 2 - 7 Dec 2026"),
                       "Barbell Bench Press - Set 2 - 7 Dec 2026")
        XCTAssertEqual(SetVideoStore.shareName("Café Curl – Set L1"), "Café Curl – Set L1", "accents and dashes stay")
    }

    func testShareNameCantNameAPath() {
        XCTAssertEqual(SetVideoStore.shareName("../../a/b:c"), "a b c")
        XCTAssertEqual(SetVideoStore.shareName(".hidden"), "hidden")
        XCTAssertEqual(SetVideoStore.shareName("a\nb\u{0}c"), "a b c")
        XCTAssertEqual(SetVideoStore.shareName("  lots   of   space  "), "lots of space")
        XCTAssertEqual(SetVideoStore.shareName(String(repeating: "x", count: 300))?.count, 120)
    }

    func testShareNameWithNothingLeftFallsBack() {
        for empty in [nil, "", "   ", "///", "..."] {
            XCTAssertNil(SetVideoStore.shareName(empty), "kept \(String(describing: empty))")
        }
    }

    func testShareCopyIsNamedAndLeavesTheKeptFileAlone() throws {
        try store.store(try source("rec.MOV", bytes: 33), as: "a7-5", copy: false)
        let temp = root.appendingPathComponent("tmp", isDirectory: true)
        let copy = try XCTUnwrap(store.shareCopy(of: "a7-5", named: "Bench - Set 1 - 7 Dec 2026", in: temp))
        XCTAssertEqual(copy.lastPathComponent, "Bench - Set 1 - 7 Dec 2026.mov")
        XCTAssertEqual(try Data(contentsOf: copy).count, 33)
        try FileManager.default.removeItem(at: copy.deletingLastPathComponent())
        XCTAssertEqual(try names(), ["a7-5.mov"], "the kept video is still there")
        XCTAssertEqual(store.list().totalBytes, 33)
    }

    func testShareCopyOfAKeyWithNoVideoIsNil() throws {
        XCTAssertNil(try store.shareCopy(of: "a7-9", named: "x", in: root))
    }

    // MARK: - Folder

    func testTheFolderIsMadeWhenMissing() {
        var isDir: ObjCBool = false
        XCTAssertTrue(FileManager.default.fileExists(atPath: store.folder.path, isDirectory: &isDir))
        XCTAssertTrue(isDir.boolValue)
    }

    func testTheAppsFolderIsLeftOutOfBackup() throws {
        let backedUp = root.appendingPathComponent("app-like", isDirectory: true)
        _ = SetVideoStore(folder: backedUp, excludeFromBackup: true)
        let values = try backedUp.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
    }

    func testAVideoKeepsItsExtensionLowercasedOrMov() {
        XCTAssertEqual(SetVideoStore.fileExtension(URL(fileURLWithPath: "/tmp/take")), "mov")
        XCTAssertEqual(SetVideoStore.fileExtension(URL(fileURLWithPath: "/tmp/take.MOV")), "mov")
        XCTAssertEqual(SetVideoStore.fileExtension(URL(fileURLWithPath: "/tmp/take.mp4")), "mp4")
    }

    // MARK: - Saving

    func testARecordingIsMovedInUnderItsKey() throws {
        let recorded = try source("capture.MOV")
        try store.store(recorded, as: "123", copy: false)
        XCTAssertEqual(try names(), ["123.mov"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: recorded.path), "the camera's temp file should be moved, not copied")
    }

    func testAPickedVideoIsCopiedAndKeepsItsExtension() throws {
        let picked = try source("IMG_0001.mp4")
        try store.store(picked, as: "123", copy: true)
        XCTAssertEqual(try names(), ["123.mp4"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: picked.path), "the picker's file is the picker's")
    }

    func testAFileWithNoExtensionIsSavedAsMov() throws {
        try store.store(try source("noext"), as: "5", copy: true)
        XCTAssertEqual(try names(), ["5.mov"])
    }

    func testReplacingAVideoLeavesOneFileEvenWithAnotherExtension() throws {
        try store.store(try source("a.mov", bytes: 10), as: "123", copy: true)
        try store.store(try source("b.mp4", bytes: 20), as: "123", copy: true)
        XCTAssertEqual(try names(), ["123.mp4"])
        XCTAssertEqual(store.list().totalBytes, 20)
    }

    // MARK: - Finding

    func testAKeyIsFoundWhateverItsExtension() throws {
        try store.store(try source("x.m4v"), as: "77", copy: true)
        XCTAssertEqual(store.file(for: "77")?.lastPathComponent, "77.m4v")
        XCTAssertNil(store.file(for: "7"), "a prefix of a key is not the key")
        XCTAssertNil(store.file(for: "777"))
    }

    // MARK: - Drafts becoming sets

    func testADraftsVideoMovesToItsSet() throws {
        try store.store(try source("d.mov", bytes: 12), as: "draft-abc", copy: true)
        XCTAssertTrue(try store.rename(from: "draft-abc", to: "123"))
        XCTAssertEqual(try names(), ["123.mov"])
    }

    func testRenamingOntoASetWithAVideoReplacesIt() throws {
        try store.store(try source("old.mp4", bytes: 5), as: "123", copy: true)
        try store.store(try source("new.mov", bytes: 9), as: "draft-abc", copy: true)
        XCTAssertTrue(try store.rename(from: "draft-abc", to: "123"))
        XCTAssertEqual(try names(), ["123.mov"])
        XCTAssertEqual(store.list().totalBytes, 9)
    }

    func testRenamingAKeyWithNoVideoDoesNothing() throws {
        XCTAssertFalse(try store.rename(from: "draft-none", to: "123"))
        XCTAssertEqual(try names(), [])
    }

    func testRenamingAKeyToItselfKeepsTheVideo() throws {
        try store.store(try source("a.mov"), as: "123", copy: true)
        XCTAssertTrue(try store.rename(from: "123", to: "123"))
        XCTAssertEqual(try names(), ["123.mov"])
    }

    // MARK: - Deleting

    func testRemoveDeletesOnlyTheGivenKeysAndSkipsMissingOnes() throws {
        for key in ["1", "2", "3"] { try store.store(try source("\(key).mov"), as: key, copy: true) }
        store.remove(["1", "3", "404"])
        XCTAssertEqual(try names(), ["2.mov"])
    }

    // MARK: - Listing

    func testListGivesEachKeyAndSizeAndTheTotal() throws {
        try store.store(try source("b.mov", bytes: 30), as: "20", copy: true)
        try store.store(try source("a.mp4", bytes: 12), as: "10", copy: true)
        let listed = store.list()
        XCTAssertEqual(listed.videos.map { $0.key }, ["10", "20"])
        XCTAssertEqual(listed.videos.map { $0.bytes }, [12, 30])
        XCTAssertEqual(listed.totalBytes, 42)
    }

    func testAnEmptyOrMissingFolderListsNothing() throws {
        XCTAssertEqual(store.list().totalBytes, 0)
        try FileManager.default.removeItem(at: store.folder)
        XCTAssertTrue(store.list().videos.isEmpty)
    }
}
