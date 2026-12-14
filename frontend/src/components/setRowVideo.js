/* A set row's video (utils/setVideo.js), in the iPhone app only: the ⋮ that
   takes the place of the row's × (Record video, Choose video, Delete set;
   with a video: Play, Share, Replace, Delete video, Delete set), and the
   camera badge on the set number while the row has one, pulsing while
   it's still being made (Play and Share then say it'll be ready soon).

   Last time's video (live workout, utils/lastVideos.js): the newest video
   filmed at the row's place, from an earlier time. While the row has
   none of its own, a faint badge says there is one; "Play last video (7
   Dec)" is in the ⋮ either way, downloading it first if it's only backed
   up. It's never the row's own: filming this row doesn't touch it.

   The video follows the row, not just its set:
   - filmed before the set is saved (or while it's saving), it waits under
     a draft key, kept with the row's draft (drafts.js), and moves to the
     set's id once the set has one (saved());
   - a set emptied or gone from the server leaves the row; its video goes
     back under a draft key with it (unsaved()), for the set the row
     saves next;
   - removing the row deletes it (deleted()).
   Keys name the account ("a7-123", "a7-draft-…"; utils/setVideo.js).

   Backup (utils/setVideoBackup.js): a video saved here asks the one
   question (if not asked yet) and is backed up when on. A set whose
   video is backed up from another phone, not on this one, shows a hollow
   badge (.video-remote); Play and Share download it first, with a bar.
   Delete video deletes the backed-up copy too.

   createRowVideo(row, { numEl, deleteRow, deleteAsks, onChange }): numEl
   gets the badge; deleteRow() is what × did (left out: no Delete set);
   deleteAsks: deleteRow asks its own question, so a set with a video isn't
   asked about twice (a summary's rows, views/summary.js, where row is
   just { _savedSet }); onChange() after the video changes (the row
   re-saves its draft); shareName() the shared file's name
   (videoShareName); lastVideo() last time's video at the row's place
   ({ setId, date } or null; left out: none). Returns the ⋮ button's owner: { button,
   saved(set), unsaved(), deleted(), draftKey(), restoreDraft(key) }. */
import { createMoreButton, showActionMenu } from "./actionMenu.js";
import { showConfirmModal, showNoticeModal, showChoiceModal } from "./modals.js";
import { openAppSettings } from "../utils/reminders.js";
import { showVideoProgress } from "./videoProgress.js";
import {
    backedUpOnly, isBackedUp, loadBackedUp, fetchSetVideo, deleteBackup, offerSetVideoBackup, backUpSetVideos,
    videoChangedHere
} from "../utils/setVideoBackup.js";
import {
    hasSetVideo, loadSetVideos, recordSetVideo, chooseSetVideo, playSetVideo, shareSetVideo,
    moveSetVideo, deleteSetVideos, draftVideoKey, isDraftVideoKey, setVideosListed, videoKey, ensureVideoAccount,
    setVideoProcessing, onSetVideoChange
} from "../utils/setVideo.js";
import { onLastVideos } from "../utils/lastVideos.js";
import { formatShortDate } from "../utils/format.js";

export function createRowVideo(row, { numEl, deleteRow, deleteAsks = false, onChange, shareName, lastVideo }) {
    // Where this row's video is kept: its set's key, a draft key, or null.
    let key = null;
    let busy = false;

    // The set's key once it has an id (not while it's still on its way),
    // and the account is known.
    function setKey() {
        const set = row._savedSet;
        return set && set.id != null && !set.pending ? videoKey(set) : null;
    }

    function refresh() {
        if (!key) {
            const k = setKey();
            if (k && hasSetVideo(k)) key = k;
        }
        // Gone from the phone (only known once its list has been read).
        if (key && setVideosListed() && !hasSetVideo(key)) key = null;
        const making = key !== null && setVideoProcessing(key);
        const remote = remoteOnly();
        numEl.classList.toggle("has-video", key !== null || remote);
        numEl.classList.toggle("video-processing", making);
        numEl.classList.toggle("video-remote", remote);
        numEl.classList.toggle("last-video", key === null && !remote && last() !== null);
        button.setAttribute("aria-label", `Options for this set${making ? " (its video is being made)"
            : key ? " (has a video)" : remote ? " (its video is backed up, not on this phone)" : ""}`);
    }

    // Last time's video at this row's place, on this phone or backed up:
    // { key, date }, or null.
    function last() {
        const v = lastVideo ? lastVideo() : null;
        const k = v ? videoKey(v.setId) : null;
        if (!k || k === setKey() || !(hasSetVideo(k) || isBackedUp(k))) return null;
        return { key: k, date: v.date };
    }

    // Backed up from another phone, not on this one.
    function remoteOnly() {
        const k = setKey();
        return key === null && k !== null && backedUpOnly(k);
    }

    /* A backed-up video brought to this phone, a bar showing how far.
       → false (and said) if it couldn't be. */
    async function download() {
        if (!remoteOnly()) return key !== null;
        const k = setKey();
        let bar = null;
        const ok = await fetchSetVideo(k, function(fraction) {
            if (!bar) bar = showVideoProgress("Downloading video…");
            bar.set(fraction);
        });
        if (bar) bar.close();
        if (ok) {
            key = k;
            refresh();
            return true;
        }
        refresh();
        await showNoticeModal(remoteOnly()
            ? "This set's video couldn't be downloaded. Check your connection and try again."
            : "This set's video isn't backed up any more.");
        return false;
    }

    // A video being made is done: the badge follows (the row gone: stop).
    const stopWatching = onSetVideoChange(function(change) {
        if (!numEl.isConnected) {
            stopWatching();
            return;
        }
        const l = last();
        if (change.key === key || change.key === setKey() || (l && change.key === l.key)) refresh();
    });
    // Last time's videos known (they're asked for after the page opens).
    const stopLast = onLastVideos(function() {
        if (!numEl.isConnected) {
            stopLast();
            return;
        }
        refresh();
    });

    async function stillMaking() {
        if (!setVideoProcessing(key)) return false;
        await showNoticeModal("This set's video is still being made. It'll be ready in a moment.");
        return true;
    }

    const button = createMoreButton("Options for this set", function() {
        refresh();
        return key || remoteOnly() ? withVideoItems() : noVideoItems();
    });
    button.classList.add("plain", "set-input-more");

    const deleteSetItem = deleteRow ? [{ label: "Delete set", danger: true, onSelect: () => run(removeRow) }] : [];

    // "Play last video (7 Dec)", when there is one.
    function lastItems() {
        const l = last();
        return l ? [{ label: `Play last video (${formatShortDate(l.date)})`, onSelect: () => run(playLast) }] : [];
    }

    function noVideoItems() {
        return [
            ...lastItems(),
            { label: "Record video", onSelect: () => run(() => keep("record")) },
            { label: "Choose video", onSelect: () => run(() => keep("pick")) },
            ...deleteSetItem
        ];
    }

    function withVideoItems() {
        return [
            { label: "Play video", onSelect: () => run(play) },
            ...lastItems(),
            { label: "Share video", onSelect: () => run(share) },
            { label: "Replace video", onSelect: () => run(replace) },
            { label: "Delete video", danger: true, onSelect: () => run(deleteVideo) },
            ...deleteSetItem
        ];
    }

    // One at a time: a second tap while the camera or a question is open
    // does nothing.
    async function run(action) {
        if (busy) return;
        busy = true;
        try {
            await action();
        } finally {
            busy = false;
        }
    }

    async function keep(method) {
        await ensureVideoAccount();
        // Under the set's key if it has one, else a draft key (a new one, so
        // a failed recording never touches a video the row already has).
        const target = setKey() || (isDraftVideoKey(key) ? key : draftVideoKey());
        if (!target) {
            await explain("failed");
            return;
        }
        // A chosen one takes a moment to come over from Photos: a bar shows
        // how far, from when the picker closes (recording is instant). All
        // of it over, the trim screen opens on top, and the bar goes.
        let bar = null;
        const result = method === "record" ? await recordSetVideo(target) : await chooseSetVideo(target, {
            onProgress: function(fraction) {
                if (fraction >= 1) {
                    if (bar) bar.close();
                    bar = null;
                    return;
                }
                if (!bar) bar = showVideoProgress();
                bar.set(fraction);
            }
        });
        if (bar) bar.close();
        if (!result.saved) {
            await explain(result.reason);
            return;
        }
        // A draft replaced by a new one: the old one goes.
        if (key && key !== target) await deleteSetVideos([key]);
        key = target;
        // The set got its id while the camera was open.
        const k = setKey();
        if (isDraftVideoKey(key) && k && await moveSetVideo(key, k)) key = k;
        if (!isDraftVideoKey(key)) videoChangedHere(key);
        refresh();
        onChange();
        await offerSetVideoBackup();
        backUpSetVideos();
    }

    async function explain(reason) {
        if (reason === "cancelled") return;
        if (reason === "denied") {
            const open = await showConfirmModal(
                "Tsu2Track can't use the camera. Turn on Camera for Tsu2Track in iPhone Settings.", "Open Settings");
            if (open) openAppSettings();
            return;
        }
        if (reason === "no-camera") {
            await showNoticeModal("This iPhone has no camera to record with.");
            return;
        }
        await showNoticeModal("The video couldn't be saved. Try again.");
    }

    async function share() {
        if (await stillMaking() || !(await download())) return;
        await shareSetVideo(key, shareName ? shareName() : null);
    }

    async function play() {
        if (await stillMaking() || !(await download())) return;
        if (await playSetVideo(key)) return;
        // Gone from the phone meanwhile: the badge goes too.
        await loadSetVideos(true);
        refresh();
        onChange();
        await showNoticeModal("This set's video isn't on this phone any more.");
    }

    // Last time's: downloaded first if it's only backed up.
    async function playLast() {
        const l = last();
        if (!l) return;
        if (setVideoProcessing(l.key)) {
            await showNoticeModal("That video is still being made. It'll be ready in a moment.");
            return;
        }
        if (!hasSetVideo(l.key)) {
            let bar = null;
            const ok = await fetchSetVideo(l.key, function(fraction) {
                if (!bar) bar = showVideoProgress("Downloading video…");
                bar.set(fraction);
            });
            if (bar) bar.close();
            refresh();
            if (!ok) {
                await showNoticeModal("Last time's video couldn't be downloaded. Check your connection and try again.");
                return;
            }
        }
        if (await playSetVideo(l.key)) return;
        await loadSetVideos(true);
        refresh();
        await showNoticeModal("Last time's video isn't on this phone any more.");
    }

    async function replace() {
        const how = await showChoiceModal("Replace this set's video?", [
            { label: "Record a new one", value: "record" },
            { label: "Choose one", value: "pick" }
        ]);
        if (how) await keep(how);
    }

    async function deleteVideo() {
        const k = setKey();
        const backedUp = k !== null && isBackedUp(k);
        const ok = await showConfirmModal(backedUp
            ? "Delete this set's video? It's deleted from your backup too, so your other phones lose it."
            : "Delete this set's video? It's only kept in Tsu2Track, unless you saved it to Photos.", "Delete video");
        if (!ok) return;
        if (key) await deleteSetVideos([key]);
        if (backedUp) await deleteBackup(k);
        key = null;
        refresh();
        onChange();
    }

    async function removeRow() {
        if ((key || remoteOnly()) && !deleteAsks) {
            const ok = await showConfirmModal("Delete this set and its video?", "Delete set");
            if (!ok) return;
        }
        await deleteRow();
    }

    loadSetVideos().then(refresh);
    loadBackedUp().then(refresh);
    refresh();

    /* saved / unsaved / deleted run one after another: a set gone from the
       server is unsaved() then, at once, saved() as a new set, and the
       second must see where the first left the video. */
    let chain = Promise.resolve();
    function inTurn(step) {
        chain = chain.then(step, step);
        return chain;
    }

    return {
        button,
        // The row's set has its id: a waiting video moves to it.
        saved: set => inTurn(async function() {
            if (isDraftVideoKey(key) && set && set.id != null) {
                if (await moveSetVideo(key, set)) {
                    key = videoKey(set);
                    videoChangedHere(key);
                    backUpSetVideos();
                }
                refresh();
                onChange();
            } else {
                refresh();
            }
        }),
        // The row's set is gone, the row stays: its video waits on the row.
        unsaved: () => inTurn(async function() {
            if (!key || isDraftVideoKey(key)) return;
            const draft = draftVideoKey();
            key = (await moveSetVideo(key, draft)) ? draft : null;
            refresh();
            onChange();
        }),
        // The row is gone: so is its video.
        deleted: () => inTurn(async function() {
            if (!key) return;
            const gone = key;
            key = null;
            await deleteSetVideos([gone]);
        }),
        draftKey() {
            return isDraftVideoKey(key) ? key : null;
        },
        // A draft row put back after a reload, with the video it had.
        restoreDraft(draft) {
            if (!isDraftVideoKey(draft)) return;
            key = draft;
            loadSetVideos().then(refresh);
            refresh();
        }
    };
}
