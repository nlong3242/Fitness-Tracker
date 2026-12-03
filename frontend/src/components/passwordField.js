/* One Show/Hide button for password field(s): the first field's type says
   which way it toggles, and the others follow it (a new password and its
   confirmation). Tapping it mustn't take focus from the field being typed
   in (on a phone that would drop the keyboard). what: the aria-label's
   noun ("Show current password"). Starts hidden; returns set(shown). */
export function wireShow(button, fields, what = "password") {
    function set(shown) {
        for (const field of fields) field.type = shown ? "text" : "password";
        button.textContent = shown ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(shown));
        button.setAttribute("aria-label", (shown ? "Hide " : "Show ") + what);
    }
    button.onmousedown = function(e) { e.preventDefault(); };
    button.onclick = function() { set(fields[0].type === "password"); };
    set(false);
    return set;
}
