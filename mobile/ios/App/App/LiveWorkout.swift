import Foundation
import UIKit
import ActivityKit
import Capacitor

/* The Lock Screen card (Live Activity) for the workout in progress.
   frontend/src/utils/liveActivity.js calls it as the "LiveWorkout" plugin;
   the LiveWorkout extension draws the card ("Live Activity Plan.md").

   - show { workoutId, ...LiveWorkoutState, server? } → { shown }: the
     card for that workout, started if there's none (another workout's
     goes), updated if there is. false: before iOS 16.2, Live Activities
     turned off in Settings, or what was sent can't be shown. server
     { base, key }: where its rest goes, so the server can show Log set at
     the rest's end with the phone locked (LiveCardSync.swift).
   - end: every card of the app goes, at once.
   - takeRestMove → { endsAt, totalMs, from } or {}: the rest as the
     card's −15 / +15 left it (LiveCardIntents.swift), once; from is the
     end of the rest it moved (as sent). {} if not moved.
   - takeBrowsed → { exerciseId } or {}: the exercise the card's « / »
     left it on (LiveCardIntents.swift), once; {} if not browsed.
   - "changed" event: a card button was used, or the app is coming back
     on screen; the page then takes what's waiting straight away (it can't
     count on its own visibilitychange after the phone was locked).
   - "open" event { exerciseId }: the card (or its Log set) was tapped and
     opened the app (tsu2track://live?exercise=55, from SceneDelegate),
     kept until the page listens, as after a cold start. */
@objc(LiveWorkoutPlugin)
public class LiveWorkoutPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveWorkoutPlugin"
    public let jsName = "LiveWorkout"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeRestMove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeBrowsed", returnType: CAPPluginReturnPromise)
    ]

    // The instance the bridge made, for links arriving from SceneDelegate.
    private static weak var shared: LiveWorkoutPlugin?
    // A link that arrived before the plugin was made.
    private static var pendingExerciseId: Int?

    override public func load() {
        LiveWorkoutPlugin.shared = self
        let center = NotificationCenter.default
        for name in [Notification.Name.liveCardChanged, UIApplication.willEnterForegroundNotification] {
            center.addObserver(self, selector: #selector(cardChanged), name: name, object: nil)
        }
        if let id = LiveWorkoutPlugin.pendingExerciseId {
            LiveWorkoutPlugin.pendingExerciseId = nil
            tellOpened(id)
        }
    }

    @objc private func cardChanged() {
        notifyListeners("changed", data: [:])
    }

    /* SceneDelegate: a URL opened the app. True if it was the card's. */
    @discardableResult
    static func opened(_ url: URL) -> Bool {
        guard let id = LiveWorkoutLink.exerciseId(from: url) else { return false }
        if let plugin = shared {
            plugin.tellOpened(id)
        } else {
            pendingExerciseId = id
        }
        return true
    }

    private func tellOpened(_ id: Int) {
        notifyListeners("open", data: ["exerciseId": id], retainUntilConsumed: true)
    }

    @objc func show(_ call: CAPPluginCall) {
        guard let workoutId = (call.options["workoutId"] as? NSNumber)?.intValue,
              let state = LiveWorkoutState.from(call.options as? [String: Any] ?? [:]) else {
            call.resolve(["shown": false])
            return
        }
        guard #available(iOS 16.2, *) else {
            call.resolve(["shown": false])
            return
        }
        #if DEBUG
        let allowHttp = true    // a dev server
        #else
        let allowHttp = false
        #endif
        if let address = LiveCardAddress.from(call.options["server"], allowHttp: allowHttp) { LiveCardSync.remember(address) }
        Task {
            let shown = await LiveWorkoutCard.show(workoutId: workoutId, state: state)
            call.resolve(["shown": shown])
        }
    }

    @objc func takeRestMove(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *), let move = LiveRest.take() else {
            call.resolve([:])
            return
        }
        call.resolve(move)
    }

    @objc func takeBrowsed(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *), let id = LiveBrowse.take() else {
            call.resolve([:])
            return
        }
        call.resolve(["exerciseId": id])
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            call.resolve()
            return
        }
        // The workout's over: a move of its rest no longer counts.
        LiveRest.forget()
        LiveBrowse.forget()
        Task {
            await LiveWorkoutCard.endAll()
            call.resolve()
        }
    }
}

@available(iOS 16.2, *)
private enum LiveWorkoutCard {
    static func show(workoutId: Int, state: LiveWorkoutState) async -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        // Stale at the rest's end; the server then sends the ready look
        // (LiveCardSync), as iOS doesn't redraw it by itself.
        let content = ActivityContent(state: state, staleDate: state.restEndsAt)
        var current: Activity<LiveWorkoutAttributes>?
        for activity in Activity<LiveWorkoutAttributes>.activities {
            let alive = activity.activityState == .active || activity.activityState == .stale
            if alive && activity.attributes.workoutId == workoutId && current == nil {
                current = activity
            } else {
                // Another workout's, an extra one, or one already over.
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        if let activity = current {
            await activity.update(content)
            watch(activity)
            await LiveCardSync.send(activity)
            return true
        }
        let attributes = LiveWorkoutAttributes(workoutId: workoutId)
        // With a push address for the server's update; without, if iOS
        // won't give one (no push entitlement): the card still shows.
        let activity = (try? Activity.request(attributes: attributes, content: content, pushType: .token))
            ?? (try? Activity.request(attributes: attributes, content: content, pushType: nil))
        guard let started = activity else { return false }
        watch(started)
        await LiveCardSync.send(started)
        return true
    }

    // Cards whose push address is watched (once each, while the app runs).
    private static var watched = Set<String>()

    // iOS gives a card its push address after it starts, and may change it.
    private static func watch(_ activity: Activity<LiveWorkoutAttributes>) {
        guard !watched.contains(activity.id) else { return }
        watched.insert(activity.id)
        Task {
            for await _ in activity.pushTokenUpdates {
                await LiveCardSync.send(activity)
            }
        }
    }

    static func endAll() async {
        await LiveCardSync.end()
        for activity in Activity<LiveWorkoutAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
