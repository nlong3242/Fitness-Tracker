export function attachLongPressDrag(rowEl, opts) {
    const longPressMs = (opts && opts.longPressMs) || 180;
    const cancelThreshold = (opts && opts.cancelThreshold) || 8;
    const armedMoveThreshold = (opts && opts.armedMoveThreshold) || 5;
    const axis = (opts && opts.axis) || "y";  // "y" (default) or "x"

    let state = "idle"; // idle | pressing | armed | dragging
    let pressTimer = null;
    let pointerId = null;
    let startX = 0, startY = 0;
    let lastPointerX = 0, lastPointerY = 0;
    let originRect = null;
    let originIndex = -1;
    let placeholder = null;
    let listEl = null;
    let autoScrollAnimId = null;
    let lastTickAt = 0;   // sideways auto-scroll: the last frame's time
    let carry = 0;        // ...and the part of a pixel not yet scrolled

    rowEl.addEventListener("pointerdown", onPointerDown);
    rowEl.addEventListener("contextmenu", function(e) {
        if (state === "armed" || state === "dragging") e.preventDefault();
    });
    // Once the long press has armed a drag, the finger moving must drag,
    // not scroll: the row may let the page or its list scroll (the live
    // workout's tabs scroll sideways), so a quick swipe still scrolls.
    rowEl.addEventListener("touchmove", function(e) {
        if ((state === "armed" || state === "dragging") && e.cancelable) e.preventDefault();
    }, { passive: false });

    function onPointerDown(e) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        // Skip when pointerdown lands on a NESTED interactive element (Remove
        // button, set input, etc.) so those keep working normally. If rowEl
        // is itself the interactive element (e.g., a pill <button>), proceed.
        const interactive = e.target.closest("button, input, textarea, select, a");
        if (interactive && interactive !== rowEl) return;
        pointerId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        state = "pressing";
        pressTimer = setTimeout(arm, longPressMs);
        rowEl.addEventListener("pointermove", onPointerMove);
        rowEl.addEventListener("pointerup", onPointerUp);
        rowEl.addEventListener("pointercancel", onPointerCancel);
    }

    function onPointerMove(e) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (state === "pressing") {
            if (Math.abs(dx) > cancelThreshold || Math.abs(dy) > cancelThreshold) {
                resetListeners();
            }
        } else if (state === "armed") {
            if (Math.abs(dx) > armedMoveThreshold || Math.abs(dy) > armedMoveThreshold) {
                beginDrag();
                onDragMove(e);
            }
        } else if (state === "dragging") {
            onDragMove(e);
        }
    }

    function onPointerUp() {
        if (state === "dragging") {
            endDrag(true);
        } else {
            resetListeners();
        }
    }

    function onPointerCancel() {
        if (state === "dragging") {
            endDrag(false);
        } else {
            resetListeners();
        }
    }

    function arm() {
        pressTimer = null;
        if (state === "pressing") state = "armed";
    }

    function resetListeners() {
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
        rowEl.removeEventListener("pointermove", onPointerMove);
        rowEl.removeEventListener("pointerup", onPointerUp);
        rowEl.removeEventListener("pointercancel", onPointerCancel);
        state = "idle";
    }

    function beginDrag() {
        state = "dragging";
        listEl = rowEl.parentElement;
        originIndex = Array.from(listEl.children).indexOf(rowEl);
        originRect = rowEl.getBoundingClientRect();

        placeholder = document.createElement(rowEl.tagName);
        placeholder.className = "drag-placeholder";
        if (axis === "x") {
            placeholder.style.width = rowEl.offsetWidth + "px";
            placeholder.style.height = rowEl.offsetHeight + "px";
            placeholder.style.flexShrink = "0";
        } else {
            placeholder.style.height = rowEl.offsetHeight + "px";
        }
        listEl.insertBefore(placeholder, rowEl);

        rowEl.classList.add("dragging");
        rowEl.style.position = "fixed";
        rowEl.style.left = originRect.left + "px";
        rowEl.style.top = originRect.top + "px";
        rowEl.style.width = originRect.width + "px";
        rowEl.style.margin = "0";
        rowEl.style.zIndex = "1000";
        rowEl.style.pointerEvents = "none";

        listEl.addEventListener("click", swallowClick, true);

        try { rowEl.setPointerCapture(pointerId); } catch (_) {}
        document.addEventListener("keydown", onKeyDown);
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
    }

    function onDragMove(e) {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        rowEl.style.left = (originRect.left + (e.clientX - startX)) + "px";
        rowEl.style.top = (originRect.top + (e.clientY - startY)) + "px";
        recomputePlaceholder();
        maybeStartAutoScroll();
    }

    /* Place the placeholder by comparing the pointer's current position
       against each sibling's midpoint along the drag axis. Extracted so the
       auto-scroll loop can re-run it after each scroll step (the user's
       pointer may be stationary but new siblings have moved into range). */
    function recomputePlaceholder() {
        const siblings = Array.from(listEl.children).filter(c => c !== rowEl && c !== placeholder);
        let insertBeforeNode = null;
        for (const sib of siblings) {
            const r = sib.getBoundingClientRect();
            const past = axis === "x"
                ? lastPointerX < r.left + r.width / 2
                : lastPointerY < r.top + r.height / 2;
            if (past) {
                insertBeforeNode = sib;
                break;
            }
        }
        if (placeholder.nextSibling !== insertBeforeNode) {
            listEl.insertBefore(placeholder, insertBeforeNode);
        }
    }

    /* While dragging near an edge, scroll so off-screen places can be
       reached without letting go: sideways, listEl itself (the live
       workout's tabs); up and down, the page's scroller (#app-scroll). */
    function maybeStartAutoScroll() {
        if (autoScrollAnimId !== null) return;
        autoScrollAnimId = requestAnimationFrame(axis === "x" ? autoScrollTick : autoScrollTickY);
    }

    // The nearest ancestor that scrolls up and down.
    function verticalScroller() {
        for (let el = listEl.parentElement; el; el = el.parentElement) {
            const oy = getComputedStyle(el).overflowY;
            if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return el;
        }
        return document.scrollingElement;
    }

    /* The part of the screen the list shows through: under a pinned top
       (layout/page.css .pinned-head) if the page has one, above the tab bar
       if it's showing and the screen's bottom otherwise. */
    function visibleBand(scroller) {
        const box = scroller === document.scrollingElement
            ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
        let top = Math.max(0, box.top);
        let bottom = Math.min(window.innerHeight, box.bottom);
        const head = scroller.querySelector && scroller.querySelector(".pinned-head");
        if (head && head.contains(listEl) === false) {
            const r = head.getBoundingClientRect();
            if (r.height > 0) top = Math.max(top, r.bottom);
        }
        const nav = document.getElementById("bottom-nav");
        if (nav) {
            const r = nav.getBoundingClientRect();
            if (r.height > 0) bottom = Math.min(bottom, r.top);
        }
        return { top, bottom };
    }

    /* Up and down: the further into the 70 px edge zone, the faster (up to
       about 16 px a frame); stops at either end of the page. */
    function autoScrollTickY() {
        if (state !== "dragging") {
            autoScrollAnimId = null;
            return;
        }
        const scroller = verticalScroller();
        const band = visibleBand(scroller);
        const zone = 70;
        const maxSpeed = 16;
        let step = 0;
        if (lastPointerY < band.top + zone) {
            step = -Math.ceil(maxSpeed * Math.min(1, (band.top + zone - lastPointerY) / zone));
        } else if (lastPointerY > band.bottom - zone) {
            step = Math.ceil(maxSpeed * Math.min(1, (lastPointerY - (band.bottom - zone)) / zone));
        }
        const before = scroller.scrollTop;
        if (step !== 0) scroller.scrollTop = before + step;
        if (scroller.scrollTop !== before) {
            recomputePlaceholder();
            autoScrollAnimId = requestAnimationFrame(autoScrollTickY);
        } else {
            autoScrollAnimId = null;
        }
    }

    function autoScrollTick() {
        if (state !== "dragging") {
            autoScrollAnimId = null;
            return;
        }
        /* Sideways (the live workout's exercise tabs): by time, not per
           frame, so a 120 Hz screen isn't twice as fast; from about 40 px a
           second just inside the 60 px edge zone up to 260 at the edge. The
           part of a pixel each frame doesn't move is carried over. */
        const now = performance.now();
        const dt = Math.min(50, now - (lastTickAt || now - 16));
        lastTickAt = now;
        const rect = listEl.getBoundingClientRect();
        const edgeZone = 60;
        const minSpeed = 40, maxSpeed = 260;  // px a second
        let dir = 0, depth = 0;
        if (lastPointerX < rect.left + edgeZone) {
            dir = -1;
            depth = (rect.left + edgeZone - lastPointerX) / edgeZone;
        } else if (lastPointerX > rect.right - edgeZone) {
            dir = 1;
            depth = (lastPointerX - (rect.right - edgeZone)) / edgeZone;
        }
        if (dir === 0) {
            carry = 0;
            lastTickAt = 0;
            autoScrollAnimId = null;
            return;
        }
        const speed = minSpeed + (maxSpeed - minSpeed) * Math.min(1, depth);
        carry += dir * speed * dt / 1000;
        const whole = carry < 0 ? Math.ceil(carry) : Math.floor(carry);
        carry -= whole;
        const before = listEl.scrollLeft;
        const maxScroll = listEl.scrollWidth - listEl.clientWidth;
        listEl.scrollLeft = Math.max(0, Math.min(maxScroll, before + whole));
        const atEnd = dir < 0 ? listEl.scrollLeft <= 0 : listEl.scrollLeft >= maxScroll - 1;
        if (listEl.scrollLeft !== before) recomputePlaceholder();
        if (atEnd) {
            carry = 0;
            lastTickAt = 0;
            autoScrollAnimId = null;
        } else {
            autoScrollAnimId = requestAnimationFrame(autoScrollTick);
        }
    }

    function endDrag(commit) {
        if (autoScrollAnimId !== null) {
            cancelAnimationFrame(autoScrollAnimId);
            autoScrollAnimId = null;
        }
        carry = 0;
        lastTickAt = 0;
        document.removeEventListener("keydown", onKeyDown);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        try { rowEl.releasePointerCapture(pointerId); } catch (_) {}

        let toIndex = originIndex;
        if (commit) {
            const filtered = Array.from(listEl.children).filter(c => c !== rowEl);
            toIndex = filtered.indexOf(placeholder);
        }

        rowEl.classList.remove("dragging");
        rowEl.style.position = "";
        rowEl.style.left = "";
        rowEl.style.top = "";
        rowEl.style.width = "";
        rowEl.style.margin = "";
        rowEl.style.zIndex = "";
        rowEl.style.pointerEvents = "";
        placeholder.remove();
        placeholder = null;

        if (commit && toIndex !== -1 && toIndex !== originIndex) {
            opts.onReorder(originIndex, toIndex);
        }

        /* A drag ends in a stray click, which must not count as a tap. iOS
           can deliver it to whatever is now where the press started (after
           a reorder, a neighbour, e.g. the pill that moved into slot 1)
           rather than to the dragged row, so swallow clicks anywhere in the
           list for a moment, not just on this row. */
        const draggedIn = listEl;
        setTimeout(function() { draggedIn.removeEventListener("click", swallowClick, true); }, 400);
        resetListeners();
    }

    function swallowClick(e) {
        e.stopImmediatePropagation();
        e.preventDefault();
    }

    function onKeyDown(e) {
        if (e.key === "Escape" && state === "dragging") endDrag(false);
    }
}
