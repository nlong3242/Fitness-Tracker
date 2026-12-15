import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        // Capacitor's screen plus the app's own plugins (AppViewController, below).
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        // Opened from a Home Screen quick action.
        if let item = connectionOptions.shortcutItem { _ = handleShortcut(item) }
        // Opened from the workout's Lock Screen card (LiveWorkout.swift).
        for context in connectionOptions.urlContexts { LiveWorkoutPlugin.opened(context.url) }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        completionHandler(handleShortcut(shortcutItem))
    }

    /* Long-press the app icon › "Unblock all apps now" (Info.plist
       UIApplicationShortcutItems): the workout block is lifted until the
       workout ends (WorkoutFocus.swift FocusStore.pause). The app opens
       as well, as quick actions do. */
    private func handleShortcut(_ item: UIApplicationShortcutItem) -> Bool {
        guard item.type == "com.tsu2track.app.unblock" else { return false }
        if #available(iOS 16.0, *) { FocusStore.pause() }
        return true
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        // The workout's Lock Screen card, tapped while the app was running.
        for context in URLContexts { LiveWorkoutPlugin.opened(context.url) }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/* The app's screen: Capacitor's own, plus the plugins that live in the app
   itself (an npm plugin registers on its own; these are registered here). */
class AppViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkoutFocusPlugin())
        bridge?.registerPluginInstance(RemindersPlugin())
        bridge?.registerPluginInstance(SetVideoPlugin())
        bridge?.registerPluginInstance(LiveWorkoutPlugin())
    }
}
