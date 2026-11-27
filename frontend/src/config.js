// In a browser the backend runs on port 8080 of whichever machine served
// this page, so the same build works from the PC (127.0.0.1) and from the
// phone over Tailscale (the PC's tailnet address).
//
// Inside the iOS app the page is served from capacitor://localhost, so
// there is no machine to derive it from: it defaults to the PC's tailnet
// address and can be overridden with
//   localStorage.setItem("fitness.apiBase", "http://<host>:8080")
const NATIVE_API_BASE = "http://100.110.203.64:8080";

function nativeApiBase() {
    try {
        return localStorage.getItem("fitness.apiBase") || NATIVE_API_BASE;
    } catch (e) {
        return NATIVE_API_BASE;
    }
}

export const API_BASE = window.Capacitor?.isNativePlatform?.()
    ? nativeApiBase()
    : `${location.protocol}//${location.hostname}:8080`;

export const CATEGORY_ORDER = ["CHEST", "ARMS", "BACK", "LEGS", "SHOULDERS", "CORE", "CARDIO", "OTHER"];

// How an exercise's sets are logged (the backend's LogType). Cardio is
// always Distance & time, so the form hides the choice for it.
export const LOG_TYPES = [
    { value: "WEIGHT_REPS", label: "Weight & reps" },
    { value: "REPS", label: "Reps" },
    { value: "TIME", label: "Time" },
    { value: "DISTANCE_TIME", label: "Distance & time" },
    { value: "WEIGHT_DISTANCE", label: "Weight & distance" }
];

/* The numbers a set has, by type: "time" is one value in seconds (typed
   as min : sec). "km" and "metres" are both the set's distanceKm, shown
   in km for cardio and in metres for carries and sleds. A set row's boxes
   (components/setInputRow.js) and the summary's columns follow this. */
export const LOG_COLUMNS = {
    WEIGHT_REPS: ["weight", "reps"],
    REPS: ["reps"],
    TIME: ["time"],
    DISTANCE_TIME: ["km", "time"],
    WEIGHT_DISTANCE: ["weight", "metres", "time"]
};

// The columns a set may leave empty: Distance & time's distance and
// Weight & distance's time.
const OPTIONAL_COLUMNS = {
    DISTANCE_TIME: ["km"],
    WEIGHT_DISTANCE: ["time"]
};

export function logColumns(logType) {
    return LOG_COLUMNS[logType] || LOG_COLUMNS.WEIGHT_REPS;
}

export function optionalColumns(logType) {
    return OPTIONAL_COLUMNS[logType] || [];
}

export function logTypeLabel(value) {
    const t = LOG_TYPES.find(t => t.value === value);
    return t ? t.label : "Weight & reps";
}

// Exercise Type choices. Saved as plain text, so more (e.g. Isometric) can
// just be added here.
export const EXERCISE_TYPES = ["Compound", "Isolation"];

// Equipment choices, spelled as the built-in exercises have them
// (BuiltInExercises, which also renames "e-z curl bar"), most used first.
export const EQUIPMENT = [
    "Barbell", "Dumbbell", "Cable", "Machine", "Smith machine", "Kettlebells",
    "Body only", "Bands", "EZ Bar", "Trap bar", "Landmine", "Plate",
    "Medicine ball", "Other"
];

/* Muscles an exercise works, spelled as the built-in exercises store
   them (BuiltInExercises.musclesOf), by body area. Picked on the exercise
   form; the library filters by them. An exercise's muscles are stored as
   one string, its main one first: "Chest, Triceps". */
export const MUSCLES = [
    "Chest", "Shoulders", "Triceps", "Biceps", "Forearms",
    "Lats", "Traps", "Erectors", "Neck",
    "Abdominals", "Quadriceps", "Hamstrings", "Glutes", "Calves",
    "Adductors", "Abductors"
];

// Words typed in before the list, read as one of MUSCLES.
const MUSCLE_ALIASES = {
    abs: "Abdominals", core: "Abdominals", quads: "Quadriceps", hams: "Hamstrings",
    delts: "Shoulders", shoulder: "Shoulders", tris: "Triceps", bis: "Biceps",
    glute: "Glutes", calf: "Calves", lat: "Lats", trap: "Traps", pecs: "Chest",
    // Names from before: no "middle back" any more (its rows are Lats),
    // and the lower back is the Erectors.
    "middle back": "Lats", "lower back": "Erectors", erector: "Erectors",
    "spinal erectors": "Erectors"
};

/* "tris, chest" → ["Triceps", "Chest"]: each read as one of MUSCLES, in
   the order given (the first is the main one), each once; a word that
   isn't one is kept as it was typed, not lost. */
export function parseMuscles(text) {
    const out = [];
    for (const raw of (text || "").split(/[,;/]+/)) {
        const word = raw.trim();
        if (!word) continue;
        const lower = word.toLowerCase();
        const muscle = MUSCLES.find(m => m.toLowerCase() === lower) || MUSCLE_ALIASES[lower] || word;
        if (!out.some(o => o.toLowerCase() === muscle.toLowerCase())) out.push(muscle);
    }
    return out;
}
