# Tsu2Track (Fitness-Tracker)

[![Backend tests](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/backend-tests.yml/badge.svg?branch=master)](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/backend-tests.yml) [![Browser tests](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/browser-tests.yml/badge.svg?branch=master)](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/browser-tests.yml) [![iOS tests](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/ios-tests.yml/badge.svg?branch=master)](https://github.com/nlong3242/Fitness-Tracker/actions/workflows/ios-tests.yml)

A mobile-first workout tracker: plan workouts, log every set at the gym, and see how you're doing against last time. It's an iPhone app (Capacitor, on TestFlight) over a Spring Boot backend on Railway with Postgres. In the iPhone app it can also **block distracting apps** while you train (Screen Time), **film your sets** (trimmed to the set automatically, optionally backed up for your other phones), show the workout on the **Lock Screen and Dynamic Island**, and read your **steps** from Apple Health. An Android version is planned.

<p>
  <img src="docs/screenshots/home.png" alt="Home: week strip, today's workout, bodyweight and steps tiles" width="260">
  <img src="docs/screenshots/set-logging.png" alt="Logging sets, with last time's sets shown above as a guide" width="260">
  <img src="docs/screenshots/summary.png" alt="Workout summary: totals, and each set against last time in green and red" width="260">
</p>

## Testing

522 backend tests (run on both H2 and Postgres), 106 browser test scripts, and Swift tests for the iPhone app's native code. All run on GitHub Actions for every push and pull request.

- **Service and repository tests** (`@DataJpaTest`) run the business logic and queries against an in-memory database, such as auth, bodyweight, exercise history and finishing a workout.
- **MockMvc tests** call the REST endpoints the way the app does, checking status codes, JSON and validation. [`DataIsolationTest`](backend/fitness-tracker/src/test/java/com/tsu2track/fitness_tracker/DataIsolationTest.java) has account B try every endpoint with account A's ids, and expects "not found" each time.
- **Browser tests** drive the real app in Chrome with Puppeteer. Each run starts its own backend with a throwaway database, so real data is never touched.
- **iOS tests** run on GitHub's Mac runners: Swift unit tests for the native logic kept in `mobile/ios/App/App/Logic` (such as the set video store), and a wiring check that every plugin method the pages call exists in Swift.

How to run them is under [Running the tests](#running-the-tests).

## Features

### Workouts
- **Workouts and exercises**: create named workouts (Create Workout has the library on the page: tick exercises and they're numbered in the order picked), add more from the same picker, drag to reorder, and replace or remove exercises from each one's ⋮ menu.
- **Workout types**: tag a workout Push, Pull, Legs, Upper, Full body and so on (15 types, or Uncategorised), picked from a drop-down.
- **Search and filter**: the Workouts tab has a search box and a Type filter, like the exercise library. Both stay set when you come back to the tab.
- **Start from anywhere**: Start on the workout list, the workout's page, Home, or today's planned day on the calendar (a later day's plan can't be started yet). An open workout shows **Resume** instead. **One workout in progress at a time**, across all your devices: if another device already has one open, the first set asks whether to go to it or discard it.
- **Reset workout**: deletes every finished session of a workout and keeps the workout itself, its exercises and its repeat. A workout in progress is left alone.

### Logging a workout
- **Last time as hints**: each exercise opens with one row per set you did last time, with those numbers as placeholders. Tapping the set number logs last time's numbers in one tap.
- **Instant**: a set shows as logged and rest starts the moment you tap; the save happens behind it (a failed one comes back as Not saved with ↻). Start and Finish are one request each.
- **Saves as you go**: a set saves when you leave its row. There's no Save button. Saved sets get a green border. Emptying a box un-logs the set, and ✕ deletes the row.
- **Arrows against last time**: green `+2.5` / red `-2` show how each box compares with the same set last time.
- **Offline-tolerant**: a failed save turns the row red with a ↻ retry. Half-typed rows are kept on the device and survive a reload.
- **Exercise types**: weight × reps, reps only (bodyweight), time (planks), distance + time (cardio), and weight + distance in metres with an optional time (carries and sleds). One-sided exercises log left and right separately.
- **RIR** (reps in reserve): an optional narrow box after reps on rep sets (0–10), with last time's as its hint; shown in the summary and the exercise's history.
- **One-side rest**: after the first side of a one-sided set, a shorter rest (0:30 to start, its own switch and length in Settings › Timers) before the other side.
- **Change exercises mid-workout**: add, replace, remove, reorder or reset an exercise for today. At Finish you choose **Today only** or **Update the workout from now on**.
- **Hints from other workouts**: an exercise never done in this workout uses the last time you did it anywhere, and says where ("Last time: from Push Day, 14 Nov").
- **Rest timer**: starts on its own when you log a set, using your rest time (it can be turned off in Settings). A soft card lets you set the time with big −15s / +15s buttons or a quick time (0:30 to 5:00) before starting, and shows a ring with a big "Resting" line and −15s / +15s / Skip while resting. A green **Rest's over** pill shows when it ends (a notification if the app is in the background). It keeps the right time through sleep, reloads and closing the app.
- **Workout stopwatch**: times the workout from Start to Finish. The time is saved on the summary and in past sessions. It can be hidden in Settings.
- **No tab bar during a workout**, so it stays focused. A ‹ Home link leaves it running in the background. The bar also stays hidden while creating a workout or an exercise, in the exercise picker, and on the summary right after Finish.
- **Auto-end**: a workout with nothing logged for 5 hours is finished automatically, and its sets are kept (a "Still training?" notification comes 15 minutes before).

### Block apps (iPhone app, iOS 16+)
- **Settings › Block apps**: pick up to 5 apps to keep (Apple's picker; the allowed ones are listed with their icons). Every other app is shielded from Start until Finish, Discard or auto-end.
- **Unblocks itself** after a set time from Start (1h to 3h, default 2h 30m), even with the app closed (a DeviceActivity monitor extension), with an "Apps unblocked" notification. **Unblock now** is on the page and on the app icon's long-press.
- A block left behind is lifted whenever the app opens with no workout in progress.
- **Notes** per exercise.

### Lock Screen card (iPhone app, iOS 16.2+)
- **A Live Activity for the workout in progress**, on the Lock Screen and in the Dynamic Island: the workout's name, a strip with a segment per exercise (done, this one, still to go), the exercise, a square per set, "Set 2 of 3" and its target. It starts with the workout and goes at Finish or Discard.
- **Resting**, the time left and a bar count down by themselves, with **−15 / +15** buttons (iOS 17). **Ready**, a **Log set 2 ›** button opens the app on that exercise.
- **« / »** (iOS 17) move between the workout's exercises on the card; opening the app then shows the one the card shows.
- **Works with the phone locked**: the buttons run in the app without opening it, and the app picks up their changes the moment it's back on screen. At the rest's end the server pushes the card's Log set look through Apple (APNs), since the sleeping app can't.
- **Dynamic Island**: compact, the set ("2/3") and the time left or the exercise in a word; expanded, the whole card in white on black; minimal, a ring draining with the rest.

### Set videos (iPhone app)
- **A ⋮ on each set row**: Record video (the app's own camera, 1080p, up to 10 minutes, music keeps playing) or Choose video from Photos. With Photos access a chosen video opens at once, read where it is; without it, an "Adding video… 45%" banner shows while Photos copies it over. A filmed set shows a small camera on its number.
- **Trim screen with the set found for you**: recorded or chosen, every video opens on a trim screen whose handles already sit around the set (at most 2:00 kept). It works out when the phone was put down and picked up, then picks the stretch with the most steady movement in between: walking past the camera, getting ready, filming from far away, a tripod and already-trimmed clips are all handled. It only places the handles; drag them to change it. How it works: [`Algorithms Explained.md`](Algorithms%20Explained.md).
- **Made smaller in the background**: Save closes the trim screen at once; the kept stretch is turned into 1080p30 HEVC (about 35 MB a minute) while you carry on, with the set's camera pulsing until it's ready. It finishes after the app is closed too.
- **Watch, share, replace, delete** from the same ⋮ in a live workout, while editing a finished one, and on the summary. Tapping a camera chip on an exercise's History tab plays it. Share opens the share sheet (Save Video puts it in Photos; AirDrop, Messages, Files too), named like "Bench Press - Set 2 - 7 Dec 2026".
- **Sound**: videos play muted; turning the sound on pauses your music, and turning it off or closing the video brings the music back. The microphone is only on while recording, as in Apple's Camera.
- **Kept on the phone**, in the app. Filming before the set is saved works: the video waits on the row and goes with the set when it saves.
- **Backup (optional)**: asked once after your first video, and in Settings › Set videos (Wi-Fi only by default). Each set's video is copied to Cloudflare R2 in the background, even with the app closed, so your other phones can see it: there a set shows a hollow camera, and Play or Share downloads it first. Up to 3 GB per account, the oldest going first past that; videos over 2:00 stay on the phone. Two phones never overwrite each other's newer copy. How the sync decides: [`Algorithms Explained.md`](Algorithms%20Explained.md).
- **Goes with its set**: deleting a set, an exercise's history, a session, a workout or the account deletes its videos, and the warnings say which sets were filmed; Delete video removes the backed-up copy too. A daily tidy-up on the phone, and a sweep every 10 minutes on the server, remove videos whose sets no longer exist. Each account on a shared phone only sees its own.
- **Settings › Set videos**: how many and how much space on this phone, Delete all (this phone's), and the backup switches with what's backed up.

### After a workout
- **Summary**: totals (exercises, sets, reps, volume, time) and each exercise compared with the previous session.
- **Past sessions** per workout, grouped by month, each opening its summary. A session can be deleted from its ⋮ or from its summary's ⋮, and its calendar day goes back to planned (or is cleared).
- **Edit a finished workout**: tap an exercise's box on any summary, or a session on an exercise's History tab. The workout opens on the same set-logging page as a live one, on that exercise. Change, add or delete sets; they save as you go, with no Save or Finish. ‹ Back returns to where you came from, and Next on the last exercise shows the updated summary. Hints compare with the workout before that one, and a new set is logged the way that workout logged the exercise. Records, PRs, charts and next time's hints update on their own. The date and time stay the same. A workout in progress at the same time isn't affected.
  - **Change its exercises**, that day only (the workout's own list stays): **Add exercise** from the title's ⋮, and **Replace**, **Remove** or **Reset** from each exercise's ⋮, as in a live workout. Sets that would go are asked about first, and Remove isn't offered on the last exercise. Reset clears the exercise's history everywhere but keeps it in this workout with empty rows.
  - **An emptied workout is tidied away**: a past workout left with no sets at all is deleted when you leave its page (its calendar day goes back to planned), or at the next app start if the app was closed on it.

### Exercise library
- **309 built-in exercises**, a curated modern list (machines and cables, Smith machine, landmine and trap bar work, carries, sleds and HYROX-style conditioning), each with 3–4 short cues, its main muscles, how it is logged and the other names it goes by, plus your own **Custom** ones. Search (by name or another name: "OHP" finds Overhead Press), a Filters sheet (category, muscle, one or both sides, equipment) that says how many match, and an eye icon to show only Custom exercises.
- **Exercise page**: an Overview tab (cues and details) and a History tab (every session, records, and a trend chart of each day's best over 1M / 3M / 1Y / All).
- **Create and edit** your own exercises (category, type, equipment, compound/isolation, one-sided). Built-ins are read-only, and Edit offers a Custom copy.
- **Reset exercise**: deletes an exercise's finished history in every workout and keeps the exercise.

### Planning and progress
- **Calendar**: plan a workout on a day, skip or delete it, and see finished days marked done.
- **Repeating plans**: on chosen weekdays or every N days, with an optional end date.
- **Home**, on one phone screen:
  - "Hi, name" and a **week strip**: tap a day, swipe or use the arrows for other weeks, and **Today** to come back. Days are marked done, planned or skipped, like the calendar. Under it, this week's workouts against your weekly goal and the week streak (weeks that met their goal).
  - A **card for the selected day**: start today's plan (or any workout), **Resume** one in progress, what was done (View Summary), or what's planned. It always keeps the same size, so nothing jumps while it loads.
  - **Bodyweight** (log today's weigh-in right on the tile) and **Steps** (today against your goal, and the streak) tiles.
  - **Latest PR** (opens that exercise's History) and **Last session** (opens its summary). Back from anything opened on Home returns to the same day, even after a reload.
- **Bodyweight**: log a weigh-in per day and see the chart (1W and longer ranges).
- **Steps** (iPhone app): read from Apple Health on the phone, read only, and never sent to the server. The Steps page has an Overview (today against the goal, days at goal this week, current and best streak) and Trends (1W to 1Y averages, bars with the goal line, best day). Only the step goal is saved with the account.

### Getting around
- A floating, frosted **tab bar** (Home, Workouts, Calendar, Exercises), icons only. A green light on Home shows while a workout is open. Pages you go into (a workout, an exercise, Settings, the live workout) hide it and keep their top pinned while the rest scrolls.
- Every page you open has the same **‹ Back** at its top left, going back to where you came from.

### Accounts
- A first open shows a **Welcome** page and five **intro slides** (real screens of the app, Block apps among them), then a **privacy page** (tick to agree) and **sign-up in five steps**: invite code, email and password (the account is made here), name, weekly goal, and an optional date of birth and height. Then "Make my first workout" or look around first. Closing the app part-way through picks up again at the name.
- **Log in** has its own page; after logging out, or when a login expires, the app opens straight on it. Each account only sees its own data.
- A **profile** (name, optional date of birth, height, weekly goal), edited in Settings, with an optional **profile photo**: tap the avatar to add one, then move and scale it in a round window (drag, pinch or the slider). Saved as a small 256 px JPEG with the account and deleted with it.
- **Permissions**: the iPhone app asks for Steps, Notifications and Screen Time together on first start (Allow all, or Not now); Settings › Permissions shows each, plus Camera & microphone (asked the first time you film a set).
- **Settings**: edit the profile, set the timers (rest time, stopwatch on/off), Block apps, Permissions, change the password, log out on this device or everywhere, and **delete the account** (password again, then a final "are you sure"; the account and everything in it go for good, shared built-in exercises stay).

## Tech stack

- **Backend**: Java 25, Spring Boot 4 (Web MVC, Data JPA, Security, Validation), Postgres in production and an H2 file on the PC, Flyway migrations (`V1`–`V34`, shared plus a few per database), built-in rate limits, Maven wrapper
- **Video storage**: [Cloudflare R2](https://developers.cloudflare.com/r2/) (S3-compatible) for backed-up set videos. The phone uploads and downloads directly with short-lived presigned links signed by the backend (SigV4 by hand, no AWS SDK), so videos never pass through the server
- **Hosting**: [Railway](https://railway.com/) builds the root `Dockerfile` and serves the API over HTTPS, plus the public privacy policy page. The app's own pages aren't served there: the iPhone app carries them and only calls the API. Pushing `master` deploys. Steps in [`deploy/README.md`](deploy/README.md)
- **Frontend**: plain HTML, CSS and JavaScript modules, no framework or build step, with a hash router
- **iOS**: [Capacitor](https://capacitorjs.com/) wrapping `frontend/` (`mobile/`), with native plugins for Screen Time (FamilyControls, ManagedSettings, a DeviceActivity extension), Apple Health steps, local notifications and set videos (camera, photo picker, trim screen, background HEVC processing with AVFoundation, background uploads with `URLSession`, player, share sheet), and a Live Activity widget extension (ActivityKit, SwiftUI, App Intents for its buttons) updated by the server through APNs; signed TestFlight builds on GitHub Actions' Macs, started by hand (`.github/workflows/ios-testflight.yml`; `codemagic.yaml` is the older Codemagic version)
- **Tests**: JUnit 5, MockMvc and `@DataJpaTest` for the backend, Puppeteer browser tests (`tests/browser`), XCTest for the native Swift logic (`mobile/ios/NativeTests`), and GitHub Actions CI

## Project layout

```
backend/fitness-tracker/   Spring Boot app (API, entities, services, Flyway migrations, built-in exercise list)
frontend/                  The web app (index.html, src/views, src/components, styles)
mobile/                    Capacitor iOS shell (uses ../frontend as its web content)
tests/browser/             Browser tests (real Chrome against a throwaway backend)
deploy/                    Railway set-up and the H2 → Postgres move
Dockerfile                 The production image
dev-phone.ps1              Starts everything for phone use over Tailscale
```

## Running it

### Quick start (one computer)

1. Start the backend:
   ```
   cd backend/fitness-tracker
   ./mvnw spring-boot:run
   ```
   The API runs on `http://localhost:8080`. Data is kept in `backend/fitness-tracker/data/`, and new migrations run on start-up.
2. Serve the front end on port 5500 (the default allowed origin), e.g.
   ```
   npx http-server frontend -p 5500 -c-1
   ```
   and open `http://127.0.0.1:5500`. VS Code's Live Server also works.
3. To sign up, the backend needs an invite code: set `APP_INVITE_CODE` before starting it. If it's blank, sign-up is closed. (`dev-phone.ps1` makes a random one once and keeps it in `.dev-invite-code`.)

### On a phone (Windows + Tailscale)

`.\dev-phone.ps1` from the repo root:
- backs up the database (locally, and to OneDrive when signed in)
- starts the backend in its own window, with CORS set for the Tailscale address
- serves the front end on port 5500

Open the printed `http://<tailscale-ip>:5500` in Safari on the phone and add it to the Home Screen. Backend changes need a backend restart; front-end changes only need a reload.

### Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | Backend port |
| `APP_DB_PATH` | `./data/fitness` | H2 database file |
| `APP_INVITE_CODE` | *(blank: sign-up closed)* | Code needed to create an account |
| `APP_CORS_ORIGINS` | `http://127.0.0.1:5500` | Comma-separated origins allowed to call the API |
| `SPRING_PROFILES_ACTIVE` | *(none)* | `prod` on Railway: Postgres from `SPRING_DATASOURCE_URL` / `_USERNAME` / `_PASSWORD` |
| `APNS_KEY` | *(blank: no pushes)* | The APNs key's `.p8` contents, for the Lock Screen card's update at a rest's end |
| `APNS_KEY_ID` / `APNS_TEAM_ID` | *(blank)* | That key's ID and the developer team's ID |
| `APNS_TOPIC` / `APNS_HOST` | `com.tsu2track.app` / `api.push.apple.com` | The app's bundle id; `api.sandbox.push.apple.com` for an app run from Xcode |
| `R2_ACCOUNT_ID` / `R2_BUCKET` | *(blank: no video backup)* | The Cloudflare account and the private bucket for backed-up set videos |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | *(blank)* | An R2 API token with Object Read & Write on that bucket only |

## Running the tests

- **Backend** (573 tests, in-memory database, safe to run while the app is up):
  ```
  cd backend/fitness-tracker
  ./mvnw test
  ```
  They also run on GitHub Actions for every push and pull request, once on H2 and once on Postgres.
- **Browser** (111 scripts covering Home, the tab bar and Back links, page transitions, onboarding and sign-up, the calendar, set logging, the live workout's layout and tabs, the timers, changing exercises mid-workout, Reset, editing a finished workout, the library, Workouts and the picker, Steps, Block apps, set videos (with their backup, against a stand-in backup server) and the Lock Screen card (with a stand-in for the iPhone's Health, Screen Time, camera and Live Activity), Settings, the profile photo and account deletion). They start their own backend on port 8091 with a throwaway database and the front end on 5591, so real data is never touched. They need Java and Chrome or Edge, and also run on GitHub Actions in headless Chrome.
  ```
  cd tests/browser
  npm install
  npm test                 # everything
  npm test -- set-logging  # only files whose name contains this
  ```
  Screenshots go to `test screenshots/` at the repo root.
- **iOS** (the native code): the wiring check runs anywhere with Node; the Swift tests (the set finder, video processing settings, background jobs, backup rules, and more) need a Mac with Xcode, and run on GitHub's Mac runners for every push that touches `mobile/` or `frontend/src/`.
  ```
  node mobile/scripts/check-native.cjs   # every plugin method the pages call exists in Swift
  cd mobile/ios && swift test            # the Swift logic tests (Mac only)
  ```

## API overview

Every call except sign-up, login, `GET /health` and the Lock Screen card's `PUT`/`DELETE /live-card/{key}` (the key is the login there) needs `Authorization: Bearer <token>`. Another account's ids answer 404. Too many requests answer 429 with `Retry-After`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/signup`, `/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/password`, `/auth/delete-account`; `GET /auth/me` |
| Profile | `GET/PUT /profile`; `PUT /profile/rest-seconds`, `/profile/workout-timer`, `/profile/step-goal`; `GET /profile/step-goals` |
| Workouts | `GET/POST /workouts`, `DELETE /workouts/{id}`; `PUT /workouts/{id}/exercise-list`; `DELETE /workouts/{id}/history` (`GET …/history/count` to preview) |
| Workout exercises | `GET/POST /workouts/{id}/exercises`; `POST …/exercises/{exerciseId}/link`; `PUT/DELETE …/exercises/{id}`; `PUT …/exercises/{id}/replace/{replacementId}`; `PATCH …/exercises/order` |
| Repeats | `GET/PUT/DELETE /workouts/{id}/repeat` |
| Exercises | `GET/POST /exercises`; `GET/PUT/DELETE /exercises/{id}`; `POST /exercises/{id}/copy`; `PUT /exercises/{id}/note` |
| Exercise history | `GET /exercises/{id}/history`; `GET /exercises/{id}/last-done`; `GET /exercises/{id}/history/count`, `DELETE /exercises/{id}/history` (`?keepSessionId=` keeps it in a finished workout being edited) |
| Sessions | `GET/POST /workouts/{id}/sessions`; `GET /workouts/{id}/start-data` (everything Start needs); `GET /sessions/{id}`, `/sessions/unfinished`, `/sessions/overview` (everything Home shows), `/sessions/week?weekStart=` (another week's strip), `/sessions/{id}/exercises`; `POST /sessions/{id}/finish`; `DELETE /sessions/{id}`; a finished one's exercises: `POST /sessions/{id}/exercises`, `DELETE /sessions/{id}/exercises/{exerciseId}`, `PUT …/{exerciseId}/replace/{replacementId}`; `POST /sessions/{id}/remove-if-empty`; `GET /workouts/{id}/sessions/{sessionId}/previous-totals` |
| Sets | `GET/POST /sessions/{id}/sets`; `PUT/DELETE /sets/{id}` (also on a finished session); `GET /workouts/{id}/exercises/{exerciseId}/last-sets` |
| Calendar | `GET/POST /scheduled-workouts`; `GET /scheduled-workouts/by-date/{date}`; `PATCH/DELETE /scheduled-workouts/{id}` |
| Bodyweight | `GET /bodyweight`, `/bodyweight/summary`; `PUT/DELETE /bodyweight/{date}` |
| Set videos | `POST /sets/{id}/video/upload-url` (a presigned upload link), `POST /sets/{id}/video/complete`; `GET /sets/{id}/video/download-url`; `DELETE /sets/{id}/video`; `GET /set-videos` (what's backed up, and whether backup is available); `POST /sets/existing` (which of these sets still exist, for the phone's tidy-up) |
| Lock Screen card | `POST /live-card` (a key for this workout's card); `PUT /live-card/{key}` (its push address, the rest's end and its ready look); `DELETE /live-card/{key}` |

## Roadmap

- App Store release after TestFlight testing
- An Android version (Capacitor Android, Health Connect, Block apps through an Accessibility service), built and released through Google Play's internal testing
- Assisted exercises logged so that less assistance reads as progress
