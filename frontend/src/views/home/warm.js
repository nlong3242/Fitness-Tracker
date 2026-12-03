import { fetchOverview, fetchBodyWeightSummary } from "../../api.js";
import { todayIso, thisMondayIso } from "../../utils/dates.js";

/* Loads Home's data ahead, for after a change (which empties what api.js
   keeps): Home then opens filled rather than with a "–" on every card.
   Called after Finish, while the summary is on screen, and after a weigh-in. */
export function warmHome() {
    const today = todayIso();
    fetchOverview(thisMondayIso(), today).catch(function() { /* Home loads it */ });
    fetchBodyWeightSummary(today).catch(function() { /* Home loads it */ });
}
