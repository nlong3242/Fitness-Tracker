import Foundation
import AVFoundation
import CoreMedia

/* Turns a stretch of a set video into the file that's kept: upright, at
   most 1080p, 30 fps and 2:00, HEVC (H.264 on a phone that can't) at the
   bitrate SetVideoExportPlan gives, AAC sound at most stereo, in SDR
   colours (an iPhone's HDR recording is toned down to the normal range,
   so it looks the same on every phone).

   The numbers all come from SetVideoExportPlan (Logic/SetVideoExportLogic
   .swift, tested with `swift test`); this file only drives AVFoundation:
   an AVAssetReader decodes the stretch, a video composition turns, scales
   and drops frames to the kept rate, an AVAssetWriter encodes it.

   The source is any AVAsset: a file in the app or (later) a video still
   in Photos, so only the stretch kept is ever read. turns: quarter
   turns clockwise chosen on the trim screen, on top of the way the video
   already shows.

       let export = SetVideoExport.run(asset: AVURLAsset(url: file),
           start: 33, end: 83, turns: 1, to: out, progress: { f in … }) { result in … }
       export.cancel()   // stops it; the half-written file is deleted

   progress (0…1) and done come on a background queue. */
final class SetVideoExport {
    enum Failure: Error {
        case noVideo, badRange, cannotRead, cannotWrite, cancelled
    }

    private let asset: AVAsset
    private let start: Double
    private let end: Double
    private let turns: Int
    private let output: URL
    private let progress: ((Double) -> Void)?
    private let done: (Result<URL, Error>) -> Void

    private let queue = DispatchQueue(label: "set-video-export")
    private let lock = NSLock()
    private var cancelledFlag = false
    private var finished = false
    private var reader: AVAssetReader?
    private var writer: AVAssetWriter?

    private init(asset: AVAsset, start: Double, end: Double, turns: Int, output: URL,
                 progress: ((Double) -> Void)?, done: @escaping (Result<URL, Error>) -> Void) {
        self.asset = asset
        self.start = start
        self.end = end
        self.turns = turns
        self.output = output
        self.progress = progress
        self.done = done
    }

    @discardableResult
    static func run(asset: AVAsset, start: Double, end: Double, turns: Int = 0, to output: URL,
                    progress: ((Double) -> Void)? = nil,
                    done: @escaping (Result<URL, Error>) -> Void) -> SetVideoExport {
        let export = SetVideoExport(asset: asset, start: start, end: end, turns: turns, output: output, progress: progress, done: done)
        export.queue.async {
            do { try export.begin() } catch { export.finish(.failure(error)) }
        }
        return export
    }

    func cancel() {
        lock.lock()
        cancelledFlag = true
        lock.unlock()
    }

    private var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelledFlag
    }

    // MARK: - Set up

    private func begin() throws {
        guard let videoTrack = asset.tracks(withMediaType: .video).first else { throw Failure.noVideo }
        guard let range = SetVideoExportPlan.range(start: start, end: end, duration: asset.duration.seconds) else {
            throw Failure.badRange
        }
        let turn = videoTrack.preferredTransform
        let natural = videoTrack.naturalSize
        let shownTurns = SetVideoExportPlan.quarterTurns(a: Double(turn.a), b: Double(turn.b))
        let size = SetVideoExportPlan.outputSize(
            naturalWidth: Double(natural.width), naturalHeight: Double(natural.height),
            quarterTurns: shownTurns + turns)
        // The trim screen's turn, on the picture as it shows (before scaling).
        let sideways = shownTurns % 2 == 1
        let extra = SetVideoExportPlan.turn(quarterTurns: turns,
                                            width: Double(sideways ? natural.height : natural.width),
                                            height: Double(sideways ? natural.width : natural.height))
        let chosen = CGAffineTransform(a: CGFloat(extra.a), b: CGFloat(extra.b), c: CGFloat(extra.c),
                                       d: CGFloat(extra.d), tx: CGFloat(extra.tx), ty: CGFloat(extra.ty))
        let fps = SetVideoExportPlan.frameRate(source: Double(videoTrack.nominalFrameRate))
        let bitrate = SetVideoExportPlan.videoBitrate(width: size.width, height: size.height, fps: fps)
        let timeRange = CMTimeRange(start: CMTime(seconds: range.start, preferredTimescale: 600),
                                    end: CMTime(seconds: range.end, preferredTimescale: 600))

        try? FileManager.default.removeItem(at: output)
        let reader: AVAssetReader
        let writer: AVAssetWriter
        do {
            reader = try AVAssetReader(asset: asset)
        } catch { throw Failure.cannotRead }
        do {
            writer = try AVAssetWriter(outputURL: output, fileType: .mov)
        } catch { throw Failure.cannotWrite }
        reader.timeRange = timeRange
        writer.shouldOptimizeForNetworkUse = true
        self.reader = reader
        self.writer = writer

        // Picture: turned upright (and as chosen), scaled down, at most 30 fps, SDR colours.
        let composition = AVMutableVideoComposition()
        composition.renderSize = CGSize(width: size.width, height: size.height)
        composition.frameDuration = CMTime(value: 1000, timescale: CMTimeScale((fps * 1000).rounded()))
        composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
        composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
        composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        let instruction = AVMutableVideoCompositionInstruction()
        instruction.timeRange = CMTimeRange(start: .zero, duration: asset.duration)
        let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: videoTrack)
        let scale = CGFloat(size.scale)
        layer.setTransform(turn.concatenating(chosen).concatenating(CGAffineTransform(scaleX: scale, y: scale)), at: .zero)
        instruction.layerInstructions = [layer]
        composition.instructions = [instruction]

        let videoOut = AVAssetReaderVideoCompositionOutput(videoTracks: [videoTrack], videoSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        ])
        videoOut.videoComposition = composition
        videoOut.alwaysCopiesSampleData = false
        guard reader.canAdd(videoOut) else { throw Failure.cannotRead }
        reader.add(videoOut)

        // HEVC where the phone can encode it (every one since the iPhone 7).
        let hevcOK = writer.canApply(outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.hevc,
            AVVideoWidthKey: size.width,
            AVVideoHeightKey: size.height
        ], forMediaType: .video)
        let codec: AVVideoCodecType = hevcOK ? AVVideoCodecType.hevc : AVVideoCodecType.h264
        let keyFrames = max(1, Int(fps.rounded())) * 2
        let videoIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: codec,
            AVVideoWidthKey: size.width,
            AVVideoHeightKey: size.height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: bitrate,
                AVVideoExpectedSourceFrameRateKey: Int(fps.rounded()),
                AVVideoMaxKeyFrameIntervalKey: keyFrames
            ] as [String: Any],
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
            ]
        ])
        videoIn.expectsMediaDataInRealTime = false
        guard writer.canAdd(videoIn) else { throw Failure.cannotWrite }
        writer.add(videoIn)

        // Sound, if there is any: a video whose sound can't be read is
        // still kept, silent, rather than lost.
        var audio: (AVAssetReaderTrackOutput, AVAssetWriterInput)?
        if let audioTrack = asset.tracks(withMediaType: .audio).first {
            audio = SetVideoExport.audioPair(for: audioTrack, reader: reader, writer: writer)
        }

        guard reader.startReading() else { throw Failure.cannotRead }
        guard writer.startWriting() else { throw Failure.cannotWrite }
        writer.startSession(atSourceTime: timeRange.start)

        let group = DispatchGroup()
        pump(videoOut, into: videoIn, group: group, label: "video", from: range.start, seconds: range.seconds)
        if let pair = audio {
            pump(pair.0, into: pair.1, group: group, label: "audio", from: range.start, seconds: nil)
        }
        group.notify(queue: queue) { [self] in
            self.wrapUp(end: timeRange.end)
        }
    }

    private static func audioPair(for track: AVAssetTrack, reader: AVAssetReader,
                                  writer: AVAssetWriter) -> (AVAssetReaderTrackOutput, AVAssetWriterInput)? {
        var sourceChannels = 2
        var sampleRate = 44_100.0
        if let first = track.formatDescriptions.first {
            let description = first as! CMAudioFormatDescription
            if let basic = CMAudioFormatDescriptionGetStreamBasicDescription(description)?.pointee {
                sourceChannels = Int(basic.mChannelsPerFrame)
                if basic.mSampleRate > 0 { sampleRate = min(48_000, basic.mSampleRate) }
            }
        }
        let channels = SetVideoExportPlan.audioChannels(source: sourceChannels)
        var layout = AudioChannelLayout()
        layout.mChannelLayoutTag = channels == 1 ? kAudioChannelLayoutTag_Mono : kAudioChannelLayoutTag_Stereo
        let layoutData = Data(bytes: &layout, count: MemoryLayout<AudioChannelLayout>.size)

        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVNumberOfChannelsKey: channels,
            AVSampleRateKey: sampleRate,
            AVChannelLayoutKey: layoutData
        ])
        out.alwaysCopiesSampleData = false
        let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVNumberOfChannelsKey: channels,
            AVSampleRateKey: sampleRate,
            AVChannelLayoutKey: layoutData,
            AVEncoderBitRateKey: SetVideoExportPlan.audioBitrate
        ])
        input.expectsMediaDataInRealTime = false
        guard reader.canAdd(out), writer.canAdd(input) else { return nil }
        reader.add(out)
        writer.add(input)
        return (out, input)
    }

    // MARK: - Copy samples across

    /* Moves samples from the reader to the writer as fast as the writer
       takes them, until the stretch ends, it's cancelled or a step fails.
       With seconds given (the video), reports progress every 2 %. */
    private func pump(_ output: AVAssetReaderOutput, into input: AVAssetWriterInput,
                      group: DispatchGroup, label: String, from start: Double, seconds: Double?) {
        group.enter()
        var over = false
        var sent = -1.0
        let pumpQueue = DispatchQueue(label: "set-video-export-\(label)")
        input.requestMediaDataWhenReady(on: pumpQueue) { [self] in
            guard !over else { return }
            while input.isReadyForMoreMediaData {
                guard !self.isCancelled, let sample = output.copyNextSampleBuffer() else {
                    input.markAsFinished()
                    over = true
                    group.leave()
                    return
                }
                guard input.append(sample) else {
                    self.reader?.cancelReading()
                    input.markAsFinished()
                    over = true
                    group.leave()
                    return
                }
                if let seconds = seconds, seconds > 0, let progress = self.progress {
                    let at = CMSampleBufferGetPresentationTimeStamp(sample).seconds
                    let fraction = min(1, max(0, (at - start) / seconds))
                    if fraction - sent >= 0.02 {
                        sent = fraction
                        progress(fraction)
                    }
                }
            }
        }
    }

    // MARK: - Finish

    private func wrapUp(end: CMTime) {
        guard let reader = reader, let writer = writer else { finish(.failure(Failure.cannotRead)); return }
        if isCancelled {
            reader.cancelReading()
            writer.cancelWriting()
            finish(.failure(Failure.cancelled))
            return
        }
        if reader.status == .failed {
            writer.cancelWriting()
            finish(.failure(reader.error ?? Failure.cannotRead))
            return
        }
        if writer.status == .failed {
            reader.cancelReading()
            finish(.failure(writer.error ?? Failure.cannotWrite))
            return
        }
        writer.endSession(atSourceTime: end)
        writer.finishWriting { [self] in
            self.queue.async {
                if writer.status == .completed && !self.isCancelled {
                    self.progress?(1)
                    self.finish(.success(self.output))
                } else {
                    self.finish(.failure(self.isCancelled ? Failure.cancelled : (writer.error ?? Failure.cannotWrite)))
                }
            }
        }
    }

    // Once only; a failed or cancelled export leaves no file behind.
    private func finish(_ result: Result<URL, Error>) {
        lock.lock()
        let first = !finished
        finished = true
        lock.unlock()
        guard first else { return }
        if case .failure = result { try? FileManager.default.removeItem(at: output) }
        reader = nil
        writer = nil
        done(result)
    }
}
