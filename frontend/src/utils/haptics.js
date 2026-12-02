/* A light haptic tap, like native apps give when switching tabs.

   Web pages on iPhone have no vibration API (navigator.vibrate doesn't
   exist there), but since iOS 18 toggling a switch-style checkbox
   (<input type="checkbox" switch>) gives the system's light tap. So a
   hidden one is toggled for a moment through its label. It only works
   during a tap (the user's gesture), and does nothing elsewhere: Android
   and desktop get navigator.vibrate where it exists. Once the app runs in
   Capacitor, @capacitor/haptics can replace this. */
export function tapHaptic() {
    try {
        if (typeof navigator.vibrate === "function") {
            navigator.vibrate(8);
            return;
        }
        const label = document.createElement("label");
        label.setAttribute("aria-hidden", "true");
        label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.setAttribute("switch", "");
        input.tabIndex = -1;
        label.appendChild(input);
        document.body.appendChild(label);
        label.click();
        label.remove();
    } catch (e) { /* no haptics here */ }
}

/* The "done" haptic (iOS's success tap, a short double buzz), when
   something finishes while the app is on screen: the Rest's over pop-up.
   The iPhone app asks its Reminders plugin (Reminders.swift), since iOS
   has no web vibration and the switch trick above needs a tap; elsewhere
   navigator.vibrate where it exists. An older build without the method,
   or a browser without vibration: nothing. */
export function doneHaptic() {
    try {
        const cap = window.Capacitor;
        if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()
                && typeof cap.nativePromise === "function") {
            cap.nativePromise("Reminders", "haptic", {}).catch(() => {});
            return;
        }
        if (typeof navigator.vibrate === "function") navigator.vibrate([40, 60, 40]);
    } catch (e) { /* no haptics here */ }
}
