# Algorithms Explained

Two algorithms from Set Video Sync, told simply, the way I'd talk about them in an interview. For the exact numbers and code, see `Set Video Sync Plan.md`, `SetFinder.swift` and `setVideoBackup.js`.

---

## 1. Finding the set in a gym video

### The problem
People film their sets by propping the phone up, walking to the bench, doing the set, walking back and picking the phone up. The clip might be 3 minutes, but the set is 30 seconds. I wanted the trim screen to **open with the handles already around the set**, on the phone, in about a second, with no AI model and no server.

### The key insight
**The phone stands still while it films.** So anything that changes in the picture is the person. If *the whole picture* changes, the phone itself is moving (being set down or picked up). **The set is the biggest sustained movement in between.**

### Step 1: turn the video into numbers
- Take **2 frames a second**, shrink each to a tiny 64 px-wide greyscale picture, and cut it into 8×8 squares (112 squares for portrait).
- Compare each frame with the one before. A square **"changed"** if its pixels differ by more than a small threshold, which ignores camera noise.
- The result is a timeline: twice a second, which squares moved. Everything after this is plain number crunching on that list, so it's **unit-tested on made-up and real timelines** without a phone.

### Step 2: find when the phone was set down and picked up
- **85%+ of the picture changing** means the phone is moving.
- **Set down** is the end of the movement at the start of the clip; **picked up** is the start of the movement at the end.
- Real-life cases:
  - **Moved it again for a better angle** (within 15 s): still setting it down.
  - **The wobble as it settles:** still setting it down.
  - **Touched it just before picking it up:** counts as picking it up.
  - **Tripod or an already trimmed clip** (no phone movement): the clip's own start and end stand in.
  - **Held in the hand the whole time:** nothing found, so fall back to the last 60 s.

#### How the 15 s rule tells "moved the phone" from "walked away" or "did the set"
It doesn't judge by timing. Within those 15 s, only one kind of movement counts: **the whole picture changing at once**.
- **Moving the phone:** the camera itself moves, so nearly every square changes: **85% or more** of the picture.
- **Walking away or doing the set:** the camera is still, so only the squares where your body is change: usually **10–60%**.
- So: after set down, look ahead 15 s; any sample at 85%+ means the phone was moved again, and set down moves to after it. The 15 s only limits how far it looks; the 85% is what tells them apart. The same works before pick-up.
- **The settling wobble** uses a lower bar (40%), but only for samples *straight after* set down, stopping at the first calm one, so walking away afterwards isn't swallowed.
- **Edge case:** walking right past the lens, filling 85%+ of the picture within 15 s, looks like the phone moving. Set down moves a little later. That's harmless, since the set is found separately, and nobody starts a set seconds after putting the phone down.

> "It doesn't judge by time, it judges by how much of the picture changes. Moving the camera changes nearly every pixel; a person moving in front of a still camera only changes the part where they are. The 15-second window just limits how far ahead it looks for that whole-picture signature."

### Step 3: find the set between those two moments
1. **Learn this clip's "quiet" level:** roughly twice the clip's typical calm movement, clamped to a sensible range. Every gym and angle is different, so the threshold adapts per clip.
2. **Find stretches of activity** above that level, joining gaps under 4 s, at least 5 s long.
3. **Pick the stretch with the most total movement**, not the longest one. A short burst, like someone walking past the camera, loses to a sustained set.
   - **Unless a later one follows a real break:** a later stretch more than 10 s after the one before it, with at least half the most movement, wins. Warming up or getting ready at the same machine can move more than the set itself (`IMG_6960`: 30 s at the cable before an 18 s break, then the set). The break counts from the stretch just before, so a set split by breathers stays one.
4. **Ignore the walk to the bench and back.** Movement in the first 10 s after set down and the last 10 s before pick-up doesn't count when choosing. Otherwise walking right past the camera (big and close) beats the actual set (smaller, further back). And a stretch that runs straight out of set down or into pick-up and stays inside those 10 s **is** that walk: it's never the set, even when nothing else qualifies. In `IMG_6957` the set was too faint to pass and the walk back was the only stretch left, so the handles opened on the walk.
5. **Filmed from far away:** the person is only a few squares wide, so nothing passes the threshold. Look again at just the busiest squares; the set is where most of them move together (at least half of them, and at least twice their own quiet level). That also makes flexing beforehand lose to the set. Standing at a cable the whole clip keeps the arms' squares busy all along; their quiet level pushes the bar past 100%, and nothing is the set.

#### What the "quiet level" is
The bar a moment has to clear to count as "something happening", worked out **separately for each clip**, because background movement differs a lot: a still phone in a quiet garage might see 1–2% of the picture change at rest, while a busy gym with people behind you and flickering lights sees 5–6% all the time. One fixed number would either flag the whole busy clip or miss a distant set in the quiet one.

Worked out only between set down and pick-up:
1. **The typical calm moment:** sort the samples by movement and take the one 10% of the way up (the 10th percentile). The calmest tenth of a gym clip is resting or standing still, so this is background, and it isn't thrown by one frozen frame the way the very lowest would be.
2. **Doubled:** something must move at least twice the background to count.
3. **Kept between 8% and 12%** of the picture:
   - **8% floor:** in a very still clip, doubled noise might be 2%, and scratching your face would count.
   - **12% cap:** when the set fills most of the clip (a trimmed video), even the 10th percentile lands inside the set; without the cap the bar would rise above the set and miss it.

**Why the 10th and not the 20th (changed 2026-12-08):** a cable set filmed from the floor (`IMG_6955`) moved only 4–9% of the picture, for 30 of the 73 s between set down and pick-up. The only really still moment was a 5 s brace before it, under a fifth of the clip, so the 20th percentile landed *inside the set* (5.4%), doubled to 10.7%: above the set, which never became a candidate, and the setup at the machine won instead. The 10th percentile is real stillness (2.7%), so the bar drops to the 8% floor and the set wins. The cap couldn't catch it: the bar was under 12%, just above a faint set.

**But not on the phone:** those numbers came from reading the video on a computer. The phone shrinks frames its own way and sees less movement: on its own samples (its report) the same set moves only 2–8% of the picture, under the 8% floor, so the setup still wins there. A 6% floor finds it but cuts `IMG_6957`'s set in half, so the floor stays and this clip waits for the pose tracker. Its test holds what the phone does.

Then, after light smoothing (±1 s), every stretch above the bar for at least 5 s (gaps under 4 s joined) is a candidate.

**Example:**
- **Busy gym:** 10th percentile 5%, doubled to 10%. The set (~30%) clears it; people walking behind (~6%) don't.
- **Quiet garage:** 1%, doubled to 2%, raised to the 8% floor. The set clears it; breathing between sets doesn't.

> "Instead of a hard-coded threshold, each clip sets its own: the 10th-percentile motion, which is almost always background, doubled for a noise margin, then clamped to a sane range, so very still clips and clips that are mostly the set both work."

#### Why the join gap stays at 4 s
The 4 s join only decides **which stretch is the set**; step 4 finds its real edges. Keeping the two jobs apart is deliberate. A bigger join gap (say 10 s) would cause false merges:
- **Walking up, then the set:** merged; the merged stretch wins as a whole and its start lands on the walk.
- **Getting ready or flexing, then the set:** merged (the far-away clip we fixed).
- **The set, then walking back to the phone:** merged at the end.
- **Someone walking behind you** just before or after: merged.
- **Two short bursts**, each too short alone (adjusting the seat, then a passer-by): merged into one fake "set" long enough to count.

A short join gap keeps the candidates clean; the edges are fixed separately.

#### A rest mid-set (the known asymmetry)
A rest longer than about 4–5 s splits the set into two candidates, and the one with more total movement becomes the core. Then step 4:
- **Forwards (the end):** crosses pauses up to **10 s**, so a breather before the last reps is kept.
- **Backwards (the start):** stops at about **1 s** of real stillness, on purpose, so getting ready isn't pulled in.

| Which half moved more | Result |
|---|---|
| The first half (usual: fresh reps move more) | The end walks forward over the rest: ✅ whole set |
| The second half (a couple of reps, rack or re-grip for 5+ s, then the real set) | The start stops at the rest: ❌ the first reps are cut (handles still start 2 s early; drag them) |

Where it would matter:

| Scenario | Likely? | Result |
|---|---|---|
| Breather before the last reps | Common | ✅ |
| Re-grip or re-rack after 1–2 reps, then the full set | Occasional | ❌ first reps can be cut |
| Rest-pause / cluster sets | Niche | ✅ usually (first chunk biggest); rests over 10 s end the set |
| Slow or paused reps (tempo) | Occasional | ✅ mostly (see below) |
| Drop set (stripping plates) | Niche | ⚠️ stripping is movement in the set area, so it often bridges |
| Spotter on the last reps | Occasional | ✅ |

**Decision (2026-12-07):** leave it; try it in real use first. If it bites, the targeted fix is to join an earlier candidate within 10 s **only if it moves in the same set area**. That keeps walking up and flexing out (they happen elsewhere in the picture), but it could pull in fiddling at the bench, so build it only against a real clip that shows the problem.

#### Slow movement: two different sensitivities
In step 3, slow movement below the bar for over ~4 s counts as a gap, the same as a rest. But the two steps measure differently:
- **Step 3 (choosing):** the share of the **whole picture**; the bar is 8–12%. Coarse, so noise can't make fake sets.
- **Step 4 (edges):** the share of just the **set area** (the squares where you moved during the chosen stretch). Fine-grained.

Example: you cover 20 of the 112 squares. A slow rep moves 5 of them:
- **Whole picture:** 5 / 112 ≈ **4%**, below the bar, so a gap in step 3.
- **Set area:** 5 / 20 = **25%**, above its bar (15%, or its own quiet level doubled), so it counts as moving in step 4.

| Slow part | Step 3 | Step 4 | Result |
|---|---|---|---|
| Brief dip (under ~4 s) | joined | n/a | ✅ |
| Long slow part after the busier part | split | the end walks on (and crosses true stillness up to 10 s) | ✅ |
| Long slow part before the busier part | split | the start walks back while the set area moves | ✅ usually |
| Truly still in the set area for over ~1 s, before the busier part | split | the start stops there | ❌ |

Still weak spots:
- **Very far away:** a slow rep may move only 1–2 squares, under 15% even of the set area.
- **Isometric holds** (paused squat, dead hang) longer than ~1 s **before** the busiest part stop the backward walk. After it, holds up to 10 s are fine.

> "Choosing the set uses a coarse, whole-picture threshold so noise can't create fake sets; extending its edges uses a fine, set-area-only measure, so slow reps too faint for the first stage still count once we know where the set is happening."

### Step 4: find the set's exact edges
- **The set area** is the squares that move during the chosen stretch (where the bench or rack is).
- **Start:** walk backwards while the set area keeps moving. Getting into position counts; walking up from elsewhere doesn't.
  - "Moving" is measured against the set area's quiet level **away from the chosen stretch**. Measured over the whole clip, a long set sets its own bar, and the lighter first reps fall under it: in `IMG_6955` the bar was 0.67 of the set area while the first reps moved 0.2–0.3, so the start stopped 4 s late. Away from the set, the bar is 0.22.
  - The end keeps the whole-clip bar on purpose: a lower one lets the walk back to the phone count as the set (`IMG_6848` ran 15 s long).
- **End:** walk forwards across pauses up to 10 s, so a breather before the last reps doesn't cut the set short.
- **Walking back to the phone** (as much movement outside the set area as inside): trimmed off.

### Step 5: place the handles
- **Set found:** 2 s before the set to 3 s after, never outside set down and pick-up.
- **Set fills over half the picture** (filmed very close): start at least 5 s after set down, clear of the hand.
- **No set found:** from 5 s after set down to pick-up.
- **Nothing found at all:** the last 60 s.
- **Over 2 minutes:** keep the end and pull the start in.

### Step 6: check it with body tracking
Movement can't tell a person from a busy gym, or a set from getting ready that moves just as much. So a second finder looks for **you, doing reps**, and the handles move once, when both are done.

- **The model:** MediaPipe's pose model (the full one), not Apple's Vision. The same model runs on iPhone, Android and in a browser, so it was tuned on a computer on the real clips, and the Android app can use it too. It gives 33 points on a body; 13 are used (head, shoulders, elbows, wrists, hips, knees, ankles).
- **Side by side with movement:** it starts as the trim screen opens and reads the video at 2 frames a second, 384 px wide, finding the poses in each frame as it comes and keeping only the points (a 4½-minute clip's pictures would take ~500 MB). It uses the frames between set down and pick-up once movement has found them.
- **Far away, it zooms in:** if movement's set area is only a few squares, pose reads that stretch again, just the area around it (3 times its size), read just big enough for that area to be 384 px wide. Filming from the floor across the gym (`IMG_6843`), a person was found in 100 of 322 frames on the whole picture and in 322 of 322 zoomed in.
- **A closer look at you:** the model finds a person by their face first, so a hand or handle in front of it at the top of every rep loses you (`IMG_6957`, a cable set: found in 21 of 46 frames of the set). With no reps found and you missing in at least 15 % of the middle (10 s in from each end, clear of the walks), pose reads that stretch again, just the box around you. `IMG_6957` went to 46 of 46 frames, and its handles from 9–54.5 s to 27.5–54.5 s (the real set 26–49). It costs ~2.5 s more, on 2 of the 8 test clips.
- **You:** the person seen most in one place, at one size. Each frame, the pose nearest that place is you. Following a person from frame to frame broke every time someone walked past.
- **Rhythm:** your points, measured from your own torso in body heights, repeating every 1.5–6 s while the torso stays put, over an 8 s window, breaks up to 4 s joined. Walking, standing still or fiddling with the machine doesn't repeat.
- **Reps:** in the longest stretch of rhythm, the point that repeats most, followed down and up. A rep is a full cycle of about the usual size. The set starts at the first rep. The last reps slow down and are often missed, so **the end stays movement's**.
- **Together:**
  - **They agree:** movement's set, but starting no more than 2 s before the first rep (getting ready trimmed off).
  - **They don't overlap:** the reps are the set, and movement finds its edges (`IMG_6955`: 39–75 s for the real 38–70, where movement alone took the setup, 3–35.5).
  - **No reps found:** movement's answer, as before.
- **Speed:** 17 ms a frame on an iPhone (2.5 s for an 80 s clip), mostly while movement is still reading the video, and split between two copies of the model taking every other frame (each frame is looked at on its own, so the poses are the same). On the phone the handles came about 2 s later than with movement alone, before the split.

### How I tested it
- **Eight real gym clips:** lat pulldown, squat, a re-placed phone, filming from far away, walking past the phone, a long faint cable set, a cable set that looks like its own getting ready, and a set after a busier warm-up in a busy gym. All eight are fixtures in the tests, taken from the phone's own reports (exactly what the app sees).
- **The phone reads frames a little differently** from my JavaScript copy (Chrome on Windows, different HDR handling), and borderline clips can come out differently: making the copy slightly more sensitive moved some clips by 30 s or more. Fixtures from the phone's own numbers are the fix for that: **a long press on the line under the video** on the trim screen shares a text file of what the finder saw (its samples, in the fixtures' format, and what it made of them).
- **About 40 made-up cases**, one per rule: pauses mid-set, slow last reps, tripod, already trimmed, held by hand, a 4:30 recording, and more.
- **Body tracking:** the eight clips' poses are fixtures too (`PoseCheckTests`); the phone's and the computer's poses for the same clip are 0.35 % of the picture apart. Made-up cases: curls (found from the first rep), nobody, standing still, walking past, someone smaller curling further back, a face hidden at the top of every rep (a closer look). `IMG_6957`'s closer poses are a fixture too.
- **I mirrored the Swift code in JavaScript** so I could run it on real videos on Windows and look at contact sheets of what it picked.

### Honest limits
- Movement sees **changed squares, not a person**, so a busy gym behind you counts as movement; body tracking is the check for that, but it finds clear reps in only some clips at 2 frames a second (4 of the 8), and otherwise movement decides alone.
- **A long set moving under 8% of the picture isn't found by movement on the phone** (`IMG_6955`, 2–8%); body tracking finds it from its reps.
- **A set that moves like the getting ready** (`IMG_6957`: a cable set from the floor, ~20 s of getting ready at the same cable) isn't found by movement; body tracking finds it only with the closer look, and that rule (15 % missing, 4 s rhythm breaks joined) was tuned on this one clip. Exercises with the hands passing the face (face pulls, overhead presses) are the real test.
- A rest of more than 10 s mid-set ends the set there.
- It never decides anything final: it only **places the handles**, and the person can drag them.
- Body tracking's settings were chosen on these eight clips; new clips are the real test.

### One-liner
> "A motion-based heuristic: downsample the video into a grid of changed squares, use whole-frame motion to detect the phone being set down and picked up, then pick the stretch with the most sustained movement in between, with an adaptive threshold per clip and special handling for walking past, filming from far away, tripods and pre-trimmed clips. Fully unit-tested on real and synthetic motion timelines."

---

## 2. Backing videos up and syncing between phones

### The problem
Users film their gym sets on their phone. I wanted those videos backed up to the cloud, so a second phone (or a reinstall) could see them. The constraints:
- **Videos are big** (20–70 MB), so uploads must survive the app closing, poor signal and "Wi-Fi only".
- **Storage costs money**, so each account gets a 3 GB cap, and nothing goes through my server's bandwidth.
- **Two phones can change the same video**, and they must never overwrite each other's newer copy.

### Architecture: the server never touches the video
1. The phone asks my server: "I want to upload set 123's video, 25 MB, 40 seconds."
2. The server checks the set is theirs, checks the size and length limits, and makes room under the cap. It returns a **presigned URL**: a link that lets the phone upload one file straight to Cloudflare R2, valid for a few hours.
3. The phone uploads the file directly to R2 with **iOS's background uploader**. iOS keeps going even if the app is closed, and wakes the app when it's done.
4. The phone tells the server "complete". The server checks the file really is in R2 and isn't too big, marks it backed up, and deletes the set's previous video if it had one.

My server only does small requests, while R2 handles the heavy traffic.

### The sync decision: what should go up?
Comparing "phone's video vs cloud's video" isn't enough. If they differ, you don't know which one is newer. So each phone remembers **how big each video was the last time this phone synced it** (uploaded or downloaded). With that:

| Case | What happened | Action |
|---|---|---|
| Never synced, nothing in the cloud | New video | **Upload** |
| Never synced, cloud has the same size | Already there | Remember it as synced |
| Never synced, cloud has a *different* video | The other phone got there first | **Keep both**: this one stays local, nothing is overwritten |
| Synced, local size changed | Replaced on *this* phone | **Upload** |
| Synced, local unchanged, cloud changed | Replaced on the *other* phone | **Delete the stale local copy**; the new one downloads when played |
| Synced, local unchanged, cloud gone | Deleted elsewhere, or removed by the cap | **Don't re-upload** (otherwise deletes never stick) |
| Synced, nothing changed | In sync | Nothing |

A video recorded on this phone is marked "changed here" straight away, so a deliberate replace always wins.

**Key insight:** it's last-sync-state tracking, the same idea Dropbox-style sync uses. Without it you get ping-pong (two phones endlessly overwriting each other) or deleted videos coming back.

### Before uploading: is the video ready?
- **Over 2 minutes:** stays on the phone. The app never trims it for you.
- **Bitrate over 6 Mbps or size over 80 MB:** it's a raw recording from before processing existed. It's compressed once (to 1080p30 HEVC), then uploaded. If it's still too big, it's left alone; there are no infinite retries.
- **Still being processed, or already uploading:** skipped for now.

### Failure cases
- **App closed mid-upload:** iOS finishes it and relaunches the app in the background. The result is held until the page is ready to hear it.
- **Waiting for Wi-Fi too long:** the link expires and R2 answers 403. The app asks for a fresh link.
- **Upload finished but you're offline when the app confirms it:** the confirmation is saved and retried later.
- **Video deleted or replaced mid-upload:** the upload sends a *hard link* of the file (not a copy), so the upload isn't broken, and it costs no extra space.
- **Two backup runs at once:** only one runs at a time. A request during a run queues exactly one more run afterwards.
- **Set deleted on any device:** a server sweep every 10 minutes deletes its video. A nightly sweep removes orphan files in R2.
- **Account deleted:** all of its R2 files are deleted at once.

### Downloads
Nothing downloads by itself, so 3 GB never lands on a phone by surprise. A set with a cloud-only video shows a hollow camera badge. Tapping Play gets a short-lived download link, downloads with a progress bar, then plays.

### One-liner
> "Direct-to-storage uploads with presigned URLs, OS-managed background transfers, and per-device last-sync tracking so two phones can't overwrite each other's changes, with every failure path either retried or cleaned up by a sweep."
