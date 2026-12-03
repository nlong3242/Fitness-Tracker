/* The notice line on the Settings page (saved, failed, ...). */

export function showNotice(message, isError = false) {
    const notice = document.getElementById("settings-notice");
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = !message;
    notice.classList.toggle("error", isError);
}
