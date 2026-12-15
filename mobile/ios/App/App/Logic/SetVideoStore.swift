import Foundation

/* The set videos' files, for SetVideo.swift: one file per video in one
   folder, named after its key ("123.mov" for set 123, or a draft key until
   the set saves). The original extension is kept, so a key is looked up by
   name without it. Foundation only, like everything in App/App/Logic, so
   mobile/ios/NativeTests tests it with `swift test` on a Mac, without the
   app or a phone.

   Keys are letters, digits, "-" and "_" only, at most 100 characters: a
   key from the page can never name a path outside the folder. */
struct SetVideoStore {
    let folder: URL

    // The app's own: Documents/set-videos, left out of iCloud backup (the
    // files are large, and the videos are "on this phone only").
    static func app() throws -> SetVideoStore {
        let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return SetVideoStore(folder: documents.appendingPathComponent("set-videos", isDirectory: true), excludeFromBackup: true)
    }

    init(folder: URL, excludeFromBackup: Bool = false) {
        self.folder = folder
        SetVideoStore.makeFolder(folder, excludeFromBackup: excludeFromBackup)
    }

    // Makes a store's folder when it's missing; a new one is left out of
    // iCloud backup when asked (the app's own: "on this phone only").
    static func makeFolder(_ folder: URL, excludeFromBackup: Bool) {
        guard !FileManager.default.fileExists(atPath: folder.path) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if excludeFromBackup {
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var dir = folder
            try? dir.setResourceValues(values)
        }
    }

    // The extension a video is kept under: its own, lowercased; ".mov" when
    // it has none.
    static func fileExtension(_ url: URL) -> String {
        return url.pathExtension.isEmpty ? "mov" : url.pathExtension.lowercased()
    }

    static func validKey(_ key: String?) -> String? {
        guard let key = key, !key.isEmpty, key.count <= 100 else { return nil }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
        return key.unicodeScalars.allSatisfy { allowed.contains($0) } ? key : nil
    }

    // The file saved under a key, whatever its extension.
    func file(for key: String) -> URL? {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return nil }
        guard let name = names.first(where: { ($0 as NSString).deletingPathExtension == key }) else { return nil }
        return folder.appendingPathComponent(name)
    }

    // Moves (or copies) a file in as the key's video, replacing any old one
    // (whatever its extension). No extension: ".mov".
    func store(_ source: URL, as key: String, copy: Bool) throws {
        let ext = SetVideoStore.fileExtension(source)
        let target = folder.appendingPathComponent("\(key).\(ext)")
        if let old = file(for: key), old.standardizedFileURL != source.standardizedFileURL {
            try? FileManager.default.removeItem(at: old)
        }
        if copy {
            try FileManager.default.copyItem(at: source, to: target)
        } else {
            try FileManager.default.moveItem(at: source, to: target)
        }
    }

    /* The name a shared video goes by ("Bench Press - Set 2 - 7 Dec 2026",
       from the page) made safe as a file name: no / \ : and the like, no
       line breaks, no leading dot, spaces squeezed, at most 120
       characters. nil if nothing is left (the share falls back to the
       key). */
    static func shareName(_ name: String?) -> String? {
        guard let name = name else { return nil }
        let banned = CharacterSet(charactersIn: "/\\:?%*|\"<>").union(.controlCharacters).union(.newlines)
        var view = String.UnicodeScalarView()
        for scalar in name.unicodeScalars { view.append(banned.contains(scalar) ? " " : scalar) }
        var cleaned = String(view).split(separator: " ").joined(separator: " ")
        while cleaned.hasPrefix(".") || cleaned.hasPrefix(" ") { cleaned.removeFirst() }
        if cleaned.count > 120 { cleaned = String(cleaned.prefix(120)) }
        cleaned = cleaned.trimmingCharacters(in: .whitespaces)
        return cleaned.isEmpty ? nil : cleaned
    }

    /* The key's video under a share name, in a new folder of its own inside
       `temp` (the caller deletes that folder once the share sheet is done):
       a hard link where it can (no second copy of a big file), else a copy.
       nil if the key has no video. The kept file is untouched. */
    func shareCopy(of key: String, named name: String, in temp: URL) throws -> URL? {
        guard let source = file(for: key) else { return nil }
        let holder = temp.appendingPathComponent("share-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: holder, withIntermediateDirectories: true)
        let ext = SetVideoStore.fileExtension(source)
        let target = holder.appendingPathComponent("\(name).\(ext)")
        do {
            try FileManager.default.linkItem(at: source, to: target)
        } catch {
            try FileManager.default.copyItem(at: source, to: target)
        }
        return target
    }

    // A draft's video moved to its set. False if "from" has none.
    func rename(from: String, to: String) throws -> Bool {
        guard from != to else { return file(for: from) != nil }
        guard let source = file(for: from) else { return false }
        try store(source, as: to, copy: false)
        return true
    }

    // Missing keys are skipped.
    func remove(_ keys: [String]) {
        for key in keys {
            guard let url = file(for: key) else { continue }
            try? FileManager.default.removeItem(at: url)
        }
    }

    // Every video's key and size, and the total, for Settings' storage row.
    func list() -> (videos: [(key: String, bytes: Int)], totalBytes: Int) {
        guard let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey]) else {
            return ([], 0)
        }
        var videos: [(key: String, bytes: Int)] = []
        for url in urls {
            let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            videos.append((url.deletingPathExtension().lastPathComponent, bytes))
        }
        videos.sort { $0.key < $1.key }
        return (videos, videos.reduce(0) { $0 + $1.bytes })
    }
}
