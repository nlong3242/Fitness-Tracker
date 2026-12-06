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
