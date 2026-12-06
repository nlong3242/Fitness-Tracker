import WidgetKit
import SwiftUI
import ActivityKit
import CoreText

/* The Lock Screen card and Dynamic Island for the workout in progress
   (design B2 in "Live Activity Plan.md"; the app starts and updates it:
   App/LiveWorkout.swift). What it says comes from LiveWorkoutState
   (App/Logic/LiveWorkoutState.swift, compiled in here too).

   Resting, the bar and the time count down by themselves (iOS runs them
   from the rest's end time). Tapping the card or Log set opens the app on
   the exercise (tsu2track://live?exercise=55). */
@main
struct LiveWorkoutBundle: WidgetBundle {
    var body: some Widget {
        LiveWorkoutWidget()
    }
}

struct LiveWorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveWorkoutAttributes.self) { context in
            LockScreenCard(state: context.state)
                .activityBackgroundTint(Look.surface)
                .activitySystemActionForegroundColor(Look.text)
                .widgetURL(context.state.link)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                // Beside the camera: the workout, and where in it.
                DynamicIslandExpandedRegion(.leading) {
                    Text(s.workoutName).font(Look.pixel(16)).foregroundColor(Look.sage)
                        .lineLimit(1).padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(s.islandHead(at: Date())).font(Look.pixel(16)).foregroundColor(Look.islandMuted)
                        .lineLimit(1).padding(.trailing, 6)
                }
                // Under it, the Lock Screen card in white on black.
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        Strip(marks: s.segments, dark: true)
                        ExerciseRow(state: s, size: 22, dark: true)
                        SetLine(state: s, dark: true)
                        Footer(state: s, dark: true)
                    }
                    .padding(.horizontal, 4)
                    .padding(.bottom, 4)
                }
            } compactLeading: {
                SetChip(text: s.setChip, ready: !s.resting(at: Date()))
            } compactTrailing: {
                // Resting, the time left; ready, the exercise in a word.
                if let start = s.restStartedAt, let end = s.restEndsAt, end > Date() {
                    Text(timerInterval: start...end, countsDown: true)
                        .font(Look.pixel(17)).foregroundColor(Look.sage)
                        .monospacedDigit().multilineTextAlignment(.trailing).frame(width: 44)
                } else {
                    Text(s.shortName).font(Look.pixel(17)).foregroundColor(.white).lineLimit(1)
                        .frame(maxWidth: 64)
                }
            } minimal: {
                // Sharing the island: a ring draining with the rest, else the set.
                if let start = s.restStartedAt, let end = s.restEndsAt, end > Date() {
                    ProgressView(timerInterval: start...end, countsDown: true, label: { EmptyView() },
                                 currentValueLabel: { EmptyView() })
                        .progressViewStyle(.circular)
                        .tint(Look.sage)
                } else {
                    SetChip(text: s.setChip, ready: true)
                }
            }
            .widgetURL(s.link)
            .keylineTint(Look.sage)
        }
    }
}

// MARK: - The Lock Screen card

private struct LockScreenCard: View {
    let state: LiveWorkoutState

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Strip(marks: state.segments, dark: false)
            HStack {
                Text(state.workoutName).foregroundColor(Look.sageText).lineLimit(1)
                Spacer(minLength: 8)
                Text(state.head(at: Date())).foregroundColor(Look.muted).lineLimit(1)
            }
            .font(Look.pixel(15))
            ExerciseRow(state: state, size: 28, dark: false)
            SetLine(state: state, dark: false)
            DashedLine().stroke(Look.frameSoft, style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
                .frame(height: 2).padding(.vertical, 2)
            Footer(state: state, dark: false)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }
}

/* The exercise's name, between « and » (iOS 17: LiveBrowseIntent, run in
   the app), which show the exercise before or after; dimmed at either end.
   No buttons before iOS 17, or without the list of exercises. */
private struct ExerciseRow: View {
    let state: LiveWorkoutState
    let size: CGFloat
    let dark: Bool

    var body: some View {
        HStack(spacing: 6) {
            if browsable { BrowseButton(step: -1, on: state.canGoBack, dark: dark) }
            Text(state.exerciseName)
                .font(Look.pixel(size)).foregroundColor(dark ? .white : Look.text)
                .lineLimit(1).minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity, alignment: browsable ? .center : .leading)
            if browsable { BrowseButton(step: 1, on: state.canGoOn, dark: dark) }
        }
    }

    private var browsable: Bool {
        guard #available(iOS 17.0, *) else { return false }
        return state.canGoBack || state.canGoOn
    }
}

private struct BrowseButton: View {
    let step: Int
    let on: Bool
    let dark: Bool

    var body: some View {
        if #available(iOS 17.0, *) {
            Button(intent: LiveBrowseIntent(step: step)) {
                Text(step < 0 ? "«" : "»")
                    .font(Look.pixel(22))
                    .foregroundColor(dark ? .white : Look.text)
                    .frame(width: 34, height: 34)
                    .background(RoundedRectangle(cornerRadius: 8).fill(dark ? Color.white.opacity(0.16) : Look.sunk))
                    .opacity(on ? 1 : 0.3)
            }
            .buttonStyle(.plain)
            .disabled(!on)
        }
    }
}

// A segment per exercise: done sage, this one pink, the rest tan.
private struct Strip: View {
    let marks: [LiveWorkoutState.Mark]
    let dark: Bool

    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(marks.enumerated()), id: \.offset) { _, mark in
                RoundedRectangle(cornerRadius: 3)
                    .fill(mark == .now ? Look.pink : mark == .done ? Look.sage : dark ? Color.white.opacity(0.16) : Look.sunk)
                    .frame(height: 6)
            }
        }
    }
}

// Squares per set, then "Set 2 of 3" and the target.
private struct SetLine: View {
    let state: LiveWorkoutState
    let dark: Bool

    var body: some View {
        HStack(spacing: 5) {
            ForEach(Array(state.pips.enumerated()), id: \.offset) { _, mark in
                RoundedRectangle(cornerRadius: 3)
                    .fill(mark == .done ? Look.sage : dark ? Color.white.opacity(0.12) : Look.sunk)
                    .overlay(RoundedRectangle(cornerRadius: 3)
                        .stroke(mark == .now ? Look.sageText : mark == .done ? Look.sageDeep : dark ? Color.white.opacity(0.25) : Look.frameSoft,
                                lineWidth: 2))
                    .frame(width: 13, height: 13)
            }
            Text(state.setLine(at: Date())).foregroundColor(dark ? Look.sage : Look.sageText)
            if let target = state.targetLine(at: Date()) {
                Text("·").foregroundColor(dark ? Look.islandMuted : Look.frameSoft)
                Text(target).foregroundColor(dark ? Look.islandMuted : Look.muted)
            }
        }
        .font(Look.pixel(17))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
}

/* Resting: the time and a bar draining with it, between −15 and +15
   (iOS 17: LiveCardIntents.swift, run in the app). Ready: Log set, which
   opens the app on this exercise. */
private struct Footer: View {
    let state: LiveWorkoutState
    let dark: Bool

    var body: some View {
        if let start = state.restStartedAt, let end = state.restEndsAt, end > Date() {
            HStack(spacing: 6) {
                RestButton(seconds: -15, dark: dark)
                HStack(spacing: 10) {
                    Text(timerInterval: start...end, countsDown: true)
                        .font(Look.pixel(24)).foregroundColor(dark ? Look.sage : Look.sageText)
                        .monospacedDigit()
                        .frame(width: 64, alignment: .leading)
                    ProgressView(timerInterval: start...end, countsDown: true, label: { EmptyView() },
                                 currentValueLabel: { EmptyView() })
                        .progressViewStyle(.linear)
                        .tint(Look.sage)
                }
                .padding(.horizontal, 12)
                .frame(height: 38)
                .background(RoundedRectangle(cornerRadius: 10).fill(dark ? Color.white.opacity(0.1) : Look.sunk))
                RestButton(seconds: 15, dark: dark)
            }
        } else {
            Link(destination: state.link) {
                Text(state.logButton)
                    .font(Look.pixel(20))
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity)
                    .frame(height: 38)
                    .background(RoundedRectangle(cornerRadius: 10).fill(dark ? Look.sageDeep : Look.sage))
            }
        }
    }
}

// −15 / +15: moves the rest without opening the app. None before iOS 17.
private struct RestButton: View {
    let seconds: Int
    let dark: Bool

    var body: some View {
        if #available(iOS 17.0, *) {
            Button(intent: LiveRestIntent(seconds: seconds)) {
                Text(seconds < 0 ? "−\(-seconds)" : "+\(seconds)")
                    .font(Look.pixel(18))
                    .foregroundColor(dark ? .white : Look.text)
                    .frame(width: 48, height: 38)
                    .background(RoundedRectangle(cornerRadius: 10).fill(dark ? Color.white.opacity(0.16) : Look.sunk))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(dark ? Color.clear : Look.frameSoft, lineWidth: 2))
            }
            .buttonStyle(.plain)
        }
    }
}

private struct SetChip: View {
    let text: String
    let ready: Bool

    var body: some View {
        Text(text)
            .font(Look.pixel(15))
            .foregroundColor(.white)
            .padding(.horizontal, 6)
            .frame(height: 22)
            .background(RoundedRectangle(cornerRadius: 6).fill(ready ? Look.sageDeep : Color.white.opacity(0.18)))
    }
}

private struct DashedLine: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: 0, y: rect.midY))
        p.addLine(to: CGPoint(x: rect.width, y: rect.midY))
        return p
    }
}

// MARK: - The app's colours and pixel font (frontend/styles/base/variables.css)

private enum Look {
    /* Jersey 10, the font of the app's pages: Jersey10-Regular.ttf,
       bundled in this extension too and registered once. If it couldn't
       be, Font.custom falls back to the system font. */
    private static let registered: Bool = {
        guard let url = Bundle.main.url(forResource: "Jersey10-Regular", withExtension: "ttf") else { return false }
        return CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }()

    static func pixel(_ size: CGFloat) -> Font {
        _ = registered
        return Font.custom("Jersey10-Regular", size: size)
    }

    static let surface = Color(hex: 0xFBF5EA)
    static let sunk = Color(hex: 0xF1E4D2)
    static let text = Color(hex: 0x3B2723)
    static let muted = Color(hex: 0x8C6F64)
    static let frameSoft = Color(hex: 0xCDAE9E)
    static let sage = Color(hex: 0x8DB27A)
    static let sageDeep = Color(hex: 0x79A065)
    static let sageText = Color(hex: 0x3F6E38)
    static let pink = Color(hex: 0xB8665A)
    static let islandMuted = Color(white: 0.66)
}

private extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255)
    }
}
