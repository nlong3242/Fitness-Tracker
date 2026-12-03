/* The hash routes of a finished workout's pages, built in one place
   (router.js reads them back; see its route list). */

// Its summary, from the workout (Past workouts, Home, an exercise's history).
export function sessionSummaryRoute(workoutId, sessionId, sessionDate) {
    return `#/workouts/${workoutId}/sessions/${sessionId}?date=${sessionDate}`;
}

// Its summary, opened from a calendar day.
export function calendarSessionRoute(dayIso, sessionId, workoutId) {
    return `#/calendar/${dayIso}/sessions/${sessionId}?workout=${workoutId}`;
}

// Its editing page, on one exercise; backRoute: where the summary's Back goes.
export function editSessionRoute(workoutId, sessionId, sessionDate, exerciseId, backRoute) {
    return `#/workouts/${workoutId}/sessions/${sessionId}/edit?date=${sessionDate}&exercise=${exerciseId}`
        + (backRoute ? `&back=${backRoute}` : "");
}
