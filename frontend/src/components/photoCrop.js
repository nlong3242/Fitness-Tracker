/* The profile photo's crop screen, as iPhone's "Move and Scale": the
   picked picture in a square, with a round window showing what the avatar
   will show. Drag to move it; pinch, the slider or the mouse wheel to zoom
   (up to 4×). The picture always fills the square, so there's never an
   empty edge. Cancel, or Choose.

   cropPhoto(image): image is a loaded <img> (utils/photo.js loadPhoto).
   → { x, y, side }, the chosen square in the picture's own pixels, or
   null if cancelled. */

const MAX_ZOOM = 4;

export function cropPhoto(image) {
    const w = image.naturalWidth, h = image.naturalHeight;
    const screen = document.createElement("div");
    screen.className = "photo-crop";
    screen.id = "photo-crop";
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-label", "Move and scale the photo");
    screen.innerHTML = `
        <p class="photo-crop-title">Move and scale</p>
        <div class="photo-crop-frame" id="photo-crop-frame">
            <div class="photo-crop-window" aria-hidden="true"></div>
        </div>
        <input type="range" class="photo-crop-zoom" id="photo-crop-zoom" min="1" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="Zoom">
        <div class="photo-crop-actions">
            <button type="button" class="big-btn quiet" id="photo-crop-cancel">Cancel</button>
            <button type="button" class="big-btn" id="photo-crop-choose">Choose</button>
        </div>`;
    document.body.appendChild(screen);
    const frame = screen.querySelector("#photo-crop-frame");
    // The loaded picture itself (its file's address is already let go).
    const img = image;
    img.className = "photo-crop-img";
    img.id = "photo-crop-img";
    img.alt = "";
    img.draggable = false;
    frame.prepend(img);
    const slider = screen.querySelector("#photo-crop-zoom");

    // The square's side on screen (px), the scale that just fills it (zoom
    // 1), and where the picture's top-left corner is in the square.
    const size = frame.getBoundingClientRect().width;
    const fill = size / Math.min(w, h);
    let zoom = 1;
    let left = (size - w * fill) / 2;
    let top = (size - h * fill) / 2;

    function scale() { return fill * zoom; }

    // Keeps the picture over the whole square.
    function clamp() {
        const s = scale();
        left = Math.min(0, Math.max(size - w * s, left));
        top = Math.min(0, Math.max(size - h * s, top));
    }

    function draw() {
        clamp();
        const s = scale();
        img.style.width = `${w * s}px`;
        img.style.height = `${h * s}px`;
        img.style.transform = `translate(${left}px, ${top}px)`;
        slider.value = String(zoom);
    }

    // Zoom to z, keeping the point (px, py) of the square where it is.
    function zoomTo(z, px = size / 2, py = size / 2) {
        const before = scale();
        zoom = Math.min(MAX_ZOOM, Math.max(1, z));
        const after = scale();
        left = px - (px - left) * after / before;
        top = py - (py - top) * after / before;
        draw();
    }

    // Fingers (or the mouse) on the picture: one moves it, two pinch.
    const pointers = new Map();
    let pinch = null;
    const local = e => {
        const r = frame.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    frame.addEventListener("pointerdown", function(e) {
        frame.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, local(e));
        pinch = null;
        e.preventDefault();
    });
    frame.addEventListener("pointermove", function(e) {
        if (!pointers.has(e.pointerId)) return;
        const was = pointers.get(e.pointerId);
        const now = local(e);
        pointers.set(e.pointerId, now);
        if (pointers.size === 1) {
            left += now.x - was.x;
            top += now.y - was.y;
            draw();
            return;
        }
        const [a, b] = [...pointers.values()];
        const apart = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) {
            left += mid.x - pinch.mid.x;
            top += mid.y - pinch.mid.y;
            zoomTo(zoom * apart / pinch.apart, mid.x, mid.y);
        }
        pinch = { apart, mid };
    });
    const lift = function(e) {
        pointers.delete(e.pointerId);
        pinch = null;
    };
    frame.addEventListener("pointerup", lift);
    frame.addEventListener("pointercancel", lift);
    frame.addEventListener("wheel", function(e) {
        e.preventDefault();
        const p = local(e);
        zoomTo(zoom * Math.exp(-e.deltaY / 300), p.x, p.y);
    }, { passive: false });
    slider.addEventListener("input", function() { zoomTo(Number(slider.value)); });

    draw();

    return new Promise(function(resolve) {
        function close(result) {
            document.removeEventListener("keydown", onKey);
            screen.remove();
            resolve(result);
        }
        function onKey(e) { if (e.key === "Escape") close(null); }
        document.addEventListener("keydown", onKey);
        screen.querySelector("#photo-crop-cancel").onclick = function() { close(null); };
        screen.querySelector("#photo-crop-choose").onclick = function() {
            const s = scale();
            const side = Math.min(w, h, size / s);
            close({
                x: Math.min(w - side, Math.max(0, -left / s)),
                y: Math.min(h - side, Math.max(0, -top / s)),
                side
            });
        };
    });
}
