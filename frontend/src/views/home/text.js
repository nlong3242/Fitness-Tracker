import { findWorkout } from "../../state.js";

/* Words Home's day card and rows share. */

export function setCount(n) {
    return `${n} ${n === 1 ? "set" : "sets"}`;
}

// "52 min", "1 h 12 min", "2 h".
export function duration(seconds) {
    const min = Math.max(1, Math.round(seconds / 60));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

export function workoutName(workoutId) {
    const workout = findWorkout(workoutId);
    return workout ? workout.name : "Workout";
}
