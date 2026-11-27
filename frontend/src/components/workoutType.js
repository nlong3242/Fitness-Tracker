/* A workout's type (backend WorkoutType, V21): the tag on its card on the
   Workouts tab, chosen on the workout's page or on Create Workout. */

export const UNCATEGORISED = "UNCATEGORISED";

export const WORKOUT_TYPES = [
    ["FULL_BODY", "Full body"], ["UPPER", "Upper"], ["LOWER", "Lower"],
    ["POSTERIOR", "Posterior"], ["ANTERIOR", "Anterior"], ["PUSH", "Push"],
    ["PULL", "Pull"], ["LEGS", "Legs"], ["ARMS", "Arms"], ["BACK", "Back"],
    ["CHEST", "Chest"], ["SHOULDERS", "Shoulders"], ["CORE", "Core"],
    ["TORSO", "Torso"], ["LIMBS", "Limbs"]
];

export function workoutTypeLabel(type) {
    const found = WORKOUT_TYPES.find(t => t[0] === type);
    return found ? found[1] : "Uncategorised";
}

// The small tag for a typed workout; "" when it has none.
export function workoutTypeTag(type) {
    if (!type || type === UNCATEGORISED) return "";
    return `<span class="type-tag">${workoutTypeLabel(type)}</span>`;
}

/* A drop-down list of every type, with "Uncategorised" (none) first, laid
   invisibly over display (the tag or field that shows the type), so a tap
   on it opens the phone's own list. onChange(type) gets a new choice;
   returns set(type) to show another (e.g. after a failed save). */
export function attachTypeSelect(display, current, onChange) {
    const wrap = document.createElement("span");
    wrap.className = "type-select-wrap";
    display.replaceWith(wrap);
    wrap.appendChild(display);
    const select = document.createElement("select");
    select.className = "type-select";
    select.id = display.id + "-select";
    select.setAttribute("aria-label", "Workout type");
    select.innerHTML = [[UNCATEGORISED, "Uncategorised"], ...WORKOUT_TYPES]
        .map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    wrap.appendChild(select);
    // The display is just looked at; the list takes the taps.
    display.tabIndex = -1;
    display.setAttribute("aria-hidden", "true");
    function set(type) { select.value = type || UNCATEGORISED; }
    set(current);
    select.onchange = function() { onChange(select.value); };
    return set;
}
