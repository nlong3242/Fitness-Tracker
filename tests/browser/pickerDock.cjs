/* The picker's Add / Replace card, like Create Workout's (workouts.css
   .cw-dock): rounded, floating clear of the screen's bottom edge, with the
   ticked ones as numbered chips and a ⌃ when adding; replacing, the swap
   (old → new) over the button. Measured here for the Add and Replace
   tests. */
async function pickerDock(page) {
    return page.evaluate(() => {
        const dock = document.getElementById("picker-dock");
        if (!dock) return null;
        const r = dock.getBoundingClientRect(), s = getComputedStyle(dock);
        const add = document.getElementById("picker-add-btn"), as = getComputedStyle(add);
        return {
            shown: s.visibility === "visible",
            rounded: parseFloat(s.borderTopLeftRadius) >= 12,
            bare: s.backgroundColor === "rgba(0, 0, 0, 0)" && s.borderTopStyle === "none" && s.boxShadow === "none",
            onScreen: r.top > 0 && r.bottom <= innerHeight - 8,
            softButton: parseFloat(as.borderTopLeftRadius) >= 12 && as.borderTopStyle === "none",
            chips: [...dock.querySelectorAll(".cw-chip b")].map(b => b.textContent),
            up: !!document.getElementById("picker-up"),
            // replacing: [old, new] as the card shows them
            swap: [...dock.querySelectorAll(".picker-swap-old, .picker-swap-new")].map(e => e.textContent.trim()),
            // the numbers in the ticked rows' boxes, in list order
            ticks: [...document.querySelectorAll("#picker-list .picker-checkbox:checked")]
                .map(c => (c.parentElement.querySelector(".cw-tick-n") || {}).textContent ?? null)
        };
    });
}

module.exports = { pickerDock };
