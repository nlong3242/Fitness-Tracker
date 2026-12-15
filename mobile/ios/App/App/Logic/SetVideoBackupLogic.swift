import Foundation

/* Set video backup's rules (SetVideoTransfers.swift and SetVideo.swift's
   describe/reprocess use them). Foundation only, so `swift test` checks
   them (NativeTests/SetVideoBackupLogicTests.swift).

   What a video on the phone needs before it can be backed up. The server
   takes at most 80 MB and 2:00 (SetVideoService); a video made by the
   trim screen is well under both (1080p30 at about 4.6 Mbps: about 35 MB
   a minute). One kept from before processing existed (a raw recording,
   10–20 Mbps) is processed first, whole; one over 2:00 stays on the
   phone only, as decided: it's never trimmed for you. */
public enum SetVideoBackupPlan: String {
    case upload                  // as it is
    case process                 // made smaller first (all of it)
    case tooLong = "too-long"    // over 2:00: phone only
    case unreadable              // its length can't be read: left alone

    // The server's limits, with a second for rounding in the length.
    public static let maxBytes = 80 * 1024 * 1024
    public static let maxSeconds = 121.0
    // Above this the video wasn't made by the trim screen (≈ 4.6 Mbps).
    public static let processedBitsPerSecond = 6_000_000.0

    public static func of(bytes: Int, seconds: Double) -> SetVideoBackupPlan {
        guard seconds.isFinite, seconds > 0, bytes > 0 else { return .unreadable }
        if seconds > maxSeconds { return .tooLong }
        if bytes > maxBytes || Double(bytes) * 8 / seconds > processedBitsPerSecond { return .process }
        return .upload
    }
}

/* Where the native side sends and fetches set videos: only R2's own https
   addresses, as the server signs them (R2Storage: https://<account
   id>.r2.cloudflarestorage.com/...). The page passes them on, but the
   phone's URLSession isn't bound by the page's CSP, so a script slipped
   into the page mustn't be able to send videos anywhere (Refactor Plan 2,
   S2-03). And a downloaded file is kept only if it's something and no
   bigger than the server takes (S2-04). */
public enum SetVideoLink {
    public static let hostSuffix = ".r2.cloudflarestorage.com"

    public static func url(_ text: String?) -> URL? {
        guard let text = text, let url = URL(string: text), url.scheme?.lowercased() == "https",
              let host = url.host?.lowercased(), host.hasSuffix(hostSuffix), host.count > hostSuffix.count,
              url.user == nil, url.port == nil || url.port == 443 else { return nil }
        return url
    }

    public static func keeps(downloadedBytes bytes: Int) -> Bool {
        return bytes > 0 && bytes <= SetVideoBackupPlan.maxBytes
    }
}

/* The set video files the app makes in tmp: a recording, a pick from
   Photos, a reprocess copy, an export, a download, a share copy (a
   folder) and the set finder's reports. Each is deleted once done with;
   the app killed mid-way leaves them (full-size videos), and iOS clears
   tmp only when it needs space. Swept when the plugin loads, before
   anything that makes them can run, so every one there then is left over
   (Refactor Plan 2, S2-09). */
/* Progress sent to the page ("Adding video… 45%"): at most every 2 %, so
   it isn't flooded, and never past 99 % (100 % is sent once the file is
   there). next(raw) → the fraction to send, or nil to skip this one. */
public struct ProgressThrottle {
    public static let step = 0.02
    public static let most = 0.99
    public private(set) var sent = 0.0

    public init() {}

    public mutating func next(_ raw: Double) -> Double? {
        let fraction = min(ProgressThrottle.most, max(0, raw))
        guard fraction - sent >= ProgressThrottle.step else { return nil }
        sent = fraction
        return fraction
    }
}

public enum SetVideoTemp {
    public static let prefixes = ["set-video-", "picked-", "again-", "kept-", "down-", "share-", "set-finder-", "poses-"]

    public static func isLeftover(_ name: String) -> Bool {
        return prefixes.contains { name.hasPrefix($0) }
    }
}

/* What an upload under way is, kept on its URLSession task (taskDescription)
   so it's known again after the app was closed and relaunched for it:
   the video's key, the server's upload id (for complete) and the staged
   file's name (deleted once it's done). "key|uploadId|file". */
public struct SetVideoUploadTag: Equatable {
    public let key: String
    public let uploadId: Int64
    public let staged: String

    public init(key: String, uploadId: Int64, staged: String) {
        self.key = key
        self.uploadId = uploadId
        self.staged = staged
    }

    public var text: String { return "\(key)|\(uploadId)|\(staged)" }

    // nil for anything else (a task of another kind, or a mangled tag).
    public init?(text: String?) {
        guard let parts = text?.split(separator: "|", omittingEmptySubsequences: false), parts.count == 3,
              !parts[0].isEmpty, let id = Int64(parts[1]), id > 0, !parts[2].isEmpty,
              !parts[2].contains("/") else { return nil }
        self.init(key: String(parts[0]), uploadId: id, staged: String(parts[2]))
    }
}
