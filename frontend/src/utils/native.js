/* The iPhone app: the Capacitor shell around these pages, and its native
   plugins (Health, Reminders, WorkoutFocus, SetVideo). In a browser there is none,
   and the callers do without. No DOM needed: config.js reads it at load. */

// Inside the iPhone app, able to call its plugins.
export function isNative() {
    const cap = window.Capacitor;
    return !!cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()
        && typeof cap.nativePromise === "function";
}

// Inside the iPhone app at all (config.js: which server to use). Weaker
// than isNative: it doesn't need the plugin bridge.
export function inNativeShell() {
    return !!window.Capacitor?.isNativePlatform?.();
}

// A plugin's method; only once isNative() says so.
export function nativeCall(plugin, method, options) {
    return window.Capacitor.nativePromise(plugin, method, options || {});
}
