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

/* Every type as a pill, the current one picked, plus "Uncategorised" to
   clear it. Resolves the chosen type, or null when closed without one
   (Cancel, a tap outside, Esc). */
export function pickWorkoutType(current) {
    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-box type-picker" role="dialog" aria-label="Workout type">
                <div class="modal-message">Workout type</div>
                <div class="type-picker-grid"></div>
                <div class="modal-actions">
                    <button type="button" class="modal-cancel">Cancel</button>
                </div>
            </div>
        `;
        const grid = overlay.querySelector(".type-picker-grid");
        for (const [value, label] of [...WORKOUT_TYPES, [UNCATEGORISED, "Uncategorised"]]) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "filter-pill" + (value === (current || UNCATEGORISED) ? " selected" : "")
                + (value === UNCATEGORISED ? " type-picker-none" : "");
            pill.dataset.type = value;
            pill.textContent = label;
            pill.onclick = function() { close(value); };
            grid.appendChild(pill);
        }
        document.body.appendChild(overlay);

        function onKey(e) { if (e.key === "Escape") close(null); }
        function close(result) {
            document.removeEventListener("keydown", onKey);
            overlay.remove();
            resolve(result);
        }
        document.addEventListener("keydown", onKey);
        overlay.querySelector(".modal-cancel").onclick = function() { close(null); };
        overlay.onclick = function(e) { if (e.target === overlay) close(null); };
    });
}
