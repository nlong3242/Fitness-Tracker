import { MUSCLES } from "../config.js";
import { escapeHtml } from "../utils/format.js";
import { alignPageStrips } from "../utils/pageStrip.js";
import { backLinkHtml } from "../components/backLink.js";

/* The exercise form's pick pages (exerciseEdit.js): its cues, its muscles
   and its equipment, each drawn over the form with a Back that hands the
   choice back (done). No state of their own between openings. */

/* Up to MAX_CUES cues of up to CUE_MAX characters: 10 × 390 plus the line
   breaks stays under the server's 4000 (CreateExerciseRequest.cues). */
const MAX_CUES = 10;
const CUE_MAX = 390;
const PIXEL_X = `<svg viewBox="0 0 7 7" aria-hidden="true" fill="currentColor">${[0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${i}" y="${i}" width="1" height="1"/><rect x="${6 - i}" y="${i}" width="1" height="1"/>`).join("")}</svg>`;

/* The cues, a page of their own over the exercise form: a box per cue
   ("Cue #1", "Cue #2", ...) each with an ✕, and + Add cue for another.
   Return and pasted lines start a new box, as a cue is one line. Drawn
   over the form by openSubPage; it holds no route of its own, like the
   form. done(cues) gets the boxes' text,
   empty ones dropped. */
export function openCuesPage(container, start, done) {
    const cues = start.length ? [...start] : [""];
    // No cues yet: straight to typing the first.
    let focusIndex = start.length ? -1 : 0;

    const sub = openSubPage(container, "exe-cues-page", `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("cues-back-btn", "Back", { nav: true })}
        </div>
        <h2 class="exh-page-title">Cues</h2>
        <p class="exe-cues-intro">Short reminders for doing it well, one per box. They show as a list on the exercise's Overview.</p>
        <div id="cues-list"></div>
        <button type="button" class="dashed-add-btn" id="cues-add-btn">+ Add cue</button>
        <p class="exe-field-note" id="cues-max-note" hidden>Up to ${MAX_CUES} cues.</p>
    `);
    const page = sub.page;

    const list = page.querySelector("#cues-list");
    const addBtn = page.querySelector("#cues-add-btn");
    const maxNote = page.querySelector("#cues-max-note");

    // Each box grows with its text: no scrolling inside a box.
    function fit(box) {
        box.style.height = "auto";
        box.style.height = `${box.scrollHeight + 4}px`;
    }

    function draw() {
        list.innerHTML = cues.map((c, i) => `
            <div class="modal-field cue-field">
                <label class="exe-label" for="cue-${i}">Cue #${i + 1}</label>
                <div class="cue-box">
                    <textarea id="cue-${i}" rows="1" maxlength="${CUE_MAX}" enterkeyhint="next" placeholder="e.g. Keep your chest up"></textarea>
                    <button type="button" class="cue-remove-btn" data-index="${i}" aria-label="Remove cue ${i + 1}">${PIXEL_X}</button>
                </div>
            </div>`).join("");
        list.querySelectorAll("textarea").forEach(function(box, i) {
            box.value = cues[i];
            box.oninput = function() {
                // Pasted lines: one box each.
                const parts = box.value.split(/\r?\n/);
                if (parts.length > 1) {
                    const extra = parts.slice(1).map(p => p.trim()).filter(Boolean).slice(0, MAX_CUES - cues.length);
                    cues.splice(i, 1, parts[0], ...extra);
                    focusIndex = i + extra.length;
                    draw();
                    return;
                }
                cues[i] = box.value;
                fit(box);
            };
            // Return: a new cue after this one.
            box.onkeydown = function(e) {
                if (e.key !== "Enter" || e.isComposing) return;
                e.preventDefault();
                if (cues.length >= MAX_CUES) return;
                cues.splice(i + 1, 0, "");
                focusIndex = i + 1;
                draw();
            };
        });
        list.querySelectorAll(".cue-remove-btn").forEach(function(btn) {
            btn.onclick = function() {
                cues.splice(Number(btn.dataset.index), 1);
                draw();
            };
        });
        const full = cues.length >= MAX_CUES;
        addBtn.hidden = full;
        maxNote.hidden = !full;
        list.querySelectorAll("textarea").forEach(fit);
        if (focusIndex >= 0) {
            const box = list.querySelectorAll("textarea")[focusIndex];
            focusIndex = -1;
            if (box) {
                box.focus();
                box.setSelectionRange(box.value.length, box.value.length);
            }
        }
    }

    addBtn.onclick = function() {
        if (cues.length >= MAX_CUES) return;
        cues.push("");
        focusIndex = cues.length - 1;
        draw();
    };
    page.querySelector("#cues-back-btn").onclick = function() {
        sub.close();
        done(cues.map(c => c.trim()).filter(Boolean));
    };
    draw();
}

/* A page of the form's own (Cues, muscle groups), drawn over it: the
   form's page is taken off the screen whole and put back by close(), so
   what was typed there, its handlers and its scroll are kept. The page
   transitions see two different pages (utils/pageTransition.js): it
   slides in, and close() from a ‹ Back (.back-link) slides back. */
function openSubPage(container, className, html) {
    const formNodes = [...container.childNodes];
    const page = document.createElement("div");
    page.className = className;
    page.innerHTML = html;
    container.replaceChildren(page);
    document.getElementById("app-scroll").scrollTo(0, 0);
    return {
        page,
        close() {
            container.replaceChildren(...formNodes);
            alignPageStrips();
        }
    };
}

/* Muscles in the list's order (config.js MUSCLES), any old word not on
   it after them. */
function inMuscleOrder(list) {
    const known = MUSCLES.filter(m => list.includes(m));
    return [...known, ...list.filter(m => !MUSCLES.includes(m))];
}

/* Primary or secondary muscle groups, picked from one list of every
   muscle: primary ones deep pink, secondary ones green, so both groups
   show on either page. A tap adds or takes off a muscle of this page's
   group; the other group's are locked (marked with their group), changed
   on their own page.
   An old word not on the list shows after it, so it can be taken off.
   ‹ Back returns to the form: done(primary, secondary). */
export function openMusclesPage(container, mode, startPrimary, startSecondary, done) {
    let primary = [...startPrimary];
    let secondary = [...startSecondary];
    const isPrimary = mode === "primary";
    const groupOf = m => primary.includes(m) ? "primary" : secondary.includes(m) ? "secondary" : "";
    openPickPage(container, {
        title: `${isPrimary ? "Primary" : "Secondary"} muscle groups`,
        intro: isPrimary
            ? "Tap the muscles it mainly works. You can pick more than one. Secondary ones are changed on the Secondary page."
            : "Tap the muscles it also works. Primary ones are changed on the Primary page.",
        legend: [["primary", "Primary"], ["secondary", "Secondary"]],
        label: "Muscles",
        choices: [...MUSCLES, ...[...primary, ...secondary].filter(m => !MUSCLES.includes(m))],
        groupOf,
        // The other group's are locked, marked with their group.
        lockedTag: m => groupOf(m) !== "" && groupOf(m) !== mode ? (groupOf(m) === "primary" ? "Primary" : "Secondary") : null,
        picked: m => groupOf(m) === mode,
        tap(m) {
            const toggle = list => list.includes(m) ? list.filter(x => x !== m) : inMuscleOrder([...list, m]);
            if (isPrimary) primary = toggle(primary);
            else secondary = toggle(secondary);
        },
        back() { done(primary, secondary); }
    });
}

/* The equipment: one at most. A tap picks it (in place of another);
   the picked one tapped again clears it. One from before that isn't on
   the list is a choice too (choices). ‹ Back: done(equipment or ""). */
export function openEquipmentPage(container, choices, start, done) {
    let equipment = start || "";
    openPickPage(container, {
        title: "Equipment",
        intro: "Tap what it's done with. Tap it again to clear it.",
        legend: null,
        label: "Equipment",
        choices,
        groupOf: e => e === equipment ? "primary" : "",
        lockedTag: () => null,
        picked: e => e === equipment,
        tap(e) { equipment = equipment === e ? "" : e; },
        back() { done(equipment); }
    });
}

/* The page the muscles and the equipment are picked on: a title, a
   line, maybe a colour key, then every choice in two columns. opts:
     choices          - the names, in order
     groupOf(c)       - "primary" (deep pink), "secondary" (green) or ""
     lockedTag(c)     - a word for a choice that can't be tapped here, else null
     picked(c)        - pressed on this page (for screen readers)
     tap(c)           - change the caller's state; the page then redraws
     back()           - after ‹ Back has put the form back
     legend           - [[group, label], ...] or null; label: the grid's name */
function openPickPage(container, opts) {
    const sub = openSubPage(container, "exe-pick-page", `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("pick-back-btn", "Back", { nav: true })}
        </div>
        <h2 class="exh-page-title">${escapeHtml(opts.title)}</h2>
        <p class="exe-cues-intro">${escapeHtml(opts.intro)}</p>
        ${opts.legend ? `<div class="pick-key" aria-hidden="true">${opts.legend.map(([g, l]) => `<span><i class="pick-swatch ${g}"></i>${escapeHtml(l)}</span>`).join("")}</div>` : ""}
        <div class="pick-grid" id="pick-grid" role="group" aria-label="${escapeHtml(opts.label)}"></div>
    `);
    const grid = sub.page.querySelector("#pick-grid");

    function draw() {
        grid.innerHTML = opts.choices.map(c => {
            const tag = opts.lockedTag(c);
            return `<button type="button" class="pick-btn ${opts.groupOf(c)}" data-choice="${escapeHtml(c)}" aria-pressed="${opts.picked(c)}"${tag ? " disabled" : ""}>${escapeHtml(c)}${tag ? `<span class="pick-btn-tag">${escapeHtml(tag)}</span>` : ""}</button>`;
        }).join("");
        for (const b of grid.querySelectorAll(".pick-btn")) {
            b.onclick = function() {
                opts.tap(b.dataset.choice);
                draw();
            };
        }
    }

    sub.page.querySelector("#pick-back-btn").onclick = function() {
        sub.close();
        opts.back();
    };
    draw();
}
