import { isNative, nativeCall } from "./native.js";
import { setText } from "./format.js";
import { API_BASE } from "../config.js";
import { newLiveCardKey } from "../api.js";
import { KEYS, readJson, writeJson } from "./storage.js";

/* The Lock Screen card for the workout in progress (iPhone app, iOS 16.2+:
   mobile/ios/App/App/LiveWorkout.swift, design B2 in "Live Activity
   Plan.md"). It shows the workout, the exercise showing on the live page,
   the set up next with last time's numbers, and the rest counting down
   (or Log set, which opens the app on that exercise). It carries every
   exercise's set and target too, so its « / » can show them while the
   app is away (LiveCardIntents.swift); back on screen, the live page goes
   to the one the card was left on (onLiveCardBrowsed).

   With the phone locked the app sleeps and can't show Log set when a rest
   ends, so the server does (backend LiveCardService): the card goes with
   the server's address and a key for it (asked for once per workout,
   cardKey), and the phone sends the rest from there.

   The card is sent whole whenever any of that changes:
   - the live page, as its exercise or sets change (showLiveCard);
   - the rest timer, as a rest starts, moves or ends (setLiveRest), on any
     page: the rest of the card stays as the live page last left it;
   - the workout finished or discarded here: the card goes (endLiveCard);
     and on every page change, with no workout in progress any more (it
     ended itself, or on another device; syncLiveCard).
   Nothing in a browser or a build without the plugin. */

const PLUGIN = "LiveWorkout";
const SEND_DELAY_MS = 150;
const TAKE_WAIT_MS = 1500;
// More exercises than this: no list, and no « / » (iOS caps a card's data
// at 4 KB; LiveWorkoutState.maxExercises).
const MAX_LISTED = 20;

let page = null;     // from the live page: everything but the rest
let rest = null;     // { endsAt, totalMs } while resting
let lastSent = null; // JSON of the last card sent, to skip repeats
let timer = null;
let shown = false;   // a card may be up (sent, or left from before a restart)

/* The card's text from the live page: the exercise at `index` (none on
   the review, where the card stays as it was) and its rows in `cards`. */
export function liveCardFromPage(workout, index, cards) {
    const exercise = workout.exercises[index];
    const card = cards.children[index];
    if (!exercise || !card) return null;
    const all = workout.exercises.length <= MAX_LISTED && cards.children.length === workout.exercises.length
        ? workout.exercises.map((e, i) => exerciseSummary(e, cards.children[i])) : [];
    const shown = exerciseSummary(exercise, card);
    return {
        workoutId: workout.id,
        workoutName: workout.name,
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        exerciseNumber: index + 1,
        exerciseCount: workout.exercises.length,
        exercisesDone: Array.from(cards.children).map(c => {
            const all = c.querySelectorAll(".set-input-row").length;
            return all > 0 && c.querySelectorAll(".set-input-row.saved").length === all;
        }),
        setLabel: shown.setLabel,
        setsDone: shown.setsDone,
        setCount: shown.setCount,
        target: shown.target,
        exercises: all
    };
}

/* An exercise's part of the card, from its rows: the set up next ("2",
   "L2"; null once all are logged), how many are logged of how many, and
   last time's numbers for it. */
function exerciseSummary(exercise, card) {
    const rows = Array.from(card.querySelectorAll(".set-input-row"));
    const next = rows.find(r => !r.classList.contains("saved")) || null;
    // One-sided: counted on the side up next (L2 of 3), else on the left.
    const side = next ? next.dataset.side : rows.length && rows[0].dataset.side ? "LEFT" : undefined;
    const counted = side ? rows.filter(r => r.dataset.side === side) : rows;
    const prev = next && next._prev ? next._prev() : null;
    return {
        id: exercise.id,
        name: exercise.name,
        setLabel: next ? next.querySelector(".set-input-num").textContent.trim() : null,
        setsDone: counted.filter(r => r.classList.contains("saved")).length,
        setCount: counted.length,
        target: prev ? setText(prev, exercise.logType) : null
    };
}

// The live page's part (null: leave it as it was).
export function showLiveCard(fromPage) {
    if (!fromPage) return;
    page = fromPage;
    askForKey(page.workoutId);
    send();
}

/* The key for this workout's card, kept on the phone; asked for once
   (the card goes without until it comes, then again with it). */
let asking = null;

function cardKey(workoutId) {
    const kept = readJson(KEYS.liveCardKey);
    return kept && kept.workoutId === workoutId ? kept.key : null;
}

function askForKey(workoutId) {
    if (!isNative() || cardKey(workoutId) || asking === workoutId) return;
    asking = workoutId;
    newLiveCardKey().then(function(answer) {
        if (answer && answer.key) writeJson(KEYS.liveCardKey, { workoutId, key: answer.key });
        if (page && page.workoutId === workoutId) send();
    }, function() { /* offline: asked again with the next change */ })
        .finally(function() { asking = null; });
}

// The rest timer: endsAt (ms since 1970) and its length, or null.
export function setLiveRest(endsAt, totalMs) {
    rest = endsAt ? { endsAt, totalMs: totalMs || 60000 } : null;
    if (page) send();
}

/* Every page change: `live` is the workout in progress or null. None: the
   card goes. Another workout than the card's: its page starts it anew. */
export function syncLiveCard(live) {
    if (live && page && page.workoutId === live.id) return;
    forgetPage();
    if (live) return;
    writeJson(KEYS.liveCardKey, null);
    // At start too: a card left by an app that was closed mid-workout.
    if (!isNative()) return;
    if (!shown && sessionStorage.getItem("liveCardChecked")) return;
    shown = false;
    try { sessionStorage.setItem("liveCardChecked", "1"); } catch (e) { /* asks again */ }
    nativeCall(PLUGIN, "end").catch(function() { /* a build without it */ });
}

// Finish and Discard: the card goes now.
export function endLiveCard() {
    forgetPage();
    rest = null;
    writeJson(KEYS.liveCardKey, null);
    if (!isNative()) return;
    shown = false;
    nativeCall(PLUGIN, "end").catch(function() { /* a build without it */ });
}

function forgetPage() {
    page = null;
    lastSent = null;
    if (timer !== null) { clearTimeout(timer); timer = null; }
}

// A burst of changes (a set logged starts a rest) goes as one.
function send() {
    if (!isNative()) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(function() {
        timer = null;
        if (!page) return;
        const card = { ...page };
        const key = cardKey(page.workoutId);
        if (key) card.server = { base: API_BASE, key };
        if (rest && rest.endsAt > Date.now()) {
            card.restEndsAt = rest.endsAt;
            card.restStartedAt = rest.endsAt - rest.totalMs;
        }
        const json = JSON.stringify(card);
        if (json === lastSent) return;
        lastSent = json;
        shown = true;
        nativeCall(PLUGIN, "show", card).catch(function() { lastSent = null; });
    }, SEND_DELAY_MS);
}

/* The rest as the card's −15 / +15 left it while the app was away
   (LiveCardIntents.swift), once: a promise of { endsAt, totalMs, from }
   (from: the end of the rest it moved, as sent) or null.
   null straight away (no promise) where there's no card to ask. */
export function takeLiveRestMove() {
    if (!isNative()) return null;
    const asked = nativeCall(PLUGIN, "takeRestMove").then(function(move) {
        return move && move.endsAt > 0 && move.totalMs > 0 && move.from > 0
            ? { endsAt: move.endsAt, totalMs: move.totalMs, from: move.from } : null;
    }, function() { return null; /* a build without it */ });
    // A bridge that doesn't answer mustn't hold the rest timer up.
    const late = new Promise(function(resolve) { setTimeout(resolve, TAKE_WAIT_MS, null); });
    return Promise.race([asked, late]);
}

/* fn(exerciseId) when the app is back on screen (or starts) after the
   card's « / » were used, with the exercise the card was left on. */
export function onLiveCardBrowsed(fn) {
    if (!isNative()) return;
    let taking = false;
    function take() {
        if (taking) return;
        taking = true;
        nativeCall(PLUGIN, "takeBrowsed").then(function(found) {
            taking = false;
            const id = Number(found && found.exerciseId);
            if (id > 0) fn(id);
        }, function() { taking = false; /* a build without it */ });
    }
    document.addEventListener("visibilitychange", function() {
        if (document.visibilityState === "visible") take();
    });
    onLiveCardChanged(take);
    take();
}

/* fn() when the app says the card was changed from its buttons, or the app
   is coming back on screen: what they did is then waiting to be taken. The
   page's own visibilitychange can come late, or not at all, after the
   phone was locked. Nothing in a browser or a build without it. */
export function onLiveCardChanged(fn) {
    if (!isNative() || typeof window.Capacitor.addListener !== "function") return;
    try {
        window.Capacitor.addListener(PLUGIN, "changed", function() { fn(); });
    } catch (e) { /* a build without it */ }
}

/* fn(exerciseId) when the card (or its Log set) is tapped, the app opening
   from it, a cold start included (the plugin keeps the tap until this
   listens). */
export function onLiveCardOpened(fn) {
    if (!isNative() || typeof window.Capacitor.addListener !== "function") return;
    try {
        window.Capacitor.addListener(PLUGIN, "open", function(data) {
            const id = Number(data && data.exerciseId);
            if (id > 0) fn(id);
        });
    } catch (e) { /* a build without it */ }
}
