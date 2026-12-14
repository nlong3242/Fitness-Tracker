import UIKit
import AVFoundation
import AVKit

/* The camera screen for recording a set (SetVideo.swift's record).

   Our own, not Apple's ready-made one (UIImagePickerController), because
   Apple's takes over the phone's sound and stops whatever is playing:
   the gym playlist went quiet each time a set was filmed. Here the
   capture session leaves the app's audio session alone
   (automaticallyConfiguresApplicationAudioSession = false), which is
   MixingAudio's: music keeps playing (and, from the speaker, is heard in
   the video; with headphones it isn't).

   Like Apple's: record/stop with the clock running, flip camera, pinch to
   zoom or tap a zoom chip (.5, 1×, 2, 3: CameraZoom), then the take
   plays in a loop with Retake and Use Video. 1080p,
   at most 10 minutes (the trim screen then keeps at most 2:00 of it).
   The screen stays upright; the video is saved the way the phone was
   held when recording started (CameraTurn). As in Apple's,
   the microphone is on only while recording (micOn / micOff): opening
   the camera doesn't touch the sound, so the music doesn't stutter. */
/* The app's sound setup, always alongside other apps (.mixWithOthers), so
   the gym music never stops for the camera or for watching a set's video.

   Two setups, because iOS turns this app's sound off when it leaves the
   screen (home, lock), and turning off a recording setup (.playAndRecord)
   rebuilds the phone's whole sound path: other apps' music stalled for
   1–2 s each time the app was left after a video was logged. So:
   - play only (.playback): from launch, for the trim screen and watching
     a set. Turning it off touches no one's music.
   - record and play: only from the camera's first recording until the
     camera closes (forRecording / doneRecording). Leaving it is still a
     stall, but once, as the camera closes, not each time the app is left.
   Switching otherwise is avoided: each switch stalled the music too.
   Recording: speaker by default (not the earpiece); Bluetooth headphones
   keep their music quality (A2DP, not the call profile) and the phone's
   own microphone records; AirPlay allowed. The web app plays no sounds of
   its own. */
enum MixingAudio {
    static let recordOptions: AVAudioSession.CategoryOptions =
        [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP, .allowAirPlay]

    // At launch, and after recording or a video's sound: play only, mixing.
    // Only the category: not active yet, so no other app's sound is touched.
    static func prepare() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
    }

    // Before a video plays: active (a no-op once it is). Set again only if
    // something changed it; while recording, left as it is.
    static func activate() {
        let audio = AVAudioSession.sharedInstance()
        if audio.category != .playAndRecord && (audio.category != .playback || !audio.categoryOptions.contains(.mixWithOthers)) {
            prepare()
        }
        try? audio.setActive(true)
    }

    // The camera's microphone about to go on: record and play, mixing.
    static func forRecording() {
        let audio = AVAudioSession.sharedInstance()
        if audio.category != .playAndRecord || !audio.categoryOptions.contains(.mixWithOthers) {
            try? audio.setCategory(.playAndRecord, mode: .default, options: recordOptions)
        }
        try? audio.setActive(true)
    }

    /* The camera closed: if it recorded, off and back to play only, so
       leaving the app later doesn't stall the music (see above). */
    static func doneRecording() {
        let audio = AVAudioSession.sharedInstance()
        guard audio.category == .playAndRecord else { return }
        try? audio.setActive(false, options: .notifyOthersOnDeactivation)
        prepare()
    }

    /* A set's video with its sound turned on (it starts muted): the music
       pauses for it. Play only without .mixWithOthers, so iOS interrupts
       other apps' sound as it would for any video. */
    static func soloForVideoSound() {
        let audio = AVAudioSession.sharedInstance()
        try? audio.setCategory(.playback, mode: .default, options: [])
        try? audio.setActive(true)
    }

    /* Its sound off again, or the video closed: off, telling other apps
       they can play again (the music resumes), then back to mixing for
       next time. It stops this app's own sound too (a capture session or
       player then needs activate() and starting again), and here pausing
       is the point. */
    static func endSolo() {
        let audio = AVAudioSession.sharedInstance()
        try? audio.setActive(false, options: .notifyOthersOnDeactivation)
        prepare()
    }
}

/* The full-screen player for a set's video (SetVideo.swift's play): Apple's
   player, starting muted so the music keeps playing. Its own speaker
   button turns the sound on, and the music pauses for it
   (MixingAudio.soloForVideoSound); sound off again, or the player closed,
   and the music comes back (endSolo). */
final class SetVideoPlayerController: AVPlayerViewController {
    private var mutedWatch: NSKeyValueObservation?
    private var solo = false

    convenience init(url: URL) {
        self.init()
        let player = AVPlayer(url: url)
        player.isMuted = true
        self.player = player
        modalPresentationStyle = .fullScreen
        mutedWatch = player.observe(\.isMuted, options: [.new]) { [weak self] player, _ in
            let on = !player.isMuted
            DispatchQueue.main.async { self?.sound(on: on) }
        }
    }

    private func sound(on: Bool) {
        guard on != solo, !isBeingDismissed else { return }
        solo = on
        if on {
            MixingAudio.soloForVideoSound()
        } else {
            MixingAudio.endSolo()
            // Turning the setup off stopped the picture too: on, muted.
            MixingAudio.activate()
            player?.play()
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        guard isBeingDismissed || presentingViewController == nil else { return }
        mutedWatch = nil
        player?.pause()
        if solo {
            solo = false
            MixingAudio.endSolo()
        }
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
    private var micInput: AVCaptureDeviceInput?   // only while recording

    // Main thread.
    private var recording = false
    private var discardTake = false
    private var startedAt: Date?
    private var clockTimer: Timer?
    private var lastAngle: Double = 90
    private var zoomAtPinchStart: CGFloat = 1   // sessionQueue
    private var cameraZoom: CameraZoom?          // sessionQueue: the camera in use
    private var chipZoom: CameraZoom?            // main: the same, for the chips
    // The take's sound is on (the music paused for it).
    private var takeSound = false
    // The capture session stopped for the take's sound (sessionQueue).
    private var captureStopped = false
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
    private let soundButton = UIButton(type: .system)
    private let clockLabel = PaddedLabel()
    private let zoomChips = UIStackView()
    private var chipButtons: [UIButton] = []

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
            // Picture only: no sound touched until recording (micOn).
            let ok = self.configureSession()
            if ok {
                // Once the session's settings are in (they set the camera's format).
                if let camera = self.videoInput?.device { self.startZoom(camera) }
                self.session.startRunning()
            }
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
        soundButton.tintColor = .white
        soundButton.backgroundColor = UIColor(white: 0.2, alpha: 0.6)
        soundButton.layer.cornerRadius = 22
        soundButton.addTarget(self, action: #selector(soundTapped), for: .touchUpInside)
        soundButton.isHidden = true
        showSound(on: false)

        zoomChips.axis = .horizontal
        zoomChips.spacing = 6
        zoomChips.isLayoutMarginsRelativeArrangement = true
        zoomChips.layoutMargins = UIEdgeInsets(top: 4, left: 4, bottom: 4, right: 4)
        zoomChips.backgroundColor = UIColor(white: 0, alpha: 0.3)
        zoomChips.layer.cornerRadius = 23
        zoomChips.isHidden = true

        for v in [clockLabel, cancelButton, flipButton, recordButton, retakeButton, useButton, soundButton, zoomChips] as [UIView] {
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

            zoomChips.bottomAnchor.constraint(equalTo: recordButton.topAnchor, constant: -20),
            zoomChips.centerXAnchor.constraint(equalTo: view.centerXAnchor),

            cancelButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            cancelButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),

            flipButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            flipButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),
            flipButton.widthAnchor.constraint(equalToConstant: 48),
            flipButton.heightAnchor.constraint(equalToConstant: 48),

            retakeButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            retakeButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),

            useButton.centerYAnchor.constraint(equalTo: recordButton.centerYAnchor),
            useButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),

            soundButton.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
            soundButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            soundButton.widthAnchor.constraint(equalToConstant: 44),
            soundButton.heightAnchor.constraint(equalToConstant: 44)
        ])
    }

    private func showSound(on: Bool) {
        soundButton.setImage(UIImage(systemName: on ? "speaker.wave.2.fill" : "speaker.slash.fill",
                                     withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .regular)), for: .normal)
        soundButton.accessibilityLabel = on ? "Turn sound off" : "Turn sound on"
    }

    // MARK: - Zoom chips

    /* The chips for the camera now in use (main): none for one lens.
       Kept while recording, as in Apple's camera. */
    private func showChips(_ zoom: CameraZoom, shown: Double) {
        chipZoom = zoom
        chipButtons.forEach { $0.removeFromSuperview() }
        chipButtons = zoom.chips.indices.map { (index: Int) -> UIButton in
            let chip = UIButton(type: .custom)
            chip.tag = index
            chip.backgroundColor = UIColor(white: 0.1, alpha: 0.6)
            chip.layer.cornerRadius = 19
            chip.titleLabel?.adjustsFontSizeToFitWidth = true
            chip.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                chip.widthAnchor.constraint(equalToConstant: 38),
                chip.heightAnchor.constraint(equalToConstant: 38)
            ])
            chip.addTarget(self, action: #selector(chipTapped(_:)), for: .touchUpInside)
            zoomChips.addArrangedSubview(chip)
            return chip
        }
        zoomChips.isHidden = chipButtons.isEmpty || reviewPlayer != nil
        showZoom(shown)
    }

    private func showZoom(_ shown: Double) {
        guard let zoom = chipZoom else { return }
        let selected = zoom.selected(shown: shown)
        for chip in chipButtons {
            let on = chip.tag == selected
            chip.setTitle(zoom.label(chip: chip.tag, shown: shown), for: .normal)
            chip.setTitleColor(on ? .systemYellow : .white, for: .normal)
            chip.titleLabel?.font = .systemFont(ofSize: on ? 14 : 12, weight: .semibold)
            chip.accessibilityLabel = "Zoom \(CameraZoom.text(zoom.chips[chip.tag]))×"
            chip.accessibilityTraits = on ? [.button, .selected] : .button
        }
    }

    @objc private func chipTapped(_ chip: UIButton) {
        guard let zoom = chipZoom, zoom.chips.indices.contains(chip.tag) else { return }
        let target = zoom.chips[chip.tag]
        showZoom(target)
        sessionQueue.async {
            guard let device = self.videoInput?.device, let zoom = self.cameraZoom,
                  (try? device.lockForConfiguration()) != nil else { return }
            // Glides there, as Apple's does (rate 8: doubling in an eighth of a second).
            device.ramp(toVideoZoomFactor: CGFloat(zoom.factor(shown: target)), withRate: 8)
            device.unlockForConfiguration()
        }
    }

    private func style(_ button: UIButton, title: String, action: Selector) {
        button.setTitle(title, for: .normal)
        button.setTitleColor(.white, for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 18)
        button.addTarget(self, action: action, for: .touchUpInside)
    }

    // MARK: - Capture session

    /* Recording starts: the microphone on (sessionQueue). Not before, as
       in Apple's Camera app: turning a microphone on is what makes other
       apps' sound stutter for a moment, so opening the camera (picture
       only) touches no sound at all. A refused microphone still records,
       silently. */
    private func micOn() {
        guard micInput == nil, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
              let mic = AVCaptureDevice.default(for: .audio),
              let input = try? AVCaptureDeviceInput(device: mic) else { return }
        MixingAudio.forRecording()
        // The sound hardware kept at the rate it's playing at, so the
        // microphone doesn't make it switch (the switch is the stutter).
        let audio = AVAudioSession.sharedInstance()
        try? audio.setPreferredSampleRate(audio.sampleRate)
        session.beginConfiguration()
        if session.canAddInput(input) {
            session.addInput(input)
            micInput = input
        }
        session.commitConfiguration()
    }

    // Recording over: the microphone off again (sessionQueue).
    private func micOff() {
        guard let input = micInput else { return }
        session.beginConfiguration()
        session.removeInput(input)
        session.commitConfiguration()
        micInput = nil
    }

    private func configureSession() -> Bool {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.automaticallyConfiguresApplicationAudioSession = false
        session.sessionPreset = session.canSetSessionPreset(.hd1920x1080) ? .hd1920x1080 : .high

        guard let camera = SetVideoCameraController.backCamera() ?? AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: camera),
              session.canAddInput(input) else { return false }
        session.addInput(input)
        videoInput = input
        // No microphone yet: it goes on only while recording (micOn).

        guard session.canAddOutput(movieOutput) else { return false }
        session.addOutput(movieOutput)
        movieOutput.maxRecordedDuration = CMTime(seconds: SetVideoCameraLimits.maxRecordingSeconds, preferredTimescale: 600)
        return true
    }

    /* The back camera with every lens it has, so the chips can switch
       between them: all three, ultra wide + main, main + telephoto, or the
       main lens alone. A camera of several lenses picks the lens for the
       zoom by itself (CameraZoom). */
    private static func backCamera() -> AVCaptureDevice? {
        for type in [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera] as [AVCaptureDevice.DeviceType] {
            if let device = AVCaptureDevice.default(type, for: .video, position: .back) { return device }
        }
        return nil
    }

    /* A camera just chosen (sessionQueue): its zoom at 1× (on a camera
       with an ultra wide its own factor 1 is 0.5×), and its chips. */
    private func startZoom(_ device: AVCaptureDevice) {
        let ultraWide = device.deviceType == .builtInTripleCamera || device.deviceType == .builtInDualWideCamera
        let zoom = CameraZoom(startsUltraWide: ultraWide,
                              switchOvers: device.virtualDeviceSwitchOverVideoZoomFactors.map { $0.doubleValue },
                              minFactor: Double(device.minAvailableVideoZoomFactor),
                              maxFactor: Double(device.activeFormat.videoMaxZoomFactor))
        cameraZoom = zoom
        if (try? device.lockForConfiguration()) != nil {
            device.videoZoomFactor = CGFloat(zoom.factor(shown: 1))
            device.unlockForConfiguration()
        }
        DispatchQueue.main.async { self.showChips(zoom, shown: 1) }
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
            self.micOn()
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
            let toBack = current.device.position == .front
            guard let device = toBack ? SetVideoCameraController.backCamera()
                    : AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front),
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
            if let device = self.videoInput?.device { self.startZoom(device) }
        }
    }

    @objc private func pinched(_ pinch: UIPinchGestureRecognizer) {
        let scale = pinch.scale
        let state = pinch.state
        sessionQueue.async {
            guard let device = self.videoInput?.device, let zoom = self.cameraZoom else { return }
            if state == .began { self.zoomAtPinchStart = device.videoZoomFactor }
            // Kept in range: 0.5× (or 1×) to 10× shown.
            let factor = zoom.factor(shown: zoom.shown(factor: Double(self.zoomAtPinchStart * scale)))
            guard (try? device.lockForConfiguration()) != nil else { return }
            device.videoZoomFactor = CGFloat(factor)
            device.unlockForConfiguration()
            DispatchQueue.main.async { self.showZoom(zoom.shown(factor: factor)) }
        }
    }

    /* The take starts muted, the music playing. Sound on: the camera stops
       first (its microphone can't run through endSolo turning the sound
       setup off later), then the music pauses and the take is heard.
       Sound off: the music comes back, the take plays on muted. */
    @objc private func soundTapped() {
        guard reviewPlayer != nil else { return }
        takeSound.toggle()
        let on = takeSound
        showSound(on: on)
        soundButton.isEnabled = false
        if !on { reviewPlayer?.isMuted = true }
        sessionQueue.async {
            if on {
                if self.session.isRunning { self.session.stopRunning() }
                self.captureStopped = true
                MixingAudio.soloForVideoSound()
            } else {
                MixingAudio.endSolo()
                MixingAudio.activate()
            }
            DispatchQueue.main.async {
                self.soundButton.isEnabled = true
                guard let player = self.reviewPlayer else { return }
                // Turning the setup off stopped the take too.
                if on { player.isMuted = false }
                player.play()
            }
        }
    }

    @objc private func retakeTapped() {
        stopReview()
        if let take = take { try? FileManager.default.removeItem(at: take) }
        take = nil
        let wasSound = takeSound
        takeSound = false
        showCapture()
        // The music back, and the camera on again if the sound stopped it.
        recordButton.isEnabled = false
        sessionQueue.async {
            if wasSound { MixingAudio.endSolo() }
            if self.captureStopped {
                self.session.startRunning()
                self.captureStopped = false
            }
            DispatchQueue.main.async { self.recordButton.isEnabled = true }
        }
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
        sessionQueue.async { self.micOff() }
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
        zoomChips.isHidden = chipButtons.isEmpty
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
        zoomChips.isHidden = true
        retakeButton.isHidden = false
        useButton.isHidden = false
        // Muted at first: the music keeps playing (soundTapped).
        player.isMuted = true
        takeSound = false
        showSound(on: false)
        soundButton.isHidden = false
        player.play()
    }

    private func stopReview() {
        soundButton.isHidden = true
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
        let wasSound = takeSound
        takeSound = false
        sessionQueue.async {
            // The take's sound paused the music: it comes back. Recorded:
            // back to play only, the one stall now rather than each time the
            // app is left later (MixingAudio).
            if self.session.isRunning { self.session.stopRunning() }
            if wasSound { MixingAudio.endSolo() }
            MixingAudio.doneRecording()
        }
        // Told once it has gone, so the trim screen can open straight after.
        dismiss(animated: true) { self.finish(outcome) }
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
