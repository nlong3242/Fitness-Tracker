/* Where the backend is.

   Browser:
   - Served by the backend itself (a jar on :8080 with the pages in its
     static folder; Railway's image only serves privacy.html, so there's
     no app at its address): the page and the API share one address, so
     the API is the page's own origin. That's any page on the default port (https://x/,
     http://x/) or on 8080.
   - Served by a separate static server on any other port (Live Server
     on 5500 from dev-phone.ps1, the browser tests' 5591/56xx): the
     backend is on port 8080 of the same machine, so the same files work
     from the PC (127.0.0.1) and from the phone over Tailscale.

   iOS app: the page is served from capacitor://localhost, so there is
   no address to derive. The build writes NATIVE_BUILD below into the
   copy bundled into the app (mobile/scripts/set-api-base.cjs, run by
   codemagic.yaml after `cap sync`): the staging or production HTTPS
   address, or the PC's Tailscale address for a dev build. Only a dev
   (debug) build honours an override, for pointing it somewhere else:
     localStorage.setItem("fitness.apiBase", "http://<host>:8080")
   Keep NATIVE_BUILD on one line: the build script replaces that line. */

import { inNativeShell } from "./utils/native.js";

const NATIVE_BUILD = { apiBase: "", debug: false };

function nativeApiBase() {
    if (NATIVE_BUILD.debug) {
        try {
            const override = localStorage.getItem("fitness.apiBase");
            if (override) return override;
        } catch (e) { /* no storage: use the built-in address */ }
    }
    return NATIVE_BUILD.apiBase;
}

function browserApiBase() {
    const port = location.port;
    if (port === "" || port === "8080") return location.origin;
    return `${location.protocol}//${location.hostname}:8080`;
}

export const API_BASE = inNativeShell()
    ? nativeApiBase()
    : browserApiBase();

export const CATEGORY_ORDER = ["CHEST", "ARMS", "BACK", "LEGS", "SHOULDERS", "CORE", "CARDIO", "OTHER"];

// How an exercise's sets are logged (the backend's LogType). Cardio is
// always Distance & time, so the form hides the choice for it.
export const LOG_TYPES = [
    { value: "WEIGHT_REPS", label: "Weight & reps" },
    { value: "REPS", label: "Reps" },
    { value: "TIME", label: "Time" },
    { value: "DISTANCE_TIME", label: "Distance & time" },
    { value: "WEIGHT_DISTANCE", label: "Weight & distance" },
    { value: "WEIGHT_TIME", label: "Weight & time" }
];

/* The numbers a set has, by type: "time" is one value in seconds (typed
   as min : sec). "km" and "metres" are both the set's distanceKm, shown
   in km for cardio and in metres for carries and sleds. "rir" is reps in
   reserve, 0 to 10, on rep sets only, and may be left blank. A set row's boxes
   (components/setInputRow.js) and the summary's columns follow this. */
const LOG_COLUMNS = {
    WEIGHT_REPS: ["weight", "reps", "rir"],
    REPS: ["reps", "rir"],
    TIME: ["time"],
    DISTANCE_TIME: ["km", "time"],
    WEIGHT_DISTANCE: ["weight", "metres", "time"],
    WEIGHT_TIME: ["weight", "time"]
};

// The columns a set may leave empty: Distance & time's distance, Weight &
// distance's time and Weight & time's weight (none is bodyweight; the
// server keeps it as 0 kg, and the app shows 0 kg there as no weight), and
// RIR.
const OPTIONAL_COLUMNS = {
    WEIGHT_REPS: ["rir"],
    REPS: ["rir"],
    DISTANCE_TIME: ["km"],
    WEIGHT_DISTANCE: ["time"],
    WEIGHT_TIME: ["weight"]
};

// The most RIR a set can have (the server's limit).
export const MAX_RIR = 10;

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
export const EXERCISE_TYPES = ["Compound", "Isolation", "Isometric"];

// Equipment choices, spelled as the built-in exercises have them
// (BuiltInExercises, which also renames "e-z curl bar"), most used first.
// Machines three ways (V30 moved the old "Machine"): a pinned stack, loaded
// with plates, or cardio.
export const EQUIPMENT = [
    "Barbell", "Dumbbell", "Cable", "Pin-loaded machine", "Plate-loaded machine", "Smith machine",
    "Cardio machine", "Kettlebells",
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

/* The largest numbers the server takes (CreateSetRequest, 3-04): a set's
   weight up to 2000 kg and distance up to 1000 km. Reps (up to 9999 there)
   are kept under that by their box's 3 digits. The app is kg only. */
export const MAX_SET_WEIGHT_KG = 2000;
export const MAX_SET_DISTANCE_KM = 1000;

/* A weigh-in: 20 to 500 kg once rounded to one decimal, as the server
   does it (BodyWeightService): 19.96 is 20.0 and fine, 19.94 is not. */
const MIN_BODY_WEIGHT_KG = 20;
const MAX_BODY_WEIGHT_KG = 500;
// The tile on Home has room for the short one.
export const BODY_WEIGHT_RANGE_SHORT = `Must be ${MIN_BODY_WEIGHT_KG}–${MAX_BODY_WEIGHT_KG} kg`;
export const BODY_WEIGHT_RANGE_MESSAGE =
    `Weight must be between ${MIN_BODY_WEIGHT_KG} and ${MAX_BODY_WEIGHT_KG} kg.`;

export function bodyWeightInRange(kg) {
    if (!Number.isFinite(kg)) return false;
    const rounded = Math.round(kg * 10) / 10;
    return rounded >= MIN_BODY_WEIGHT_KG && rounded <= MAX_BODY_WEIGHT_KG;
}

/* What a failed request says, the same wherever it happens. */
export const MSG_DELETE_FAILED = "Couldn't delete it. Check your connection and try again.";
export const MSG_SAVE_FAILED = "Couldn't save. Check your connection and try again.";
export const MSG_RESET_FAILED = "Couldn't reset. Check your connection and try again.";
export const MSG_NO_SERVER = "Unable to connect to the server. Please try again.";
export const MSG_SOMETHING_WRONG = "Something went wrong. Please try again.";
