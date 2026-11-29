/* A .page-strip (layout/page.css) is painted with the page's pattern so a
   floating button can sit on it looking like empty page while hiding what
   scrolls under it. The page's pattern starts at the screen's top left; shift
   each strip's pattern so it meets the page's. Called once a strip is on
   screen, and again when the screen changes size (rotation, iOS toolbar). */
export function alignPageStrips() {
    for (const strip of document.querySelectorAll(".page-strip")) {
        const rect = strip.getBoundingClientRect();
        strip.style.backgroundPosition = `${-rect.left}px ${-rect.top}px`;
    }
}

window.addEventListener("resize", alignPageStrips);

/* A .pinned-head (layout/page.css) is painted with the page's pattern too.
   It never moves on screen (top 0), so its pattern is shifted by its
   distance from the left once, and again on a resize. Measured from
   layout, not the screen, so a page sliding in doesn't throw it off. */
export function alignPinnedHead(head) {
    const scroller = document.getElementById("app-scroll");
    function align() {
        if (!head.isConnected) {
            window.removeEventListener("resize", align);
            return;
        }
        let left = 0;
        for (let el = head; el && el.id !== "app-scroll"; el = el.offsetParent) left += el.offsetLeft;
        head.style.backgroundPosition = `${-left}px 0px`;
    }
    /* Once something has gone under it, the top's line gets a hard shadow
       (layout/page.css .pinned-head.scrolled), so the contents read as
       passing under it rather than being cut off. */
    function edge() {
        if (!head.isConnected) {
            scroller.removeEventListener("scroll", edge);
            return;
        }
        head.classList.toggle("scrolled", scroller.scrollTop > 0);
    }
    align();
    window.addEventListener("resize", align);
    if (scroller) {
        edge();
        scroller.addEventListener("scroll", edge, { passive: true });
    }
}
