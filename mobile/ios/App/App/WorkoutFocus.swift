import UIKit
import SwiftUI
import Capacitor
import FamilyControls
import ManagedSettings

/* Block apps during workouts (frontend/src/utils/focus.js calls it as the
   "WorkoutFocus" plugin through Capacitor.nativePromise).

   Screen Time's own API: with the person's permission (Face ID or passcode,
   FamilyControls .individual), the app shields every app except the ones
   they ticked in Apple's app picker. The app is never told which apps
   those are: the picker hands back opaque tokens, kept here (UserDefaults)
   and given back to the shield. Phone stays usable whatever is shielded.

   Methods (all resolve; failures come back as authorized false etc.):
   - status → { available, authorized, allowedCount, blocking }
   - authorize → { authorized }: Apple's permission sheet (once; after that
     it answers straight away).
   - pickAllowedApps → { allowedCount, saved }: Apple's picker, as a sheet.
     Cancel keeps the old list (saved false).
   - block: shield everything but the allowed apps, until unblock.
   - unblock: lift it.
   The shield outlives the app (iOS keeps it after the app closes or is
   killed), which is the point; focus.js lifts it whenever the app is
   open with no workout in progress, so opening the app always gets
   someone out.

   iOS 16+ (FamilyControls for oneself); on 15, available is false. Needs
   the com.apple.developer.family-controls entitlement (App.entitlements)
   and Family Controls ticked on the App ID. */

@objc(WorkoutFocusPlugin)
public class WorkoutFocusPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkoutFocusPlugin"
    public let jsName = "WorkoutFocus"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickAllowedApps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "block", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unblock", returnType: CAPPluginReturnPromise)
    ]

    @objc func status(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve(["available": false, "authorized": false, "allowedCount": 0, "blocking": false])
            return
        }
        DispatchQueue.main.async {
            call.resolve([
                "available": true,
                "authorized": FocusStore.authorized,
                "allowedCount": FocusStore.selection().applicationTokens.count,
                "blocking": FocusStore.blocking
            ])
        }
    }

    @objc func authorize(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve(["authorized": false])
            return
        }
        Task { @MainActor in
            do {
                try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            } catch {
                // Declined, or Screen Time is off / restricted: not authorized.
            }
            call.resolve(["authorized": FocusStore.authorized])
        }
    }

    @objc func pickAllowedApps(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve(["allowedCount": 0, "saved": false])
            return
        }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.resolve(["allowedCount": FocusStore.selection().applicationTokens.count, "saved": false])
                return
            }
            var sheet: UIViewController?
            let picker = AllowedAppsPicker(selection: FocusStore.selection()) { picked in
                if let picked = picked {
                    FocusStore.save(picked)
                    // Changed mid-workout: the shield follows the new list.
                    if FocusStore.blocking { FocusStore.block() }
                }
                sheet?.dismiss(animated: true)
                call.resolve(["allowedCount": FocusStore.selection().applicationTokens.count, "saved": picked != nil])
            }
            let host = UIHostingController(rootView: picker)
            // Only Cancel or Done close it, so the call always gets its answer.
            host.isModalInPresentation = true
            sheet = host
            presenter.present(host, animated: true)
        }
    }

    @objc func block(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve()
            return
        }
        DispatchQueue.main.async {
            if FocusStore.authorized { FocusStore.block() }
            call.resolve(["blocking": FocusStore.blocking])
        }
    }

    @objc func unblock(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve()
            return
        }
        DispatchQueue.main.async {
            FocusStore.unblock()
            call.resolve(["blocking": false])
        }
    }
}

@available(iOS 16.0, *)
enum FocusStore {
    // A store of its own, so lifting the shield never touches anything else.
    static let store = ManagedSettingsStore(named: ManagedSettingsStore.Name("workoutFocus"))
    private static let selectionKey = "workoutFocus.allowedApps"
    private static let blockingKey = "workoutFocus.blocking"

    static var authorized: Bool {
        AuthorizationCenter.shared.authorizationStatus == .approved
    }

    static var blocking: Bool {
        UserDefaults.standard.bool(forKey: blockingKey)
    }

    static func selection() -> FamilyActivitySelection {
        guard let data = UserDefaults.standard.data(forKey: selectionKey),
              let saved = try? JSONDecoder().decode(FamilyActivitySelection.self, from: data) else {
            // A whole category ticked in the picker counts as its apps.
            return FamilyActivitySelection(includeEntireCategory: true)
        }
        return saved
    }

    static func save(_ selection: FamilyActivitySelection) {
        if let data = try? JSONEncoder().encode(selection) {
            UserDefaults.standard.set(data, forKey: selectionKey)
        }
    }

    static func block() {
        store.shield.applicationCategories = .all(except: selection().applicationTokens)
        UserDefaults.standard.set(true, forKey: blockingKey)
    }

    static func unblock() {
        store.clearAllSettings()
        UserDefaults.standard.set(false, forKey: blockingKey)
    }
}

// Apple's picker in a sheet with Cancel and Done.
@available(iOS 16.0, *)
struct AllowedAppsPicker: View {
    @State private var selection: FamilyActivitySelection
    private let onDone: (FamilyActivitySelection?) -> Void

    init(selection: FamilyActivitySelection, onDone: @escaping (FamilyActivitySelection?) -> Void) {
        _selection = State(initialValue: selection)
        self.onDone = onDone
    }

    var body: some View {
        NavigationView {
            FamilyActivityPicker(
                headerText: "Tick the apps you want during a workout, like Messages, Clock, Camera and Health. Everything else is blocked until you finish.",
                footerText: "Phone always works.",
                selection: $selection
            )
            .navigationTitle("Allowed apps")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { onDone(nil) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { onDone(selection) }
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}

/* The app's screen: Capacitor's own, plus the plugins that live in the app
   itself (an npm plugin registers on its own; these are registered here). */
class AppViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkoutFocusPlugin())
    }
}
