import DeviceActivity
import ManagedSettings

/* Lifts the workout block when its time is up, with the app closed or not
   (the app extension iOS runs for DeviceActivity; it has no screen).
   WorkoutFocus.swift's FocusStore.block(endsAt:) asks iOS to watch the
   "workoutFocus" activity until the block's end; when that interval ends,
   iOS wakes this and the app's own store of settings is cleared, the same
   store the app shields with. The "Apps unblocked" notification is the
   app's own (scheduled for the same moment), and the app sees the time is
   up the next time it opens. */
class FocusMonitorExtension: DeviceActivityMonitor {
    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        guard activity == DeviceActivityName("workoutFocus") else { return }
        ManagedSettingsStore(named: ManagedSettingsStore.Name("workoutFocus")).clearAllSettings()
    }
}
