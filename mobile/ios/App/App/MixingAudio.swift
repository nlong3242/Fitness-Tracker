import AVFoundation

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
