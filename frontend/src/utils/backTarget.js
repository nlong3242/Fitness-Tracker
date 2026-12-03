import { readText, writeText } from "./storage.js";
import { backToHome } from "../views/home.js";

/* Where Back goes on a page opened from Home's tile or from a Settings row
   (Bodyweight, Steps): "home" or "settings". Every opening says which
   (set); a redraw of the page or a reload on it keeps it (sessionStorage,
   under key; refused: kept for this visit only). */
export function backTarget(key) {
    let from = readText(key, "session") === "settings" ? "settings" : "home";
    return {
        get from() { return from; },
        set(next) {
            from = next;
            writeText(key, from, "session");
        },
        label() { return from === "settings" ? "Settings" : "Home"; },
        async go() {
            if (from === "settings") {
                const { renderSettingsPage } = await import("../views/settings.js");
                renderSettingsPage();
            } else {
                // Opened from Home's tile: back to the day it showed.
                backToHome();
            }
        }
    };
}
