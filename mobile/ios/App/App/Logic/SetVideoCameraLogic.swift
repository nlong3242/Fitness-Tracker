import Foundation

/* The parts of the set video camera screen (SetVideoCamera.swift) that
   need no camera, so `swift test` can check them on a Mac. */

/* The elapsed time over the camera while recording, as Apple's camera
   shows it: "00:00", "01:05", and hours only past one ("1:02:03"). */
public enum RecordingClock {
    public static func text(seconds: Double) -> String {
        let total = max(0, Int(seconds.isFinite ? seconds : 0))
        let h = total / 3600, m = (total % 3600) / 60, s = total % 60
        if h > 0 { return String(format: "%d:%02d:%02d", h, m, s) }
        return String(format: "%02d:%02d", m, s)
    }
}

/* Which way up the recording is saved. The camera screen itself stays
   upright (portrait), so the video takes the way the phone is held when
   recording starts, as Apple's camera does.

   The angle is the one AVCaptureConnection.videoRotationAngle wants:
   portrait 90, phone turned with its top to the left ("landscapeLeft" in
   UIDeviceOrientation) 0, to the right 180, upside down 270. Face up or
   down, or not known, keep the last way it was held. */
public enum CameraTurn: Equatable {
    case portrait, portraitUpsideDown, landscapeLeft, landscapeRight, flatOrUnknown

    public static func angle(for turn: CameraTurn, last: Double = 90) -> Double {
        switch turn {
        case .portrait: return 90
        case .landscapeLeft: return 0
        case .landscapeRight: return 180
        case .portraitUpsideDown: return 270
        case .flatOrUnknown: return last
        }
    }
}

/* The longest recording: the trim screen keeps at most 2:00 of it
   (SetVideoExportPlan.maxSeconds), so this only leaves room for a long
   get-ready and a slow walk back to the phone. */
public enum SetVideoCameraLimits {
    public static let maxRecordingSeconds: Double = 10 * 60
}
