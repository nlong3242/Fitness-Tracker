import Foundation
import UIKit
import Capacitor
import UserNotifications

/* Notifications the phone shows by itself at a set time (local, no
   server): rest over, apps unblocked, a workout about to auto-end.
   frontend/src/utils/reminders.js calls it as the "Reminders" plugin.
   iOS only shows them while the app isn't on screen (willPresent asks for
   nothing), which is when they're needed: on screen, the app shows the
   same thing itself.

   Tapping one opens the app and sends JS a "tapped" event { id } (the
   notification's id: "rest", "idle", "focus-end"). Kept until JS listens,
   so a tap that cold-starts the app still arrives once the page has loaded
   (reminders.js onReminderTapped). Capacitor's NotificationRouter is the
   notification centre's delegate and hands local notifications here.

   - status → { status }: "granted", "denied" or "prompt" (not asked yet).
   - request → { granted }: Apple's permission question (only ever asked
     once; after that it answers straight away).
   - openSettings: the app's page in iPhone Settings, where a permission
     refused before can be turned on (iOS asks only once).
   - schedule { id, at (ms since 1970), title, body }: one notification;
     the same id again replaces it. A time already past is skipped.
   - cancel { ids }: those not yet shown don't come.
   - haptic: the "done" tap (iOS's success haptic), for what the app
     shows on screen in place of a notification: the Rest's over pop-up. */
@objc(RemindersPlugin)
public class RemindersPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "RemindersPlugin"
    public let jsName = "Reminders"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        bridge?.notificationRouter.localNotificationHandler = self
    }

    // On screen: not shown (the app says it itself).
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        return []
    }

    // Tapped (not swiped away): tell JS which one.
    public func didReceive(response: UNNotificationResponse) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        notifyListeners("tapped", data: ["id": response.notification.request.identifier], retainUntilConsumed: true)
    }

    @objc func haptic(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            call.resolve()
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .notDetermined: call.resolve(["status": "prompt"])
            case .denied: call.resolve(["status": "denied"])
            default: call.resolve(["status": "granted"])
            }
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            call.resolve(["granted": granted])
        }
    }

    @objc func schedule(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let at = call.getDouble("at") else {
            call.reject("id and at are needed")
            return
        }
        let seconds = at / 1000 - Date().timeIntervalSince1970
        guard seconds >= 1 else {
            call.resolve()
            return
        }
        let content = UNMutableNotificationContent()
        content.title = call.getString("title") ?? ""
        content.body = call.getString("body") ?? ""
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) { _ in
            call.resolve()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
        call.resolve()
    }
}
