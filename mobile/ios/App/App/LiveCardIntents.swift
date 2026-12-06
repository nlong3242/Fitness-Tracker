import Foundation
import ActivityKit
import AppIntents
import UserNotifications

/* The card's buttons (iOS 17: buttons on a Live Activity run App
   Intents). Compiled into the extension too, whose buttons name them, but
   iOS runs a LiveActivityIntent in the app (in the background, the web
   page asleep), so each leaves what it did for the web app to take when
   it's next on screen (LiveWorkout.swift takeRestMove / takeBrowsed).

   - −15 / +15 (LiveRestIntent): moves the card's rest and the "Rest's
     over" notification with it; the web app's rest timer takes the move
     (frontend/src/components/restTimer.js).
   - « / » (LiveBrowseIntent): the card shows the exercise before or
     after; the live page, if it's showing, goes to it too. */
extension Notification.Name {
    // A card button did something (LiveWorkout.swift tells the page).
    static let liveCardChanged = Notification.Name("LiveCardChanged")
}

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

@available(iOS 17.0, *)
struct LiveBrowseIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Show another exercise"
    static var description = IntentDescription("Shows the exercise before or after on the workout's card.")

    @Parameter(title: "Step")
    var step: Int

    init() {}

    init(step: Int) {
        self.step = step
    }

    func perform() async throws -> some IntentResult {
        await LiveBrowse.move(by: step)
        return .result()
    }
}

@available(iOS 16.2, *)
enum LiveBrowse {
    // The exercise the card was left on, for the web app.
    static let waitingKey = "liveWorkout.browsed"

    static func move(by step: Int) async {
        for activity in Activity<LiveWorkoutAttributes>.activities {
            guard activity.activityState == .active || activity.activityState == .stale,
                  let moved = activity.content.state.browsing(by: step) else { continue }
            await activity.update(ActivityContent(state: moved, staleDate: moved.restEndsAt))
            await LiveCardSync.send(activity)
            UserDefaults.standard.set(moved.exerciseId, forKey: waitingKey)
            NotificationCenter.default.post(name: .liveCardChanged, object: nil)
            return
        }
    }

    // The exercise the card was left on, once, or nil.
    static func take() -> Int? {
        let defaults = UserDefaults.standard
        let id = defaults.integer(forKey: waitingKey)
        defaults.removeObject(forKey: waitingKey)
        return id > 0 ? id : nil
    }

    static func forget() {
        UserDefaults.standard.removeObject(forKey: waitingKey)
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
            // The server sends Log set at the new end (or none, if it's over).
            await LiveCardSync.send(activity)
            let earlier = UserDefaults.standard.dictionary(forKey: waitingKey) as? [String: Double]
            UserDefaults.standard.set(move.forWebApp(from: end, after: earlier), forKey: waitingKey)
            await moveNotification(to: move.state.restEndsAt)
            NotificationCenter.default.post(name: .liveCardChanged, object: nil)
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
