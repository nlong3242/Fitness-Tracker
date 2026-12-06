import Foundation
import ActivityKit

/* Tells the app's server about the Lock Screen card's rest, so that at the
   rest's end the server can send Apple the card's ready look (Log set):
   with the phone locked the app is asleep and can't change the card itself
   (backend LiveCardService).

   Sent after every change to the card (LiveWorkout.swift, and the card's
   buttons: LiveCardIntents.swift) and when iOS gives the card a new push
   address. The address of the server and the card's key come from the web
   app with the card (remember); they're kept here so the buttons, which
   run without the web page, can send too. Compiled into the extension as
   well, which never runs it. A failed send isn't tried again: the next
   change sends it all. */
@available(iOS 16.2, *)
enum LiveCardSync {
    private static let addressKey = "liveWorkout.server"

    static func remember(_ address: LiveCardAddress?) {
        let defaults = UserDefaults.standard
        if let address = address, let data = try? JSONEncoder().encode(address) {
            defaults.set(data, forKey: addressKey)
        } else {
            defaults.removeObject(forKey: addressKey)
        }
    }

    private static var address: LiveCardAddress? {
        guard let data = UserDefaults.standard.data(forKey: addressKey) else { return nil }
        return try? JSONDecoder().decode(LiveCardAddress.self, from: data)
    }

    // The card's rest (or none) and its push address, to the server.
    static func send(_ activity: Activity<LiveWorkoutAttributes>) async {
        guard let url = address?.cardURL,
              let body = try? activity.content.state.serverBody(pushToken: activity.pushToken, at: Date()),
              let data = try? JSONSerialization.data(withJSONObject: body) else { return }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "PUT"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = data
        _ = try? await URLSession.shared.data(for: request)
    }

    // The card's gone: nothing more to send, and the key's done with.
    static func end() async {
        guard let url = address?.cardURL else { return }
        remember(nil)
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "DELETE"
        _ = try? await URLSession.shared.data(for: request)
    }
}
