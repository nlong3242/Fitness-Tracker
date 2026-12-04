import { keptPhoto, fetchPhoto, uploadPhoto, deletePhoto } from "../api.js";
import { showActionMenu } from "../components/actionMenu.js";
import { loadPhoto, squareFrom } from "../utils/photo.js";
import { cropPhoto } from "../components/photoCrop.js";
import { showNotice } from "./settingsNotice.js";

/* --- Profile photo ---
   The round avatar on the card: the photo, or the name's first letter (the
   email's when there's no name). Tapping it opens a small menu: Add photo,
   or Change photo / Remove photo. Add and Change open the phone's own
   picker (library, camera, files); then the crop screen (move and zoom
   it in a round window: components/photoCrop.js, Cancel keeps the photo
   as it was), and the chosen square is shrunk on the phone
   (utils/photo.js) and kept with the account. The copy kept on
   the device shows at once; the server is checked behind it. */
export const CAMERA = `<svg viewBox="0 0 12 10"><path d="M4 0h4l1 1.5h2a1 1 0 0 1 1 1V9a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V2.5a1 1 0 0 1 1-1h2z"/><circle class="lens" cx="6" cy="5.6" r="2.2"/></svg>`;
let avatarLetter = "?";
let photoUrl = null;

export function setAvatarLetter(letter) {
    avatarLetter = letter;
    drawAvatar();
}

function drawAvatar() {
    const avatar = document.getElementById("settings-avatar");
    if (!avatar) return;
    avatar.classList.toggle("has-photo", !!photoUrl);
    if (photoUrl) {
        avatar.innerHTML = `<img src="${photoUrl}" alt="">`;
    } else {
        avatar.textContent = avatarLetter;
    }
}

export function wirePhoto(letter) {
    avatarLetter = letter;
    const kept = keptPhoto();
    photoUrl = kept ? kept.url : null;
    drawAvatar();
    fetchPhoto().then(function(url) {
        photoUrl = url;
        drawAvatar();
    }).catch(function() { /* offline: the kept copy stays */ });

    const button = document.getElementById("settings-avatar-btn");
    const input = document.getElementById("settings-photo-input");
    button.onclick = function() {
        const pick = function() { input.value = ""; input.click(); };
        showActionMenu(button, photoUrl
            ? [{ label: "Change photo", onSelect: pick }, { label: "Remove photo", danger: true, onSelect: removePhoto }]
            : [{ label: "Add photo", onSelect: pick }]);
    };
    input.onchange = function() {
        const file = input.files && input.files[0];
        if (file) savePhoto(file);
    };
}

async function savePhoto(file) {
    showNotice("");
    let image;
    try {
        image = await loadPhoto(file);
    } catch (e) {
        showNotice("That file isn't a photo the app can use.", true);
        return;
    }
    const crop = await cropPhoto(image);
    if (!crop) return;
    const button = document.getElementById("settings-avatar-btn");
    if (!button) return;
    button.classList.add("busy");
    try {
        let blob;
        try {
            blob = await squareFrom(image, crop);
        } catch (e) {
            showNotice("That file isn't a photo the app can use.", true);
            return;
        }
        photoUrl = await uploadPhoto(blob);
        drawAvatar();
    } catch (e) {
        showNotice(e.status === 400 ? "That file isn't a photo the app can use."
            : "Couldn't save the photo. Check your connection and try again.", true);
    } finally {
        if (document.body.contains(button)) button.classList.remove("busy");
    }
}

async function removePhoto() {
    showNotice("");
    try {
        await deletePhoto();
        photoUrl = null;
        drawAvatar();
    } catch (e) {
        showNotice("Couldn't remove the photo. Check your connection and try again.", true);
    }
}
