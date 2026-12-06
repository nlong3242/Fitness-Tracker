import UIKit
import CoreText
import SwiftUI
import Capacitor
import FamilyControls
import ManagedSettings
import DeviceActivity
import UserNotifications

/* Block apps during workouts (frontend/src/utils/focus.js calls it as the
   "WorkoutFocus" plugin through Capacitor.nativePromise).

   Screen Time's own API: with the person's permission (Face ID or passcode,
   FamilyControls .individual), the app shields every app except the ones
   they ticked in Apple's app picker. The app is never told which apps
   those are: the picker hands back opaque tokens, kept here (UserDefaults)
   and given back to the shield. Phone stays usable whatever is shielded.

   Methods (all resolve; failures come back as authorized false etc.):
   - status → { available, authorized, denied, allowedCount, blocking, paused }
     (denied: Screen Time permission refused, as opposed to not asked)
   - authorize → { authorized }: Apple's permission sheet (once; after that
     it answers straight away).
   - pickAllowedApps → { allowedCount, saved }: the Allowed apps sheet
     (AllowedAppsSheet): each allowed app's icon and name, drawn by iOS
     (the app itself never learns which apps they are), "3 / 5", and
     Add / Remove for Apple's picker, which takes at most
     FocusStore.maxAllowed apps (its Done waits until it's that many or
     fewer). Opens straight on the picker while none are picked. Resolves
     when the sheet's Done closes it.
   What iOS never blocks anyway (checked on a phone, 2026-11-30): Phone,
   Messages, FaceTime, Settings, Clock, Health, Wallet, Maps, Safari, and
   this app; they don't need picking.
   - block { endsAt (ms) }: shield everything but the allowed apps, until
     unblock, or endsAt: iOS then runs the FocusMonitor extension, which
     lifts it with the app closed. Not while paused.
   - unblock: lift it (and end a pause).
   - pause: lift it until the workout ends: the next unblock, which the
     app sends when no workout is in progress. Also the Home Screen quick
     action "Unblock all apps now" (SceneDelegate.swift), the way out
     without opening the app.
   The shield outlives the app (iOS keeps it after the app closes or is
   killed), which is the point; focus.js lifts it whenever the app is
   open with no workout in progress, or once its time is up, so opening
   the app always gets someone out too.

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
        CAPPluginMethod(name: "unblock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise)
    ]

    @objc func status(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve(["available": false, "authorized": false, "denied": false, "allowedCount": 0, "blocking": false, "paused": false])
            return
        }
        DispatchQueue.main.async {
            call.resolve([
                "available": true,
                "authorized": FocusStore.authorized,
                "denied": AuthorizationCenter.shared.authorizationStatus == .denied,
                "allowedCount": FocusStore.selection().applicationTokens.count,
                "blocking": FocusStore.blocking,
                "paused": FocusStore.paused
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
            let allowed = AllowedAppsSheet {
                sheet?.dismiss(animated: true)
                call.resolve(["allowedCount": FocusStore.selection().applicationTokens.count, "saved": true])
            }
            let host = UIHostingController(rootView: allowed)
            // Only Done closes it, so the call always gets its answer.
            host.isModalInPresentation = true
            // The app's own colours, whatever the phone's dark mode.
            host.overrideUserInterfaceStyle = .light
            sheet = host
            presenter.present(host, animated: true)
        }
    }

    @objc func block(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve()
            return
        }
        let endsAt = call.getDouble("endsAt").map { Date(timeIntervalSince1970: $0 / 1000) }
        DispatchQueue.main.async {
            if FocusStore.authorized { FocusStore.block(endsAt: endsAt) }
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

    @objc func pause(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else {
            call.resolve()
            return
        }
        DispatchQueue.main.async {
            FocusStore.pause()
            call.resolve(["blocking": false, "paused": true])
        }
    }
}

@available(iOS 16.0, *)
enum FocusStore {
    // The apps someone may keep during a workout, beyond what iOS never
    // blocks: few, so they choose what really matters.
    static let maxAllowed = 5
    // Under both lists of allowed apps: iOS never blocks these.
    static let alwaysAllowedNote = "Phone, Messages, Clock, Health and Settings always work."

    // A store of its own, so lifting the shield never touches anything else.
    static let store = ManagedSettingsStore(named: ManagedSettingsStore.Name("workoutFocus"))
    private static let selectionKey = "workoutFocus.allowedApps"
    private static let blockingKey = "workoutFocus.blocking"
    private static let pausedKey = "workoutFocus.paused"
    private static let endsAtKey = "workoutFocus.endsAt"
    // Watched by the FocusMonitor extension, which lifts the block when it ends.
    static let activity = DeviceActivityName("workoutFocus")
    // The app's "Apps unblocked" notification (utils/focus.js), not to come
    // once the block was lifted early.
    static let endNotification = "focus-end"

    static var authorized: Bool {
        AuthorizationCenter.shared.authorizationStatus == .approved
    }

    static var blocking: Bool {
        UserDefaults.standard.bool(forKey: blockingKey)
    }

    static var paused: Bool {
        UserDefaults.standard.bool(forKey: pausedKey)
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

    /* endsAt: when iOS lifts it by itself (nil: keep the one set before).
       Sent again on every sync, so the watch is only set again when the
       end changes. */
    static func block(endsAt: Date? = nil) {
        if paused { return }
        store.shield.applicationCategories = .all(except: selection().applicationTokens)
        UserDefaults.standard.set(true, forKey: blockingKey)
        guard let endsAt = endsAt else { return }
        let ms = endsAt.timeIntervalSince1970 * 1000
        if UserDefaults.standard.double(forKey: endsAtKey) == ms { return }
        UserDefaults.standard.set(ms, forKey: endsAtKey)
        watchUntil(endsAt)
    }

    static func unblock() {
        clear()
        UserDefaults.standard.set(false, forKey: pausedKey)
    }

    // Lifted until the workout ends (the app's next unblock).
    static func pause() {
        clear()
        UserDefaults.standard.set(true, forKey: pausedKey)
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [endNotification])
    }

    private static func clear() {
        store.clearAllSettings()
        UserDefaults.standard.set(false, forKey: blockingKey)
        UserDefaults.standard.removeObject(forKey: endsAtKey)
        DeviceActivityCenter().stopMonitoring([activity])
    }

    /* iOS's watch from now until endsAt; when it ends, FocusMonitor lifts
       the block. A watch is at least 15 minutes long, so a nearer end
       starts it earlier (already begun). If iOS refuses, the app still
       lifts the block when it next opens past the end. */
    private static func watchUntil(_ endsAt: Date) {
        let center = DeviceActivityCenter()
        center.stopMonitoring([activity])
        let start = min(Date(), endsAt.addingTimeInterval(-16 * 60))
        let parts: Set<Calendar.Component> = [.year, .month, .day, .hour, .minute, .second]
        let schedule = DeviceActivitySchedule(
            intervalStart: Calendar.current.dateComponents(parts, from: start),
            intervalEnd: Calendar.current.dateComponents(parts, from: endsAt),
            repeats: false
        )
        try? center.startMonitoring(activity, during: schedule)
    }
}

// The app's colours and pixel font (frontend/styles/base/variables.css).
private enum Theme {
    /* Jersey 10 (SIL Open Font License, Google Fonts), the font all of the
       app's pages use: Jersey10-Regular.ttf, made from the app's
       fonts/jersey10-latin.woff2, bundled here and registered once. If it
       couldn't be, Font.custom falls back to the system font. */
    private static let registered: Bool = {
        guard let url = Bundle.main.url(forResource: "Jersey10-Regular", withExtension: "ttf") else { return false }
        return CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }()

    // Sizes as on the app's pages (18 px body text in Jersey 10).
    static func pixel(_ size: CGFloat) -> Font {
        _ = registered
        return Font.custom("Jersey10-Regular", size: size)
    }

    static let bg = Color(hex: 0xF4E9D8)
    static let surface = Color(hex: 0xFBF5EA)
    static let text = Color(hex: 0x3B2723)
    static let muted = Color(hex: 0x7E6359)
    static let frame = Color(hex: 0x3B2723)
    static let action = Color(hex: 0x8DB27A)
}

private extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255)
    }
}

// A green button with the app's dark outline; pressed, it dims.
private struct ActionButtonStyle: ButtonStyle {
    var compact = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.pixel(compact ? 20 : 24))
            .foregroundColor(Theme.text)
            .padding(.horizontal, compact ? 14 : 0)
            .padding(.vertical, compact ? 8 : 14)
            .frame(maxWidth: compact ? nil : .infinity)
            .background(RoundedRectangle(cornerRadius: 10).fill(Theme.action))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.frame, lineWidth: 2))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/* What stays open during a workout: each allowed app as a card with its
   icon and name (Label(token): iOS draws them), how many of the most,
   Add / Remove for Apple's picker, and Done. */
@available(iOS 16.0, *)
struct AllowedAppsSheet: View {
    @State private var selection: FamilyActivitySelection
    @State private var apps: [ApplicationToken]
    @State private var picking = false
    private let onDone: () -> Void

    init(onDone: @escaping () -> Void) {
        // The saved choice, read once for both.
        let saved = FocusStore.selection()
        _selection = State(initialValue: saved)
        _apps = State(initialValue: Array(saved.applicationTokens))
        self.onDone = onDone
    }

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 6) {
                Text("Allowed apps")
                    .font(Theme.pixel(34))
                    .foregroundColor(Theme.text)
                Text("These stay open during a workout. Everything else is blocked until you finish.")
                    .font(Theme.pixel(19))
                    .foregroundColor(Theme.muted)
                    .multilineTextAlignment(.center)
            }
            .padding(.top, 28)
            .padding(.horizontal, 24)

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Apps allowed")
                    .font(Theme.pixel(24))
                    .foregroundColor(Theme.text)
                Text("\(apps.count) / \(FocusStore.maxAllowed)")
                    .font(Theme.pixel(19))
                    .foregroundColor(Theme.muted)
                Spacer()
                Button("Add / Remove") { picking = true }
                    .buttonStyle(ActionButtonStyle(compact: true))
            }
            .padding(.horizontal, 20)
            .padding(.top, 22)
            .padding(.bottom, 12)

            ScrollView {
                VStack(spacing: 10) {
                    if apps.isEmpty {
                        Text("None yet. Tap Add / Remove to pick up to \(FocusStore.maxAllowed).")
                            .font(Theme.pixel(19))
                            .foregroundColor(Theme.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 8)
                    }
                    ForEach(apps, id: \.self) { token in
                        Label(token)
                            .labelStyle(.titleAndIcon)
                            .font(.body)
                            .foregroundColor(Theme.text)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 16)
                            .frame(minHeight: 56)
                            .background(RoundedRectangle(cornerRadius: 10).fill(Theme.surface))
                            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.frame, lineWidth: 2))
                    }
                    Text(FocusStore.alwaysAllowedNote)
                        .font(Theme.pixel(17))
                        .foregroundColor(Theme.muted)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 6)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 2)
            }

            Button("Done", action: onDone)
                .buttonStyle(ActionButtonStyle())
                .padding(.horizontal, 20)
                .padding(.top, 12)
                .padding(.bottom, 20)
        }
        .background(Theme.bg.ignoresSafeArea())
        .sheet(isPresented: $picking) {
            AllowedAppsPicker(selection: selection) { picked in
                if let picked = picked {
                    FocusStore.save(picked)
                    // Changed mid-workout: the shield follows the new list.
                    if FocusStore.blocking { FocusStore.block() }
                    selection = picked
                    apps = Array(picked.applicationTokens)
                }
                picking = false
            }
            .interactiveDismissDisabled()
        }
        .onAppear {
            // Nothing picked yet: straight to the picker, once this sheet is up.
            if apps.isEmpty {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { picking = true }
            }
        }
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

    private var count: Int { selection.applicationTokens.count }
    private var tooMany: Bool { count > FocusStore.maxAllowed }

    var body: some View {
        NavigationView {
            FamilyActivityPicker(
                headerText: "Pick up to \(FocusStore.maxAllowed) apps to keep during a workout. Everything else is blocked until you finish.",
                footerText: FocusStore.alwaysAllowedNote,
                selection: $selection
            )
            .navigationTitle("Allowed apps \(count)/\(FocusStore.maxAllowed)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { onDone(nil) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    // More than allowed (a whole category counts as all its
                    // apps): untick some first.
                    Button("Done") { onDone(selection) }
                        .disabled(tooMany)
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
        bridge?.registerPluginInstance(RemindersPlugin())
        bridge?.registerPluginInstance(SetVideoPlugin())
        bridge?.registerPluginInstance(LiveWorkoutPlugin())
    }
}
