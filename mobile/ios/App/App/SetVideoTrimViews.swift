import UIKit
import AVFoundation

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
