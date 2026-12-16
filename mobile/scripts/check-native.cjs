/* Checks the iPhone app's wiring that Windows can't build to see, and that
   would otherwise only show up as a failed TestFlight build or a plugin
   that quietly does nothing on the phone:

   1. every Swift file in ios/App/App is in App.xcodeproj and compiled
      (a file left out of project.pbxproj is simply not built);
   2. every in-app plugin is registered in AppViewController
      (SceneDelegate.swift), and the methods it lists in pluginMethods are
      the @objc methods it has (one missing from the list is "not
      implemented" in JS);
   3. every plugin method the frontend calls (a utils wrapper's
      `const PLUGIN = "X"` + call("m"), or nativeCall("X", "m")) exists;
      npm plugins (Health) are left out;
   4. Info.plist and Info-Debug.plist ask for the same permissions, and
      each API that needs a permission text has it (iOS ends the app
      without one);
   5. app-wide settings stay set (shake-to-undo off; sound that mixes
      with other apps', never switched off).

   node mobile/scripts/check-native.cjs  (also run by
   .github/workflows/ios-tests.yml and before a TestFlight build). */
const fs = require("fs");
const path = require("path");

const mobile = path.join(__dirname, "..");
const appDir = path.join(mobile, "ios", "App", "App");
const pbxproj = readText(path.join(mobile, "ios", "App", "App.xcodeproj", "project.pbxproj"), "utf8");
const frontendSrc = path.join(mobile, "..", "frontend", "src");

const problems = [];

// A file as text, Windows line endings (a Windows checkout) made "\n", so
// the checks below read the same on every machine.
function readText(file) {
    return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

function walk(dir, keep, skip) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!skip.includes(entry.name)) out.push(...walk(full, keep, skip));
        } else if (keep(entry.name)) {
            out.push(full);
        }
    }
    return out;
}

// ---- 1. Swift files in the Xcode project ----

// public/ is the copied frontend (cap sync), not code.
const swiftFiles = walk(appDir, n => n.endsWith(".swift"), ["public", "Assets.xcassets", "Base.lproj"]);
for (const file of swiftFiles) {
    const rel = path.relative(appDir, file).split(path.sep).join("/");
    const name = path.basename(file);
    const ref = new RegExp(`/\\* ${escape(name)} \\*/ = \\{isa = PBXFileReference;[^}]*path = "?${escape(rel)}"?;`);
    if (!ref.test(pbxproj)) problems.push(`${rel}: not in App.xcodeproj (no file reference with path = ${rel})`);
    if (!pbxproj.includes(`/* ${name} in Sources */ = {isa = PBXBuildFile;`)) problems.push(`${rel}: not compiled (no "${name} in Sources" build file)`);
    const inPhase = new RegExp(`isa = PBXSourcesBuildPhase;[^}]*${escape(`/* ${name} in Sources */`)}`);
    if (!inPhase.test(pbxproj)) problems.push(`${rel}: not in a Sources build phase`);
}

function escape(s) {
    return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

// ---- 2. Plugins: registered, methods listed ----

const swiftText = Object.fromEntries(swiftFiles.map(f => [f, readText(f, "utf8")]));
const allSwift = Object.values(swiftText).join("\n");
const plugins = {};   // jsName -> { className, methods }
for (const [file, text] of Object.entries(swiftText)) {
    const classRe = /class (\w+): CAPPlugin, CAPBridgedPlugin/g;
    let m;
    while ((m = classRe.exec(text))) {
        const className = m[1];
        const body = text.slice(m.index);
        const jsName = (body.match(/jsName = "(\w+)"/) || [])[1];
        const listBlock = (body.match(/pluginMethods: \[CAPPluginMethod\] = \[([\s\S]*?)\n    \]/) || [])[1] || "";
        const listed = [...listBlock.matchAll(/name: "(\w+)"/g)].map(x => x[1]);
        const objc = [...body.matchAll(/@objc func (\w+)\(_ call: CAPPluginCall\)/g)].map(x => x[1]);
        const where = path.basename(file);
        if (!jsName) problems.push(`${where}: ${className} has no jsName`);
        for (const name of listed) if (!objc.includes(name)) problems.push(`${where}: ${className} lists "${name}" but has no @objc func ${name}(_ call: CAPPluginCall)`);
        for (const name of objc) if (!listed.includes(name)) problems.push(`${where}: ${className}.${name} is not in pluginMethods (JS gets "not implemented")`);
        if (!/class AppViewController[\s\S]*?capacitorDidLoad\(\)[\s\S]*?\n    \}/.test(allSwift)) {
            problems.push("AppViewController.capacitorDidLoad not found");
        } else {
            const didLoad = allSwift.match(/class AppViewController[\s\S]*?capacitorDidLoad\(\)([\s\S]*?)\n    \}/)[1];
            if (!didLoad.includes(`registerPluginInstance(${className}())`)) problems.push(`${className} is not registered in AppViewController.capacitorDidLoad`);
        }
        if (jsName) plugins[jsName] = { className, methods: listed };
    }
}

// ---- 3. What the frontend calls ----

for (const file of walk(frontendSrc, n => n.endsWith(".js"), [])) {
    const text = readText(file, "utf8");
    const rel = path.relative(path.join(mobile, ".."), file).split(path.sep).join("/");
    const calls = [];
    for (const m of text.matchAll(/nativeCall\("(\w+)",\s*"(\w+)"/g)) calls.push([m[1], m[2]]);
    const plugin = (text.match(/const PLUGIN = "(\w+)"/) || [])[1];
    if (plugin) for (const m of text.matchAll(/\bcall\("(\w+)"/g)) calls.push([plugin, m[1]]);
    for (const [name, method] of calls) {
        if (!plugins[name]) continue;   // an npm plugin (Health): its own package
        if (!plugins[name].methods.includes(method)) problems.push(`${rel}: calls ${name}.${method}, which the Swift plugin doesn't have`);
    }
}

// ---- 4. Permission texts ----

function usageKeys(file) {
    const text = readText(path.join(appDir, file), "utf8");
    return new Set([...text.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([^<]+)<\/string>/g)].map(m => m[1]));
}
const release = usageKeys("Info.plist");
const debug = usageKeys("Info-Debug.plist");
for (const key of release) if (!debug.has(key)) problems.push(`Info-Debug.plist is missing ${key} (Info.plist has it)`);
for (const key of debug) if (!release.has(key)) problems.push(`Info.plist is missing ${key} (Info-Debug.plist has it)`);

// An API in Swift → the text iOS needs before it's used.
const needs = [
    [/AVCaptureDevice\.requestAccess\(for: \.video|sourceType = \.camera/, "NSCameraUsageDescription"],
    [/AVCaptureDevice\.requestAccess\(for: \.audio|mediaTypes = \[UTType\.movie/, "NSMicrophoneUsageDescription"],
    [/UIActivityViewController/, "NSPhotoLibraryAddUsageDescription"],
    [/PHPhotoLibrary\.requestAuthorization/, "NSPhotoLibraryUsageDescription"]
];
for (const [api, key] of needs) {
    if (!api.test(allSwift)) continue;
    for (const [file, keys] of [["Info.plist", release], ["Info-Debug.plist", debug]]) {
        if (!keys.has(key)) problems.push(`${file} is missing ${key}, which the Swift code needs (${api.source})`);
    }
}

// ---- 5. App-wide settings ----

// A Swift file's code without its comments (a commented-out line doesn't count).
const codeOf = name => (swiftText[path.join(appDir, name)] || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// Shaking the phone (all the time in a gym) must not pop "Undo Typing".
if (!/applicationSupportsShakeToEdit = false/.test(codeOf("AppDelegate.swift"))) {
    problems.push("AppDelegate.swift no longer sets applicationSupportsShakeToEdit = false (shake pops the Undo panel)");
}
// The music never stops for the camera or a muted video (MixingAudio,
// MixingAudio.swift): set up at launch, in place before the camera or
// a video plays, and switched off only by MixingAudio itself (endSolo,
// after a video's sound paused the music on purpose; doneRecording, as
// the camera closes).
if (!/MixingAudio\.prepare\(\)/.test(codeOf("AppDelegate.swift"))) {
    problems.push("AppDelegate.swift no longer calls MixingAudio.prepare() (other apps' music stops for the camera or a video)");
}
// MixingAudio's own body, from "enum MixingAudio {" to its closing "}".
const mixingAudio = /\nenum MixingAudio \{[\s\S]*?\n\}/;
if (!mixingAudio.test(codeOf("MixingAudio.swift"))) problems.push("MixingAudio.swift: no enum MixingAudio");
for (const file of Object.keys(swiftText)) {
    const text = codeOf(path.relative(appDir, file));
    const where = path.basename(file);
    if (/setActive\(false/.test(text.replace(mixingAudio, ""))) {
        problems.push(`${where}: turns the sound setup off (setActive(false)) outside MixingAudio, which stalls the music; use MixingAudio.endSolo()`);
    }
    if (/setCategory\(/.test(text.replace(mixingAudio, ""))) {
        problems.push(`${where}: sets the sound setup outside MixingAudio; its setups are the ones that keep the music playing`);
    }
}
/* Play only (.playback) except while the camera records: iOS turns the
   app's sound off when it's left, and turning off a recording setup
   stalled other apps' music for 1–2 s each time the app was left after a
   video was logged. */
{
    const body = (codeOf("MixingAudio.swift").match(mixingAudio) || [""])[0];
    const fn = name => (body.match(new RegExp(`func ${name}\\(\\)[\\s\\S]*?\\n    \\}`)) || [""])[0];
    if (!/setCategory\(\.playback, mode: \.default, options: \[\.mixWithOthers\]\)/.test(fn("prepare"))) {
        problems.push("MixingAudio.prepare(): the setup at launch must be play only, mixing (.playback, [.mixWithOthers])");
    }
    const recordingSetups = (body.match(/setCategory\(\.playAndRecord/g) || []).length;
    if (recordingSetups !== 1 || !/setCategory\(\.playAndRecord/.test(fn("forRecording"))) {
        problems.push("MixingAudio: the recording setup (.playAndRecord) belongs only in forRecording()");
    }
    const camera = codeOf("SetVideoCamera.swift");
    if (!/func micOn\(\)[\s\S]*?MixingAudio\.forRecording\(\)/.test(camera)) problems.push("SetVideoCamera.swift: micOn() must call MixingAudio.forRecording()");
    if (!/func end\(_ outcome[\s\S]*?MixingAudio\.doneRecording\(\)/.test(camera)) problems.push("SetVideoCamera.swift: the camera's end() must call MixingAudio.doneRecording()");
}
for (const [name, call] of [["SetVideoCamera.swift", "camera"], ["SetVideo.swift", "video player"]]) {
    if (!/MixingAudio\.activate\(\)/.test(codeOf(name))) {
        problems.push(`${name}: the ${call} no longer calls MixingAudio.activate() first`);
    }
}

// ---- 6. The Lock Screen card (Live Activity) ----
// The LiveWorkout extension draws it (ios/App/LiveWorkout), the app starts
// it (LiveWorkout.swift); both compile the state and attributes it shares,
// and the −15 / +15 intent (its buttons name it, iOS runs it in the app).

const extDir = path.join(mobile, "ios", "App", "LiveWorkout");
// A target's phase of one kind ("Sources", "Resources"), as its text.
function targetPhase(target, kind) {
    const block = (pbxproj.match(new RegExp(`/\\* ${target} \\*/ = \\{\\s*isa = PBXNativeTarget;([\\s\\S]*?)\\n\\t\\t\\};`)) || [])[1];
    if (!block) return null;
    const id = (block.match(new RegExp(`(\\w{24}) /\\* ${kind} \\*/`)) || [])[1];
    if (!id) return null;
    return (pbxproj.match(new RegExp(`${id} /\\* ${kind} \\*/ = \\{([\\s\\S]*?)\\n\\t\\t\\};`)) || [])[1] || null;
}
const extSources = targetPhase("LiveWorkout", "Sources");
const appSources = targetPhase("App", "Sources");
if (!extSources || !appSources) {
    problems.push("App.xcodeproj: no LiveWorkout (or App) target with a Sources phase");
} else {
    for (const file of walk(extDir, n => n.endsWith(".swift"), [])) {
        const name = path.basename(file);
        const ref = new RegExp(`/\\* ${escape(name)} \\*/ = \\{isa = PBXFileReference;[^}]*path = "?${escape(name)}"?;`);
        if (!ref.test(pbxproj)) problems.push(`LiveWorkout/${name}: not in App.xcodeproj`);
        if (!extSources.includes(`/* ${name} in Sources */`)) problems.push(`LiveWorkout/${name}: not compiled into the LiveWorkout extension`);
    }
    for (const name of ["LiveWorkoutState.swift", "LiveWorkoutAttributes.swift", "LiveCardIntents.swift", "LiveCardSync.swift"]) {
        if (!extSources.includes(`/* ${name} in Sources */`)) problems.push(`${name}: not compiled into the LiveWorkout extension (it draws the card from it)`);
        if (!appSources.includes(`/* ${name} in Sources */`)) problems.push(`${name}: not compiled into the app`);
    }
}
if (!pbxproj.includes("/* LiveWorkout.appex in Embed Foundation Extensions */,")) problems.push("App.xcodeproj: the LiveWorkout extension isn't embedded in the app");
if (!(targetPhase("LiveWorkout", "Resources") || "").includes("/* Jersey10-Regular.ttf in Resources */")) {
    problems.push("App.xcodeproj: the LiveWorkout extension has no Jersey10-Regular.ttf (the card would be in the system font)");
}
if (!/com\.apple\.widgetkit-extension/.test(readText(path.join(extDir, "Info.plist"), "utf8"))) {
    problems.push("LiveWorkout/Info.plist: not a WidgetKit extension");
}
const scheme = (codeOf("Logic/LiveWorkoutState.swift").match(/static let scheme = "(\w+)"/) || [])[1];
for (const file of ["Info.plist", "Info-Debug.plist"]) {
    const text = readText(path.join(appDir, file), "utf8");
    if (!/<key>NSSupportsLiveActivities<\/key>\s*<true\/>/.test(text)) problems.push(`${file}: NSSupportsLiveActivities isn't on (iOS refuses the card)`);
    if (!scheme || !new RegExp(`<key>CFBundleURLSchemes</key>\\s*<array>[\\s\\S]*?<string>${scheme}</string>`).test(text)) {
        problems.push(`${file}: no URL scheme "${scheme}" (the card's Log set wouldn't open the app)`);
    }
}
// The server's update at a rest's end needs the card's push address,
// which iOS only gives an app with the push entitlement.
if (!/<key>aps-environment<\/key>\s*<string>production<\/string>/.test(readText(path.join(appDir, "App.entitlements"), "utf8"))) {
    problems.push("App.entitlements: no aps-environment production (the card's Log set at a rest's end needs push)");
}
const scene = codeOf("SceneDelegate.swift");
if ((scene.match(/LiveWorkoutPlugin\.opened\(/g) || []).length < 2) {
    problems.push("SceneDelegate.swift: the card's link must go to LiveWorkoutPlugin.opened both at launch (connectionOptions.urlContexts) and while running (openURLContexts)");
}

// ---- 7. Set video processing ----
// SetVideoExport.swift only drives AVFoundation; every number (size,
// frame rate, bitrate, sound, the stretch kept) comes from
// SetVideoExportPlan in Logic/, which `swift test` checks. A number typed
// into the exporter instead would go untested.

const exporter = codeOf("SetVideoExport.swift");
if (!exporter) {
    problems.push("SetVideoExport.swift: missing (set videos are processed there)");
} else {
    for (const [use, what] of [
        [/SetVideoExportPlan\.range\(/, "the stretch kept (range)"],
        [/SetVideoExportPlan\.outputSize\(/, "the picture size (outputSize)"],
        [/SetVideoExportPlan\.frameRate\(/, "the frame rate (frameRate)"],
        [/SetVideoExportPlan\.videoBitrate\(/, "the bitrate (videoBitrate)"],
        [/SetVideoExportPlan\.audioChannels\(/, "the sound channels (audioChannels)"],
        [/SetVideoExportPlan\.audioBitrate/, "the sound bitrate (audioBitrate)"]
    ]) {
        if (!use.test(exporter)) problems.push(`SetVideoExport.swift: doesn't take ${what} from SetVideoExportPlan`);
    }
    if (/AVVideoAverageBitRateKey:\s*\d/.test(exporter) || /AVEncoderBitRateKey:\s*\d/.test(exporter)) {
        problems.push("SetVideoExport.swift: a bitrate typed in; use SetVideoExportPlan's");
    }
    if (/AVVideoWidthKey:\s*\d|AVVideoHeightKey:\s*\d/.test(exporter)) {
        problems.push("SetVideoExport.swift: a picture size typed in; use SetVideoExportPlan.outputSize");
    }
    if (!/\.frameDuration\s*=/.test(exporter)) problems.push("SetVideoExport.swift: the video composition sets no frameDuration (60 fps would be kept)");
    if (!/\.hevc/.test(exporter)) problems.push("SetVideoExport.swift: doesn't encode HEVC");
    if (!/AVVideoColorPrimaries_ITU_R_709_2/.test(exporter)) problems.push("SetVideoExport.swift: not in SDR colours (an HDR recording would look different on each phone)");
}
// Every video takes the same path: recorded or picked, the trim screen
// (handles from SetFinder, Save only while TrimSelection allows it), then
// the exporter; never the original kept as it is.
const plugin = codeOf("SetVideo.swift");
const recordBody = (plugin.match(/case \.recorded\(let url\):([\s\S]*?)\n\s*\}\n/) || [])[1] || "";
if (!/self\.trim\(\.file\(url\),/.test(recordBody)) problems.push("SetVideo.swift: a recording no longer goes through the trim screen (case .recorded → trim)");
const pickBody = (plugin.match(/loadFileRepresentation\(([\s\S]*?)\n        \}\n/) || [])[1] || "";
if (!/self\.trim\(\.file\(own\),/.test(pickBody)) problems.push("SetVideo.swift: a picked video copied out of Photos no longer goes through the trim screen (loadFileRepresentation → trim)");
const inPlaceBody = (plugin.match(/requestAVAsset\(forVideo:([\s\S]*?)\n        \}\n/) || [])[1] || "";
if (!/self\.trim\(\.photos\(/.test(inPlaceBody)) problems.push("SetVideo.swift: a video read in place in Photos no longer goes through the trim screen (requestAVAsset → trim)");
if (!/PHPickerConfiguration\(photoLibrary: \.shared\(\)\)/.test(plugin)) problems.push("SetVideo.swift: the picker isn't on the photo library (no asset ids: every pick would be copied out)");
if (/\.store\(url, as: key/.test(plugin)) problems.push("SetVideo.swift: keeps an original as it is; it must be trimmed and processed (SetVideoExport)");
const trimBody = (plugin.match(/private func trim\(([\s\S]*?)\n    \}\n/) || [])[1] || "";
if (!/SetVideoTrimController\(/.test(trimBody) || !/jobs\.add\(/.test(trimBody) || !/SetVideoProcessor\.shared\.added\(\)/.test(trimBody)) {
    problems.push("SetVideo.swift: trim() must show SetVideoTrimController, then queue the stretch (SetVideoJobs.add, SetVideoProcessor.added)");
}
// The background processing: the exporter's file is what's kept; jobs
// left from last time carry on at launch; a finished one tells the page.
const processor = codeOf("SetVideoProcessing.swift");
if (!/SetVideoExport\.run\(/.test(processor) || !/SetVideoStore\.app\(\)\.store\(file, as: now\.key/.test(processor)) {
    problems.push("SetVideoProcessing.swift: must keep SetVideoExport's file, under the job's key as it is when done");
}
if (!/beginBackgroundTask/.test(processor)) problems.push("SetVideoProcessing.swift: no background time asked for (closing the app would stop every video being made)");
const loadBody = (plugin.match(/override public func load\(\) \{([\s\S]*?)\n    \}\n/) || [])[1] || "";
if (!/SetVideoProcessor\.shared\.resumeAtLaunch\(\)/.test(loadBody) || !/notifyListeners\("processed"[^\n]*retainUntilConsumed: true/.test(loadBody)) {
    problems.push("SetVideo.swift: load() must resume the videos left processing and send \"processed\" (kept until the page listens)");
}
if (!/SetVideoProcessor\.shared\.cancel\(keys:/.test(plugin)) problems.push("SetVideo.swift: remove doesn't stop videos still processing");
if (!/SetVideoProcessor\.shared\.rename\(/.test(plugin)) problems.push("SetVideo.swift: rename doesn't move a video still processing");
const trimScreen = codeOf("SetVideoTrim.swift");
if (!/SetFinder\.handles\(/.test(trimScreen) || !/SetFinderSampler\.run\(/.test(trimScreen)) problems.push("SetVideoTrim.swift: the handles don't start from SetFinder");
if (!/guard !finished, selection\.canSave/.test(trimScreen)) problems.push("SetVideoTrim.swift: Save doesn't check TrimSelection.canSave (over 2:00 could be saved)");
if (!/maxRecordedDuration = CMTime\(seconds: SetVideoCameraLimits\.maxRecordingSeconds/.test(codeOf("SetVideoCamera.swift"))) {
    problems.push("SetVideoCamera.swift: the longest recording isn't SetVideoCameraLimits.maxRecordingSeconds");
}

if (!codeOf("Logic/SetVideoExportLogic.swift").includes("enum SetVideoExportPlan")) {
    problems.push("Logic/SetVideoExportLogic.swift: no SetVideoExportPlan (it must stay in Logic/ for swift test)");
}

// ---- 8. Body tracking on the trim screen ----
// PoseFinder.swift runs MediaPipe (CocoaPods: ios/pose/Podfile, built as
// App.xcworkspace by the TestFlight workflow) on the model bundled as a
// resource (downloaded and checked there); the rules are PoseCheck's, in
// Logic/ for swift test; the handles move once, when movement and body
// tracking are both done.

const poseFinder = codeOf("PoseFinder.swift");
if (/import MediaPipeTasksVision/.test(Object.keys(swiftText).map(f => codeOf(path.relative(appDir, f))).join("\n"))) {
    const podfile = fs.existsSync(path.join(mobile, "ios", "pose", "Podfile")) ? readText(path.join(mobile, "ios", "pose", "Podfile")) : "";
    if (!/^\s*pod 'MediaPipeTasksVision'/m.test(podfile)) problems.push("ios/pose/Podfile: no pod 'MediaPipeTasksVision' (MediaPipe is imported)");
    if (!/^\s*target 'App' do/m.test(podfile) || !/workspace '\.\.\/App\/App\.xcworkspace'/.test(podfile)) problems.push("ios/pose/Podfile: must add MediaPipe to the App target, in ../App/App.xcworkspace");
    const appResources = targetPhase("App", "Resources") || "";
    if (!appResources.includes("/* pose_landmarker_full.task in Resources */")) problems.push("App.xcodeproj: the pose model (pose_landmarker_full.task) isn't bundled with the app");
    const testflight = readText(path.join(mobile, "..", ".github", "workflows", "ios-testflight.yml"));
    if (!/-o ios\/App\/App\/pose_landmarker_full\.task/.test(testflight) || !/shasum -a 256 -c/.test(testflight)) problems.push("ios-testflight.yml: doesn't download and check the pose model");
    if (!/pod install/.test(testflight) || !/--workspace ios\/App\/App\.xcworkspace/.test(testflight)) problems.push("ios-testflight.yml: must pod install and build App.xcworkspace (MediaPipe isn't in App.xcodeproj alone)");
    if (!/pose_landmarker_full", ofType: "task"/.test(poseFinder)) problems.push("PoseFinder.swift: doesn't load pose_landmarker_full.task");
}
if (!/PoseCheck\.check\(/.test(poseFinder) || !/PoseCheck\.zoom\(/.test(poseFinder) || !/PoseCheck\.closerLook\(/.test(poseFinder)) problems.push("PoseFinder.swift: must take its rules from PoseCheck (check, zoom, closerLook)");
// A second look reads frames only as big as its box needs: 4K frames whole were most of the wait.
if (/generator\(maximumWidth: nil\)/.test(poseFinder)) problems.push("PoseFinder.swift: a second look reads whole full-size frames; size the read to the box");
if (!/PoseFinder\.start\(/.test(trimScreen) || !/PoseCheck\.combine\(/.test(trimScreen)) problems.push("SetVideoTrim.swift: body tracking isn't started with the screen or its set isn't combined with SetFinder's");
if (!codeOf("Logic/PoseCheck.swift").includes("enum PoseCheck")) problems.push("Logic/PoseCheck.swift: no PoseCheck (it must stay in Logic/ for swift test)");

/* Live Activity parts newer than 16.1 (.stale, staleDate, ActivityContent)
   inside a declaration marked only 16.1: swift test doesn't build the
   app, so only the TestFlight archive would catch it. */
for (const file of swiftFiles) {
    const code = codeOf(path.relative(appDir, file));
    const mark = /@available\(iOS 16\.1, \*\)/g;
    let m;
    while ((m = mark.exec(code))) {
        const open = code.indexOf("{", m.index);
        if (open < 0) break;
        let depth = 0, end = open;
        for (; end < code.length; end++) {
            if (code[end] === "{") depth++;
            else if (code[end] === "}" && --depth === 0) break;
        }
        const body = code.slice(open, end);
        if (/\.stale\b|staleDate|ActivityContent/.test(body) && !/#available\(iOS 16\.2/.test(body)) {
            problems.push(`${path.relative(appDir, file)}: uses an iOS 16.2 Live Activity part in a declaration marked 16.1`);
        }
    }
}

if (problems.length) {
    console.error(`Native wiring: ${problems.length} problem(s)`);
    for (const p of problems) console.error(" - " + p);
    process.exit(1);
}
console.log(`Native wiring OK: ${swiftFiles.length} Swift files, plugins ${Object.keys(plugins).sort().join(", ")}`);
