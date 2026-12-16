import Foundation
import ActivityKit

/* The Live Activity for the workout in progress, shared by the app (which
   starts and updates it: LiveWorkout.swift) and the LiveWorkout extension
   (which draws it). What it shows changes (LiveWorkoutState, in Logic/);
   which workout it's for doesn't: another workout gets a new card. */
@available(iOS 16.1, *)
struct LiveWorkoutAttributes: ActivityAttributes {
    typealias ContentState = LiveWorkoutState
    var workoutId: Int
}

// A card that is still showing (stale is still showing: its rest is over).
// iOS 16.2: .stale is newer than Activity itself.
@available(iOS 16.2, *)
extension Activity {
    var isAlive: Bool {
        return activityState == .active || activityState == .stale
    }
}

/* What the card is given for a state: stale at the rest's end, when the
   server sends the ready look (LiveCardSync), as iOS doesn't redraw it by
   itself. */
@available(iOS 16.2, *)
extension LiveWorkoutState {
    var cardContent: ActivityContent<LiveWorkoutState> {
        return ActivityContent(state: self, staleDate: restEndsAt)
    }
}
