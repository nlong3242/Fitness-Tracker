import { escapeHtml } from "../utils/format.js";

// The ‹ of every back link (".back-link"), drawn as a line so it matches
// the label's weight.
export const BACK_GLYPH = `<svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg>`;

/* A page's ‹ back link: its id (the page wires up where it goes), and its
   label as plain text (escaped here). nav: marks it data-nav="back" (the
   Cancel/Back of Edit exercise and the exercise picker). */
export function backLinkHtml(id, label, { nav = false } = {}) {
    return `<button type="button" class="back-link" id="${id}"${nav ? ` data-nav="back"` : ""}>${BACK_GLYPH} ${escapeHtml(label)}</button>`;
}
