/* A picked photo made ready to send as the profile photo: the square
   chosen on the crop screen (components/photoCrop.js; the centre one if
   none) drawn at 256 × 256 as a JPEG, a few tens of KB (the
   server takes up to 64 KB and re-encodes it again). Drawing it through an
   <img> turns a phone photo the right way up (its orientation is applied)
   and reads whatever the phone can show, HEIC included on an iPhone. */
const PHOTO_SIZE = 256;
const MAX_BYTES = 60 * 1024;

/* crop: { x, y, side } in the picture's own pixels, or none for the
   centre square. */
export async function squarePhoto(file, crop) {
    return squareFrom(await loadPhoto(file), crop);
}

export async function squareFrom(image, crop) {
    const full = Math.min(image.naturalWidth, image.naturalHeight);
    if (!full) throw new Error("not an image");
    const { x, y, side } = crop || {
        x: (image.naturalWidth - full) / 2, y: (image.naturalHeight - full) / 2, side: full };
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_SIZE;
    canvas.height = PHOTO_SIZE;
    const g = canvas.getContext("2d");
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#ffffff";   // a transparent PNG comes out on white
    g.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    g.drawImage(image, x, y, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    // Very busy pictures can come out large: a little more compression then.
    for (const quality of [0.85, 0.7, 0.5]) {
        const blob = await toJpeg(canvas, quality);
        if (blob && blob.size <= MAX_BYTES) return blob;
    }
    throw new Error("too large");
}

// The picked file as an <img>, the right way up. Rejects if it isn't a picture.
export function loadPhoto(file) {
    return new Promise(function(resolve, reject) {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = function() { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = function() { URL.revokeObjectURL(url); reject(new Error("not an image")); };
        image.src = url;
    });
}

function toJpeg(canvas, quality) {
    return new Promise(function(resolve) { canvas.toBlob(resolve, "image/jpeg", quality); });
}
