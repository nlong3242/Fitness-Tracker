import { API_BASE, MSG_SOMETHING_WRONG } from "./config.js";
import { getToken, clearAccountStorage, clearAccountAndReload } from "./auth.js";
import { todayIso } from "./utils/dates.js";
import { KEYS, readJson, writeJson, forget } from "./utils/storage.js";

// Called when the server says the login is missing, revoked or expired
// (main.js shows the login page). The request still fails with ApiError.
let onUnauthorized = null;

export function setUnauthorizedHandler(fn) {
    onUnauthorized = fn;
}

/* Called after a change that deleted sets in bulk (a workout, a past
   session, an exercise's history, ...), once the server has said yes: the
   app tidies the set videos kept on the phone (utils/setVideo.js; main.js
   wires it). Single sets (deleteSet) are handled where they're deleted. */
let onSetsDeleted = function() {};

export function setSetsDeletedHandler(fn) {
    onSetsDeleted = fn;
}

async function deletesSets(promise) {
    const result = await promise;
    try { onSetsDeleted(); } catch (e) { /* never the change's problem */ }
    return result;
}

/* Answers kept from earlier reads, so a page opened again draws at once
   and then refreshes (keptAnswer / requestKept). Any change sent to the
   server empties it, before and after: nothing kept can be older than a
   change made on this device, and a read that was under way during a
   change isn't kept. Another device's changes show with the refresh.
   Memory only: a reload starts empty. */
const kept = new Map();
let writes = 0;

function changed() {
    writes++;
    kept.clear();
}

// A copy of what's kept for this read, or undefined: pages change the
// objects they're given.
function keptAnswer(path) {
    return kept.has(path) ? structuredClone(kept.get(path)) : undefined;
}

async function requestKept(path, read = requestJson) {
    const at = writes;
    const data = await read("GET", path);
    if (at === writes) kept.set(path, structuredClone(data));
    return data;
}

async function request(method, path, body, headers) {
    if (method !== "GET") {
        changed();
        // Anything that may add, edit or hide an exercise: the library kept
        // on the device is no longer to be shown before it's checked.
        if (path.includes("/exercises")) forgetLibrary();
    }
    try {
        return await send(method, path, body, headers);
    } finally {
        if (method !== "GET") changed();
    }
}

async function send(method, path, body, headers) {
    const opts = { method, headers: { ...headers } };
    const token = getToken();
    if (token) {
        opts.headers["Authorization"] = `Bearer ${token}`;
    }
    if (body instanceof Blob) {
        // An image as it is (the profile photo), not JSON.
        opts.headers["Content-Type"] = body.type;
        opts.body = body;
    } else if (body !== undefined) {
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
    }
    const response = await fetch(`${API_BASE}${path}`, opts);

    if (response.status === 401) {
        // The login is over: nothing of this account stays on the device
        // (as Log out), and a fresh start opens on Log in. Only if the
        // token couldn't be removed (storage refused) is the login page
        // shown in place instead, so it can't reload forever.
        clearAccountStorage();
        if (!getToken()) clearAccountAndReload();
        else if (onUnauthorized) onUnauthorized();
    }
    return response;
}

// --- Accounts ---

/* Sign-up and login don't need a token. Both answer { ok, data }: on
   success data is { token, user }, otherwise the error body, whose
   errors[0] says what to fix. Throws only when the server can't be reached. */
async function authRequest(path, body) {
    return resultOf(await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    }));
}

export function signup(email, password, inviteCode) {
    return authRequest("/auth/signup", { email, password, inviteCode });
}

export function login(email, password) {
    return authRequest("/auth/login", { email, password });
}

// Answers { ok, status, data } like signup/login: a wrong current password
// is a 400 whose errors[0] explains it. Other devices get logged out.
export async function changePassword(currentPassword, newPassword) {
    return requestResult("POST", "/auth/password", { currentPassword, newPassword });
}

// Deletes the account and everything in it, for good. Answers { ok, status,
// data } like changePassword: a wrong password is a 400 explained in errors[0].
export async function deleteAccount(password) {
    return requestResult("POST", "/auth/delete-account", { password });
}

/* A key for the iPhone's Lock Screen card (utils/liveActivity.js): the
   phone sends the card's rest with it, so the server can show Log set at
   the rest's end with the phone locked. Answers { key }. */
export function newLiveCardKey() {
    return requestJson("POST", "/live-card");
}

// Ends every login of this account, this device's included.
export function logoutEverywhere() {
    return requestOk("POST", "/auth/logout-all");
}

// --- Profile ---

// { name, birthDate, heightCm, weeklyGoal }, or null before it's first saved.
export function fetchProfile() {
    return requestJsonOrNull("GET", "/profile");
}

// Saves every field (a blank one is cleared). Answers { ok, status, data }
// like changePassword: a 400's errors[0] says what to fix. weekStart (local
// Monday, YYYY-MM-DD) is the week a new weekly goal counts from.
export async function saveProfile(profile, weekStart) {
    return requestResult("PUT", `/profile?weekStart=${weekStart}`, profile);
}

// The rest timer's length (Settings), 15–600 s. Answers the whole profile.
export function saveRestSeconds(seconds) {
    return requestJson("PUT", "/profile/rest-seconds", { seconds });
}

// The daily step goals, oldest first: [{ from: "YYYY-MM-DD", steps }]. An
// empty list means 10,000 always. Only the goal is saved; steps stay on the phone.
export function fetchStepGoals() {
    return requestJson("GET", "/profile/step-goals");
}

// A new daily step goal (1,000–50,000, multiple of 500) counting from fromIso
// (local YYYY-MM-DD, today). Answers the whole profile.
export function saveStepGoal(steps, fromIso) {
    return requestJson("PUT", "/profile/step-goal", { steps, from: fromIso });
}

// Show the live workout's stopwatch or not (Settings). Answers the whole profile.
export function saveShowWorkoutTimer(show) {
    return requestJson("PUT", "/profile/workout-timer", { show });
}

// The one-side rest (Settings): { on } and/or { seconds } (15–600). Answers the whole profile.
export function saveSideRest(change) {
    return requestJson("PUT", "/profile/side-rest", change);
}

// Start a rest after each set or not (Settings). Answers the whole profile.
export function saveRestTimerOn(on) {
    return requestJson("PUT", "/profile/rest-timer", { on });
}

// { id, email } of the logged-in account.
export function fetchMe() {
    return requestJson("GET", "/auth/me");
}

/* Ends this device's login on the server. Called straight, not through
   request(): an already-expired token (401) is logged out anyway, and
   mustn't open the login page before the caller has cleaned up. */
export async function logout() {
    const token = getToken();
    if (!token) return;
    await fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
    });
}

/* Thrown for non-2xx responses so an error envelope is never mistaken for
   data (e.g. a 409 on createSet used to come back as if it were the set). */
export class ApiError extends Error {
    constructor(response) {
        super(`${response.status} ${response.statusText}`);
        this.status = response.status;
    }
}

async function requestJson(method, path, body) {
    const response = await request(method, path, body);
    if (!response.ok) throw new ApiError(response);
    return response.json();
}

/* For a delete answered with the raw response: 404 means it's already
   gone; any other failure throws ApiError. */
function assertGone(response) {
    if (!response.ok && response.status !== 404) throw new ApiError(response);
}

// The JSON answer, or null for a 204 (nothing yet: no profile saved, never
// done, nothing open, no rule).
async function requestJsonOrNull(method, path, body) {
    const response = await request(method, path, body);
    if (response.status === 204) return null;
    if (!response.ok) throw new ApiError(response);
    return response.json();
}

/* { ok, status, data } for a form, whose 400 says what to fix in
   data.errors[0]; data is null when the body isn't JSON. Throws only when
   the server can't be reached. */
async function resultOf(response) {
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
}

// The first of a form answer's errors ({ field, message }), or undefined.
export function firstServerError(result) {
    return result.data && Array.isArray(result.data.errors) ? result.data.errors[0] : undefined;
}

/* A failed form answer as one line to show: the server's first error, or
   for a 400 on a field in rewordings ({ field: text }) that text instead
   (where the server's validation text is technical). */
export function serverErrorText(result, rewordings = {}) {
    const first = firstServerError(result);
    if (first && result.status === 400 && Object.hasOwn(rewordings, first.field)) return rewordings[first.field];
    if (first && first.message) return first.message;
    return MSG_SOMETHING_WRONG;
}

async function requestResult(method, path, body) {
    return resultOf(await request(method, path, body));
}

// For endpoints whose callers only need success/failure.
async function requestOk(method, path, body) {
    const response = await request(method, path, body);
    if (!response.ok) throw new ApiError(response);
    return response;
}

// For a delete: one that's already gone (404: deleted on another device,
// say) counts as deleted, as that's what was wanted. Throws otherwise.
async function requestGone(method, path) {
    assertGone(await request(method, path));
}

// --- Workouts ---

export function fetchWorkouts() {
    return requestJson("GET", "/workouts");
}

export function createWorkout(data) {
    return requestJson("POST", "/workouts", data);
}

// { type }: the workout's type (WORKOUT_TYPES). Answers the updated summary.
export function updateWorkout(workoutId, data) {
    return requestJson("PATCH", `/workouts/${workoutId}`, data);
}

export function deleteWorkout(workoutId) {
    return deletesSets(requestGone("DELETE", `/workouts/${workoutId}`));
}

// --- Workout exercises ---

export function fetchWorkoutExercises(workoutId) {
    return requestKept(`/workouts/${workoutId}/exercises`);
}

// The list from an earlier fetchWorkoutExercises, or undefined.
export function keptWorkoutExercises(workoutId) {
    return keptAnswer(`/workouts/${workoutId}/exercises`);
}

// These throw ApiError on a failure, as requestJson does.
export function linkExerciseToWorkout(workoutId, exerciseId) {
    return requestOk("POST", `/workouts/${workoutId}/exercises/${exerciseId}/link`);
}

export function updateWorkoutExercise(workoutId, exerciseId, data) {
    return requestOk("PUT", `/workouts/${workoutId}/exercises/${exerciseId}`, data);
}

// One that's already off the workout (404) counts as removed.
export function removeWorkoutExercise(workoutId, exerciseId) {
    return requestGone("DELETE", `/workouts/${workoutId}/exercises/${exerciseId}`);
}

export function replaceWorkoutExercise(workoutId, exerciseId, replacementId) {
    return requestOk("PUT", `/workouts/${workoutId}/exercises/${exerciseId}/replace/${replacementId}`);
}

export function reorderWorkoutExercises(workoutId, orderedExerciseIds) {
    return requestOk("PATCH", `/workouts/${workoutId}/exercises/order`, { orderedExerciseIds });
}

/* The last time an exercise was done in any workout:
   { sessionId, date, workoutId, workoutName, sets }, or null if never. */
export async function fetchLastDone(exerciseId, beforeSessionId) {
    const query = beforeSessionId ? `?beforeSessionId=${beforeSessionId}` : "";
    return requestJsonOrNull("GET", `/exercises/${exerciseId}/last-done${query}`);
}

// What Reset exercise would delete: { sets, sessions } in finished workouts.
export function fetchExerciseHistoryCount(exerciseId) {
    return requestJson("GET", `/exercises/${exerciseId}/history/count`);
}

// Reset exercise: deletes all of its finished history; answers { sets, sessions }.
// keepSessionId: a finished workout being edited keeps the exercise (no sets).
export function resetExerciseHistory(exerciseId, keepSessionId) {
    return deletesSets(requestJson("DELETE", `/exercises/${exerciseId}/history`
        + (keepSessionId ? `?keepSessionId=${keepSessionId}` : "")));
}

// Leaving a past workout's page after a Reset there: an emptied one goes.
// FINISHED workouts only (409 for the one in progress); the workout in
// progress is discardSessionIfEmpty's. Not interchangeable: see
// SessionController, above remove-if-empty.
export function removeSessionIfEmpty(sessionId) {
    return requestJson("POST", `/sessions/${sessionId}/remove-if-empty`);
}

// What Reset workout would delete: { sets, sessions } of its finished workouts.
export function fetchWorkoutHistoryCount(workoutId) {
    return requestJson("GET", `/workouts/${workoutId}/history/count`);
}

// Reset workout: deletes every finished session of it; answers { sets, sessions }.
export function resetWorkoutHistory(workoutId) {
    return deletesSets(requestJson("DELETE", `/workouts/${workoutId}/history`));
}

// The workout's exercises become exactly these, in order ("Update the
// workout" at Finish when nothing was logged, so there's no session).
export function setWorkoutExerciseList(workoutId, exerciseIds) {
    return requestOk("PUT", `/workouts/${workoutId}/exercise-list`, { exerciseIds });
}

/* What the live workout page needs to open, in one request:
   { workoutExercises (the workout's own list), exercises (today's: ids in
   order when exercises were added, replaced or removed during the workout,
   one gone from the library left out; else the workout's own),
   lastSets: { [exerciseId]: sets last time in this workout },
   lastDone: { [exerciseId]: as fetchLastDone, or null } for those with no
   lastSets, sessionSets: resuming (beforeSessionId), the sets logged }. */
export function fetchStartData(workoutId, ids, beforeSessionId) {
    const query = new URLSearchParams();
    if (ids) query.set("ids", ids.join(","));
    if (beforeSessionId) query.set("beforeSessionId", beforeSessionId);
    const q = query.toString();
    return requestJson("GET", `/workouts/${workoutId}/start-data${q ? "?" + q : ""}`);
}

export function fetchLastSets(workoutId, exerciseId, beforeSessionId) {
    const query = beforeSessionId ? `?beforeSessionId=${beforeSessionId}` : "";
    return requestJson("GET", `/workouts/${workoutId}/exercises/${exerciseId}/last-sets${query}`);
}

// --- Sessions ---

export function fetchSessionsPage(workoutId, page, size) {
    return requestJson("GET", `/workouts/${workoutId}/sessions?page=${page}&size=${size}`);
}

// startedAt: ms timestamp when Start was tapped (the stopwatch counts from
// it); the server uses now if it is missing or not believable.
// planId: the calendar plan it was started from, kept on the session.
// Only one workout can be in progress: with one already open (another
// device), it throws an ApiError 409 whose inProgress is that session.
/* date: the phone's own date (YYYY-MM-DD), so a workout lands on the day
   it's done here, whatever the server's timezone; the server uses its own
   date if this one is more than a day out. */
export async function createSession(workoutId, startedAt, planId) {
    const body = { date: todayIso() };
    if (startedAt) body.startedAt = new Date(startedAt).toISOString();
    if (planId != null) body.scheduledWorkoutId = planId;
    const response = await request("POST", `/workouts/${workoutId}/sessions`, body);
    if (response.status === 409) {
        const error = new ApiError(response);
        try { error.inProgress = await response.json(); } catch (e) { error.inProgress = null; }
        throw error;
    }
    if (!response.ok) throw new ApiError(response);
    return response.json();
}

export function deleteSession(sessionId) {
    return deletesSets(requestGone("DELETE", `/sessions/${sessionId}`));
}

/* The workout in progress, removed if it has no sets (Finish and auto-end
   with nothing logged). Answers "removed"; "gone" if it already was (404:
   discarded on another device, or the server's cleanup of empty ones); or
   "kept" if it has sets (logged on another device, say), and it stays.
   The workout IN PROGRESS only (a finished one is refused with a 409, which
   throws); finished ones are removeSessionIfEmpty's. Not interchangeable:
   see SessionController, above remove-if-empty. */
export async function discardSessionIfEmpty(sessionId) {
    const response = await request("POST", `/sessions/${sessionId}/discard-if-empty`);
    if (response.status === 404) return "gone";
    if (!response.ok) throw new ApiError(response);
    return (await response.json()).removed === true ? "removed" : "kept";
}

// finishedAt (optional, ms timestamp): when the workout ended; now if not
// given. Auto-end sends the last activity so the idle hours don't count.
/* exact (optional): { exerciseIds, updateWorkout } once exercises were
   added, replaced or removed during the workout: history records exactly
   exerciseIds, and updateWorkout makes the workout's own list match.
   The server also ticks the workout off on the calendar, in the same
   request (syncCalendar): the plan it was started from (scheduledWorkoutId,
   or null), else that day's plan for it, else a new Done entry. */
export function finishSession(sessionId, orderedExerciseIds, finishedAt, exact, scheduledWorkoutId = null) {
    const body = exact
        ? { exerciseIds: exact.exerciseIds, updateWorkout: !!exact.updateWorkout }
        : { orderedExerciseIds };
    if (finishedAt) body.finishedAt = new Date(finishedAt).toISOString();
    body.syncCalendar = true;
    if (scheduledWorkoutId !== null) body.scheduledWorkoutId = scheduledWorkoutId;
    return requestOk("POST", `/sessions/${sessionId}/finish`, body);
}

// Home page stats for the week starting weekStart (local Monday, YYYY-MM-DD):
// { sessionsThisWeek, lastSession: { id, workoutId, date, durationSeconds,
//   ... } | null, weekStreak, nextPlanned: { id, workoutId, date, ... } | null,
//   plannedThatDay, weekDays (as fetchWeek), lastSessionSets, nextLastDone,
//   latestPr: { exerciseId, exerciseName, logType, sessionId, workoutId, date,
//   sides: [{ side, weight, reps, durationSeconds, distanceKm }] } | null };
//   today (local YYYY-MM-DD) decides which plans still count as upcoming.
export function fetchOverview(weekStart, today) {
    return requestKept(`/sessions/overview?weekStart=${weekStart}&today=${today}`);
}

export function keptOverview(weekStart, today) {
    return keptAnswer(`/sessions/overview?weekStart=${weekStart}&today=${today}`);
}

// One week's days for Home's week strip, Monday (weekStart, local
// YYYY-MM-DD) to Sunday: [{ date, done, planned, sessions: [{ sessionId,
//   workoutId, workoutName, sets, durationSeconds }], plans: [{ scheduleId,
//   workoutId, workoutName }], skipped: [same, marked skipped] }]. The
//   overview carries this week's too.
export function fetchWeek(weekStart) {
    return requestKept(`/sessions/week?weekStart=${weekStart}`);
}

export function keptWeek(weekStart) {
    return keptAnswer(`/sessions/week?weekStart=${weekStart}`);
}

// --- Exercise history ---

// { records: { logType, heaviest, bestSet, bestLeft, bestRight, fastestPace }
//     (each { weight, reps, durationSeconds, distanceKm, date } | null),
//   sessions: [{ sessionId, date, workoutId, logType,
//               sets: [{ weight, reps, durationSeconds, distanceKm, rir, side, pr }] }],
//   hasMore, trend: { metric, points: [{ date, side, value }] } (first page only) }
//   — finished sessions only, newest first (ExerciseHistoryService.History).
export function fetchExerciseHistory(exerciseId, page, size) {
    return requestJson("GET", `/exercises/${exerciseId}/history?page=${page}&size=${size}`);
}

// --- Bodyweight ---

// { latest: { date, weightKg } | null, weekChange: number | null } as of
// `today` (local YYYY-MM-DD).
export function fetchBodyWeightSummary(today) {
    return requestKept(`/bodyweight/summary?today=${today}`);
}

export function keptBodyWeightSummary(today) {
    return keptAnswer(`/bodyweight/summary?today=${today}`);
}

// Every weigh-in, oldest first: [{ date, weightKg }, ...].
export function fetchBodyWeightHistory() {
    return requestJson("GET", "/bodyweight");
}

export function deleteBodyWeight(date) {
    return requestOk("DELETE", `/bodyweight/${date}`);
}

// Saves (or replaces) the weigh-in for a date. Throws ApiError on failure.
export function logBodyWeight(date, weightKg) {
    return requestJson("PUT", `/bodyweight/${date}`, { weightKg });
}

// The started-but-not-finished session to offer for resume, or null.
export function fetchUnfinishedSession() {
    return requestJsonOrNull("GET", "/sessions/unfinished");
}

// One session: { id, workoutId, date, startedAt, finishedAt, durationSeconds, ... }.
export function fetchSession(sessionId) {
    return requestJson("GET", `/sessions/${sessionId}`);
}

export function fetchSessionExercises(sessionId) {
    return requestJson("GET", `/sessions/${sessionId}/exercises`);
}

export function fetchSessionSets(sessionId) {
    return requestJson("GET", `/sessions/${sessionId}/sets`);
}

// Returns the raw response so callers can check .ok before parsing.
export function fetchPreviousTotals(workoutId, sessionId) {
    return request("GET", `/workouts/${workoutId}/sessions/${sessionId}/previous-totals`);
}

// --- Scheduled workouts ---

export function fetchSchedulesInRange(from, to) {
    return requestJson("GET", `/scheduled-workouts?from=${from}&to=${to}`);
}

export function fetchSchedulesByDate(date) {
    return requestJson("GET", `/scheduled-workouts/by-date/${date}`);
}

// Mutating endpoints return the raw response so callers can branch on
// status — 409 means the (date, workoutId) pair is already scheduled.
export function createSchedule(data) {
    return request("POST", `/scheduled-workouts`, data);
}

export function updateSchedule(scheduleId, data) {
    return request("PATCH", `/scheduled-workouts/${scheduleId}`, data);
}

export function deleteSchedule(scheduleId) {
    return request("DELETE", `/scheduled-workouts/${scheduleId}`);
}

// Saves still in flight, so a double tap doesn't save the same day twice.
const repeatDaySaves = new Map();

/* A day planned by a repeat rule has id null until it's saved. Saves it as an
   ordinary entry and returns its id; a day that's already saved (409, e.g. on
   another device) returns that entry's id. Throws if it can't be saved. */
export function saveRepeatDay(day) {
    const key = `${day.workoutId}|${day.repeatDate}`;
    if (!repeatDaySaves.has(key)) {
        repeatDaySaves.set(key, postRepeatDay(day).finally(() => repeatDaySaves.delete(key)));
    }
    return repeatDaySaves.get(key);
}

async function postRepeatDay(day) {
    const response = await createSchedule({
        date: day.date,
        workoutId: day.workoutId,
        repeatDate: day.repeatDate
    });
    if (response.ok) return (await response.json()).id;
    if (response.status === 409) {
        const existing = await fetchSchedulesByDate(day.date);
        const saved = existing.find(s =>
            s.workoutId === day.workoutId && s.id !== null && s.status !== "COMPLETED");
        if (saved) return saved.id;
    }
    throw new Error(`Couldn't save the repeat day (${response.status})`);
}

// --- Repeating plans ---

// The rule in force today or the next to start, or null.
export function fetchRepeat(workoutId, today) {
    return requestKept(`/workouts/${workoutId}/repeat?today=${today}`, requestJsonOrNull);
}

// The rule from an earlier fetchRepeat (null: none), or undefined.
export function keptRepeat(workoutId, today) {
    return keptAnswer(`/workouts/${workoutId}/repeat?today=${today}`);
}

// Returns the raw response, like the schedule calls above (stopRepeat doesn't).
export function saveRepeat(workoutId, data, today) {
    return request("PUT", `/workouts/${workoutId}/repeat?today=${today}`, data);
}

// Nothing planned from today on; finished and skipped days stay.
export function stopRepeat(workoutId, today) {
    return requestOk("DELETE", `/workouts/${workoutId}/repeat?today=${today}`);
}

// --- Sets ---

export function createSet(sessionId, exerciseId, body) {
    return requestJson("POST", `/sessions/${sessionId}/sets?exerciseId=${exerciseId}`, body);
}

export function updateSet(setId, body) {
    return requestJson("PUT", `/sets/${setId}`, body);
}

/* Which of these set ids still exist in this account, up to
   EXISTING_SET_IDS_MAX a call (the server's cap). → [ids], ascending.
   Another account's ids read as gone. For the set-video tidy-up. */
export const EXISTING_SET_IDS_MAX = 200;

export async function existingSetIds(ids) {
    const { ids: found } = await requestJson("POST", "/sets/existing", { ids });
    return found;
}

/* Last time's videos for the live workout (utils/lastVideos.js): for each
   exercise, the newest of these sets (the phone's with a video) at each
   set position. → { videos: { [exerciseId]: [{ setId, side, position,
   date }] } }. At most LAST_VIDEOS_MAX_SET_IDS set ids (the server's cap). */
export const LAST_VIDEOS_MAX_SET_IDS = 2000;

export function fetchLastVideos(workoutId, { exerciseIds, setIds, beforeSessionId }) {
    return requestJson("POST", `/workouts/${workoutId}/last-videos`, { exerciseIds, setIds, beforeSessionId });
}

/* Set video backup (utils/setVideoBackup.js). Each throws ApiError (its
   status: 404 set gone, 400 too big or long, 409 not uploaded yet, 503
   backup not set up) or, offline, a TypeError. */

// { videos: [{ setId, bytes, durationSeconds, uploadedAt }], totalBytes, capBytes, available }
export function fetchBackedUpVideos() {
    return requestJson("GET", "/set-videos");
}

// → { uploadId, url, expiresAt }: where the phone PUTs the video.
export function requestVideoUpload(setId, bytes, durationSeconds) {
    return requestJson("POST", `/sets/${setId}/video/upload-url`, { bytes, durationSeconds });
}

export function completeVideoUpload(setId, uploadId) {
    return requestJson("POST", `/sets/${setId}/video/complete`, { uploadId });
}

// → { url, expiresAt, bytes }
export function videoDownloadUrl(setId) {
    return requestJson("GET", `/sets/${setId}/video/download-url`);
}

export function deleteBackedUpVideo(setId) {
    return requestOk("DELETE", `/sets/${setId}/video`);
}

// A set that's already gone (404: deleted on another device, or with its
// workout) counts as deleted: that's what was wanted.
export async function deleteSet(setId) {
    const response = await request("DELETE", `/sets/${setId}`);
    if (!response.ok && response.status !== 404) throw new ApiError(response);
    return response;
}

// --- Profile photo ---

/* The profile photo (Settings): a 256 × 256 JPEG kept with the account.
   Also kept on the device as a data URL with the server's ETag, so it
   shows at once and is only downloaded again when it changed (an empty
   304 otherwise). Removed on log out with the other fitness.* keys. */
const PHOTO_KEY = KEYS.profilePhoto;

// { etag, url } as last loaded, or null.
export function keptPhoto() {
    const stored = readJson(PHOTO_KEY);
    return stored && typeof stored.url === "string" ? stored : null;
}

function keepPhoto(etag, url) {
    writeJson(PHOTO_KEY, url ? { etag, url } : null);
}

function dataUrlOf(blob) {
    return new Promise(function(resolve, reject) {
        const reader = new FileReader();
        reader.onload = function() { resolve(reader.result); };
        reader.onerror = function() { reject(reader.error); };
        reader.readAsDataURL(blob);
    });
}

// The photo as a data URL, or null when there's none.
export async function fetchPhoto() {
    const stored = keptPhoto();
    const response = await request("GET", "/profile/photo", undefined,
        stored && stored.etag ? { "If-None-Match": stored.etag } : undefined);
    if (response.status === 304 && stored) return stored.url;
    if (response.status === 404) {
        keepPhoto(null, null);
        return null;
    }
    if (!response.ok) throw new ApiError(response);
    const url = await dataUrlOf(await response.blob());
    keepPhoto(response.headers.get("ETag"), url);
    return url;
}

/* A new photo (a JPEG blob made on the phone); returns it as a data URL.
   The server keeps its own re-encoded copy, near enough the same picture,
   so this one is shown and kept with the server's new ETag. */
export async function uploadPhoto(blob) {
    const response = await request("PUT", "/profile/photo", blob);
    if (!response.ok) throw new ApiError(response);
    const url = await dataUrlOf(blob);
    keepPhoto(response.headers.get("ETag"), url);
    return url;
}

export async function deletePhoto() {
    const response = await request("DELETE", "/profile/photo");
    if (!response.ok) throw new ApiError(response);
    keepPhoto(null, null);
}

// --- Exercises ---

/* The library (about 300 exercises) is also kept on the device, with the
   server's ETag for it: it shows at once even after the app was closed, and
   the check behind it only downloads the list again when it changed (the
   server answers an empty 304 otherwise). Removed on log out with the other
   fitness.* keys, and by any change to an exercise made here. */
const LIBRARY_KEY = KEYS.exerciseLibrary;

function storedLibrary() {
    const stored = readJson(LIBRARY_KEY);
    return stored && typeof stored.etag === "string" && Array.isArray(stored.list) ? stored : null;
}

function forgetLibrary() {
    forget(LIBRARY_KEY);
}

export async function fetchExercises() {
    const at = writes;
    const stored = storedLibrary();
    const response = await request("GET", "/exercises", undefined, stored ? { "If-None-Match": stored.etag } : undefined);
    let list;
    if (response.status === 304 && stored) {
        list = stored.list;
    } else {
        if (!response.ok) throw new ApiError(response);
        list = await response.json();
        const etag = response.headers.get("ETag");
        // Not if something changed while it loaded: it may already be out of date.
        if (etag && at === writes) {
            writeJson(LIBRARY_KEY, { etag, list });   // full or refused: memory only
        }
    }
    if (at === writes) kept.set("/exercises", structuredClone(list));
    return list;
}

// As last loaded, from memory or else from the device, or undefined.
export function keptExercises() {
    const inMemory = keptAnswer("/exercises");
    if (inMemory !== undefined) return inMemory;
    const stored = storedLibrary();
    return stored ? stored.list : undefined;
}

export function fetchExercise(exerciseId) {
    return requestKept(`/exercises/${exerciseId}`);
}

export function keptExercise(exerciseId) {
    return keptAnswer(`/exercises/${exerciseId}`);
}

export function createExercise(data) {
    return requestJson("POST", "/exercises", data);
}

// Throws ApiError on a failure; a delete that's already gone (404) is done.
export function updateExercise(exerciseId, data) {
    return requestOk("PUT", `/exercises/${exerciseId}`, data);
}

export function deleteExercise(exerciseId) {
    return requestGone("DELETE", `/exercises/${exerciseId}`);
}

// A Custom copy of a built-in exercise; it takes over from it (workouts,
// history, note). Resolves to the copy.
export function copyExercise(exerciseId) {
    return requestJson("POST", `/exercises/${exerciseId}/copy`);
}

export function updateExerciseNote(exerciseId, content) {
    return requestJson("PUT", `/exercises/${exerciseId}/note`, { content });
}

// Editing a finished workout's exercises, that day only (SessionController);
// each answers the session's exercises as they now are.
export function addSessionExercises(sessionId, exerciseIds) {
    return requestJson("POST", `/sessions/${sessionId}/exercises`, { exerciseIds });
}

export function removeSessionExercise(sessionId, exerciseId) {
    return deletesSets(requestJson("DELETE", `/sessions/${sessionId}/exercises/${exerciseId}`));
}

export function replaceSessionExercise(sessionId, exerciseId, replacementId) {
    return deletesSets(requestJson("PUT", `/sessions/${sessionId}/exercises/${exerciseId}/replace/${replacementId}`));
}
