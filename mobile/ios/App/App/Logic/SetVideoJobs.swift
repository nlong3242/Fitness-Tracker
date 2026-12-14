import Foundation

/* Set videos waiting to be processed (SetVideoProcessing.swift), kept on
   disk so a video saved just before the app closes is still made next
   time: a list (jobs.json) and the source files, in one folder.

   A job is a key, what to read, the stretch to keep and any turn chosen
   on the trim screen (turns: quarter turns clockwise; absent in a list
   from before there was one, which reads as none):
   - a file of our own (a recording, or a video copied out of Photos),
     moved into the folder and deleted with the job;
   - or a video in Photos, by its asset id (read in place, never copied).

   The key can change while it waits (a draft row's set saves: rename).
   Each try is counted before it starts, so a video that makes the app
   crash isn't tried for ever: after maxTries it's dropped. A try stopped
   from outside (iOS ending the background time) is given back.

   Foundation only, so `swift test` checks it (NativeTests/SetVideoJobsTests). */
struct SetVideoJob: Codable, Equatable {
    var id: String
    var key: String
    var file: String?
    var assetId: String?
    var start: Double
    var end: Double
    var tries: Int
    var turns: Int? = nil
}

struct SetVideoJobs {
    let folder: URL
    static let maxTries = 2

    // The app's own: Application Support/set-video-jobs, left out of
    // iCloud backup.
    static func app() throws -> SetVideoJobs {
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return SetVideoJobs(folder: support.appendingPathComponent("set-video-jobs", isDirectory: true), excludeFromBackup: true)
    }

    init(folder: URL, excludeFromBackup: Bool = false) {
        self.folder = folder
        if !FileManager.default.fileExists(atPath: folder.path) {
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if excludeFromBackup {
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                var dir = folder
                try? dir.setResourceValues(values)
            }
        }
    }

    private var listFile: URL { return folder.appendingPathComponent("jobs.json") }

    // Oldest first. An unreadable list is an empty one.
    func all() -> [SetVideoJob] {
        guard let data = try? Data(contentsOf: listFile) else { return [] }
        return (try? JSONDecoder().decode([SetVideoJob].self, from: data)) ?? []
    }

    private func save(_ jobs: [SetVideoJob]) throws {
        let data = try JSONEncoder().encode(jobs)
        try data.write(to: listFile, options: .atomic)
    }

    func job(_ id: String) -> SetVideoJob? {
        return all().first { $0.id == id }
    }

    func keys() -> [String] {
        return all().map { $0.key }
    }

    // A job's own file, if it has one and it's still there.
    func source(of job: SetVideoJob) -> URL? {
        guard let name = job.file else { return nil }
        let url = folder.appendingPathComponent(name)
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    private func deleteFile(of job: SetVideoJob) {
        if let name = job.file { try? FileManager.default.removeItem(at: folder.appendingPathComponent(name)) }
    }

    /* A new job for key: from a file (moved in) or a Photos asset id. A
       job already waiting for the same key is replaced (its file deleted):
       the newer video is the one wanted. */
    @discardableResult
    func add(key: String, file: URL? = nil, assetId: String? = nil, start: Double, end: Double, turns: Int = 0) throws -> SetVideoJob {
        let id = UUID().uuidString
        var name: String?
        if let file = file {
            let ext = file.pathExtension.isEmpty ? "mov" : file.pathExtension.lowercased()
            name = "\(id).\(ext)"
            try FileManager.default.moveItem(at: file, to: folder.appendingPathComponent(name!))
        }
        let job = SetVideoJob(id: id, key: key, file: name, assetId: file == nil ? assetId : nil, start: start, end: end, tries: 0,
                              turns: turns == 0 ? nil : turns)
        var jobs = all()
        for old in jobs where old.key == key { deleteFile(of: old) }
        jobs.removeAll { $0.key == key }
        jobs.append(job)
        do {
            try save(jobs)
        } catch {
            deleteFile(of: job)
            throw error
        }
        return job
    }

    // A try begins: counted first. nil if the job is gone.
    func startTry(_ id: String) -> SetVideoJob? {
        var jobs = all()
        guard let i = jobs.firstIndex(where: { $0.id == id }) else { return nil }
        jobs[i].tries += 1
        try? save(jobs)
        return jobs[i]
    }

    // A try stopped from outside: not counted.
    func giveBackTry(_ id: String) {
        var jobs = all()
        guard let i = jobs.firstIndex(where: { $0.id == id }) else { return }
        jobs[i].tries = max(0, jobs[i].tries - 1)
        try? save(jobs)
    }

    // Done with (made or given up): gone, its file too.
    func finish(_ id: String) {
        var jobs = all()
        guard let i = jobs.firstIndex(where: { $0.id == id }) else { return }
        deleteFile(of: jobs[i])
        jobs.remove(at: i)
        try? save(jobs)
    }

    // A draft's job moved to its set; one already waiting there is replaced.
    func rename(from: String, to: String) -> Bool {
        var jobs = all()
        guard let i = jobs.firstIndex(where: { $0.key == from }) else { return false }
        guard from != to else { return true }
        let moving = jobs[i].id
        for old in jobs where old.key == to { deleteFile(of: old) }
        jobs.removeAll { $0.key == to }
        if let j = jobs.firstIndex(where: { $0.id == moving }) { jobs[j].key = to }
        try? save(jobs)
        return true
    }

    // Those waiting for these keys, gone (files too). → the ones removed.
    @discardableResult
    func remove(keys: [String]) -> [SetVideoJob] {
        let wanted = Set(keys)
        var jobs = all()
        let gone = jobs.filter { wanted.contains($0.key) }
        guard !gone.isEmpty else { return [] }
        gone.forEach(deleteFile)
        jobs.removeAll { wanted.contains($0.key) }
        try? save(jobs)
        return gone
    }

    /* At launch: jobs with tries left, and those dropped (out of tries, or
       a file that's gone missing), which are removed now. */
    func sortOut() -> (waiting: [SetVideoJob], dropped: [SetVideoJob]) {
        var waiting: [SetVideoJob] = [], dropped: [SetVideoJob] = []
        for job in all() {
            let lost = job.file != nil && source(of: job) == nil
            let unreadable = job.file == nil && job.assetId == nil
            if job.tries >= SetVideoJobs.maxTries || lost || unreadable { dropped.append(job) } else { waiting.append(job) }
        }
        if !dropped.isEmpty {
            dropped.forEach(deleteFile)
            try? save(waiting)
        }
        // Files left behind by a list that never saved: not any job's.
        let named = Set(waiting.compactMap { $0.file })
        if let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) {
            for name in names where name != "jobs.json" && !named.contains(name) {
                try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
            }
        }
        return (waiting, dropped)
    }
}
