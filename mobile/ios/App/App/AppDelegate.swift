import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // No "Undo Typing" panel when the phone shakes: in the gym it
        // shakes all the time (racking a bar, the phone in a pocket).
        application.applicationSupportsShakeToEdit = false
        // Sound that mixes with other apps', set once (SetVideoCamera.swift).
        MixingAudio.prepare()
        return true
    }

    // Set video uploads finished while the app was closed: iOS relaunches it
    // in the background to hear about them (SetVideoTransfers.swift).
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                     completionHandler: @escaping () -> Void) {
        guard identifier == SetVideoTransfers.sessionId else {
            completionHandler()
            return
        }
        SetVideoTransfers.shared.backgroundDone = completionHandler
        SetVideoTransfers.shared.connect()
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
