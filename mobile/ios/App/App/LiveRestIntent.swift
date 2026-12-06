import Foundation
import ActivityKit
import AppIntents
import UserNotifications

/* The card's −15 / +15 (iOS 17: buttons on a Live Activity run App
   Intents). Compiled into the extension too, whose buttons name it, but
   iOS runs a LiveActivityIntent in the app (in the background, the web
   page asleep): it moves the card's rest, moves the "Rest's over"
   notification with it, and leaves the move for the web app's rest timer
   to take when it's next on screen (LiveWorkout.swift takeRestMove;
   frontend/src/components/restTimer.js). */
@available(iOS 17.0, *)
struct LiveRestIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Change the rest"
    static var description = IntentDescription("Moves the rest of the workout in progress.")

    @Parameter(title: "Seconds")
    var seconds: Int

    init() {}

    init(seconds: Int) {
        self.seconds = seconds
    }

    func perform() async throws -> some IntentResult {
        await LiveRest.move(by: seconds)
        return .result()
    }
}

@available(iOS 16.2, *)
enum LiveRest {
    // The move waiting for the web app, in the app's UserDefaults.
    static let waitingKey = "liveWorkout.restMove"
    // Reminders.swift's id for "Rest's over" (restTimer.js remindRestOver).
    static let notificationId = "rest"

    static func move(by seconds: Int) async {
        let now = Date()
        for activity in Activity<LiveWorkoutAttributes>.activities {
            guard activity.activityState == .active || activity.activityState == .stale,
                  let end = activity.content.state.restEndsAt,
                  let move = activity.content.state.movingRest(by: seconds, at: now) else { continue }
            await activity.update(ActivityContent(state: move.state, staleDate: move.state.restEndsAt))
            let earlier = UserDefaults.standard.dictionary(forKey: waitingKey) as? [String: Double]
            UserDefaults.standard.set(move.forWebApp(from: end, after: earlier), forKey: waitingKey)
            await moveNotification(to: move.state.restEndsAt)
            return
        }
    }

    /* The pending "Rest's over" goes to the new end (its text kept), or
       away once the rest is over. None pending (notifications off): none. */
    private static func moveNotification(to end: Date?) async {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests()
        guard let old = pending.first(where: { $0.identifier == notificationId }) else { return }
        center.removePendingNotificationRequests(withIdentifiers: [notificationId])
        guard let end = end, end.timeIntervalSinceNow >= 1 else { return }
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: end.timeIntervalSinceNow, repeats: false)
        try? await center.add(UNNotificationRequest(identifier: notificationId, content: old.content, trigger: trigger))
    }

    // The move left for the web app, once: { endsAt, totalMs, from } or nil.
    static func take() -> [String: Double]? {
        let defaults = UserDefaults.standard
        guard let move = defaults.dictionary(forKey: waitingKey) as? [String: Double] else { return nil }
        defaults.removeObject(forKey: waitingKey)
        return move
    }

    // A new rest or none, from the web app: an older move no longer counts.
    static func forget() {
        UserDefaults.standard.removeObject(forKey: waitingKey)
    }
}
