import UIKit
import AVFoundation
import AVKit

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
