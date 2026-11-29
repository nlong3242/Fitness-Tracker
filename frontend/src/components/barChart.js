/* A bar chart, as HTML: a bar per day or week growing from a baseline, a
   dashed line at the goal with its label at the right end, and labels
   under some bars. Used by the Steps page's Trends tab (views/steps.js).
   Bars at the goal are darker, the current one (today, this week) in the
   accent colour. Heights and positions are set here after the markup is
   in, since the CSP allows no style="" in markup; the labels are plain
   text in the pixel font, like lineChart.js's. Styles: pages/steps.css
   (.bar-chart...).

   bars: [{ value, hit, current }], oldest first.
   goal: the value the dashed line marks; goalLabel its text ("10k goal").
   labels: [{ at, text }]: text under bar number `at`.
   dense: thinner gaps, for many bars (a year of weeks).
   label: the chart's aria-label. */
export function drawBarChart(el, { bars, goal, goalLabel, labels, dense, label }) {
    el.innerHTML = `
        <div class="bar-chart${dense ? " dense" : ""}" role="img" aria-label="${label}">
            <div class="bar-chart-goal"><span class="bar-chart-goal-label">${goalLabel}</span></div>
            ${bars.map(b => `<div class="bar-chart-bar${b.hit ? " hit" : ""}${b.current ? " current" : ""}"></div>`).join("")}
        </div>
        <div class="bar-chart-axis">${labels.map(l => `<span class="bar-chart-tick">${l.text}</span>`).join("")}</div>
    `;
    // Room over the tallest bar (and the goal) for the goal's label.
    const top = Math.max(goal, ...bars.map(b => b.value)) * 1.08 || 1;
    el.querySelector(".bar-chart-goal").style.bottom = `${((goal / top) * 100).toFixed(1)}%`;
    el.querySelectorAll(".bar-chart-bar").forEach(function(bar, i) {
        bar.style.height = `${((bars[i].value / top) * 100).toFixed(1)}%`;
    });
    /* Each label centred under its bar; the first and last kept inside the
       chart's edges (left- or right-aligned there instead). */
    const n = bars.length;
    el.querySelectorAll(".bar-chart-tick").forEach(function(tick, i) {
        const centre = ((labels[i].at + 0.5) / n) * 100;
        if (n > 7 && labels[i].at === 0) {
            tick.style.left = "0";
        } else if (n > 7 && labels[i].at === n - 1) {
            tick.style.right = "0";
        } else {
            tick.style.left = `${centre.toFixed(2)}%`;
            tick.classList.add("centred");
        }
    });
}
