import UIKit
import AVFoundation

/* The camera screen for recording a set (SetVideo.swift's record).

   Our own, not Apple's ready-made one (UIImagePickerController), because
   Apple's takes over the phone's sound and stops whatever is playing:
   the gym playlist went quiet each time a set was filmed. Here the
   capture session leaves the app's audio session alone
   (automaticallyConfiguresApplicationAudioSession = false), which is
   MixingAudio's: music keeps playing (and, from the speaker, is heard in
   the video; with headphones it isn't).

   Like Apple's: record/stop with the clock running, flip camera, pinch to
   zoom, then the take plays in a loop with Retake and Use Video. 1080p,
   at most an hour. The screen stays upright; the video is saved the way
   the phone was held when recording started (CameraTurn). */
/* The app's sound setup, one for its whole life: plays and records
   alongside other apps (.mixWithOthers), so the gym music never stops for
   the camera or for watching a set's video. Set once at launch
   (AppDelegate) and never switched back or deactivated: each switch of
   the setup, or turning it off, stalled other apps' sound for a moment.
   Speaker by default (not the earpiece); Bluetooth headphones keep their
   music quality (A2DP, not the call profile) and the phone's own
   microphone records; AirPlay allowed. The web app plays no sounds of
   its own. */
enum MixingAudio {
    static let options: AVAudioSession.CategoryOptions =
        [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP, .allowAirPlay]

    // At launch: only the category. Not active yet, so no other app's
    // sound is touched.
    static func prepare() {
        try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: options)
    }

    // Before the camera or a video plays: active (a no-op once it is).
    // Set again only if something changed it.
    static func activate() {
        let audio = AVAudioSession.sharedInstance()
        if audio.category != .playAndRecord || !audio.categoryOptions.contains(.mixWithOthers) {
            prepare()
        }
        try? audio.setActive(true)
    }
}

final class SetVideoCameraController: UIViewController, AVCaptureFileOutputRecordingDelegate {
    enum Outcome {
        case recorded(URL)
        case cancelled
        case failed
    }

    private let finish: (Outcome) -> Void
    private var finished = false

    // Capture: set up and changed on sessionQueue only.
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "set-video-camera")
    private let movieOutput = AVCaptureMovieFileOutput()
    private var videoInput: AVCaptureDeviceInput?

    // Main thread.
    private var recording = false
    private var discardTake = false
    private var startedAt: Date?
    private var clockTimer: Timer?
    private var lastAngle: Double = 90
    private var zoomAtPinchStart: CGFloat = 1   // sessionQueue
    private var idleTimerWasDisabled = false
    private var take: URL?
    private var reviewPlayer: AVQueuePlayer?
    private var reviewLooper: AVPlayerLooper?

    private let previewView = PreviewView()
    private let reviewView = PlayerView()
    private let recordButton = RecordButton()
    private let cancelButton = UIButton(type: .system)
    private let flipButton = UIButton(type: .system)
    private let retakeButton = UIButton(type: .system)
    private let useButton = UIButton(type: .system)
    private let clockLabel = PaddedLabel()

    init(finish: @escaping (Outcome) -> Void) {
        self.finish = finish
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation { .portrait }

    // MARK: - Screen

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        layOut()
        recordButton.isEnabled = false
        flipButton.isEnabled = false
        flipButton.isHidden = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front) == nil
        UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        idleTimerWasDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true

        previewView.previewLayer.session = session
        previewView.previewLayer.videoGravity = .resizeAspectFill
        sessionQueue.async {
            MixingAudio.activate()
            let ok = self.configureSession()
            if ok { self.session.startRunning() }
            DispatchQueue.main.async {
                if ok {
                    self.recordButton.isEnabled = true
                    self.flipButton.isEnabled = true
                } else {
                    self.end(.failed)
                }
            }
        }
    }

    private func layOut() {
        for v in [previewView, reviewView] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
            NSLayoutConstraint.activate([
                v.topAnchor.constraint(equalTo: view.topAnchor),
                v.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                v.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                v.trailingAnchor.constraint(equalTo: view.trailingAnchor)
            ])
        }
        reviewView.isHidden = true
        reviewView.backgroundColor = .black
        reviewView.playerLayer.videoGravity = .resizeAspect
        previewView.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(pinched(_:))))

        clockLabel.text = RecordingClock.text(seconds: 0)
        clockLabel.font = .monospacedDigitSystemFont(ofSize: 17, weight: .semibold)
        clockLabel.textColor = .white
        clockLabel.textAlignment = .center
        clockLabel.layer.cornerRadius = 6
        clockLabel.layer.masksToBounds = true

        style(cancelButton, title: "Cancel", action: #selector(cancelTapped))
        style(retakeButton, title: "Retake", action: #selector(retakeTapped))
        style(useButton, title: "Use Video", action: #selector(useTapped))
        useButton.titleLabel?.font = .systemFont(ofSize: 18, weight: .semibold)
        flipButton.setImage(UIImage(systemName: "arrow.triangle.2.circlepath.camera",
                                    withConfiguration: UIImage.SymbolConfiguration(pointSize: 22, weight: .regular)), for: .normal)
        flipButton.tintColor = .white
        flipButton.backgroundColor = UIColor(white: 0.2, alpha: 0.6)
        flipButton.layer.cornerRadius = 24
        flipButton.accessibilityLabel = "Switch camera"
        flipButton.addTarget(self, action: #selector(flipTapped), for: .touchUpInside)
        recordButton.addTarget(self, action: #selector(recordTapped), for: .touchUpInside)
        retakeButton.isHidden = true
        useButton.isHidden = true

        for v in [clockLabel, cancelButton, flipButton, recordButton, retakeButton, useButton] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            clockLabel.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
            clockLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),

            recordButton.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -24),
            recordButton.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            recordButton.widthAnchor.constraint(equalToConstant: 76),
            recordButton.heightAnchor.constraint(equalToConstant: 76),

            cancelButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            cancelButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),

            flipButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            flipButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),
            flipButton.widthAnchor.constraint(equalToConstant: 48),
            flipButton.heightAnchor.constraint(equalToConstant: 48),

            retakeButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            retakeButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),

            useButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            useButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24)
        ])
    }

    private func style(_ button: UIButton, title: String, action: Selector) {
        button.setTitle(title, for: .normal)
        button.setTitleColor(.white, for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 18)
        button.addTarget(self, action: action, for: .touchUpInside)
    }

    // MARK: - Capture session

    private func configureSession() -> Bool {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.automaticallyConfiguresApplicationAudioSession = false
        session.sessionPreset = session.canSetSessionPreset(.hd1920x1080) ? .hd1920x1080 : .high

        guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                ?? AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: camera),
              session.canAddInput(input) else { return false }
        session.addInput(input)
        videoInput = input

        // A refused microphone still records, silently.
        if AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
           let mic = AVCaptureDevice.default(for: .audio),
           let micInput = try? AVCaptureDeviceInput(device: mic),
           session.canAddInput(micInput) {
            session.addInput(micInput)
        }

        guard session.canAddOutput(movieOutput) else { return false }
        session.addOutput(movieOutput)
        movieOutput.maxRecordedDuration = CMTime(seconds: 60 * 60, preferredTimescale: 600)
        return true
    }

    // MARK: - Controls

    @objc private func recordTapped() {
        if recording {
            recordButton.isEnabled = false
            sessionQueue.async { self.movieOutput.stopRecording() }
            return
        }
        let angle = currentAngle()
        let file = FileManager.default.temporaryDirectory
            .appendingPathComponent("set-video-\(UUID().uuidString).mov")
        recordButton.isEnabled = false
        flipButton.isEnabled = false
        discardTake = false
        sessionQueue.async {
            if let connection = self.movieOutput.connection(with: .video) {
                if #available(iOS 17.0, *) {
                    if connection.isVideoRotationAngleSupported(CGFloat(angle)) { connection.videoRotationAngle = CGFloat(angle) }
                } else if connection.isVideoOrientationSupported {
                    connection.videoOrientation = SetVideoCameraController.orientation(angle)
                }
            }
            self.movieOutput.startRecording(to: file, recordingDelegate: self)
        }
    }

    @objc private func cancelTapped() {
        if recording {
            discardTake = true
            sessionQueue.async { self.movieOutput.stopRecording() }
        }
        end(.cancelled)
    }

    @objc private func flipTapped() {
        guard !recording else { return }
        flipButton.isEnabled = false
        sessionQueue.async {
            defer { DispatchQueue.main.async { self.flipButton.isEnabled = true } }
            guard let current = self.videoInput else { return }
            let position: AVCaptureDevice.Position = current.device.position == .front ? .back : .front
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position),
                  let input = try? AVCaptureDeviceInput(device: device) else { return }
            self.session.beginConfiguration()
            self.session.removeInput(current)
            if self.session.canAddInput(input) {
                self.session.addInput(input)
                self.videoInput = input
            } else {
                self.session.addInput(current)
            }
            self.session.commitConfiguration()
        }
    }

    @objc private func pinched(_ pinch: UIPinchGestureRecognizer) {
        let scale = pinch.scale
        let state = pinch.state
        sessionQueue.async {
            guard let device = self.videoInput?.device else { return }
            if state == .began { self.zoomAtPinchStart = device.videoZoomFactor }
            let most = min(device.activeFormat.videoMaxZoomFactor, 10)
            let zoom = max(1, min(most, self.zoomAtPinchStart * scale))
            guard (try? device.lockForConfiguration()) != nil else { return }
            device.videoZoomFactor = zoom
            device.unlockForConfiguration()
        }
    }

    @objc private func retakeTapped() {
        stopReview()
        if let take = take { try? FileManager.default.removeItem(at: take) }
        take = nil
        showCapture()
    }

    @objc private func useTapped() {
        guard let take = take else { return }
        stopReview()
        self.take = nil
        end(.recorded(take))
    }

    // MARK: - Recording

    func fileOutput(_ output: AVCaptureFileOutput, didStartRecordingTo fileURL: URL, from connections: [AVCaptureConnection]) {
        DispatchQueue.main.async {
            self.recording = true
            self.startedAt = Date()
            self.recordButton.isEnabled = true
            self.recordButton.setRecording(true)
            self.clockLabel.backgroundColor = .systemRed
            self.clockLabel.text = RecordingClock.text(seconds: 0)
            self.cancelButton.isHidden = false
            self.flipButton.isHidden = true
            self.clockTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                guard let self = self, let startedAt = self.startedAt else { return }
                self.clockLabel.text = RecordingClock.text(seconds: Date().timeIntervalSince(startedAt))
            }
        }
    }

    func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo outputFileURL: URL,
                    from connections: [AVCaptureConnection], error: Error?) {
        // Stopped by the hour limit, a call or the app leaving the screen
        // still counts as a take when the file was finished properly.
        var usable = error == nil
        if let error = error as NSError?,
           let done = error.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool {
            usable = done
        }
        DispatchQueue.main.async {
            self.recording = false
            self.clockTimer?.invalidate()
            self.clockTimer = nil
            self.startedAt = nil
            self.recordButton.setRecording(false)
            if self.discardTake || self.finished || !usable {
                try? FileManager.default.removeItem(at: outputFileURL)
                if !self.finished { self.showCapture() }
                return
            }
            self.showReview(outputFileURL)
        }
    }

    private func showCapture() {
        reviewView.isHidden = true
        retakeButton.isHidden = true
        useButton.isHidden = true
        recordButton.isHidden = false
        recordButton.isEnabled = true
        cancelButton.isHidden = false
        flipButton.isHidden = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front) == nil
        flipButton.isEnabled = true
        clockLabel.isHidden = false
        clockLabel.backgroundColor = .clear
        clockLabel.text = RecordingClock.text(seconds: 0)
    }

    private func showReview(_ file: URL) {
        take = file
        let player = AVQueuePlayer()
        reviewLooper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: file))
        reviewPlayer = player
        reviewView.playerLayer.player = player
        reviewView.isHidden = false
        recordButton.isHidden = true
        cancelButton.isHidden = true
        flipButton.isHidden = true
        clockLabel.isHidden = true
        retakeButton.isHidden = false
        useButton.isHidden = false
        player.play()
    }

    private func stopReview() {
        reviewPlayer?.pause()
        reviewLooper?.disableLooping()
        reviewLooper = nil
        reviewPlayer = nil
        reviewView.playerLayer.player = nil
    }

    // MARK: - Leaving

    private func end(_ outcome: Outcome) {
        guard !finished else { return }
        finished = true
        clockTimer?.invalidate()
        clockTimer = nil
        stopReview()
        if case .recorded = outcome {} else if let take = take {
            try? FileManager.default.removeItem(at: take)
        }
        take = nil
        UIApplication.shared.isIdleTimerDisabled = idleTimerWasDisabled
        UIDevice.current.endGeneratingDeviceOrientationNotifications()
        sessionQueue.async {
            // The sound setup stays as it is (MixingAudio): switching it
            // back is what stalled the music for a moment.
            if self.session.isRunning { self.session.stopRunning() }
        }
        dismiss(animated: true)
        finish(outcome)
    }

    // MARK: - Which way up

    private func currentAngle() -> Double {
        let turn: CameraTurn
        switch UIDevice.current.orientation {
        case .portrait: turn = .portrait
        case .portraitUpsideDown: turn = .portraitUpsideDown
        case .landscapeLeft: turn = .landscapeLeft
        case .landscapeRight: turn = .landscapeRight
        default: turn = .flatOrUnknown
        }
        lastAngle = CameraTurn.angle(for: turn, last: lastAngle)
        return lastAngle
    }

    // Before iOS 17: the same angle as the older orientation setting.
    private static func orientation(_ angle: Double) -> AVCaptureVideoOrientation {
        switch angle {
        case 0: return .landscapeRight
        case 180: return .landscapeLeft
        case 270: return .portraitUpsideDown
        default: return .portrait
        }
    }
}

// MARK: - Views

private final class PreviewView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
}

private final class PlayerView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

private final class PaddedLabel: UILabel {
    private let padding = UIEdgeInsets(top: 4, left: 10, bottom: 4, right: 10)

    override func drawText(in rect: CGRect) {
        super.drawText(in: rect.inset(by: padding))
    }

    override var intrinsicContentSize: CGSize {
        let size = super.intrinsicContentSize
        return CGSize(width: size.width + padding.left + padding.right, height: size.height + padding.top + padding.bottom)
    }
}

// White ring with a red dot that becomes a rounded square while recording.
private final class RecordButton: UIButton {
    private let ring = CAShapeLayer()
    private let dot = CALayer()
    private var isRecording = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        ring.fillColor = UIColor.clear.cgColor
        ring.strokeColor = UIColor.white.cgColor
        ring.lineWidth = 4
        dot.backgroundColor = UIColor.systemRed.cgColor
        layer.addSublayer(ring)
        layer.addSublayer(dot)
        accessibilityLabel = "Record"
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override var isEnabled: Bool {
        didSet { alpha = isEnabled ? 1 : 0.5 }
    }

    func setRecording(_ on: Bool) {
        isRecording = on
        accessibilityLabel = on ? "Stop" : "Record"
        placeDot(animated: true)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        ring.frame = bounds
        ring.path = UIBezierPath(ovalIn: bounds.insetBy(dx: 2, dy: 2)).cgPath
        placeDot(animated: false)
    }

    private func placeDot(animated: Bool) {
        CATransaction.begin()
        CATransaction.setDisableActions(!animated)
        let side = isRecording ? bounds.width * 0.4 : bounds.width - 16
        dot.bounds = CGRect(x: 0, y: 0, width: side, height: side)
        dot.position = CGPoint(x: bounds.midX, y: bounds.midY)
        dot.cornerRadius = isRecording ? 6 : side / 2
        CATransaction.commit()
    }
}
