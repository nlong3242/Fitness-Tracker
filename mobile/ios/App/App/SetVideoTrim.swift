import UIKit
import AVFoundation

/* The trim screen every set video goes through before it's kept
   (SetVideo.swift's record and pick): the video on top, a film strip
   with two handles below, the length against "2:00 max", Start here /
   End here while it plays (1× or 2×), a rotate button over the video
   (a quarter turn clockwise a tap, for a video that shows sideways),
   Save and Cancel.

   It opens with the handles on the last minute, then moves them around
   the set as soon as SetFinderSampler has looked through the video
   (SetFinder.swift; well under a second for a short clip, longer for a
   long recording), unless they've been moved by hand by then.

   Dragging a handle shows its frame in the big picture; a slow drag takes
   finer steps (TrimSelection.dragSeconds). Save is disabled over 2:00.

   Save hands the range and turn to the caller (finish(.save)), which closes the
   screen at once (close): the video is processed in the background
   (SetVideoProcessing.swift). Muted throughout, so the music keeps
   playing. */
final class SetVideoTrimController: UIViewController {
    enum Outcome {
        case save(SetVideoExportPlan.Range, turns: Int)
        case cancelled
    }

    private let asset: AVAsset
    private let finish: (Outcome) -> Void
    private var finished = false
    private var selection: TrimSelection
    private var movedByHand = false
    private var turns = 0                 // quarter turns clockwise, 0…3
    private var turnsShown = 0            // the same, counted on (the picture spins one way)

    private let player: AVPlayer
    private var timeObserver: Any?
    private var speed: Float = 1
    private var playing = false
    private var seeking = false
    private var pendingSeek: CMTime?

    private var sampler: SetFinderSampler?
    /// What the finder saw, to send from the phone (a long press on the status line).
    private var report: String?
    private var poseFinder: PoseFinder?
    /// What body tracking found, to send from the phone (the same long press).
    private var poseResult: PoseFinder.Result?
    private var thumbnails: AVAssetImageGenerator?
    private var thumbnailImages: [CGImage?] = []

    // Views.
    private let videoView = TrimPlayerView()
    private let cancelButton = UIButton(type: .system)
    private let saveButton = UIButton(type: .system)
    private let lengthLabel = UILabel()
    private let statusLabel = UILabel()
    private let strip = TrimStripView()
    private let startHereButton = UIButton(type: .system)
    private let endHereButton = UIButton(type: .system)
    private let playButton = UIButton(type: .system)
    private let speedButton = UIButton(type: .system)
    private let rotateButton = UIButton(type: .system)

    // Dragging.
    private enum Grab { case start, end, playhead }
    private var grab: Grab = .playhead
    private var lastDragX: CGFloat = 0

    init(asset: AVAsset, finish: @escaping (Outcome) -> Void) {
        self.asset = asset
        self.finish = finish
        let duration = asset.duration.seconds
        selection = TrimSelection(SetFinder.handles(SetFinder.Found(), duration: duration), duration: duration)
        player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
        player.isMuted = true
        player.actionAtItemEnd = .pause
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
        isModalInPresentation = true
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var preferredStatusBarStyle: UIStatusBarStyle { return .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        layOut()
        videoView.playerLayer.player = player
        MixingAudio.activate()
        refresh()
        seek(to: selection.start)
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 20), queue: .main) { [weak self] time in
            self?.playerMoved(time.seconds)
        }
        loadThumbnails()
        statusLabel.text = "Finding the set…"
        // Movement and body tracking read the video side by side; the
        // handles move once, when both are done.
        let duration = selection.duration
        poseFinder = PoseFinder.start(asset: asset)
        sampler = SetFinderSampler.run(asset: asset) { [weak self] found, samples in
            DispatchQueue.main.async { self?.movementFound(found, samples: samples, duration: duration) }
        }
    }

    private func movementFound(_ found: SetFinder.Found, samples: [[Bool]], duration: Double) {
        sampler = nil
        guard !finished else { return }
        let report = SetFinder.report(samples, found: found, duration: duration)
        self.report = report
        guard let poseFinder = poseFinder else { return self.found(found) }
        poseFinder.finish(found: found) { [weak self] result in
            guard let self = self else { return }
            self.poseFinder = nil
            self.poseResult = result
            self.report = report + PoseFinder.report(result)
            self.found(PoseCheck.combine(found, samples: samples, pose: result.pose, duration: duration))
        }
    }

    // MARK: - Layout

    private func layOut() {
        style(cancelButton, title: "Cancel", bold: false, action: #selector(cancelTapped))
        style(saveButton, title: "Save", bold: true, action: #selector(saveTapped))
        saveButton.setTitleColor(UIColor(white: 1, alpha: 0.35), for: .disabled)
        lengthLabel.font = .monospacedDigitSystemFont(ofSize: 16, weight: .semibold)
        lengthLabel.textColor = .white
        lengthLabel.textAlignment = .center
        statusLabel.font = .systemFont(ofSize: 14)
        statusLabel.textColor = UIColor(white: 1, alpha: 0.7)
        statusLabel.textAlignment = .center
        videoView.backgroundColor = .black
        videoView.playerLayer.videoGravity = .resizeAspect
        style(startHereButton, title: "Start here", bold: false, action: #selector(startHereTapped))
        style(endHereButton, title: "End here", bold: false, action: #selector(endHereTapped))
        playButton.tintColor = .white
        playButton.addTarget(self, action: #selector(playTapped), for: .touchUpInside)
        style(speedButton, title: "1×", bold: true, action: #selector(speedTapped))
        rotateButton.setImage(UIImage(systemName: "rotate.right",
                                      withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .regular)), for: .normal)
        rotateButton.tintColor = .white
        rotateButton.backgroundColor = UIColor(white: 0.2, alpha: 0.7)
        rotateButton.layer.cornerRadius = 20
        rotateButton.accessibilityLabel = "Rotate"
        rotateButton.addTarget(self, action: #selector(rotateTapped), for: .touchUpInside)
        speedButton.accessibilityLabel = "Speed"
        for b in [startHereButton, endHereButton, speedButton] {
            b.backgroundColor = UIColor(white: 0.2, alpha: 1)
            b.layer.cornerRadius = 10
            b.contentEdgeInsets = UIEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        }
        showPlaying(false)
        strip.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(stripPanned(_:))))
        strip.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(stripTapped(_:))))
        strip.accessibilityLabel = "Film strip"
        // Hidden, for checking the set finder on a computer: what it saw.
        statusLabel.isUserInteractionEnabled = true
        statusLabel.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(statusPressed(_:))))

        let controls = UIStackView(arrangedSubviews: [startHereButton, playButton, endHereButton, speedButton])
        controls.axis = .horizontal
        controls.distribution = .equalSpacing
        controls.alignment = .center

        for v in [videoView, cancelButton, saveButton, lengthLabel, statusLabel, strip, controls, rotateButton] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            cancelButton.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            cancelButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            saveButton.centerYAnchor.constraint(equalTo: cancelButton.centerYAnchor),
            saveButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            lengthLabel.centerYAnchor.constraint(equalTo: cancelButton.centerYAnchor),
            lengthLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),

            videoView.topAnchor.constraint(equalTo: cancelButton.bottomAnchor, constant: 8),
            videoView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            videoView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            videoView.bottomAnchor.constraint(equalTo: statusLabel.topAnchor, constant: -8),

            rotateButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
            rotateButton.bottomAnchor.constraint(equalTo: videoView.bottomAnchor, constant: -12),
            rotateButton.widthAnchor.constraint(equalToConstant: 40),
            rotateButton.heightAnchor.constraint(equalToConstant: 40),

            statusLabel.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            statusLabel.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            statusLabel.bottomAnchor.constraint(equalTo: strip.topAnchor, constant: -10),
            statusLabel.heightAnchor.constraint(equalToConstant: 18),

            strip.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            strip.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            strip.heightAnchor.constraint(equalToConstant: 60),
            strip.bottomAnchor.constraint(equalTo: controls.topAnchor, constant: -16),

            controls.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            controls.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            controls.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -16),
            controls.heightAnchor.constraint(equalToConstant: 48),
            playButton.widthAnchor.constraint(equalToConstant: 48),
            playButton.heightAnchor.constraint(equalToConstant: 48)
        ])
    }

    private func style(_ button: UIButton, title: String, bold: Bool, action: Selector) {
        button.setTitle(title, for: .normal)
        button.setTitleColor(.white, for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 17, weight: bold ? .semibold : .regular)
        button.addTarget(self, action: action, for: .touchUpInside)
    }

    private func showPlaying(_ on: Bool) {
        playButton.setImage(UIImage(systemName: on ? "pause.fill" : "play.fill",
                                    withConfiguration: UIImage.SymbolConfiguration(pointSize: 26, weight: .regular)), for: .normal)
        playButton.accessibilityLabel = on ? "Pause" : "Play"
    }

    // The handles, length and Save as the selection now is.
    private func refresh() {
        strip.duration = selection.duration
        strip.start = selection.start
        strip.end = selection.end
        lengthLabel.text = selection.lengthText
        lengthLabel.textColor = selection.tooLong ? UIColor(red: 1, green: 0.42, blue: 0.42, alpha: 1) : .white
        saveButton.isEnabled = selection.canSave && !finished
    }

    // MARK: - The set found

    private func found(_ found: SetFinder.Found) {
        guard !finished else { return }
        if movedByHand {
            statusLabel.text = nil
            return
        }
        if let range = SetFinder.handles(found, duration: selection.duration) {
            selection = TrimSelection(range, duration: selection.duration)
            refresh()
            seek(to: selection.start)
        }
        statusLabel.text = found.setStart != nil ? "Set found: check the handles" : "Drag the handles around the set"
    }

    // Hidden, for a computer: share what the finders saw (SetFinder.report
    // with body tracking's lines after it) or the poses themselves.
    @objc private func statusPressed(_ press: UILongPressGestureRecognizer) {
        guard press.state == .began, report != nil, presentedViewController == nil else { return }
        let stamp = Int(Date().timeIntervalSince1970)
        let menu = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        menu.addAction(UIAlertAction(title: "Share the finder's report", style: .default) { [weak self] _ in
            guard let report = self?.report else { return }
            self?.share(text: report, name: "set-finder-\(stamp).txt")
        })
        if let result = poseResult, let poses = PoseFinder.json(result, duration: selection.duration) {
            menu.addAction(UIAlertAction(title: "Share the poses", style: .default) { [weak self] _ in
                self?.share(data: poses, name: "poses-\(stamp).json")
            })
        }
        menu.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        if let popover = menu.popoverPresentationController {
            popover.sourceView = statusLabel
            popover.sourceRect = statusLabel.bounds
        }
        present(menu, animated: true)
    }

    private func share(text: String, name: String) {
        share(data: Data(text.utf8), name: name)
    }

    private func share(data: Data, name: String) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        guard (try? data.write(to: url)) != nil else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = statusLabel
            popover.sourceRect = statusLabel.bounds
        }
        sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: url) }
        present(sheet, animated: true)
    }

    // MARK: - Playing

    private func playerMoved(_ t: Double) {
        guard t.isFinite else { return }
        if !seeking { strip.playhead = t }
        // Loops within the selection.
        if playing && t >= selection.end - 0.02 {
            seek(to: selection.start)
            player.rate = speed
        }
    }

    @objc private func playTapped() {
        playing.toggle()
        showPlaying(playing)
        if playing {
            let now = player.currentTime().seconds
            if !(now >= selection.start && now < selection.end - 0.1) { seek(to: selection.start) }
            MixingAudio.activate()
            player.rate = speed
        } else {
            player.pause()
        }
    }

    @objc private func speedTapped() {
        speed = speed == 1 ? 2 : 1
        speedButton.setTitle(speed == 1 ? "1×" : "2×", for: .normal)
        if playing { player.rate = speed }
    }

    // A quarter turn clockwise: the picture and the film strip turn; the
    // kept file is turned when it's made (SetVideoExport).
    @objc private func rotateTapped() {
        turns = SetVideoExportPlan.turned(turns)
        turnsShown += 1
        videoView.turn(to: turnsShown, animated: true)
        showThumbnails()
        rotateButton.accessibilityValue = turns == 0 ? nil : "\(turns * 90) degrees"
    }

    @objc private func startHereTapped() {
        movedByHand = true
        selection.moveStart(to: player.currentTime().seconds)
        refresh()
    }

    @objc private func endHereTapped() {
        movedByHand = true
        selection.moveEnd(to: player.currentTime().seconds)
        refresh()
    }

    /* Seeks exactly (frame by frame while dragging), one at a time: a
       newer target waiting while one finishes replaces the older. */
    private func seek(to seconds: Double) {
        let time = CMTime(seconds: max(0, seconds), preferredTimescale: 600)
        strip.playhead = seconds
        if seeking {
            pendingSeek = time
            return
        }
        seeking = true
        player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.seeking = false
                if let next = self.pendingSeek {
                    self.pendingSeek = nil
                    self.seek(to: next.seconds)
                }
            }
        }
    }

    // MARK: - Dragging the strip

    @objc private func stripTapped(_ tap: UITapGestureRecognizer) {
        let t = strip.seconds(at: tap.location(in: strip).x)
        seek(to: min(max(t, 0), selection.duration))
    }

    @objc private func stripPanned(_ pan: UIPanGestureRecognizer) {
        let x = pan.location(in: strip).x
        switch pan.state {
        case .began:
            if playing { playTapped() }
            lastDragX = x
            let toStart = abs(x - strip.x(of: selection.start))
            let toEnd = abs(x - strip.x(of: selection.end))
            if min(toStart, toEnd) <= 30 {
                grab = toStart <= toEnd ? .start : .end
                movedByHand = true
            } else {
                grab = .playhead
                seek(to: strip.seconds(at: x))
            }
        case .changed:
            let points = Double(x - lastDragX)
            lastDragX = x
            let velocity = Double(pan.velocity(in: strip).x)
            switch grab {
            case .start:
                selection.moveStart(to: selection.start + TrimSelection.dragSeconds(points: points, velocity: velocity, secondsPerPoint: strip.secondsPerPoint))
                refresh()
                seek(to: selection.start)
            case .end:
                selection.moveEnd(to: selection.end + TrimSelection.dragSeconds(points: points, velocity: velocity, secondsPerPoint: strip.secondsPerPoint))
                refresh()
                seek(to: selection.end)
            case .playhead:
                seek(to: min(max(strip.seconds(at: x), 0), selection.duration))
            }
        default:
            if grab == .end { seek(to: selection.start) }
        }
    }

    // MARK: - Film strip pictures

    private func loadThumbnails() {
        let count = 10
        let duration = selection.duration
        guard duration > 0 else { return }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 160, height: 160)
        generator.requestedTimeToleranceBefore = CMTime(seconds: 1, preferredTimescale: 600)
        generator.requestedTimeToleranceAfter = CMTime(seconds: 1, preferredTimescale: 600)
        let times = (0..<count).map { i in
            NSValue(time: CMTime(seconds: duration * (Double(i) + 0.5) / Double(count), preferredTimescale: 600))
        }
        thumbnailImages = [CGImage?](repeating: nil, count: count)
        generator.generateCGImagesAsynchronously(forTimes: times) { [weak self] requested, image, _, _, _ in
            let i = Int((requested.seconds / duration * Double(count) - 0.5).rounded())
            DispatchQueue.main.async {
                guard let self = self, i >= 0, i < count else { return }
                self.thumbnailImages[i] = image
                self.showThumbnails()
            }
        }
        thumbnails = generator
    }

    // The strip's pictures, turned as the video is.
    private func showThumbnails() {
        let orientation: UIImage.Orientation = [.up, .right, .down, .left][turns]
        strip.thumbnails = thumbnailImages.map { image in
            image.map { UIImage(cgImage: $0, scale: 1, orientation: orientation) }
        }
    }

    // MARK: - Save and cancel

    @objc private func cancelTapped() {
        guard !finished else { return }
        finished = true
        stopWork()
        dismiss(animated: true) { self.finish(.cancelled) }
    }

    @objc private func saveTapped() {
        guard !finished, selection.canSave else { return }
        finished = true
        stopWork()
        saveButton.isEnabled = false
        cancelButton.isEnabled = false
        finish(.save(selection.range, turns: turns))
    }

    /// The caller has taken the range: the screen goes.
    func close(completion: (() -> Void)? = nil) {
        stopWork()
        dismiss(animated: true, completion: completion)
    }

    private func stopWork() {
        playing = false
        player.pause()
        if let observer = timeObserver {
            player.removeTimeObserver(observer)
            timeObserver = nil
        }
        sampler?.cancel()
        sampler = nil
        poseFinder?.cancel()
        poseFinder = nil
        thumbnails?.cancelAllCGImageGeneration()
        thumbnails = nil
    }
}

// MARK: - Views

/* The video, turned by the rotate button: the player's layer is turned
   inside the view, its sides swapped for an odd turn, so the picture
   still fits. Turns are counted on (5 shows as 1), so each tap spins it
   the same way. */
final class TrimPlayerView: UIView {
    let playerLayer = AVPlayerLayer()
    private var turnsShown = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        layer.addSublayer(playerLayer)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func turn(to turns: Int, animated: Bool) {
        turnsShown = turns
        CATransaction.begin()
        CATransaction.setDisableActions(!animated)
        CATransaction.setAnimationDuration(0.25)
        placePlayer()
        CATransaction.commit()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        placePlayer()
        CATransaction.commit()
    }

    private func placePlayer() {
        let sideways = turnsShown % 2 == 1
        playerLayer.bounds = CGRect(x: 0, y: 0,
                                    width: sideways ? bounds.height : bounds.width,
                                    height: sideways ? bounds.width : bounds.height)
        playerLayer.position = CGPoint(x: bounds.midX, y: bounds.midY)
        playerLayer.setAffineTransform(CGAffineTransform(rotationAngle: CGFloat(turnsShown) * .pi / 2))
    }
}

/* The film strip: thumbnails across the whole video, dimmed outside the
   selection, a yellow frame with a grip at each end, and a white playhead. */
final class TrimStripView: UIView {
    var duration: Double = 1 { didSet { setNeedsLayout() } }
    var start: Double = 0 { didSet { setNeedsLayout() } }
    var end: Double = 1 { didSet { setNeedsLayout() } }
    var playhead: Double = 0 { didSet { setNeedsLayout() } }
    var thumbnails: [UIImage?] = [] { didSet { showThumbnails() } }

    private let pictures = UIStackView()
    private let dimBefore = UIView()
    private let dimAfter = UIView()
    private let frameView = UIView()
    private let startGrip = UIView()
    private let endGrip = UIView()
    private let playheadView = UIView()
    private static let grip: CGFloat = 16
    private static let yellow = UIColor(red: 1, green: 0.8, blue: 0.0, alpha: 1)

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = UIColor(white: 0.15, alpha: 1)
        layer.cornerRadius = 6
        clipsToBounds = false
        pictures.axis = .horizontal
        pictures.distribution = .fillEqually
        pictures.clipsToBounds = true
        pictures.layer.cornerRadius = 6
        addSubview(pictures)
        for dim in [dimBefore, dimAfter] {
            dim.backgroundColor = UIColor(white: 0, alpha: 0.6)
            addSubview(dim)
        }
        frameView.layer.borderColor = TrimStripView.yellow.cgColor
        frameView.layer.borderWidth = 3
        frameView.layer.cornerRadius = 6
        frameView.isUserInteractionEnabled = false
        addSubview(frameView)
        for grip in [startGrip, endGrip] {
            grip.backgroundColor = TrimStripView.yellow
            grip.layer.cornerRadius = 4
            grip.isUserInteractionEnabled = false
            let notch = UIView()
            notch.backgroundColor = UIColor(white: 0, alpha: 0.5)
            notch.layer.cornerRadius = 1.5
            notch.frame = CGRect(x: TrimStripView.grip / 2 - 1.5, y: 0, width: 3, height: 20)
            notch.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin]
            grip.addSubview(notch)
            addSubview(grip)
        }
        playheadView.backgroundColor = .white
        playheadView.layer.cornerRadius = 1.5
        playheadView.isUserInteractionEnabled = false
        addSubview(playheadView)
        isAccessibilityElement = true
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    // The track the times map onto: inside the grips at either end.
    private var trackX: CGFloat { return TrimStripView.grip }
    private var trackWidth: CGFloat { return max(1, bounds.width - 2 * TrimStripView.grip) }

    var secondsPerPoint: Double { return duration / Double(trackWidth) }

    func x(of seconds: Double) -> CGFloat {
        guard duration > 0 else { return trackX }
        return trackX + CGFloat(seconds / duration) * trackWidth
    }

    func seconds(at x: CGFloat) -> Double {
        return Double((x - trackX) / trackWidth) * duration
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let h = bounds.height
        pictures.frame = CGRect(x: trackX, y: 0, width: trackWidth, height: h)
        let sx = x(of: start), ex = x(of: end)
        dimBefore.frame = CGRect(x: trackX, y: 0, width: max(0, sx - trackX), height: h)
        dimAfter.frame = CGRect(x: ex, y: 0, width: max(0, trackX + trackWidth - ex), height: h)
        frameView.frame = CGRect(x: sx - TrimStripView.grip, y: -2, width: ex - sx + 2 * TrimStripView.grip, height: h + 4)
        startGrip.frame = CGRect(x: sx - TrimStripView.grip, y: -2, width: TrimStripView.grip, height: h + 4)
        endGrip.frame = CGRect(x: ex, y: -2, width: TrimStripView.grip, height: h + 4)
        for grip in [startGrip, endGrip] {
            grip.subviews.first?.center = CGPoint(x: TrimStripView.grip / 2, y: (h + 4) / 2)
        }
        let px = min(max(x(of: playhead), trackX), trackX + trackWidth)
        playheadView.frame = CGRect(x: px - 1.5, y: -6, width: 3, height: h + 12)
        accessibilityValue = "\(TrimSelection.clock(start)) to \(TrimSelection.clock(end))"
    }

    private func showThumbnails() {
        while pictures.arrangedSubviews.count < thumbnails.count {
            let v = UIImageView()
            v.contentMode = .scaleAspectFill
            v.clipsToBounds = true
            pictures.addArrangedSubview(v)
        }
        for (i, v) in pictures.arrangedSubviews.enumerated() {
            (v as? UIImageView)?.image = i < thumbnails.count ? thumbnails[i] : nil
        }
    }
}

// MARK: - Sampling for SetFinder

/* Looks through a video for SetFinder: tiny grey frames (64 px wide,
   SetFinder.samplesPerSecond a second), each pair turned into the squares
   that changed, then SetFinder.find. done comes on a background queue
   with the samples too (for SetFinder.report), not at all if cancelled. */
final class SetFinderSampler {
    static let width = 64

    private let generator: AVAssetImageGenerator
    private let lock = NSLock()
    private var cancelled = false

    private init(generator: AVAssetImageGenerator) {
        self.generator = generator
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
        generator.cancelAllCGImageGeneration()
    }

    private var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    static func run(asset: AVAsset, done: @escaping (SetFinder.Found, [[Bool]]) -> Void) -> SetFinderSampler {
        let generator = AVAssetImageGenerator(asset: asset)
        let sampler = SetFinderSampler(generator: generator)
        let duration = asset.duration.seconds
        guard let track = asset.tracks(withMediaType: .video).first, duration.isFinite, duration > 0 else {
            DispatchQueue.global().async { done(SetFinder.Found(), []) }
            return sampler
        }
        // The picture as it's seen (upright), 64 px wide.
        let shown = track.naturalSize.applying(track.preferredTransform)
        let w = abs(shown.width), h = abs(shown.height)
        let width = SetFinderSampler.width
        let height = w > 0 ? max(SetFinder.square, Int((Double(width) * Double(h) / Double(w)).rounded())) : width
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: width * 2, height: height * 2)
        let tolerance = CMTime(seconds: 0.1, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        let step = 1 / SetFinder.samplesPerSecond
        let count = max(1, Int(duration / step))
        let times = (0..<count).map { NSValue(time: CMTime(seconds: Double($0) * step, preferredTimescale: 600)) }
        var frames = [[UInt8]?](repeating: nil, count: count)
        var answered = 0
        let queue = DispatchQueue(label: "set-finder-sampler")
        generator.generateCGImagesAsynchronously(forTimes: times) { requested, image, _, _, _ in
            let gray = image.flatMap { SetFinderSampler.gray($0, width: width, height: height) }
            queue.async {
                let i = Int((requested.seconds / step).rounded())
                if i >= 0 && i < count { frames[i] = gray }
                answered += 1
                guard answered == count, !sampler.isCancelled else { return }
                // A frame that couldn't be had stands in as the one before
                // (no change), so every sample keeps its place in time.
                guard let firstFrame = frames.first(where: { $0 != nil }) ?? nil else {
                    done(SetFinder.Found(), [])
                    return
                }
                var samples = [[Bool]]()
                var previous = firstFrame
                for (i, frame) in frames.enumerated() {
                    let now = frame ?? previous
                    if i > 0 { samples.append(SetFinder.changedSquares(previous, now, width: width, height: height)) }
                    previous = now
                }
                done(SetFinder.find(samples), samples)
            }
        }
        return sampler
    }

    // A picture drawn into width × height grey bytes, row by row.
    private static func gray(_ image: CGImage, width: Int, height: Int) -> [UInt8]? {
        var bytes = [UInt8](repeating: 0, count: width * height)
        let drawn: Bool = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: width, height: height,
                                          bitsPerComponent: 8, bytesPerRow: width,
                                          space: CGColorSpaceCreateDeviceGray(),
                                          bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            context.interpolationQuality = .low
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn ? bytes : nil
    }
}
