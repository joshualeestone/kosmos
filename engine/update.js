/**
 * Update awareness: is there a newer Kosmos published than the one running?
 *
 * The published truth is one tiny file, `latest.json` on the release host
 * (`{ "version": "0.1.1" }`), written by the same publish step that uploads
 * the bundle. This module fetches it RARELY (once per TTL window), NEVER on the
 * request path (the status route calls `poke()`, which returns immediately
 * and refreshes in the background), and fails soft in every direction: no
 * network, bad JSON, a weird shape -- all of them mean "no update showing"
 * ON THE TOAST, never an error thrown at anyone. The Settings card DOES
 * name failures (lastLook's reached/readable exist for it), which is a
 * different posture for a surface the person deliberately visits. An
 * update notice is the one feature whose absence must cost nothing.
 *
 * ⚠️ The comparison is strictly numeric dotted-triple, and UNKNOWN LOSES:
 * a malformed remote version compares as older than anything, so a corrupted
 * manifest cannot pop a toast asking somebody to install it.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const liveExec = require('./live-execution');
const platformGate = require('./platform'); // #570: can this OS replace its own Kosmos?
const updating = require('./updating');
const manifestVerify = require('./manifest-verify'); // kosmos#6620: the fleet's update pause
const { version: RUNNING } = require('../package.json');

const DEFAULT_BASE = 'https://installkosmos.com/dist';
// 15 minutes, down from 6 hours (2026-08-18): latest.json is ~25 bytes
// behind a CDN, so a fast pull is indistinguishable from push at this
// scale, and Josh's test hour showed what a 6-hour memory feels like: a
// release nobody's running app would admit existed.
const TTL = 15 * 60 * 1000;
const FETCH_TIMEOUT = 3000;

/* The release host. AGENT_WORKFORCE_RELEASE_BASE is the old name and still wins, on every OS:
   server.test.js, the browser-check sandboxes and engine/selfcheck.js aim a board at a dead
   host through it, so dropping it anywhere would let those runs fetch the real site. It is a
   test seam nobody is told to set, not an opt-in. KOSMOS_RELEASE_BASE is the name
   install/setup.sh reads, so an operator who points the installer at a mirror points this
   check at the same mirror. Read on each look rather than frozen at require. */
let baseOverride = null;       // tests inject via setBase; null means the environment decides
function releaseBase() {
  return baseOverride || process.env.AGENT_WORKFORCE_RELEASE_BASE || process.env.KOSMOS_RELEASE_BASE || DEFAULT_BASE;
}
let platformOverride = null;   // tests inject; null means this process's platform
function updatePlatform() { return platformOverride || process.platform; }
let archOverride = null;       // tests inject (setPlatform's second argument); null means this process's arch
function updateArch() { return archOverride || process.arch; }
let fetcher = null;            // tests inject; null means global fetch
// #2036: which channel this machine follows. DEFAULT prod -- a box installed from prod stays
// byte-for-byte on today's path; a staging channel changes it. A staging-channel
// machine fetches the staging pointer, so it sees staging builds BEFORE they are promoted to
// prod. The pointer names a versioned artifact, so staging and prod machines pull DIFFERENT
// bytes.
// 🛑 This is the consume half of the #2036 loop and is the client update path -- a bug here is
// the 0.6.25 class itself.
//
// #2969: ON THE MAC, AN UNSET CHANNEL NOW FALLS BACK TO THE INSTALL'S OWN STAMP. The channel
// used to live only in the environment of the install run: the board's launchd job carries
// HOME, PATH, LANG and KOSMOS_PORT and no channel, so a box installed from staging polled PROD
// from its very first start, and Settings said "Up to date." over a newer staging build
// (Josh's laptop, 2026-09-28: 0.7.03 "Up to date" while staging served 0.7.05). setup.sh
// already writes <data root>/source-channel on every install and update (the single funnel
// both paths share), so the stamp IS the subscription. Order, first match wins:
//   1. AGENT_WORKFORCE_UPDATE_CHANNEL, then KOSMOS_UPDATE_CHANNEL, when set and non-empty:
//      an explicit choice. 'staging' is staging, ANY other value is prod (as before).
//   2. the source-channel stamp: 'staging' is staging; missing, unreadable or anything else
//      is prod, so a corrupt file can never move a prod box onto staging builds.
// Staging is NOT always at or ahead of prod: tools/release.sh cuts straight to prod by default
// and a prod-only cut never touches the staging pointer. So a staging look is also compared with
// prod and the newer build is offered (refresh, installPointer), and the installer is told the
// subscription separately so taking a prod hotfix keeps the box on staging (KOSMOS_SOURCE_CHANNEL
// in setup.sh). Leaving the beta is a plain prod install line, which rewrites the stamp to prod.
// Windows is unchanged: it reads only KOSMOS_UPDATE_CHANNEL and has no stamp.
function readSourceChannelAt(root) {
  try {
    const raw = fs.readFileSync(path.join(root, 'source-channel'), 'utf8').trim().toLowerCase();
    return raw === 'staging' ? 'staging' : 'prod';
  } catch { return 'prod'; }
}
let recordedChannelFn = null;  // tests inject; null means this install's real stamp
function recordedChannel() {
  if (recordedChannelFn) return recordedChannelFn();
  /* Required here, not at the top: store pulls in its own chain and this module is required
     early. store.ROOT resolves AGENT_WORKFORCE_DATA per call (#1443), so a sandboxed test's
     stamp is read from the same place setup.sh writes it. */
  try { return readSourceChannelAt(require('./store').ROOT); } catch { return 'prod'; }
}
/* `env` decides the variables only. The stamp is always read from THIS process's data root
   (store.ROOT), the same file setup.sh wrote for this install; a caller passing another env does
   not move it. */
function updateChannel(platform = updatePlatform(), env = process.env) {
  /* The Mac honours either name so an operator who sets KOSMOS_UPDATE_CHANNEL (the name setup.sh
     reads, and the one this poller forwards to the spawned installer) is not silently ignored;
     the AGENT_WORKFORCE_ prefix wins there, as it always has.
     🛑 WINDOWS READS ONLY KOSMOS_UPDATE_CHANNEL. On Windows every AGENT_WORKFORCE_* variable is a
     LAUNCH override (server.js LAUNCH_ENV_OVERRIDES, win32handoff.overriddenBy): a launch that
     carries one keeps its own window instead of handing off to the logon task. An updater
     opt-in under that prefix would quietly turn every launch into an override. */
  if (platform === 'win32') return env.KOSMOS_UPDATE_CHANNEL === 'staging' ? 'staging' : 'prod';
  const chosen = env.AGENT_WORKFORCE_UPDATE_CHANNEL || env.KOSMOS_UPDATE_CHANNEL;
  if (chosen) return chosen === 'staging' ? 'staging' : 'prod';
  return recordedChannel() === 'staging' ? 'staging' : 'prod';
}
/* The published pointer files, per platform family and channel. The Mac pair is the #2036 pair
   release.sh writes; the Windows pair is what publish-kosmos-windows.sh writes (latest-win.json)
   and what its staging cut will write (latest-win-staging.json). Before this table a Windows
   board read the MAC pointer, which names a Mac build and version. */
const UPDATE_POINTERS = Object.freeze({
  win32: Object.freeze({ prod: 'latest-win.json', staging: 'latest-win-staging.json' }),
  darwin: Object.freeze({ prod: 'latest.json', staging: 'latest-staging.json' }),
  // kosmos#7281: the Linux x86_64 family release.sh publishes beside the Mac one (kosmos-<V>-linux-x64.*).
  linux: Object.freeze({ prod: 'latest-linux.json', staging: 'latest-linux-staging.json' }),
});
/** kosmos#7281: the release family a platform and arch read. Only Linux x86_64 has a Linux family; every other
    platform that is not win32 reads the Mac pair, which is exactly what it read before. */
function pointerFamily(platform, arch = updateArch()) {
  if (platform === 'win32') return 'win32';
  if (platform === 'linux' && arch === 'x64') return 'linux';
  return 'darwin';
}
/** THE one rule for which pointer a platform on a channel reads. */
function pointerFor(platform, channel, arch = updateArch()) {
  const family = UPDATE_POINTERS[pointerFamily(platform, arch)];
  return channel === 'staging' ? family.staging : family.prod;
}
/** kosmos#7281: the build name release.sh gives the Linux family's tarball (setup.sh's ARCH=linux-x64). */
function linuxBuildName(version) { return `kosmos-${version}-linux-x64.tar.gz`; }
/* kosmos#7281 TRANSITIONAL, the engine's half of setup.sh slice B's rule: this board runs the Linux family when its
   installed runtime node is its OWN file (a regular file, not the system node the portable bundle links in). Such a
   board never falls back to the Mac pointer, so a Linux pointer that cannot be read is no offer, never a downgrade. */
function linuxFamilyInstalled() {
  // Review 2: the one rule, shared with the verifier (manifest-verify.js ownsLinuxNode).
  return manifestVerify.ownsLinuxNode(installedRoot(), { platform: updatePlatform(), arch: updateArch() });
}
/** The full pointer URL this board's looks fetch, for the look itself and for the boot log. */
function pointerUrl() {
  return `${releaseBase()}/${pointerFor(updatePlatform(), updateChannel())}`;
}
/* sha256 as publish-kosmos-windows.sh writes it (shasum -a 256): 64 hex digits. */
const SHA256_HEX = /^[0-9a-fA-F]{64}$/;
/** The immutable name publish-kosmos-windows.sh gives a Windows build (`VERSIONED`). */
function windowsBuildName(version, arch) { return `kosmos-${version}-win-${arch}.zip`; }
/**
 * The GENERIC (unversioned) name the /dist edge always serves. #3525: the updater falls back to
 * this when the versioned name 404s on a misconfigured edge. It is derived here from arch alone,
 * never read from the pointer's `artifact` field, so the fallback name is deterministic; the bytes
 * it serves are still pinned to the manifest sha, so a moving generic alias cannot smuggle in a
 * different build.
 */
function windowsGenericName(arch) { return `kosmos-win-${arch}.zip`; }
/**
 * What a fetched pointer body says, or null when it cannot be trusted.
 *
 * Mac: today's rule, unchanged -- a string numeric x.y.z `version`; the result is `{version}`.
 * Windows: the version rule, PLUS a 64-hex `sha256`, PLUS `versioned` naming exactly the build
 * for that version on THIS machine's arch. A build for another arch fails that name check, so it
 * is never offered here. `artifact` (the alias) is never read.
 * Linux x86_64 (kosmos#7281): the Windows checks, with `versioned` naming kosmos-<v>-linux-x64.tar.gz. A Linux
 * board reading the Mac pointer (the transitional fallback) passes 'darwin', so the Mac rule reads it.
 * A null is `readable: false` on the look: no offer, and never "Up to date".
 */
function readManifest(platform, body, arch = updateArch()) {
  if (!body || typeof body !== 'object') return null;
  const version = typeof body.version === 'string' && parts(body.version) ? body.version : null;
  if (!version) return null;
  const family = pointerFamily(platform, arch);
  if (family === 'darwin') return { version };
  /* parts() trims, so " 1.2.3" passes the version rule; the Windows version also names a file
     (the versioned zip), so it must be exactly the digits. */
  if (version !== version.trim()) return null;
  if (typeof body.sha256 !== 'string' || !SHA256_HEX.test(body.sha256)) return null;
  if (body.versioned !== (family === 'linux' ? linuxBuildName(version) : windowsBuildName(version, arch))) return null;
  return { version, sha256: body.sha256.toLowerCase(), versioned: body.versioned };
}
// reached: did the LAST look actually get an answer from the host?
// "could not reach the update server" must never render as "up to date",
// so the cache carries the distinction rather than flattening both into
// latest: null. at 0 means we have never looked. latest is the validated
// manifest (readManifest), and base/channel record where that look went, so an
// offer built from it (manualOffer) points at the same host the look read.
function emptyCache() { return { at: 0, latest: null, reached: false, readable: false, base: null, channel: null }; }
let cache = emptyCache();
let inFlight = null;
let installRunner = null;   // tests inject; production spawns the real installer
// Read lazily through a function rather than required at the top, so a test can
// answer the question without writing a preference file, and so this module
// keeps working if the preference file is not readable at load time.
let autoPrefFn = null;      // tests inject; production reads the real setting
let installedRootFn = null; // tests inject; production checks the real layout
let windowsInstallerFn = null; // tests inject; production calls win32update.begin() (the S3 board-side entrypoint)
let windowsRollbackFn = null; // tests inject; production calls win32update.rollbackToPrevious() (S5)
let keptPreviousBuildFn = null; // tests inject; production asks win32update for the kept previous build
/* #S4: the board tells update.js its own port and pid at listen time (server.js real-start), so the
   win32 in-app updater can hand the detached helper the real board to stop and the real port to
   confirm on. Null until then; begin() then defaults them (port -> its own DEFAULT_BOARD_PORT). */
let boardContext = { port: null, pid: null };
let windowsHelperWitnessMsOverride = null; // tests inject a short witness window

function parts(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** a is strictly newer than b; unknown on either side is never newer. */
function newer(a, b) {
  const pa = parts(a);
  const pb = parts(b);
  if (!pa || !pb) return false;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i];
  }
  return false;
}

/**
 * The cached verdict, synchronously: `{ version }` when something newer is
 * published, else null. Never touches the network.
 */
function available() {
  return (cache.latest && newer(cache.latest.version, RUNNING)) ? { version: cache.latest.version } : null;
}

let windowsBundleRootFn = null; // tests inject; production asks win32board for the real layout
function windowsBundleRoot() {
  if (windowsBundleRootFn) return windowsBundleRootFn();
  /* Required here, not at the top: win32board pulls in the anchor chain, and this module is
     required early by server.js, machine.js and selfcheck.js. By the time a look can make an
     offer the board is up and the require is cheap and cached. */
  return require('./win32board').bundleRoot({ platform: updatePlatform() });
}

/**
 * The Windows manual offer, before the in-app updater is armed: `{version, download}` when this
 * is a Windows bundle and the Windows pointer names a build newer than this one, else null.
 *
 * 🛑 THIS IS WHAT REPLACES THE FALSE "UP TO DATE." A Windows bundle has no installedRoot() (it
 * ships runtime\node.exe, not runtime/bin/node), so the install offer (`update` on the status
 * payload) is null there by design -- the Install route refuses on Windows. Without this the card
 * had only "Up to date." to say while a newer Windows build sat on the site.
 * The version gate is available(), the same newer() comparison the Mac offer rides.
 * `download` is the exact versioned zip the manifest names, under the base the LOOK used, on
 * both channels: the link downloads precisely the build the sentence names, never the moving
 * alias (which can already name a different build by the time the person clicks).
 */
/**
 * 🛑 DECISION 5, ONE NAMED RULE, ONE CLIENT SURFACE. A win32 bundle under OneDrive or Program
 * Files must NOT try the in-app swap (OneDrive holds files as online-only placeholders and syncs
 * them mid-rename; Program Files needs admin to rename anything). The in-app updater refuses it
 * through the SAME B0 rule the swap itself uses -- win32update.unusualLocationRefusal, gated by the
 * single switch UNUSUAL_LOCATION_POLICY='refuse' -- so there is one place to adjust and no second
 * derivation. This surfaces THAT rule to the status/offer path, so the card shows the honest manual
 * download for such an install instead of an [Update] button that would only refuse. Returns the
 * refusal sentence, or null (not win32, no bundle root, or a location the updater will take).
 *
 * 📌 Lazy require: win32update requires this module, so requiring it at the top would cycle. By the
 * time a look can make an offer the board is up and the require is cheap and cached, exactly as
 * windowsBundleRoot()'s require of win32board is.
 */
function windowsLocationRefusal() {
  if (updatePlatform() !== 'win32') return null;
  const root = windowsBundleRoot();
  if (!root) return null;
  try {
    return require('./win32update').unusualLocationRefusal(root, process.env, cache.base || releaseBase()) || null;
  } catch { return null; }
}

/**
 * The in-app install offer the card draws an [Update] button for: something newer is published AND
 * this board can take it in place. Null on a source checkout (installedRoot null), and null on a
 * win32 bundle in a location the updater refuses (OneDrive / Program Files) -- that install gets
 * manualOffer() instead; and null for an install another board runs, or none is recorded as running
 * (kosmos#9560), which manualOffer() carries as { version, held }. ONE derivation, read by both status call sites (the poll and Check now)
 * and the install route, so the button, the route and the auto path cannot disagree about whether
 * an in-app update is possible.
 */
function installOffer() {
  if (!installedRoot()) return null;
  if (windowsLocationRefusal()) return null;
  // kosmos#7935: a platform that cannot replace itself in place never gets an [Update] button, which only led to a
  // refusal; it gets manualOffer()'s command instead. kosmos#8786: a Linux board whose unit survives the press can.
  // available() first, so a board with nothing on offer never asks systemd.
  const newer = available();
  if (!newer) return null;
  if (!installIsThisBoards()) return null;   // kosmos#9560: manualOffer carries the version and why, with no button
  if (!canPressUpdate()) return null;
  return newer;
}

/* ---- kosmos#8786 slice 1: the person's press on an installed Linux board. ----
 * A Linux board replaces itself with the SAME detached run-setup the Mac's press spawns (beginInstall below): the
 * installer stops the board's systemd unit, installs, and starts it again. That survives only when stopping the unit
 * leaves the installer alive, which is the unit's KillMode=process (engine/linuxboard.js writes it; setup.sh rewrites
 * an older unit to it). Measured on a real Ubuntu 24.04 box under systemd, both ways (#8786, 2026-11-19): with
 * KillMode=process an update started inside the unit's cgroup went 0.8.10 -> 0.8.11 and the board came back; with a
 * drop-in forcing control-group the stop killed the installer mid-install and left the computer with NO board.
 * So the press is offered only when both hold, read from the system and not from the unit file (a drop-in or a hand
 * edit overrides the file, and setup.sh's own check reads only the file):
 *   - this board process sits in a board unit's cgroup (/proc/self/cgroup's v2 line ends in kosmos-board.service or
 *     kosmos-board.<8 hex>.service), so systemd is what restarts it. The unit is named FROM that line, not from the
 *     home, so a home spelled differently from the way setup.sh named the unit cannot hide it;
 *   - `systemctl --user show <that unit> -p KillMode -p MainPID` reads KillMode=process AND MainPID=this process (a
 *     board started by hand from a shell inside that cgroup is in it too, and systemd does not restart that one).
 *     MainPID is node itself: install/kosmos board-run execs it (measured on the #8786 box: MainPID was server.js).
 * A pure cgroup v1 host (no `0::` line) never gets the button: it keeps the command.
 * Otherwise the card keeps today's command (manualOffer), and a stray press is refused with it.
 * 🛑 NOT SELF_INSTALL, ON PURPOSE. canSelfInstall also gates the UNATTENDED install (autoInstallWouldStart), and a
 * Linux entry there would install automatically on every Linux board, following its own channel; Kosmos Cloud boxes
 * are created on staging. That path stays off on Linux (slice 2 brings a prod-only schedule of its own).
 * Read at most every five minutes for the card (the status poll asks often), or after 30 s when systemctl itself
 * failed (a user manager still starting after boot), and fresh at a press. A press asks twice
 * (the route, then beginInstall), so a reading taken in the last few seconds serves both.
 * The button (installOffer) and the command (manualOffer) read the same memo, so one poll shows one of them (a reading
 * that expires between the two calls can show both or neither for that one poll; the next poll corrects it).
 * systemctl runs synchronously on the board's event loop, bounded at 2 s, at most once per memo window or press. */
const LINUX_PRESS_TTL_MS = 5 * 60 * 1000;
const LINUX_PRESS_FRESH_MS = 3000;
const LINUX_PRESS_RETRY_MS = 30 * 1000;
let linuxPressFn = null;       // test seam: () => boolean (the whole decision)
let linuxPressReaders = null;  // test seam: { cgroup: () => string, killMode: (unit) => { status, stdout } }
let linuxPressMemo = null;     // { at, ok, ttl }
const BOARD_UNIT_RE = /^kosmos-board(\.[0-9a-f]{8})?\.service$/;
/** The board unit named by the cgroup v2 line of /proc/self/cgroup (its last path part), or null. Only a unit under a
    user manager (a `user@<uid>.service` part), because the KillMode question goes to `systemctl --user`: a system unit
    of the same name would be answered about a different unit. Pure. */
function boardUnitInCgroup(text) {
  for (const l of String(text || '').split('\n')) {
    if (!l.startsWith('0::')) continue;
    const parts = l.trim().slice(3).split('/');
    const last = parts.pop();
    if (!parts.some((x) => /^user@\d+\.service$/.test(x))) return null;
    return BOARD_UNIT_RE.test(last) ? last : null;
  }
  return null;
}
/* kosmos#8786 review 5: on Linux the person can also type `kosmos update` (install/kosmos waives its "the board installs
   for itself" refusal there), and the press must not start a second installer beside it. That verb writes
   logs/install.started for the length of its run; a fresh one this board did not write (its own single-flight is
   installStarted) means an installer is running. Thirty minutes, as the verb's own guard reads the same marker. */
const EXTERNAL_INSTALL_MS = 30 * 60 * 1000;
// Said of the marker's age, not of a live process: an interrupted run leaves the same marker (readStartedRecord).
const EXTERNAL_INSTALL_SENTENCE = 'an update started on this computer less than 30 minutes ago and has not finished (or was interrupted), so this one waits; try again in 30 minutes';
function externalInstallUnderWay() {
  if (installStarted) return false;
  const file = installStartedFile();
  if (!file) return false;
  try { return Date.now() - fs.statSync(file).mtimeMs < EXTERNAL_INSTALL_MS; } catch { return false; }
}
/** The decision from what the two readers returned: { ok, asked } where `asked` is false when systemctl was asked and
    gave no answer (so the "no" is worth asking again soon). Pure apart from the readers it is handed. */
function pressVerdict(cgroupText, readKillMode) {
  const unit = boardUnitInCgroup(cgroupText);
  if (!unit) return { ok: false, asked: true };
  const r = readKillMode(unit);
  // A timeout is an answer for this purpose: re-asking a hung user manager every 30 s would stall the board each time.
  // So is a systemctl that is not there at all (ENOENT): asking again cannot change it.
  if (r && r.error && (r.error.code === 'ETIMEDOUT' || r.error.code === 'ENOENT')) return { ok: false, asked: true };
  if (!r || r.status !== 0) return { ok: false, asked: false };
  const props = {};
  for (const line of String(r.stdout || '').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) props[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return { ok: props.KillMode === 'process' && props.MainPID === String(process.pid), asked: true };
}
const REAL_PRESS_READERS = {
  cgroup: () => fs.readFileSync('/proc/self/cgroup', 'utf8'),
  killMode: (unit) => require('node:child_process').spawnSync('systemctl', ['--user', 'show', unit, '-p', 'KillMode', '-p', 'MainPID'],
    { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }),
};
function linuxUnitTakesPress({ fresh = false } = {}) {
  if (linuxPressFn) return Boolean(linuxPressFn());
  const now = Date.now();
  const window = fresh ? LINUX_PRESS_FRESH_MS : (linuxPressMemo && linuxPressMemo.ttl) || LINUX_PRESS_TTL_MS;
  if (linuxPressMemo && now - linuxPressMemo.at < window) return linuxPressMemo.ok;
  const readers = linuxPressReaders || REAL_PRESS_READERS;
  let v = { ok: false, asked: true };
  try {
    v = pressVerdict(readers.cgroup(), readers.killMode);
  } catch { v = { ok: false, asked: true }; }
  linuxPressMemo = { at: now, ok: v.ok, ttl: v.asked ? LINUX_PRESS_TTL_MS : LINUX_PRESS_RETRY_MS };
  return v.ok;
}
/** Can a press on this board install in place? The SELF_INSTALL platforms, or an installed Linux board whose unit
    survives the press (above). Never read by the unattended path. */
function canPressUpdate(platform = updatePlatform(), opts) {
  if (platformGate.canSelfInstall(platform)) return true;
  return platform === 'linux' && Boolean(installedRoot()) && linuxUnitTakesPress(opts);
}
function setLinuxPress(f) { linuxPressFn = typeof f === 'function' ? f : null; linuxPressMemo = null; }
function setLinuxPressReaders(r) { linuxPressReaders = r && typeof r.cgroup === 'function' && typeof r.killMode === 'function' ? r : null; linuxPressMemo = null; }

/**
 * 🪟 S5: the "Roll back" offer -- the kept previous build a person can restore, `{ version }`, or null.
 * S4's armed success path keeps one `previous-<from>` folder under WORK exactly so a rollback button
 * can restore it (design decision 4, #3017). This surfaces its version to the card so people know
 * rollback exists (Josh: "people don't know rollback exists otherwise"). Null off win32, on a source
 * checkout, or for a bundle the updater refuses up front (OneDrive / Program Files) -- a location that
 * never took an in-app update has no kept previous build anyway, and its destructive rename is refused
 * the same way the forward swap is. The full validation (required entries, the node.exe runs) happens
 * at press time in win32update.rollbackToPrevious; this is the light, poll-cheap version read.
 *
 * 📌 Lazy require of win32update, exactly as windowsLocationRefusal's, to avoid the require cycle.
 */
function rollbackOffer() {
  if (updatePlatform() !== 'win32') return null;
  if (oldBuilds.removing === 'rollback') return null;   // kosmos#5960: the kept copy is being removed
  if (installOwner() !== 'this') return null;   // kosmos#9557: a sandboxed board offers no rollback (it swaps the install too)
  const root = installedRoot();
  if (!root) return null;
  if (windowsLocationRefusal()) return null;
  try {
    const kept = keptPreviousBuildFn ? keptPreviousBuildFn(root) : require('./win32update').keptPreviousBuild(root);
    return kept && kept.version ? { version: kept.version } : null;
  } catch { return null; }
}

/* kosmos#5960: the gates every old-build job shares (the start sweep, the Settings measure and its two presses), and the
   child's parameters: { params, kept } or { skipped: why }. `o`: { anchor } (a seam). */
function oldBuildsParams(o = {}) {
  const skip = (why) => ({ skipped: why });
  if (updatePlatform() !== 'win32') return skip('not Windows');
  if (installOwner() !== 'this') return skip('this board does not own the install');
  const root = installedRoot();
  if (!root) return skip('no installed root');
  if (windowsLocationRefusal()) return skip('the install is somewhere Kosmos does not update');
  if (inFlightKind()) return skip('an update or rollback is running');
  const anchor = o.anchor !== undefined ? o.anchor : windowsAnchorDir();   // a seam: off Windows the real one is a Windows path
  if (!anchor) return skip('no update anchor');
  try {
    const j = JSON.parse(fs.readFileSync(path.join(anchor, require('./win32anchor').UPDATE_JOURNAL_NAME), 'utf8'));
    if (!j || j.finished !== true) return skip('an update journal is unfinished');
  } catch (e) {
    if (!(e && e.code === 'ENOENT')) return skip('the update journal could not be read');
  }
  const win32update = require('./win32update');
  let kept = null;
  try { kept = keptPreviousBuildFn ? keptPreviousBuildFn(root) : win32update.keptPreviousBuild(root); } catch { return skip('the kept build could not be read'); }
  let installed = null;
  try { installed = JSON.parse(fs.readFileSync(path.join(root, 'app', 'package.json'), 'utf8')).version; } catch { installed = null; }
  if (typeof installed !== 'string') return skip('the installed version could not be read');
  const params = { work: path.join(root, win32update.WORK_DIRNAME), keep: (kept && kept.dir) || null, installed,
    allowed: [...win32update.ENTRIES, require('./win32apply').ANCHORED_NODE_COPY_NAME] };
  return { params, kept };
}

/**
 * kosmos#5960: once at a Windows board's start, remove the old builds an update could not (a build something still ran
 * from at that update's H9), through win32oldbuilds.sweep (why a sweep already running is safe against an update that
 * begins later: win32oldbuilds.js, rule 5): only folders proved old builds of ours, renamed aside first,
 * the rollback copy (keptPreviousBuild) never. The same gates as rollbackOffer, and never while an update or rollback is
 * in flight here or its journal on disk is unfinished. Returns the sweep's { removed, held, left }, or null when it did
 * not run (and why, in `skipped`). `o`: { log, sweep, anchor } (seams).
 */
function sweepOldBuilds(o = {}) {
  const log = typeof o.log === 'function' ? o.log : (line) => { try { console.error('old Kosmos builds: ' + line); } catch { /* nowhere to log */ } };
  const skip = (why) => ({ skipped: why });
  const g = oldBuildsParams(o);
  if (g.skipped) return g;
  const { params } = g;
  const installed = params.installed;
  if (o.sweep) return o.sweep(params.work, { keep: params.keep, installed, allowed: params.allowed, log });
  /* Review 3: the probe walks every file of a build and the removal deletes them (Defender scans each), which on the
     board's own thread froze it for seconds. The gates above are the board's (only it knows an update is in flight); the
     walk and the removal run in a child node process, whose lines come back to this log. */
  if (!oldBuildsChildFn && require('./live-execution').inTestRun()) return skip('not from a test (the sweep seam is the test path)');
  /* Slice 2 review 4: through the same child as Settings' presses, marked as running, so a press in the minute after a
     start is refused instead of racing this sweep (and saying "nothing could be removed" about what it just took). */
  if (oldBuilds.removing) return skip('a removal is already running');
  oldBuilds.removing = 'start';
  try {
    oldBuildsChild('--sweep', params, (stdout, err) => {
      for (const line of String(stdout || '').split(/\r?\n/)) if (line.trim()) log(line.trim());
      if (err) log('the sweep did not finish (' + (err.code || err.signal || 'unknown') + ')');
      oldBuilds.removing = null;
      oldBuilds.at = 0; oldBuilds.answer = null;   // what Settings shows follows the folders
    });
  } catch (e) { oldBuilds.removing = null; return skip('the sweep could not start (' + ((e && e.code) || 'unknown') + ')'); }
  return { started: true };
}

/* kosmos#5960 slice 2: Settings' old-builds row. One cached answer, read by the page's poll; the walk runs in the same
   child as the start sweep (`--measure`), never on the board's thread. */
const OLD_BUILDS_TTL = 10 * 60 * 1000;
const RESULT_PREFIX = 'old builds result: ';   // the child's last line (win32oldbuilds.js RESULT_PREFIX)
let oldBuilds = { at: 0, key: null, measuring: false, removing: null, answer: null, last: null };
let oldBuildsChildFn = null;   // tests inject (mode, params, done(stdout)); production starts win32oldbuilds.js
function setOldBuildsChildForTests(f) { oldBuildsChildFn = typeof f === 'function' ? f : null; oldBuilds = { at: 0, key: null, measuring: false, removing: null, answer: null, last: null }; }
function oldBuildsChild(mode, params, done) {
  if (oldBuildsChildFn) return oldBuildsChildFn(mode, params, done);
  if (require('./live-execution').inTestRun()) throw new Error('not from a test (the child seam is the test path)');
  const child = require('node:child_process').execFile(process.execPath, [require.resolve('./win32oldbuilds'), mode],
    { windowsHide: true, timeout: 15 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => done(String(stdout || ''), err));   // review 2: room for many lines
  if (child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(params)); }
}

/**
 * The row's state, poll-cheap: { removing: 'old'|'rollback'|null, measuring, old: { count, bytes }, rollback:
 * { version, bytes } | null, last: { removed, held } | null } or null (not Windows, not this board's install, or nothing
 * read yet and nothing can be). Starts a measure when the answer is older than OLD_BUILDS_TTL or `fresh` is asked.
 */
function oldBuildsState(o = {}) {
  const g = oldBuildsParams(o);
  if (g.skipped && !oldBuilds.removing) {
    /* An update in flight hides the row (the folders are about to change), as does anything that refuses the sweep. */
    return null;
  }
  /* Review 1: the answer belongs to the install as it was measured. An update or rollback since (another version in
     use, another copy kept) makes it wrong at once, not in ten minutes: it is dropped, and the row hides until measured. */
  const key = !g.skipped ? g.params.installed + '|' + ((g.kept && g.kept.version) || '') : oldBuilds.key;
  if (!g.skipped && key !== oldBuilds.key && !oldBuilds.measuring && !oldBuilds.removing) { oldBuilds.answer = null; oldBuilds.at = 0; }
  const stale = Date.now() - oldBuilds.at > OLD_BUILDS_TTL || o.fresh;
  if (!g.skipped && stale && !oldBuilds.measuring && !oldBuilds.removing) {
    oldBuilds.measuring = true;
    oldBuilds.key = key;
    const keptVersion = g.kept && g.kept.version;
    try {
      oldBuildsChild('--measure', g.params, (stdout) => {
        let m = null;
        try { m = JSON.parse(String(stdout).trim().split(/\r?\n/).pop()); } catch { m = null; }
        oldBuilds.measuring = false;
        oldBuilds.at = Date.now();
        oldBuilds.answer = m && m.old ? { old: { count: m.old.count | 0, bytes: Number(m.old.bytes) || 0, partial: m.old.partial | 0 },
          rollback: m.rollback && m.rollback.version === keptVersion ? { version: m.rollback.version, bytes: Number(m.rollback.bytes) || 0 } : null } : null;
      });
    } catch { oldBuilds.measuring = false; oldBuilds.at = Date.now(); }
  }
  const a = oldBuilds.answer;
  /* Review 2: `offer` is what Roll back restores now (rollbackOffer, as the status sends it), so the page can say where
     Roll back goes after its copy is removed: another, older kept build can take its place. */
  let offer = null;
  try { offer = rollbackOffer(); } catch { offer = null; }
  return { removing: oldBuilds.removing, measuring: oldBuilds.measuring, old: a ? a.old : null, rollback: a ? a.rollback : null,
    offer, last: oldBuilds.last };
}

/**
 * The two presses. which: 'old' removes what the start sweep would (the rollback copy never); 'rollback' removes ONLY the
 * kept copy, and only while it is still the version the person was shown (`expect`). The same gates as the start sweep,
 * the same proof, lock probe and rename-first removal, in the child. Returns { started: true } or { refused: sentence }.
 * While a rollback-copy removal runs, rollbackOffer answers null, so a Roll back press is refused instead of racing it.
 */
function removeOldBuilds(which, expect, o = {}) {
  if (which !== 'old' && which !== 'rollback') return { refused: 'Kosmos did not understand which builds to remove.' };
  /* Review 4: each busy state says what is actually running. */
  if (oldBuilds.removing) return { refused: 'Kosmos is already removing old versions. Try again when it has finished.' };
  if (oldBuilds.measuring) return { refused: 'Kosmos is still looking at its old versions. Try again in a moment.' };
  /* Review 1: a refused press means the row the person saw was wrong; the next read measures again. */
  const refuse = (sentence) => { oldBuilds.at = 0; return { refused: sentence }; };
  const g = oldBuildsParams(o);
  if (g.skipped) return refuse('Kosmos cannot remove its old versions right now (' + g.skipped + ').');
  const params = { ...g.params };
  if (which === 'rollback') {
    if (!g.kept || !g.kept.dir || !g.kept.version) return refuse('There is no copy kept for Roll back any more.');
    if (typeof expect !== 'string' || g.kept.version !== expect) {
      return refuse('The copy kept for Roll back is now ' + g.kept.version + ', not ' + expect + ', so nothing was removed.');
    }
    params.only = [path.basename(g.kept.dir)];
    params.keep = null;
  }
  oldBuilds.removing = which;
  const log = (line) => { try { console.error('old Kosmos builds: ' + line); } catch { /* nowhere to log */ } };
  const done = (stdout, err) => {
    const lines = String(stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) log(line);
    if (err) log('the removal did not finish (' + (err.code || err.signal || 'unknown') + ')');
    /* The child's last line is its result (win32oldbuilds.js --sweep); without it, the removal did not finish. */
    let r = null;
    const tail = lines.filter((l) => l.startsWith(RESULT_PREFIX)).pop();
    try { r = tail ? JSON.parse(tail.slice(RESULT_PREFIX.length)) : null; } catch { r = null; }
    /* Review 1: `aside` counts folders renamed aside and not wholly removed: no longer a previous-*, so (for the rollback
       copy) Roll back is already gone, and the next start finishes them. */
    const left = Array.isArray(r && r.left) ? r.left : [];
    const version = which === 'rollback' ? expect : null;   // review 2: the copy the person removed, for the sentence
    oldBuilds.last = r && Array.isArray(r.removed) ? { which, version, removed: r.removed.length, held: (r.held || []).length,
      aside: left.filter((x) => x && x.aside).length, left: left.length, finished: !err }
      : { which, version, removed: 0, held: 0, aside: 0, left: 0, finished: false };
    oldBuilds.removing = null;
    /* Review 2: the number shown must follow the folders. The answer itself goes, not only its age: kept, it was shown
       (pre-removal counts beside "Removed 2") for as long as the new measure took. */
    oldBuilds.at = 0;
    oldBuilds.answer = null;
  };
  try { oldBuildsChild('--sweep', params, done); } catch (e) {
    oldBuilds.removing = null;
    return { refused: 'Kosmos could not start removing its old versions (' + ((e && e.code) || (e && e.message) || 'unknown') + ').' };
  }
  return { started: true };
}

/** kosmos#7935, kosmos#8786: the command for a Linux board that cannot take the press. It is this install's own
    `kosmos update`, which works out the channel, the subscription and the base as beginInstall does, checks the
    installer against its signed manifest (never curl | sh, #6468), and runs it over THIS home. --install because the
    person running it has chosen to. The home is quoted, a quote inside it escaped, so the line can be pasted as it is. */
function updateCommand(platform = updatePlatform()) {
  if (platform !== 'linux') return null;   // install/kosmos waives its board guards for Linux only
  const home = installedHomeAsInstalled();
  if (!home) return null;
  return "'" + String(home).replace(/'/g, "'\\''") + "/bin/kosmos' update --if-newer --install";
}

function manualOffer() {
  if (updatePlatform() !== 'win32') {
    // kosmos#7935: an installed Linux board that cannot take a press is told the command, not offered a button.
    // Linux by name, because install/kosmos waives its board guards for Linux only; a source checkout gets nothing.
    // kosmos#8786: one whose unit survives the press gets the button (installOffer) instead.
    if (!installedRoot()) return null;
    /* kosmos#9560: an install this board does not run gets neither the button (its press is refused) nor the Linux
       command (it would update that install): the version and the reason, with no action, so the card does not read
       "Up to date" with a newer build out. */
    const owner = installOwner();   // read once, so the sentence matches the answer
    if (owner !== 'this') {
      const out = available();
      return out ? { version: out.version, held: ownerRefusal(owner) } : null;
    }
    if (updatePlatform() !== 'linux') return null;
    const newer = available();
    if (!newer || canPressUpdate('linux')) return null;
    const command = updateCommand();
    return command ? { version: newer.version, command } : null;
  }
  const avail = available();
  if (!avail) return null;
  if (!windowsBundleRoot()) return null;
  /* kosmos#9557: a sandboxed Windows board offers nothing, but says why and which version is out, as #9560's held arm
     does on the Mac and Linux, so its card does not read "Up to date". */
  const winOwner = installOwner();
  if (winOwner !== 'this') return { version: avail.version, held: ownerRefusal(winOwner) };
  /* 🔑 S4 FLIP. Before the in-app updater was armed this fired for EVERY win32 bundle, because the
     in-app path did not exist. Now a normal bundle shows [Update] (installOffer), and the manual
     download remains for exactly the one case the in-app path refuses UP FRONT: a bundle under
     OneDrive or Program Files (windowsLocationRefusal, the one named rule). A B0 failure discovered
     only at press time (a task switched off, a torn pointer) is a different thing: it surfaces as
     the attempt's refusal sentence, not as a manual offer, because it is not knowable here. */
  if (!windowsLocationRefusal()) return null;
  return { version: avail.version, download: `${cache.base || releaseBase()}/${cache.latest.versioned}` };
}

/** Refresh the cache if stale. Returns immediately; errors stay internal. */
function poke() {
  if (Date.now() - cache.at < TTL) return;
  if (inFlight) return;
  inFlight = refresh().catch(() => { /* fail soft: no update showing */ })
    .finally(() => { inFlight = null; });
}

/**
 * 🔑 #1945: DRIVE THE LOOK WITHOUT A VIEWER. poke()'s only other caller is the
 * /api/status route, which runs only while someone has the dashboard open, so a
 * headless board never poked and never learned a release existed -- it ran old
 * code forever, and the more stable the install, the more stale it got. This is
 * the timer poke() lacked; the module owns the clock, so the timer lives here
 * rather than in the server. It changes WHEN the board looks, never WHAT it
 * installs: poke() is still TTL-gated (a real fetch at most once per 15-min
 * window whatever the cadence), and maybeAutoInstall's gates and hourly backoff
 * are untouched. unref'd so it never holds the process open, and best-effort.
 * Returns the handle so a caller can clear it.
 */
function startPolling(intervalMs) {
  /* 🛑 #988: THE SUCCESS PATH HAS NO FINISH HOOK, BY CONSTRUCTION. A successful
     install kills this server before either child listener can matter (the exit
     listener's own comment below says so), so `seconds: 0` after a good update
     can only come from the board that comes BACK. This is that moment: the board
     is up, therefore it is not mid-update.
     Unconditional with respect to WHETHER AN UPDATE JUST HAPPENED (it is still
     gated on installedRoot() below, which is a different question). The #1728
     in-flight marker cannot stand in for
     "we just updated", because the installer's own shell removes it when the
     attempt finishes, success or clean failure alike. And clearing on every boot
     is idempotent and can only END a "back in a moment" early, never begin one
     falsely, which is the safe direction for a message a person reads. */
  /* 🛑 GATED ON installedRoot(), matching this file's own convention in maybeAutoInstall()
     and its four state-file paths. Without it, a board run from a SOURCE
     CHECKOUT on an enrolled Mac (node server.js, tools/restart-local-board.sh,
     routine on this fleet) makes real mTLS POSTs to the production coordinator
     with the operator's certificate, and can CLEAR a legitimate deadline the
     installed board just set. Only a clear, so the harm is bounded, but a dev
     checkout should not be able to cancel the installed board's banner. */
  if (installedRoot()) updating.announce(0);
  /* ⚠️ AND ONCE MORE ON THE FIRST TICK. The clear above is a single, unretried,
     fire-and-forget request made at the moment the machine is busiest and the
     network least settled. If it is lost, the phone reads "back in a moment" for
     the full 15-minute cap while the Mac is perfectly healthy. The comment that
     a boot clear "can only end a message early, never begin one falsely" is true
     of a REPEATED clear and not of a LOST one, which is the failure this shape is
     most exposed to. A second clear a minute later costs one request. */
  let clearedAgain = false;
  // Guard the cadence: a non-positive or non-numeric interval would make
  // setInterval a tight fn-per-tick loop that burns the event loop (poke() is
  // TTL-gated regardless, so it bounds the event-loop cost, not the network).
  // Owning the default here means a caller can pass a raw, unvalidated value.
  const ms = Number(intervalMs) > 0 ? Number(intervalMs) : 60 * 1000;
  const t = setInterval(() => {
    /* 🛑 AND NOT WHILE AN INSTALL IS RUNNING. The boot clear's argument is "the
       board is up, therefore it is not mid-update", which is sound at process
       start and FALSE sixty seconds later. Both entry paths can begin an install
       within the first interval (the Install button, and maybeAutoInstall off
       refresh()), and a real install runs for minutes. Measured without this
       guard: boot at t=0, install at t=20ms, tick at t=50ms gives the announce
       sequence [0,900,0], so the coordinator ends up holding "not updating" while
       the Mac is mid-apply and about to restart with no banner: the exact symptom
       this card exists to remove, reintroduced by its own repeat clear. */
    if (!clearedAgain && installedRoot() && !alreadyInstalling()) { clearedAgain = true; updating.announce(0); }
    try { poke(); } catch { /* a look that cannot run must cost the board nothing */ }
  }, ms);
  if (t && typeof t.unref === 'function') t.unref();
  return t;
}

/* #2969: the prod pointer read beside a staging look; null on any failure, which leaves the
   staging answer standing (a prod pointer we cannot read says nothing against it). */
async function readProdAlongside(doFetch, base, platform, signal) {
  try {
    const res = await doFetch(`${base}/${pointerFor(platform, 'prod')}`, { signal, cache: 'no-store' });
    if (!res || !res.ok) return null;
    return readManifest(platform, await res.json().catch(() => null));
  } catch { return null; }
}

async function refresh() {
  const doFetch = fetcher || fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT);
  const started = Date.now();
  let landed = false;
  /* A staging pointer that cannot be reached, or cannot be read, is that look's answer (no
     offer); it is never retried against prod, which would put a staging-channel machine back on
     the prod build without saying so.
     #2969: BUT A READABLE STAGING ANSWER IS COMPARED WITH PROD, on the Mac. Staging is NOT always
     at or ahead of prod: tools/release.sh cuts straight to prod by default, and a prod-only cut
     never touches latest-staging.json. So a staging subscriber offered only the staging pointer
     would sit on "Up to date" past a prod hotfix until someone cut staging. When prod names a
     NEWER version, that is the offer, and `pointer` records that it came from prod so the
     installer reads the same file (beginInstall). The subscription (`channel`) stays staging. */
  const platform = updatePlatform();
  const channel = updateChannel(platform);
  const lookBase = releaseBase();
  try {
    const res = await doFetch(`${lookBase}/${pointerFor(platform, channel)}`, { signal: ctl.signal, cache: 'no-store' });
    if (res) {
      // ANY response object means the host was reached; reached false is
      // reserved for silence (throws, timeouts, DNS). readable means the
      // answer carried a usable version: a captive portal's 200 splash
      // page, a CDN 404, and a parse failure are all "reached, could not
      // read the answer" -- never "could not reach" (wrong leg), and
      // never "up to date" (the false sentence this module exists to
      // prevent).
      const body = res.ok ? await res.json().catch(() => null) : null;
      let latest = readManifest(platform, body);
      let pointer = channel;
      /* kosmos#7281 TRANSITIONAL: a Linux x86_64 board whose Linux pointer gives no readable version (not published
         yet) reads the Mac pair it has always read, unless it already runs the Linux family (then that is no offer,
         as setup.sh refuses rather than downgrade). The installer decides its
         own family the same way, so an offer read from the Mac pair installs the portable bundle it describes. */
      let readAs = platform;
      /* Review 1 (W2): only when the Linux pointer names NO a.b.c version, the same test setup.sh uses to pick the
         family; one that names a version but fails the strict checks is no offer, never the Mac pair's version (which
         setup.sh would not install). */
      // Review 2: the raw string, untrimmed, as setup.sh's sed reads it (" 1.2.3" names no version for either).
      const linuxNamesVersion = !!(body && typeof body.version === 'string' && /^\d+\.\d+\.\d+$/.test(body.version));
      if (!latest && !linuxNamesVersion && pointerFamily(platform) === 'linux' && !linuxFamilyInstalled()) {
        readAs = 'darwin';
        try {   // the Linux pointer's answer already says the host was reached; a failed second read is no offer
          const mac = await doFetch(`${lookBase}/${pointerFor('darwin', channel)}`, { signal: ctl.signal, cache: 'no-store' });
          latest = mac && mac.ok ? readManifest('darwin', await mac.json().catch(() => null)) : null;
        } catch { latest = null; }
      }
      if (latest && channel === 'staging' && platform !== 'win32') {
        const prod = await readProdAlongside(doFetch, lookBase, readAs, ctl.signal);
        if (prod && newer(prod.version, latest.version)) { latest = prod; pointer = 'prod'; }
      }
      const wasPaused = cache.paused === true;
      cache = { at: Date.now(), latest, reached: true, readable: latest !== null, base: lookBase, channel, pointer };
      landed = true;
      // kosmos#6620: ask whether the fleet's updates are paused (fails open) only when an automatic install would
      // follow this look (autoInstallWouldStart: the same gates maybeAutoInstall uses), so a board that would not
      // install makes no call to the coordinator. A manual press asks at the press (/api/update); run-setup is the
      // backstop. The last answer is carried while this one is asked; it lands on THIS look's cache only.
      let would = false;
      try { would = autoInstallWouldStart(); } catch { would = false; }   // a preference that throws reads as off
      if (would) {
        const mine = cache;
        mine.paused = wasPaused;
        const paused = await manifestVerify.pausedAsync({});
        if (cache === mine) cache.paused = paused;
      }
    }
  } finally {
    clearTimeout(timer);
    // ⚠️ A MISS IS AN ANSWER, INCLUDING A THROWN ONE. This stamp used to sit
    // after the await, so a rejecting fetch (offline, DNS, the abort) never
    // stamped, and the five-second status poll asked a down host forever.
    // Keyed on the attempt itself, not a timestamp comparison: two
    // refreshes inside one millisecond made `cache.at < started` skip the
    // stamp, and checkNow (TTL-bypassing) makes back-to-back refreshes a
    // real path, not a test artifact.
    // The miss stamp WITHDRAWS a previously known offer (latest: null):
    // an offer we could not re-confirm is not served stale for up to a
    // TTL window; the next successful look restores it. Deliberate, and
    // 24x more visible now that the TTL is 15 minutes and checkNow can
    // hit this stamp from a button press while offline.
    if (!landed) cache = { at: started, latest: null, reached: false, readable: false, base: lookBase, channel };
  }
  maybeAutoInstall();
}

/**
 * The automatic half of the update switch: a look that FOUND something newer
 * installs it, if the person has left that switch on.
 *
 * 🔑 IT HANGS OFF `refresh()`, NOT OFF A TIMER OF ITS OWN. The 15-minute look
 * is the only clock in this module, and a second one would drift out of step
 * with the cache it reads -- so "we just learned there is a newer version" is
 * exactly the moment to act, and it is already a moment this file owns.
 *
 * Every gate here is a refusal, and each is load-bearing:
 *   - `available()`  the same comparison the toast uses, so nothing installs
 *                    that the screen would not have offered. Unknown loses.
 *   - `installedRoot()` a from-source checkout is never auto-installed over;
 *                    that would point the installer at a working tree.
 *   - `autoPref().on` an unreadable preference reads OFF (see autoupdate.js).
 * `beginInstall()` is single-flight on its own, so a burst of refreshes
 * cannot stack installers.
 *
 * ⚠️ IT MUST NOT THROW INTO `refresh()`. This runs inside the one code path
 * whose whole contract is failing soft; a preference file on a bad mount
 * must cost no update notice at all.
 */
/**
 * 🛑 A FAILED AUTOMATIC INSTALL DOES NOT RETRY EVERY FIFTEEN MINUTES. Without
 * this, a machine that CANNOT install -- no write permission, a full disk, a
 * blocked release host, a checksum that keeps failing -- spawns a fresh
 * `curl | sh` on every look, forever, with nobody watching. `beginInstall`
 * releases its single-flight flag on a non-zero exit precisely so a person can
 * press Install again, and that release is what hands the automatic path an
 * unbounded loop.
 *
 * ⚠️ THE DIRECTION THIS FAILS IN IS DELIBERATE. Backing off means a broken
 * machine can be up to an hour behind; not backing off means it hammers itself
 * and the release host all day. And the cost is bounded and visible either way,
 * because the Settings card still shows the version and the Install button
 * still works IMMEDIATELY -- the backoff is on the UNATTENDED path only, where
 * nobody is there to see it failing.
 */
const AUTO_RETRY_AFTER = 60 * 60 * 1000;
let autoFailedAt = 0;

/* Every gate on an automatic install except the fleet's pause, in one place: maybeAutoInstall installs on it, and
   refresh asks the coordinator about the pause only when it holds (kosmos#6620 review 7), so the two cannot drift. */
function autoInstallWouldStart() { return autoGatesBesidesOwner() && installIsThisBoards(); }   // kosmos#9560: owner last
function autoGatesBesidesOwner() {
  if (!available()) return false;
  if (!installedRoot()) return false;
  // kosmos#7935: a board that cannot replace itself (Linux) never starts an install of its own, so it neither asks the
  // coordinator about a pause nor records a refusal as its last attempt on every look; its card gives the command.
  // kosmos#8786: canSelfInstall, NOT canPressUpdate: swapping them would install automatically on every Linux board.
  if (!platformGate.canSelfInstall(updatePlatform())) return false;
  if (!(autoPref() || {}).on) return false;
  seedAutoFailure();   // kosmos#9915: a failure the LAST board life recorded holds this one back too
  if (autoFailedAt && Date.now() - autoFailedAt < AUTO_RETRY_AFTER) return false;
  /* kosmos#10082: macOS App Management refused the last swap. The board's own node can never be granted App Management,
     so every automatic retry would be refused the same way and repeat macOS's notification. (A bundle installed with
     kosmos#2864's NSUpdateSecurityPolicy names node instead; unmeasured on a marked Mac.) Hold until a swap goes
     through: the installer removes the record then (a paste in Terminal), which lifts this. The Update button is not
     held; the page tells the person to use Terminal. */
  if (appManagementHold()) return false;
  /* #6173: not while an account move restarts agents; the install restarts the board, and a board restarted between
     an agent's bootout and bootstrap leaves it unloaded. The next look installs. */
  if (autoDefer && autoDefer()) return false;
  return true;
}
/* kosmos#10082: true while the last refusal was macOS App Management AND the copy it refused is still the one there. A
   record the installer could not remove (the app replaced some other way) must not hold a board that would now update:
   the refused path gone, or created after the refusal (birth time, which a chmod does not move), ends the hold. A file
   system that reports no birth time keeps the hold, as the record says. */
function appManagementHold() {
  const r = updateRefused();
  if (!r || r.why !== 'appmanagement') return false;
  let st;
  try { st = fs.statSync(r.at); } catch { return false; }
  const ts = Date.parse(r.ts || '');
  if (st.birthtimeMs > 0 && Number.isFinite(ts) && st.birthtimeMs > ts + 1000) return false;
  return true;
}
/* kosmos#9560: one board-log line, once per board life, when the install owner alone holds a ready automatic install
   back. Written from maybeAutoInstall, not from autoInstallWouldStart, which refresh also asks as a plain question. The
   first reason is the one written: a later change of reason in the same board life writes nothing. */
function noteOwnerHold() {
  if (ownerHoldLogged || !autoGatesBesidesOwner() || installIsThisBoards()) return;
  ownerHoldLogged = true;
  autoLog('[update] automatic install held: ' + selfInstallRefusal());
}
function maybeAutoInstall() {
  try {
    if (!autoInstallWouldStart()) { noteOwnerHold(); return; }
    if (cache.paused === true) return;   // kosmos#6620: the fleet's update pause; the next look asks again
    const was = lastAttempt;
    beginInstall({ auto: true });
    if (lastAttempt !== was && installStarted && installLaunched) noteAutoStart();   // only an installer that launched
  } catch { /* an update that cannot start must not break the one that shows */ }
}

/* kosmos#8421: an automatic update wrote nothing to the board log, so the board stopping for it and coming back on a
   new version read like a crash (three agents showed their test timings before install.log named it). Now the board
   says, before the installer stops it, what it is installing and from which channel; it leaves a small record beside
   install.status; and the next board to start reads that record once and says whether it came back on that version.
   Best-effort throughout: a log line or a record that cannot be written must never stop or fail an update. */
const AUTO_STILL_RUNNING_MS = 30 * 60 * 1000;   // review 4: longer than any install takes; older is an interrupted one
let autoLog = (line) => { try { process.stdout.write(line + '\n'); } catch { /* a closed stdout */ } };
function setAutoLog(f) { autoLog = typeof f === 'function' ? f : (line) => { try { process.stdout.write(line + '\n'); } catch { /* a closed stdout */ } }; }
/* Review 1: only under an ABSOLUTE root. A root a test names in another OS's form (C:\\Users\\...) is relative on a Mac,
   and the record then landed in whatever folder ran the test, which a release checkout refuses as dirty. */
function autoRecordFile() { const r = absoluteRoot(); return r ? path.join(r, 'logs', 'install.auto') : null; }
/* Versions compared as the update check compares them (newer()), not as strings: 0.8.4 and 0.8.04 are one version. */
function sameVersion(a, b) { return typeof a === 'string' && typeof b === 'string' && !newer(a, b) && !newer(b, a); }
/* The Windows update helper's own log (win32apply writes it in the update's work folder), named in the Windows lines
   where the Mac's name install.log, which Windows does not keep. */
function windowsApplyLog() {
  const root = absoluteRoot();
  return root ? path.join(root, require('./win32anchor').UPDATE_WORK_DIRNAME, require('./win32apply').APPLY_LOG_NAME) : 'update-apply.log';
}
function noteAutoStart(o) {
  /* Review 1: on the Mac (Linux cannot self-install yet: autoInstallWouldStart refuses it, #7935) this runs as the
     installer launches. On win32 the launch is asynchronous (begin() can still refuse: OneDrive, Program Files, a failed
     download), so the synchronous call after beginInstall returns here; kosmos#9915: beginWindowsInstall calls it again
     with { windowsBegun: true } once begin() has answered ok, that is once the helper is starting and will stop this
     board. The record it leaves is what holds the NEXT board life back for the hour when that attempt does not land
     (seedAutoFailure): before it, a Windows swap that failed and was rolled back started again on the restarted
     board's first look, measured on the served 0.8.47 (#9915 harness). */
  const windows = updatePlatform() === 'win32';
  if (windows && !(o && o.windowsBegun === true)) return;
  /* Review 1 (#9915 Windows): on Windows the version begin() STAGED (its answer's `version`), not the offer on screen:
     begin() reads the pointer itself and downloads for minutes, and a look in that time can move the cache to a newer
     release, which would make a landed update read as "did not land" and hold the next one. */
  const staged = o && typeof o.to === 'string' && o.to ? o.to : null;
  const to = staged || (cache && cache.latest && cache.latest.version ? String(cache.latest.version) : 'a newer version');
  const startedAt = (o && o.startedAt) || (lastAttempt && lastAttempt.startedAt);
  const channel = installPointer();
  const file = autoRecordFile();
  /* Review 3 (#9915 Windows, measured on Windows CI): on Windows, only into an install folder that EXISTS. A real one always
     does; a test that names a made-up absolute root (C:\Users\someone\Kosmos) would otherwise have that folder CREATED on a
     runner that may write there, outside its temp area, and the record would then hold its later steps. */
  if (file && (!windows || fs.existsSync(absoluteRoot()))) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ from: RUNNING, to, channel, startedAt }) + '\n');
    } catch { /* the line below still says it */ }
  }
  if (windows) autoLog(`Kosmos is updating itself to ${to} from the ${channel} channel (an automatic update, from ${RUNNING}). The board stops while the update helper swaps it in and starts again on the new version; the helper's own record is in ${windowsApplyLog()}.`);
  else autoLog(`Kosmos is updating itself to ${to} from the ${channel} channel (an automatic update, from ${RUNNING}). The board stops while it installs and starts again on the new version; the installer's own record is in ${installLog() || 'install.log'}.`);
}
/* kosmos#8421 review 5: does a live installer hold its pause on this install? The name setup.sh writes while it has
   this board paused (#6651); its pid alive (EPERM is alive too, another user's) means the install is still running. */
function liveInstallerPause() {
  const root = installedRoot();
  if (!root || !path.isAbsolute(root)) return false;
  let names = [];
  try { names = fs.readdirSync(root); } catch { return false; }
  return names.some((n) => {
    const m = /^board\.stopped\.by-install\.(\d+)\./.exec(n);
    if (!m) return false;
    try { process.kill(Number(m[1]), 0); return true; } catch (e) { return Boolean(e && e.code === 'EPERM'); }
  });
}
/* kosmos#9915: the hour's backoff after a failed automatic install lived only in memory (autoFailedAt), and on a Mac a
   failed install ends the board's life (setup.sh puts the OLD board back), so the next board installed again on its
   first look. The record noteAutoStart leaves names the version it was installing; one naming a version this board
   is neither running nor newer than did not land, so the backoff runs from that attempt's start. The boot line
   removes the record, so the backoff is also kept in its own file (install.auto.failed) for later board lives in the
   same hour. The stamp means an automatic attempt that had not landed (it is also written while an installer is
   still running, and removed once the new version boots). Read once per board life, by the first of the gate and
   the boot line, whichever runs first; a hold it applies is written to the board log once, as noteOwnerHold does.
   Versions that do not parse (a dev build, a record written with no offer) read as landed here, as sameVersion reads
   them: no backoff, which is the behaviour before this change. */
let autoFailureSeeded = false;
function autoFailedFile() { const r = absoluteRoot(); return r ? path.join(r, 'logs', 'install.auto.failed') : null; }
function notLanded(to) { return typeof to === 'string' && !sameVersion(to, RUNNING) && !newer(RUNNING, to); }
function seedAutoFailure() {
  if (autoFailureSeeded) return;
  const stampFile = autoFailedFile();
  if (!stampFile) return;   // no install folder resolved yet: read on a later call
  autoFailureSeeded = true;
  const now = Date.now();
  let rec = null;
  try { rec = JSON.parse(fs.readFileSync(autoRecordFile(), 'utf8')); } catch { /* none */ }
  const recT = rec && typeof rec === 'object' && notLanded(rec.to) ? Date.parse(rec.startedAt) : null;
  const recAt = recT === null ? null : (Number.isFinite(recT) && recT <= now ? recT : now);   // no usable or a future stamp: from now
  if (recAt !== null && now - recAt < AUTO_RETRY_AFTER) {
    if (recAt > autoFailedAt) autoFailedAt = recAt;
    if (!liveInstallerPause()) noteKeptHold(rec.to, recAt);   // a live installer: the boot line says it is still installing
    try { require('./store').saveFlushed(stampFile, JSON.stringify({ to: rec.to, at: new Date(recAt).toISOString() }) + '\n'); } catch { /* this life still holds */ }
    return;
  }
  let st = null;
  try { st = JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch (e) {
    if (!(e && e.code === 'ENOENT')) { try { fs.unlinkSync(stampFile); } catch { /* gone */ } }
    return;
  }
  const t = st && typeof st === 'object' ? Date.parse(st.at) : NaN;
  if (!notLanded(st && st.to) || !Number.isFinite(t) || t > now || now - t >= AUTO_RETRY_AFTER) {   // written at or before its time, so a later one means the clock went back
    try { fs.unlinkSync(stampFile); } catch { /* gone */ }
    return;
  }
  if (t > autoFailedAt) autoFailedAt = t;
  noteKeptHold(st.to, t);
}
function noteKeptHold(to, at) {
  if (!(autoPref() || {}).on) return;   // automatic updates are off: there is no automatic install to hold
  autoLog(`[update] automatic installs held until ${new Date(at + AUTO_RETRY_AFTER).toISOString()}: the automatic attempt to install ${to} at ${new Date(at).toISOString()} did not land.`);
}
/** kosmos#8421: once, at boot (server.js, after the update-check line): if the last board started an automatic
    update, say whether this board is the version it was installing, and remove the record. */
function noteAutoUpdateAtBoot() {
  seedAutoFailure();   // kosmos#9915: before the record below is removed
  const file = autoRecordFile();
  if (!file) return null;
  let rec;
  try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!rec || typeof rec !== 'object' || typeof rec.to !== 'string') { try { fs.unlinkSync(file); } catch { /* gone */ } return null; }
  const channel = typeof rec.channel === 'string' ? rec.channel : 'its';
  /* Review 3: a board that restarts (a crash, a person's restart) while the installer is still downloading is not the
     end of the attempt. The #1728 marker holds the attempt's start stamp until it ends, and install.status gets the
     same stamp when it does; still running, the record is kept so the board the installer starts can report it. */
  /* Review 4: bounded by the marker's age. A marker with no status is ALSO what an installer killed mid-run leaves
     (readStartedRecord reads it as interrupted), and unbounded it would say "still installing" on every boot. */
  let marker = '';
  let markerAge = Infinity;
  try { marker = fs.readFileSync(installStartedFile(), 'utf8').trim(); markerAge = Date.now() - fs.statSync(installStartedFile()).mtimeMs; } catch { /* none */ }
  const st = readStatusRaw();
  /* Review 5: an age just below 0 is a file written this instant (mtime granularity), so a minute of skew is allowed;
     a clock set back further reads as old. */
  /* Review 5 BLOCKER: a FAILED update puts the old board back (setup.sh's EXIT trap) BEFORE the shell tail writes
     install.status and removes the marker, so a fresh marker with no status is the common failure, not a running
     install. Only a live installer holding its pause name (board.stopped.by-install.<pid>.<token>, removed by that
     same trap before the put-back) makes it still installing. Accepted residual: a board that crashes BEFORE the
     installer pauses it hears "did not finish", and the board the installer later starts says nothing. */
  const stillRunning = Boolean(rec.startedAt) && marker === String(rec.startedAt) && markerAge > -60000 && markerAge < AUTO_STILL_RUNNING_MS
    && !(st && String(st.startedAt) === String(rec.startedAt)) && liveInstallerPause();
  if (stillRunning && notLanded(rec.to)) {
    const line = `Kosmos started on ${RUNNING} while its automatic update to ${rec.to} (${channel} channel) is still installing; the installer stops this board again when it is ready.`;
    autoLog(line);
    return line;
  }
  try { fs.unlinkSync(file); } catch { /* read once anyway */ }
  let line;
  if (sameVersion(rec.to, RUNNING)) line = `Kosmos started again on ${RUNNING} after its automatic update from ${rec.from || 'the version before'} (${channel} channel).`;
  else if (newer(RUNNING, rec.to)) line = `Kosmos started on ${RUNNING}, newer than the ${rec.to} its last automatic update was installing (${channel} channel).`;
  else line = `Kosmos's automatic update to ${rec.to} (${channel} channel) did not finish; this board is running ${RUNNING}. ` + (updatePlatform() === 'win32'
    ? `The update helper's own record is in ${windowsApplyLog()}.`   // kosmos#9915: Windows keeps no install.log
    : `The installer's own record is in ${installLog() || 'install.log'}.`);
  autoLog(line);
  return line;
}
/* kosmos#10255: noteAutoEndedAlive removes the record a later board life holds from, so a failed attempt first keeps
   seedAutoFailure's stamp for it (engine/update-alivebackoff-10255.test.js). The hour runs from the attempt's start;
   kosmos#9987: atMs, when given, is when the failure was seen instead (the Windows witness), so the stamp's shape and
   guards stay in this one place. */
function keepAliveFailure(rec, code, atMs) {
  if (code === 0 || !rec || typeof rec !== 'object' || !notLanded(rec.to)) return;
  const stampFile = autoFailedFile();
  if (!stampFile) return;
  const now = Date.now();
  const t = Number.isFinite(atMs) ? atMs : Date.parse(rec.startedAt);
  const at = Number.isFinite(t) && t <= now ? t : now;
  try { require('./store').saveFlushed(stampFile, JSON.stringify({ to: rec.to, at: new Date(at).toISOString() }) + '\n'); } catch { /* this life still holds */ }
}
/* kosmos#8421: an automatic installer that ended while this board was still alive did not restart it (a refusal before
   the installer stopped the board): say so, and remove the record, so the next boot does not report it again. */
function noteAutoEndedAlive(code, o) {
  /* kosmos#9987: on Windows only the helper witness calls this (with null and { windowsWitness: true, failedAt, because }),
     when the helper it was waiting on died, or refused (#11076), before it stopped this board. The record is removed
     there too, or a later boot read it as an attempt that "did not finish", however old. The hour's hold it carried for
     a later board life is kept in its own stamp (install.auto.failed, which seedAutoFailure reads), from the moment the
     witness saw the failure (failedAt). Elsewhere (#10255) keepAliveFailure keeps it from the attempt's start, as before. */
  const windows = updatePlatform() === 'win32';
  if (windows && !(o && o.windowsWitness === true)) return;   // review 3: as noteAutoStart
  const file = autoRecordFile();
  let rec = null;
  if (file) { try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ } }
  // kosmos#10255: the stamp before the record goes, or the next board life has nothing to hold from (a crash between
  // the two then leaves a hold, never neither). The Windows witness passes no exit code (null), which counts as a
  // failure: keepAliveFailure treats only code === 0 as success, so null writes the stamp.
  // On Windows `o` is the witness's (the return above), which passes the moment it saw the failure (review 2).
  const failedAt = windows ? (Number.isFinite(o.failedAt) ? o.failedAt : Date.now()) : undefined;
  keepAliveFailure(rec, code, failedAt);
  if (file) { try { fs.unlinkSync(file); } catch { /* none */ } }
  const to = rec && rec.to ? ' to ' + rec.to : '';
  if (windows) {
    // A helper that refused (#11076) is said with its own reason; one that died, as before.
    const why = typeof o.because === 'string' && o.because ? 'the update helper refused to start it (' + o.because + ')' : 'the update helper stopped before it stopped the board';
    autoLog(`Kosmos's automatic update${to} did not finish: ${why}, and the board stays on ${RUNNING}. The helper's own record is in ${windowsApplyLog()}.`);
  } else {
    autoLog(`Kosmos's automatic update${to} did not finish and the board did not stop; it stays on ${RUNNING}. The installer's own record is in ${installLog() || 'install.log'}.`);
  }
}

/** What the last look established: for the screen's could-not-reach state.
    looked distinguishes "the first look is still in flight" (at 0) from
    "we looked and could not reach": at boot the screen must say Checking,
    not claim a failure that has not happened. */
function lastLook() {
  return {
    reached: cache.reached === true,
    readable: cache.readable === true,
    at: cache.at,
    looked: cache.at > 0,
  };
}

/**
 * Ask the host RIGHT NOW, TTL be damned: the person pressed Check now,
 * and a button that silently serves a 14-minute-old answer is the Later
 * trap wearing a new coat. Coalesces with an in-flight background
 * refresh rather than racing it.
 */
async function checkNow() {
  if (!inFlight) {
    inFlight = refresh().catch(() => { /* reached:false is the record */ })
      .finally(() => { inFlight = null; });
  }
  await inFlight;
  return { running: RUNNING, latest: cache.latest ? cache.latest.version : null, reached: cache.reached === true, readable: cache.readable === true };
}

/**
 * Where this Kosmos lives, IF it is an installed copy: the bundle layout is
 * $KOSMOS_HOME/{app,runtime,bin,tmux}, and this file runs from app/engine.
 * A from-source checkout has no private runtime beside it, and for that world
 * the answer is null: source updates with git, and the installer must never
 * be pointed at a developer's working tree.
 */
function autoPref() {
  if (autoPrefFn) return autoPrefFn();
  return require('./autoupdate').read();
}

/* #6659 (review 1): the home as the INSTALLER knows it. installedRoot() is __dirname-based, and Node resolves links in
   __dirname (a ~/.local reached through a link, or a temp home under /var, which is /private/var on a Mac), while
   setup.sh tells the default copy from a sandboxed one, and names its launch label, by the path STRING. install/kosmos
   exports the path it ran under as KOSMOS_INSTALLED_HOME (it is not KOSMOS_HOME, so agents the board starts do not
   inherit a home); used only when it resolves to this very copy. */
let installedHomeSaid;   // #6659: set once by server.js at startup (then removed from the environment)
function setInstalledHomeAsInstalled(v) { installedHomeSaid = typeof v === 'string' && v ? v : undefined; }
function installedHomeAsInstalled() {
  const root = installedRoot();
  if (!root) return null;
  const said = installedHomeSaid;
  try { if (said && path.isAbsolute(said) && fs.realpathSync(said) === fs.realpathSync(root)) return said; } catch { /* gone: the root */ }
  return root;
}
function installedRoot() {
  if (installedRootFn) return installedRootFn();
  /* 🪟 win32 (S4): the shipped bundle is a portable zip -- `runtime\node.exe` and `app\server.js`,
     a DIFFERENT layout from the Mac's `runtime/bin/node`, which is why this used to read null on
     every Windows bundle and the card said "Up to date." with a newer build on the site. The
     running board's bundle root is win32board's own answer, and it is null for a source checkout
     and for a bundle running from inside the updater's work folder. So a from-source Windows board
     -- THIS dev box, whose board runs from `src\kosmos\engine` -- still returns null and can NEVER
     self-install, exactly as the Mac from-source board cannot. That is the guard beginInstall's
     win32 arm and maybeAutoInstall both ride. */
  if (updatePlatform() === 'win32') return windowsBundleRoot();
  const home = path.resolve(__dirname, '..', '..');
  return (fs.existsSync(path.join(home, 'runtime', 'bin', 'node'))
       && fs.existsSync(path.join(home, 'app', 'server.js'))) ? home : null;
}

/** The installer URL, derived from the release base (its sibling /setup, or /setup-staging for a box
    installing from the staging pointer, #5032).
    ⚠️ Assumes the base ends in /dist, which both the default and the
    installer's own KOSMOS_RELEASE_BASE convention do; an override without
    that suffix yields <base>/setup, so a nonstandard staging base must
    keep the /dist shape. */
function setupUrl() {
  /* The version rides as a cache-buster (#the 0.5.13 wedge): /setup is
     one URL across releases, so an edge cache can hand an updating
     machine the PREVIOUS release's installer, which then fetches the
     previous release's bytes and reports success. Keyed on the version
     the update is FOR, so the same update retried hits the same cache
     entry rather than minting one per attempt. Harmless to any origin:
     a query on a static file is ignored where there is no cache. */
  /* Design finding 8: this read `cache.latest.version` while `cache.latest` was a bare string,
     so `v` was always '' and the cache-buster never applied. The cache now holds the manifest
     object, so it does. */
  const v = cache && cache.latest && cache.latest.version ? String(cache.latest.version) : '';
  /* #5032: a box installing from the STAGING pointer runs the installer the staging cut published,
     /setup-staging; /setup is prod's and moves only at a promote (release.sh step 5, promote-channel.sh).
     Keyed on installPointer(), the same choice the spawned installer is given as KOSMOS_UPDATE_CHANNEL,
     so a staging subscriber offered a newer PROD build runs prod's installer for it. */
  const name = installPointer() === 'staging' ? '/setup-staging' : '/setup';
  return releaseBase().replace(/\/dist\/?$/, '') + name + (v ? '?v=' + encodeURIComponent(v) : '');
}

/* kosmos#9560: an update runs setup.sh against the install beside the running code (installedHomeAsInstalled), and
   setup.sh stops that install's board, replaces it and rewrites its job. A board run from a person's installed app with
   a sandbox data root would do that to the PERSON's install. So the board updates an install only when that install's
   board.pid names THIS process. #9559 asks that before `kosmos restart` of KOSMOS_HOME; here it is asked of the install
   beside the code, the one setup.sh changes. A person's own board updating itself is that case by design. Windows
   (win32 bundle, schtasks) asks whether this board is sandboxed instead (kosmos#9557, below). Only the real lookup is
   checked: a test that injects an
   install root through setInstalledRoot is asking for that root, unless it turns the check on
   (setInstallOwnerCheckForTests). */
let ownerCheckForTests = false;
let ownerHoldLogged = false;
function setInstallOwnerCheckForTests(on) { ownerCheckForTests = on === true; ownerHoldLogged = false; }
const OTHER_BOARD_NO_UPDATE = 'Kosmos does not update this install from here: it belongs to a different board, so update it from that board.';
const UNKNOWN_BOARD_NO_UPDATE = 'Kosmos does not update this install from here: no board is recorded as running it, so this board cannot confirm that it is the one, and leaves the install alone.';
const SANDBOX_NO_UPDATE = 'Kosmos does not update from here: this board runs in a sandbox, and an update on Windows changes the Kosmos installed on this computer, so it leaves that alone.';
/* 'this' (update it), 'other' (its board.pid names another process), 'unknown' (no readable board.pid), or 'sandbox'
   (Windows: kosmos#9557). An update on Windows (win32update) writes its journal and status into the anchor, stops and
   restarts the board's task, and swaps the installed folder; a board with a sandbox data root (or HOME alone, whose
   anchor IS the person's) run from the installed app would do that to the person's install. So a sandboxed Windows board
   offers no update and starts none. Skipped where nothing could reach the real install (a test run), unless a test turns
   the check on (setInstallOwnerCheckForTests), as the guard in engine/win32job.js is. */
function installOwner(platform = updatePlatform()) {
  if (platform === 'win32') {
    const job = require('./win32job');
    if (!ownerCheckForTests && !job.schtasksMayRunInThisProcess()) return 'this';
    return job.sandboxBootPath() === null ? 'this' : 'sandbox';
  }
  if (installedRootFn && !ownerCheckForTests) return 'this';
  const home = installedHomeAsInstalled();
  if (!home) return 'this';   // nothing installed beside this code: the other gates refuse on their own
  const pid = require('./boardrestart').boardPidIn(home);
  if (pid === null) return 'unknown';
  return pid === String(process.pid) ? 'this' : 'other';
}
function ownerRefusal(owner) {
  if (owner === 'sandbox') return SANDBOX_NO_UPDATE;
  return owner === 'other' ? OTHER_BOARD_NO_UPDATE : UNKNOWN_BOARD_NO_UPDATE;
}
function installIsThisBoards(platform = updatePlatform()) { return installOwner(platform) === 'this'; }
/* kosmos#10026: the automatic-updates switch on a board that does not own its install. Such a board never installs on its
   own (autoInstallWouldStart), whatever the switch says, so GET and PUT /api/autoupdate carry this sentence as heldHere
   and the switch's caption shows it in place of "New versions install themselves". Null on the install's own board.
   Null too where the board never installs on its own (canSelfInstall, the same gate autoGatesBesidesOwner reads): on a
   Kosmos Cloud computer the switch is the nightly update's off switch (engine/cloudnightly.js), which asks no owner, so
   "no effect here" would be false there whatever board.pid says. */
const AUTO_HELD_HERE = 'This board does not update its install, so this setting has no effect here.';
/* kosmos#10082: the switch's caption while macOS App Management holds automatic updates (appManagementHold). */
const AUTO_HELD_APPMGMT = 'macOS stopped the last update, so Kosmos will not update itself until it is installed again from Terminal.';
function autoHeldHere(platform = updatePlatform()) {
  if (!platformGate.canSelfInstall(platform)) return null;
  if (installOwner(platform) !== 'this') return AUTO_HELD_HERE;
  return appManagementHold() ? AUTO_HELD_APPMGMT : null;   // kosmos#10082
}
/* kosmos#9557: on Windows, the owner's sentence when this board may not roll back (or update) the install, else null (read
   once). Null off Windows: rollback is Windows-only, and the Mac and Linux keep #9560's answers where they already ask. */
function updateOwnerRefusal(platform = updatePlatform()) {
  if (platform !== 'win32') return null;
  const owner = installOwner(platform);
  return owner === 'this' ? null : ownerRefusal(owner);
}

/**
 * Start the update and return immediately. The updater is the SAME hardened
 * installer every install runs (staged download, checksum verification,
 * atomic rename, board restart) -- not a second, lesser copy of that logic
 * here. Detached and unref'd: the child must outlive this server, because
 * finishing the job is what kills and restarts it. Agents are untouched
 * throughout; only the board restarts (their launchd jobs and tmux sessions
 * are separate process trees).
 */
/**
 * #570: the sentence for a platform whose Kosmos cannot replace itself.
 * Returns null where self-update works, so a caller reads it as "is there a
 * refusal", never as a boolean it has to remember the polarity of.
 *
 * 🛑 WHY A SENTENCE AND NOT A BOOLEAN. On the Mac `beginInstall` ends in a
 * DETACHED, unref'd `spawn` of `/bin/sh`; on a platform that has neither that
 * installer nor the in-app updater, the person pressing Update needs the next
 * act, not an errno. So the refusal carries the act.
 *
 * 🪟 S4: WIN32 IS NO LONGER REFUSED. It self-installs through the in-app updater
 * (platform.canSelfInstall('win32') is now true, so this returns null for it
 * before reaching the generic arm), and beginInstall routes it to
 * win32update.begin() rather than to `/bin/sh`. The generic sentence remains for
 * every OTHER platform off SELF_INSTALL, with one exception: kosmos#8786, a Linux
 * board whose unit survives the press (canPressUpdate), gets null; one whose unit
 * would not gets a sentence that says so, with the command.
 *
 * ⚠️ THE POLISHED WORDING IS THE OPERATOR'S TO REFINE, same as runners.js's and
 * connect.js's refusals (see engine/platform.js). What is load-bearing here is
 * that a refusal EXISTS and names an action, not this exact phrasing.
 *
 * 📌 `platform` is a parameter defaulting to updatePlatform() (process.platform
 * unless a test overrides it), so both arms are testable from either OS.
 */
function selfInstallRefusal(platform = updatePlatform()) {
  const owner = installOwner(platform);   // kosmos#9560
  if (owner !== 'this') return ownerRefusal(owner);
  // kosmos#8786: read fresh, because this is the press (the route and beginInstall), not the card's poll.
  if (canPressUpdate(platform, { fresh: true })) {
    if (platform === 'linux' && externalInstallUnderWay()) return EXTERNAL_INSTALL_SENTENCE;
    return null;
  }
  const command = updateCommand(platform);
  if (platform === 'linux' && command) {
    return 'Kosmos cannot update itself here: this board could not be confirmed to run as a service that keeps the installer running.'
      + ' To update, run this in a terminal: ' + command;
  }
  return 'Kosmos cannot update itself on this platform (' + String(platform) + ').'
    + (command ? ' To update, run this in a terminal: ' + command : '');
}

let installStarted = false;
/* 🪟 S5 (#3017): which operation holds the single-flight -- 'update' or 'rollback' -- so the routes'
   idempotent `already` answer can tell the truth about what is actually running (an Update press while
   a rollback is in flight must not claim an update is under way, and vice versa). Read only while
   installStarted is true, so a stale value after release is harmless and the next begin sets it fresh. */
let inFlightKindVar = null;
function inFlightKind() { return installStarted ? inFlightKindVar : null; }
/* #553: the last install ATTEMPT this server saw end, so the page can say
   a true sentence instead of spinning. A failed install never kills this
   server, so the child's non-zero exit (or a spawn error) is observable
   here and nowhere else; a SUCCESSFUL install kills us before it could be
   recorded, which is the right shape: success is the server coming back
   changed, and only failure needs a record. Cleared at the next press so
   an old failure can never fail a new attempt. */
let lastAttempt = null;
function installLog() { return installedRoot() ? path.join(installedRoot(), 'logs', 'install.log') : null; }
/* 🛑 THE DURABLE CHANNEL. On an UPDATE the installer runs `kosmos stop`
   before it downloads a byte, so this server is dead for every real
   failure (a 404, a dropped download, a checksum refusal, a failed
   swap): the in-memory exit listener below only ever sees preflight
   refusals and spawn errors. So the spawned shell writes the installer's
   exit code and the attempt's start stamp to logs/install.status when
   it finishes, and whichever server answers next (the reopened old
   board after a failure, or the new board after a success) reads it.
   A successful install rewrites the file with code 0, which seeds
   nothing: success is the board coming back changed. */
/* kosmos#8423: only under an ABSOLUTE root, as autoRecordFile above. A root in another platform's form (C:\\Users\\... on a
   Mac, which a test sets) is relative here, so the file would land in the working directory: the repo, where a dirty
   main stops a release cut. Every caller already treats null as no file. Only the files Kosmos WRITES are guarded:
   installLog() is a path shown to the person, never written from here, so it keeps the root as given. */
function absoluteRoot() { const r = installedRoot(); return r && path.isAbsolute(r) ? r : null; }
function installStatusFile() { const r = absoluteRoot(); return r ? path.join(r, 'logs', 'install.status') : null; }
/* 🛑 #1728: THE DURABLE IN-FLIGHT WITNESS. install.status above is written by
   the spawned shell only WHEN AN ATTEMPT FINISHES. But this installer is
   detached, unref'd and stdio-ignored, so the exact failure it cannot survive
   to record -- a board killed, a Ctrl-C, a crash MID-INSTALL -- leaves no trace
   at all: no exit listener (the process is gone) and no status file (the shell
   never reached its printf). This marker closes that gap. THIS process writes
   it the moment a child exists (wireChild), and the SAME shell removes it when
   the attempt finishes (success or clean failure). Its survival is the whole
   signal: a finished attempt has no marker, so a marker still on disk means the
   attempt was interrupted before it could restart the board.
   📌 Add-only. It never touches detached/unref/stdio (that is the recall design
   left for Josh, kosmos#1728); it only makes an interruption OBSERVABLE. */
function installStartedFile() { const r = absoluteRoot(); return r ? path.join(r, 'logs', 'install.started') : null; }
function markInstallStarted(startedAt) {
  const file = installStartedFile();
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, String(startedAt || '') + '\n');
  } catch { /* best-effort: a board that cannot write the marker is no worse off
                than before #1728, and must never fail an install to record one. */ }
}
function noteAttemptEnd(owner, code, why) {
  /* ⚠️ IDENTITY, not existence. A child's exit/error listener stays bound
     for that child's life; only the record its OWN press created may be
     ended by it, or a superseded attempt's late exit would overwrite the
     current one (single-flight makes this rare in production; a fake
     timer leaking across tests makes it certain, which is how it was
     found). And the first, more specific sentence for one owner wins. */
  if (owner !== lastAttempt) return;
  if (lastAttempt && lastAttempt.endedAt) return;
  lastAttempt = {
    startedAt: lastAttempt && lastAttempt.startedAt ? lastAttempt.startedAt : new Date().toISOString(),
    endedAt: new Date().toISOString(),
    code: Number.isInteger(code) ? code : null,
    because: why || null,
    log: installLog(),
  };
}
/* The raw last-status record ({code, startedAt, endedAt}) with no code filter,
   so both the failure reader and the marker reader can consult it. */
function readStatusRaw() {
  const file = installStatusFile();
  if (!file) return null;
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const m = /^(-?\d+)\s+(\S+)/.exec(raw.trim());
  if (!m) return null;
  let endedAt = null;
  try { endedAt = fs.statSync(file).mtime.toISOString(); } catch { endedAt = new Date().toISOString(); }
  return { code: Number(m[1]), startedAt: m[2], endedAt };
}
function readStatusRecord() {
  const s = readStatusRaw();
  if (!s) return null;
  if (s.code === 0) return null;   // a success seeds nothing: success is the board coming back changed
  // #6468 ask 3: 97 is run-setup's "not run": the installer did not match its signed release (or could not be checked).
  if (s.code === 96) return { startedAt: s.startedAt, endedAt: s.endedAt, code: s.code, because: 'the update could not be downloaded, or updates are paused for now, so nothing was installed. Try again in a few minutes', log: installLog() };
  if (s.code === 97) return { startedAt: s.startedAt, endedAt: s.endedAt, code: s.code, because: 'the update could not be checked against its signed release, so nothing was installed. Try again in a few minutes', log: installLog() };
  return { startedAt: s.startedAt, endedAt: s.endedAt, code: s.code, because: 'the installer stopped before it could restart the board', log: installLog() };
}
/* #1728. A surviving start marker (see markInstallStarted) means the attempt
   never reached its finish line -- the shell removes the marker on finish. The
   code is null because we do not know the outcome, only that it was in flight
   and did not complete.
   🛑 SAME-ATTEMPT SUPPRESSION: if a status record exists for the SAME start stamp,
   the shell reached its status write, so that attempt was NOT interrupted before
   finishing -- the marker is only residue from the tiny window between the status
   write and the `rm -f "$4"` (a board killed there). Suppress it in that case, or
   a successful-then-killed install would falsely read as interrupted. A status for
   a DIFFERENT (earlier) attempt does not suppress: the marker is then a genuine
   later interruption, and seedFromDisk's newest-wins picks it.
   📌 One residual this cannot suppress: a success killed in the microsecond window
   AFTER `curl | sh` returned but BEFORE the shell wrote the status leaves a marker
   with no status to match, so it reads as interrupted. The window is a synchronous
   shell tail after a multi-second pipeline, and the board's separate boot/version
   signals contradict a false "interrupted", so this is an inherent tiny residual
   of the marker approach rather than a defect to fix. */
function readStartedRecord() {
  const file = installStartedFile();
  if (!file) return null;
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const startedAt = raw.trim();
  if (!startedAt) return null;
  const s = readStatusRaw();
  if (s && String(s.startedAt) === String(startedAt)) return null; // same attempt finished; marker is residue
  let mtime = null;
  try { mtime = fs.statSync(file).mtime; } catch { /* read below as now */ }
  /* kosmos#9884, Splinter 12-04: a FRESH marker with no status for its start is an install still finishing, not an
     interrupted one. The board an install starts answers while setup.sh is on its last steps (measured on a Cloud box,
     0.8.45 to 0.8.46: new board up 18:08:03, the press's page read it 18:08:04), and the page that pressed Update is
     the OLD page: it reads "ended, no code" as a failure on its first poll and stops polling. So it is served as
     under way (endedAt null, the shape of a press record in flight), and that old page goes on to see the new
     version and reload. A marker older than AUTO_STILL_RUNNING_MS (or written more than a minute in the future) is
     an interrupted install, as before; the re-read in lastAttemptView turns one into the other as it ages. */
  const age = Date.now() - (mtime ? mtime.getTime() : Date.now());
  if (age > -60000 && age < AUTO_STILL_RUNNING_MS) {
    return { startedAt, endedAt: null, code: null, because: null, log: installLog(), fromMarker: true };
  }
  const endedAt = (mtime || new Date()).toISOString();
  return { startedAt, endedAt, code: null, because: 'the update was interrupted before it could finish', log: installLog(), fromMarker: true };
}
function seedFromDisk() {
  /* Two durable witnesses; the more recent attempt (by ISO start stamp, which
     sorts lexicographically) wins. In normal operation only one is present -- a
     finished attempt has a status file and no marker, an interrupted one has a
     marker and no fresh status -- but a failed attempt followed by an
     interrupted one can leave both, and the newer marker must not be masked by
     the older status. */
  const fromStatus = readStatusRecord();
  const fromMarker = readStartedRecord();
  const pick = !fromStatus ? fromMarker
             : !fromMarker ? fromStatus
             : (String(fromMarker.startedAt) > String(fromStatus.startedAt) ? fromMarker : fromStatus);
  // kosmos#9925 review 4: a record read from install.status is tagged, so lastAttemptView re-reads only those, never a
  // press's own record (which may have written no status of its own: a spawn error, a refusal). Never served.
  if (pick) lastAttempt = pick === fromStatus ? { ...pick, fromStatus: true } : pick;
}
/* kosmos#9884: a record built from the marker is a guess, not an outcome. The board the installer starts reads the
   marker while setup.sh is still on its last steps (the shell removes it only after its status write), so the guess
   is usually "interrupted" about an install that is about to finish. Re-read the disk on every view while the record
   is that guess: once the status for that start lands, the outcome replaces it (a failure shows, a success clears
   it), a marker that stays with no status keeps reading as interrupted, and a marker removed with no status for its start
   falls back to whatever older record the disk holds (another start stamp, which the overlay does not count). */
function reseedFromMarker() {
  lastAttempt = null;
  seedFromDisk();
}
/* 🪟 S4: where the win32 updater keeps its journal and status record. anchorDir reads LOCALAPPDATA;
   the tests point APPDATA/LOCALAPPDATA at scratch dirs, so this never reads the real anchor there. */
function windowsAnchorDir() {
  try { return require('./win32anchor').anchorDir(updatePlatform(), os.homedir(), process.env); }
  catch { return null; }
}
let windowsJournalReadOverride = null;   // kosmos#11076 tests: off Windows the anchor is not a real path; resetCache clears it
function setWindowsJournalReadForTests(fn) { windowsJournalReadOverride = typeof fn === 'function' ? fn : null; }
/**
 * win32 only: the current update journal, as `{ state, phase, outcome, because, rollback, token }`. `state` is win32apply.readJournal's:
 * 'none' (no journal file), 'unreadable' (a file EXISTS but could not be read/parsed -- torn mid-swap,
 * a scanner holding it), or 'unfinished'/'finished' (a valid journal, `phase` set). A require/anchor
 * failure reads as 'unreadable' -- "a file may exist and we cannot tell" -- so a caller that must fail
 * closed can. Read-only; never throws. The distinction between 'none' and 'unreadable' is why the
 * helper witness reads THIS rather than updatePhase(), which collapses both to null.
 */
function windowsJournalRead() {
  if (windowsJournalReadOverride) return windowsJournalReadOverride();
  if (updatePlatform() !== 'win32') return { state: 'none' };
  const anchor = windowsAnchorDir();
  if (!anchor) return { state: 'none' };
  try {
    const apply = require('./win32apply');
    const read = apply.readJournal(apply.journalPathFor(anchor));
    const j = read.journal;
    /* kosmos#11076: the outcome and its reason too, so a helper that refused (not-started) is told apart from one that
       died before its first step, and the person is given the helper's own reason. */
    return { state: read.state, phase: j ? j.phase : null, outcome: j && typeof j.outcome === 'string' ? j.outcome : null,
      because: j && typeof j.because === 'string' ? j.because : null, rollback: !!(j && j.rollback === true),
      token: j && typeof j.token === 'string' ? j.token : null,
      at: j && typeof j.updatedAt === 'string' ? j.updatedAt : null,   // kosmos#11104: when the journal last changed
      to: j && j.to && typeof j.to.version === 'string' ? j.to.version : null };   // kosmos#11104: the version it was for
  } catch { return { state: 'unreadable' }; }
}
/**
 * win32 only: the phase the current update journal is at (staged / stopping / starting / confirmed /
 * rolling-back / stuck), or null when there is no readable journal. The status carries it as
 * `updatePhase` so the overlay can tell downloading/staging apart from the swap.
 */
function updatePhase() {
  const r = windowsJournalRead();
  return (r.state === 'unfinished' || r.state === 'finished') ? r.phase : null;
}
/**
 * win32 only: the last win32 update OUTCOME, mapped to the lastAttempt shape the overlay reads, or
 * null. The helper (win32apply) runs detached and this board is killed mid-update, so the failure it
 * records survives only on disk (update-status.json), read here by the OLD board that comes back
 * after a rollback -- the win32 analogue of the Mac install.status the Mac path reads.
 *
 * 🛑 A SUCCESS SEEDS NOTHING, exactly as the Mac install.status does: 'updated' means the board came
 * back on the new version, which the overlay reads from the version change itself. Only a failure
 * outcome is surfaced, with a non-zero `code` so a reader that keys on code reads it as a failure.
 * The record's own timestamp never equals a live press's startedAt, so it can never falsely satisfy
 * updateVerdict's same-press ('failed') test; the overlay names a win32 rollback through its
 * boot-changed 'did-not-take' path, and this record is the detail beside it.
 */
function windowsStatusRecord() {
  if (updatePlatform() !== 'win32') return null;
  const anchor = windowsAnchorDir();
  if (!anchor) return null;
  let status = null;
  try {
    const apply = require('./win32apply');
    status = JSON.parse(fs.readFileSync(apply.statusPathFor(anchor), 'utf8'));
  } catch { return null; }
  if (!status || typeof status !== 'object' || typeof status.at !== 'string') return null;
  if (status.outcome === 'updated') return null;
  return { startedAt: status.at, endedAt: status.at, code: 1, because: status.sentence || status.because || 'the update did not take', log: null };
}
/**
 * kosmos#9980: is `version` (the one running) where a ROLLBACK landed? On Windows the helper's update-status.json says
 * how the last swap ended: an 'updated' outcome whose `to` is OLDER than its `from` is a rollback (a forward update never
 * goes down; the helper's own `rollback` flag, when a newer helper writes one, says the same). The What's New window
 * reads this so a person who chose to go back is not told they were "updated to" that version. Read-only; false when
 * there is no record, it does not parse, or it names another version. Mac and Linux keep no such record: false.
 */
function rolledBackTo(version) {
  if (updatePlatform() !== 'win32' || typeof version !== 'string') return false;
  const anchor = windowsAnchorDir();
  if (!anchor) return false;
  /* Review 1: the journal first. The page can ask before the helper writes update-status.json (it writes it after it has
     proved the new board, and the page reloads the moment the version changes), and the journal is written before the
     swap and kept after it: the newest attempt's. One that names this version as its `to` decides. */
  try {
    const apply = require('./win32apply');
    const read = apply.readJournal(apply.journalPathFor(anchor));
    const j = read && read.journal;
    if (j && j.to && sameVersion(j.to.version, version)) return j.rollback === true;
  } catch { /* the record below */ }
  let status = null;
  try { status = JSON.parse(fs.readFileSync(require('./win32apply').statusPathFor(anchor), 'utf8')); } catch { return false; }
  if (!status || typeof status !== 'object' || status.outcome !== 'updated') return false;
  if (!sameVersion(status.to, version)) return false;
  return status.rollback === true || (typeof status.from === 'string' && newer(status.from, status.to) === true);
}
function lastAttemptView() {
  if (!lastAttempt) seedFromDisk();
  else if (lastAttempt.fromMarker) reseedFromMarker();
  else if (lastAttempt.fromStatus) {
    /* kosmos#9925: a record read from install.status is replaced when the file now holds a DIFFERENT start. A Kosmos
       Cloud nightly that stops with exit 96 or 97 does not restart the board (it stops before setup.sh), so without
       this the board kept the previous attempt for its whole life. The cached record came from this same file, so a
       different start can only be a later write, whatever the two stamps say: no comparison of start stamps, which a
       clock stepped back or the CLI's whole-second stamp against the board's millisecond one would get wrong (reviews
       3 and 4). Only records tagged fromStatus: a press under way, or one that ended with no status of its own (a spawn
       error, a refusal), is never replaced; one that ended with its own status is tagged by the exit listener (review 5). The same
       start, a removed file, and a success (code 0 seeds nothing) leave the record as it was. */
    const fresh = readStatusRecord();
    if (fresh && fresh.startedAt !== lastAttempt.startedAt) lastAttempt = { ...fresh, fromStatus: true };
  }
  if (!lastAttempt && updatePlatform() === 'win32') { const w = windowsStatusRecord(); if (w) return w; }
  if (!lastAttempt) return null;
  const view = { ...lastAttempt };
  delete view.fromMarker;
  delete view.fromStatus;
  /* #6149 point 8: a FAILED attempt is told why when the installer refused it before removing anything, so the
     board can name what to unlock. Only a refusal stamped at or after this attempt's start (a second's slack: the
     installer's stamp has no fraction) explains it; an older record never explains a newer failure. */
  if (typeof view.code === 'number' && view.code !== 0) {
    const r = updateRefused();
    const started = Date.parse(view.startedAt || '');
    const at = r ? Date.parse(r.ts || '') : NaN;
    if (r && Number.isFinite(started) && Number.isFinite(at) && at >= started - 1000) view.refused = r;
  }
  return view;
}
/* #6149 point 8: the record setup.sh leaves when an update refuses before removing anything (a locked part, or a
   folder this account may not change), and removes once a swap goes through. Returns { why, at, parts, paths, ts } or null.
   why is 'locked' (macOS flags), 'immutable' (Linux chattr +i or +a), 'appmanagement' (macOS App Management, kosmos#10082)
   or 'permissions'; at is the first stuck path; parts are the locked parts' names (bin, app or
   runtime) and paths their full paths here, for the unlock line. A key written twice, a why it does not know, or a missing at is damage: null. */
function updateRefusedFile() { return installedRoot() ? path.join(installedRoot(), 'logs', 'update-refused') : null; }
function updateRefused() {
  const file = updateRefusedFile();
  if (!file) return null;
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const kv = Object.create(null);
  const twice = new Set();
  const parts = [];
  for (const line of raw.split('\n')) {
    const m = /^([a-z_]+)=(.*)$/.exec(line.replace(/\r$/, ''));
    if (!m) continue;
    if (m[1] === 'part') { if (/^(bin|app|runtime)$/.test(m[2]) && !parts.includes(m[2])) parts.push(m[2]); continue; }
    if (m[1] in kv) twice.add(m[1]);
    kv[m[1]] = m[2];
  }
  if (twice.has('why') || twice.has('at') || twice.has('ts')) return null;
  if (kv.why !== 'locked' && kv.why !== 'permissions' && kv.why !== 'immutable' && kv.why !== 'appmanagement') return null;
  if (!kv.at) return null;
  const root = installedRoot();
  return { why: kv.why, at: kv.at, parts, paths: parts.map((x) => path.join(root, x)), ts: kv.ts || null };
}
/* #2055: the durable marker of an update that stopped at its pause. setup.sh writes it (with a
   CONSECUTIVE count and the stop's reason) and clears it once an update gets past the pause. It is
   the ONLY signal on the AUTOMATIC update path: the installer's own message goes to stderr /
   install.log, which the in-process updater's curl|sh leaves unread, so a machine can stop
   receiving updates -- 155 consecutive aborts on one machine -- with nothing on any surface a
   person looks at. This exposes it so the board can say so. Returns
   { count, reason, same, port, ts } when the machine is stuck AT THE PAUSE, or null when it is not.
   #4675: four reasons. 'board-would-not-pause' is written whoever ran the installer; the three
   stops after it ('port-check-failed', 'port-unreachable', 'port-still-held') only when THIS board
   started the run (beginInstall's KOSMOS_UPDATE_BY_BOARD). count is the streak, whatever the
   reasons; same is how many of the latest stops had this reason (same === count: all of them), null
   when the file has no same line at all (one written before it existed), or 0 when it is unreadable.
   🔑 SCOPE, so a reader does not over-read null: this tracks ONLY stops at the pause. null means
   "the last run got PAST the pause", NOT "the last update succeeded" -- a later install failure
   (a 404, a checksum refusal, a failed swap) is a DIFFERENT signal, carried by updateAttempt /
   install.status. A board notice should treat this as "your machine is stuck at the pause, N
   times", not as a general update-success flag. */
function updateAbortFile() { return installedRoot() ? path.join(installedRoot(), 'logs', 'update-abort') : null; }
function updateAbort() {
  const file = updateAbortFile();
  if (!file) return null;
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  // A key is a key whatever follows the "=" (a stray \r included), and a key written twice is damage, as it is to
  // setup.sh, whose sed then yields two lines.
  const kv = Object.create(null);
  const twice = new Set();
  for (const line of raw.split('\n')) {
    const m = /^([a-z_]+)=([\s\S]*)$/.exec(line);
    if (!m) continue;
    if (m[1] in kv) twice.add(m[1]);
    kv[m[1]] = m[2];
  }
  // #4675 ONE RULE FOR A NUMBER, shared with the writer (install/setup.sh _kosmos_note_pause_abort): 1 to 9 digits, no
  // leading zero. Anything else is damage.
  const num = (k) => (!twice.has(k) && /^[1-9][0-9]{0,8}$/.test(kv[k] === undefined ? '' : kv[k]) ? Number(kv[k]) : null);
  const count = num('count');
  if (count === null) return null;   // absent/blank/garbage/0 => not stuck (setup.sh starts such a file again at 1)
  // same: null ONLY when the line is missing altogether (a file from before it existed). A same line that is there
  // but damaged, or above count, is unknown: 0, so nothing is claimed about the earlier stops.
  let same = null;
  if ('same' in kv) { same = num('same'); if (same === null || same > count) same = 0; }
  const reason = twice.has('reason') ? 'unknown' : (kv.reason || 'unknown');
  return { count, reason, same, port: kv.port || null, ts: kv.ts || null };
}

/**
 * The two things that must happen when an installer child fails, wherever the
 * child came from. Shared so a test double exercises the real wiring rather
 * than a shape that merely resembles it.
 */
function wireChild(child, opts) {
  // ⚠️ 'error' fires ASYNCHRONOUSLY on spawn failure (EMFILE, EAGAIN); with
  // no listener it becomes an uncaught exception, and the failure mode of
  // the one route that runs software would be crashing the board with no
  // installer running to bring it back -- while the single-flight flag,
  // stranded true, answered every retry "already updating". Log, release
  // the flag, and the person's retry gets a real attempt.
  const owner = lastAttempt;
  /* #1728: the moment a child exists, record the durable in-flight marker. This
     is the shared choke point both the real spawn and an injected test runner
     reach, so the witness is written once for both. It is written synchronously
     here, microseconds after spawn; the shell's own `rm -f` of it runs only
     after the (multi-second) curl|sh pipeline, so there is no race. */
  markInstallStarted(owner && owner.startedAt);
  child.on('error', (err) => {
    installStarted = false;
    /* #988: OWNER IDENTITY, mirroring the guard noteAttemptEnd makes right below.
       Captured BEFORE noteAttemptEnd, which replaces lastAttempt.
       🛑 DEFENSIVE ONLY, AND UNREACHABLE TODAY. An earlier version of this comment
       described child A erroring, the person pressing Install, and A's late EXIT
       clearing a live banner: that is the EXIT listener's scenario, not this one's,
       and stating it here overclaimed what this line does. Single-flight makes the
       error case different: beginInstall refuses while installStarted is true, and
       THIS HANDLER is what releases it, so no second attempt can exist when this
       line runs and `mine` is always true. Measured: replacing it with `true`
       leaves all suites green, and no test can construct the scenario without
       breaking single-flight, so it is UNARMED BY CONSTRUCTION rather than by
       oversight. Kept for symmetry with its armed twin in the exit listener and
       because it costs one comparison; if single-flight ever stops holding (a
       second concurrent installer, a partial reset), this is the line that stops
       it corrupting a live banner. */
    const mine = (owner === lastAttempt);
    noteAttemptEnd(owner, null, 'the installer could not be started: ' + String((err && err.message) || err));
    if (mine) updating.announce(0);   // never started, so nothing is applying
    /* Only the unattended path is held back. A person pressing Install is
       present, is watching, and gets an immediate attempt every time. */
    if (opts && opts.auto) autoFailedAt = Date.now();
    process.stderr.write(`Kosmos update could not start: ${String((err && err.message) || err)}\n`);
    if (opts && opts.auto && mine) noteAutoEndedAlive(null);   // kosmos#8421 review 1 (#10255: null is a failure, so it keeps the stamp): a spawn that failed emits error, not exit
  });
  // ⚠️ And the PIPELINE failing after a clean spawn (release host 404, a
  // dropped download, the installer's checksum refusal): the child exits
  // non-zero while this server is still alive, and a stranded true flag
  // would answer every retry "already updating" -- each retry costing the
  // person a three-minute overlay that reloads into the same toast --
  // until somebody restarts the board. An exit listener works on an
  // unref'd child while the parent lives; a SUCCESSFUL install kills this
  // server before the listener matters, which is why releasing on any
  // non-zero exit cannot double-run a good update.
  child.on('exit', (code) => {
    /* 🛑 #988: THE CLEAR IS OUTSIDE THE `realCode !== 0` BRANCH, DELIBERATELY, AND AN
       EARLIER VERSION HAD IT INSIDE. The spawned shell is
       `"$5" "$6" run-setup …; code=$?; printf … > "$2"; if [ … ]; then rm -f "$4"; fi` (curl | sh before #6468),
       so THE CHILD'S EXIT STATUS IS THE TRAILING `if`, NOT THE INSTALLER'S.
       Measured: an installer exiting 7 records "7" in the status file and the
       child still exits 0. So the child `code` is 0 on ordinary failures, and a
       clear placed inside the failure branch never ran. Combined with the #2055
       abort path, which dies WITHOUT restarting the board, the deadline then
       stood for the full 15-minute cap on a Mac that was up and serving: exactly
       the false "back in a moment" this card exists to prevent, reached through
       production rather than the suite.
       Clearing on ANY exit is safe by the argument in the comment ABOVE this
       listener (an earlier version of this line said "below", and there is no
       such argument below): a SUCCESSFUL install kills this server before the listener runs, so
       an exit that reaches this line is one that did not restart the board. */
    if (owner === lastAttempt) updating.announce(0);   // #988: only THIS attempt may clear
    /* 🛑 #2503: THE `code` ARG IS THE TRAILING `if`'s STATUS, NOT THE INSTALLER'S,
       so on an ordinary installer failure it is 0 and the block below used to be
       dead: installStarted stayed true, every retry answered "already updating",
       and lastAttempt read a perpetually in-flight attempt until the board
       restarted. #988 (above) added the announce-clear outside this branch as the
       one line that handled the masked case; THIS reads the REAL installer code
       the shell wrote to the status file for THIS attempt (matched by startedAt
       via readStatusRaw) and revives the whole block, falling back to the child's
       own code only when no matching status was written -- a shell killed by a
       signal before its `printf`. The startedAt match stops us acting on a
       PREVIOUS attempt's stale status file when this child died before writing its
       own; single-flight guarantees the file is this attempt's whenever it wrote one.
       ⚠️ Residual, pre-existing and out of scope: if the installer FAILS but the
       shell cannot WRITE the status (a full disk, a read-only logs dir) while the
       trailing `if` still exits 0, no signal says "failed" -- the fallback sees a
       code-0 child and a stale/absent status and reads success. The old code had
       the identical blind spot for every child-exits-0 case; distinguishing it
       needs a signal the status file was expected-but-unwritten, a separate change. */
    const status = readStatusRaw();
    const realCode = (status && status.startedAt === (owner && owner.startedAt)) ? status.code : code;
    if (opts && opts.auto && owner === lastAttempt) noteAutoEndedAlive(realCode);   // kosmos#8421: this board is alive, so the update did not restart it
    if (realCode !== 0) {
      installStarted = false;
      noteAttemptEnd(owner, realCode, 'the installer stopped before it could restart the board');
      /* kosmos#9925 review 5: a code read from install.status for this press's own start makes the ended record a
         status record, so lastAttemptView replaces it once the file holds a later attempt (a nightly 96 or 97 does not
         restart the board either). A press with no status of its own (a spawn error, a refusal) stays untagged. */
      if (status && status.startedAt === (owner && owner.startedAt) && lastAttempt && lastAttempt.endedAt
          && lastAttempt.startedAt === status.startedAt) lastAttempt = { ...lastAttempt, fromStatus: true };
      if (opts && opts.auto) autoFailedAt = Date.now();
      process.stderr.write(`Kosmos update failed before it could restart the board (exit ${realCode}); Install can be tried again\n`);
    }
  });
  /* #988: from a phone, an update restart is indistinguishable from a broken Mac.
     Tell the coordinator we are applying, so it can answer "your Mac is updating
     Kosmos, back in a moment" instead of "not answering".
     ⚠️ AFTER both listeners, deliberately. announce() is synchronous and `error`
     is emitted asynchronously, so announcing earlier happens to be safe; that
     ordering was load-bearing and unstated. Announcing here removes the
     dependency instead of documenting it. */
  updating.announce(updating.DEFAULT_SECONDS);
}

function alreadyInstalling() { return installStarted; }

/**
 * 🪟 S4: the win32 in-app install. Unlike the Mac path this NEVER spawns `/bin/sh` -- it calls the
 * S3 board-side entrypoint win32update.begin(), which runs B0 (the full precondition set, the
 * OneDrive/Program Files refusal, and the live-execution gate), downloads + verifies + stages the
 * newer build, writes the update journal, and spawns the detached helper (win32apply) that stops
 * THIS board, swaps the bundle's own top-level entries in place, re-anchors the runtime and starts
 * the board again. Agents keep running the whole time (win32apply never touches Kosmos\agent-*).
 *
 * begin() is async and can run for minutes (the download); this returns at once, like the Mac
 * detached spawn. Single-flight is already held by beginInstall. On a refusal or a failure this
 * releases it and records the sentence on the attempt, so both a screen and the person's retry see
 * it, and the unattended path arms the SAME hourly backoff the Mac uses (Josh decision 1: one
 * policy). On success the helper is on its way to stop this process, so single-flight stays held --
 * the board is about to go and come back changed.
 *
 * 🛑 root is installedRoot(), which is null on a from-source Windows board (this dev box), and
 * begin() then refuses honestly rather than pointing the swap at a working tree. The armed callers
 * (the route, maybeAutoInstall) already gate on installedRoot() too, so this is defence in depth.
 */
function beginWindowsInstall(opts) {
  const owner = lastAttempt;
  const runBegin = windowsInstallerFn || ((o) => require('./win32update').begin(o));
  const root = installedRoot();
  Promise.resolve()
    .then(() => runBegin({
      root,
      port: Number.isInteger(boardContext.port) ? boardContext.port : undefined,
      boardPid: Number.isInteger(boardContext.pid) ? boardContext.pid : undefined,
    }))
    .then((r) => {
      if (r && r.ok) {   // the helper is starting; it stops and restarts this board
        armWindowsHelperWitness(owner, opts);
        // kosmos#9915: an automatic attempt leaves its record now (noteAutoStart), so a swap that fails and is rolled
        // back holds the restarted board for the hour instead of starting again at its first look. Best effort.
        if (opts && opts.auto) { try { noteAutoStart({ windowsBegun: true, to: r.version, startedAt: owner && owner.startedAt }); } catch { /* the in-memory hold still applies */ } }
        return;
      }
      installStarted = false;
      noteAttemptEnd(owner, null, (r && r.because) || 'the update could not be started');
      if (opts && opts.auto) autoFailedAt = Date.now();
    })
    .catch((e) => {
      installStarted = false;
      noteAttemptEnd(owner, null, 'the update could not be started: ' + String((e && e.message) || e));
      if (opts && opts.auto) autoFailedAt = Date.now();
    });
}

/**
 * 🪟 S5: the win32 in-app ROLLBACK. The person pressed "Roll back", so this restores the kept previous
 * build through win32update.rollbackToPrevious(), which reuses the SAME detached helper the forward
 * update spawns (it stages the kept build as a rollback journal and applies it). It shares the forward
 * path's single-flight (installStarted) and its detached-helper witness, so a rollback and an update can
 * never race, and a helper that dies before it stops the board still releases the flag. On {ok:true} the
 * helper is on its way to stop this board, so single-flight stays held; on a refusal or failure this
 * releases it and records the sentence for the overlay and the person's retry. Never auto -- only a
 * person presses Roll back -- but the opts.auto symmetry is kept harmless.
 *
 * 🛑 SETS THE SINGLE-FLIGHT FLAG AND THE FRESH RECORD ITSELF (like beginInstall, unlike
 * beginWindowsInstall which beginInstall calls with those already set), because the route calls this
 * directly rather than through beginInstall's Mac/win32 fork.
 */
function beginRollback(opts) {
  if (installStarted) return Promise.resolve({ ok: true, already: true });
  /* kosmos#9557: asked here too, not only by the offer and the route: a rollback swaps the installed folder and restarts
     the board's task, so a sandboxed board never starts one, whoever calls. */
  const who = installOwner();
  if (who !== 'this') {
    const at = new Date().toISOString();
    lastAttempt = { startedAt: at, endedAt: at, code: null, because: ownerRefusal(who), log: null };
    return Promise.resolve({ ok: false, because: ownerRefusal(who) });
  }
  installStarted = true;
  inFlightKindVar = 'rollback';
  lastAttempt = { startedAt: new Date().toISOString(), endedAt: null, code: null, because: null, log: null };
  const owner = lastAttempt;
  const runRollback = windowsRollbackFn || ((o) => require('./win32update').rollbackToPrevious(o));
  const root = installedRoot();
  /* kosmos#11076: the press is answered with the first real word, not before it. The preparation (rollbackToPrevious)
     refuses in this process; the helper refuses in its own, by finishing the journal as not-started. Either is a
     refusal { ok: false, because }. { ok: true } once the helper is past `staged` (it is stopping this board), or when
     neither has spoken within ROLLBACK_ANSWER_WAIT_MS. Not covered: a helper that ends WITHOUT writing the journal
     (it could not take the update lock, or could not read under it) leaves it at `staged`, so the press is answered
     ok and the witness ends the attempt later. The `.catch` below makes this never reject; it would also turn a throw
     from armWindowsHelperWitness (none today) into a refusal although a helper was started. */
  return Promise.resolve()
    .then(() => runRollback({
      root,
      port: Number.isInteger(boardContext.port) ? boardContext.port : undefined,
      boardPid: Number.isInteger(boardContext.pid) ? boardContext.pid : undefined,
    }))
    .then((r) => {
      if (r && r.ok) { armWindowsHelperWitness(owner, opts, r.token); return helperFirstWord(owner, opts, r.token); }   // the helper is starting; it stops and restarts this board
      installStarted = false;
      const because = (r && r.because) || 'the rollback could not be started';
      noteAttemptEnd(owner, null, because);
      if (opts && opts.auto) autoFailedAt = Date.now();
      return { ok: false, because };
    })
    .catch((e) => {
      installStarted = false;
      const because = 'the rollback could not be started: ' + String((e && e.message) || e);
      noteAttemptEnd(owner, null, because);
      if (opts && opts.auto) autoFailedAt = Date.now();
      return { ok: false, because };
    });
}

/* kosmos#11076: how long the rollback press waits for the helper's first word. The helper's refusal (applyRefusal) is
   its first act once it holds the lock, so it is seconds; a slower helper is answered ok, as every press was before. */
const ROLLBACK_ANSWER_WAIT_MS = 8000;
const ROLLBACK_ANSWER_POLL_MS = 200;
let rollbackAnswerWaitOverride = null;   // tests
/* The helper's own reason, or a plain one when it gave none (finishWithoutChange always gives one today). */
function helperReason(j) { return j.because || 'the helper refused it before it began'; }
function helperRefusalSentence(j) {
  return (j.rollback ? 'the rollback did not start: ' : 'the update did not start: ') + helperReason(j);
}
/** Resolve with the helper's first word on the journal (see beginRollback). Releases single-flight on a refusal.
    `token`: the journal rollbackToPrevious wrote. A journal with another token is not this press's (review 2: an
    earlier refused rollback's not-started journal must never answer for this one); one with none is not trusted either.
    While it is not this press's journal, the press waits, and is answered ok when the wait is up, as before.
    Accepted: while it waits, single-flight is held, so a second press in those seconds is answered `already`
    (rolling back) even if this one is then refused; the page disables its button while a press is out. A refusal
    has two writers of its end, this and the witness; whichever is first wins (both check owner === lastAttempt). */
function helperFirstWord(owner, opts, token) {
  const waitMs = Number.isFinite(rollbackAnswerWaitOverride) ? rollbackAnswerWaitOverride : ROLLBACK_ANSWER_WAIT_MS;
  const until = Date.now() + waitMs;
  /* No token: no journal can be told to be this press's, so there is nothing to wait for. */
  if (typeof token !== 'string' || token === '') return Promise.resolve({ ok: true, unconfirmed: true });
  return new Promise((resolve) => {
    const look = () => {
      let j;
      try { j = windowsJournalRead() || {}; } catch { j = {}; }   // a read that throws is "not yet", never a crash
      const ours = j.token === token;
      if (ours && j.state === 'finished' && j.outcome === 'not-started') {
        /* Only this attempt's refusal releases the flag: the witness, or a newer attempt, may have settled it already. */
        if (installStarted && owner === lastAttempt) {
          installStarted = false;
          noteAttemptEnd(owner, null, helperRefusalSentence(j));
          if (opts && opts.auto) autoFailedAt = Date.now();
        }
        resolve({ ok: false, because: helperReason(j) });   // the route says "Kosmos did not roll back: " before it
        return;
      }
      if (ours && (j.state === 'unfinished' || j.state === 'finished') && j.phase && j.phase !== 'staged') { resolve({ ok: true }); return; }
      if (Date.now() >= until) { resolve({ ok: true, unconfirmed: true }); return; }
      setTimeout(look, ROLLBACK_ANSWER_POLL_MS);   // not unref'd: a press is waiting on it, for at most the wait above
    };
    look();
  });
}
function setRollbackAnswerWaitForTests(ms) { rollbackAnswerWaitOverride = ms; }

/* 🪟 S4: how long armWindowsHelperWitness waits for the helper to stop THIS board before it treats
   the helper as spawned-then-died and releases single-flight. Tied to
   win32apply.STAGED_HELPER_STARTUP_GRACE_MS -- the very window begin() itself treats a just-started
   helper as "young" (stagedIsYoung) and refuses a second start within -- so the two never drift and
   the witness never fires while begin() would still consider the helper to be starting. It is far
   above win32apply's board-stop budget (stopWaitMs 30s + settleMs 1s), and the download is already
   done before the helper is spawned, so a normal (even slow) swap ends this process long before it. */
function windowsHelperWitnessMs() {
  if (Number.isFinite(windowsHelperWitnessMsOverride)) return windowsHelperWitnessMsOverride;
  try { return require('./win32apply').STAGED_HELPER_STARTUP_GRACE_MS; } catch { return 2 * 60 * 1000; }
}

/**
 * 🛑 S4: THE DETACHED HELPER'S SINGLE-FLIGHT WITNESS -- the win32 analogue of the Mac wireChild
 * exit/error listeners (#2503/#988), as symmetric as the detached-helper model allows. On success
 * begin() has spawned a DETACHED helper and this keeps installStarted=true because the helper is
 * about to stop and restart this board. But if that helper spawns and then dies BEFORE it stops the
 * board (an early throw, a missing dependency after a clean spawn), nothing would ever release the
 * flag: the route would answer every retry idempotently and maybeAutoInstall would be blocked until
 * the board restarts. This bounded timer closes that gap.
 *
 * 🔑 THE BOARD GOING DOWN IS THE NORMAL PATH AND MUST NOT TRIP THIS. The helper's first forward act
 * (win32apply runSteps) is setPhase('stopping'), and it then ends the board -- which, in a real
 * board, kills THIS process, so this timer never fires on the normal path. When it DOES fire (this
 * process still alive well past a normal board-stop), it releases ONLY if the journal never left
 * 'staged' -- i.e. the helper never began the swap. A journal past 'staged' means the swap is/was
 * progressing, so the flag is left as it is.
 *
 * ⚠️ WHERE IT CANNOT BE SYMMETRIC WITH THE MAC: begin() hands back only the helper's pid, not its
 * child handle (the helper is detached and spawned inside win32update), so there is no exit/error
 * event to bind as wireChild does; a bounded timer plus the journal-phase check is the observable
 * substitute. unref'd, so it never holds the process open and dies with it when the helper wins.
 */
function armWindowsHelperWitness(owner, opts, token) {
  const t = setTimeout(() => {
    if (!installStarted || owner !== lastAttempt) return;   // already released, or a newer attempt superseded it
    const j = windowsJournalRead();
    /* 🛑 FAIL CLOSED WHEN WE CANNOT TELL. A journal file that EXISTS but reads as torn/unreadable
       (a writer replacing it mid-swap, a scanner holding it) must HOLD the flag, never release it:
       releasing during a live swap is the one thing this must not do. Only a definitively ABSENT
       journal ('none') or one still at 'staged' (the helper wrote it and then died before its first
       forward step setPhase('stopping')) means the swap never began -- release then. A phase past
       'staged' likewise means the swap is progressing: leave it. The on-disk WORK lock is the true
       single-flight authority behind all of this; this keeps the in-memory flag independently correct
       rather than leaning on that backstop. */
    if (j.state === 'unreadable') return;                          // a journal exists but we cannot read it: hold
    if (j.state !== 'none' && j.phase !== 'staged') return;        // the swap began: leave the flag to the helper
    installStarted = false;
    /* kosmos#11076: a helper that refused before its first step finished the journal as not-started, with its reason.
       With a token (a rollback names the journal it wrote), only that journal's refusal is this attempt's. The forward
       update names none and keeps reading the journal it just wrote, as before. */
    const refused = j.state === 'finished' && j.outcome === 'not-started' && (!token || j.token === token);
    noteAttemptEnd(owner, null, refused ? helperRefusalSentence(j) : 'the update helper stopped before it could stop the board');
    if (opts && opts.auto) {
      autoFailedAt = Date.now();
      // kosmos#9987: remove the automatic record and keep the hour's hold in its stamp. Best effort: the in-memory hold
      // above still applies if it throws.
      try { noteAutoEndedAlive(null, { windowsWitness: true, failedAt: autoFailedAt, because: refused ? helperReason(j) : undefined }); } catch { /* the in-memory hold still applies */ }
    }
  }, windowsHelperWitnessMs());
  if (t && typeof t.unref === 'function') t.unref();
  return t;
}

/* #6903: a start that throws BEFORE anything was launched releases the single-flight flag and ends its attempt, so
   the next press, which the failure sentence asks for, can start one. Once an installer is launched (installLaunched)
   a later throw keeps the flag: a second installer would race the first through the stage-and-swap. */
let installLaunched = false;
function beginInstall(opts) {
  try {
    return beginInstallOnce(opts);
  } catch (err) {
    if (installStarted && !installLaunched) {
      installStarted = false;
      inFlightKindVar = null;
      if (opts && opts.auto) autoFailedAt = Date.now();   // the unattended path backs off, as every other failure does
      try { noteAttemptEnd(lastAttempt, null, 'Kosmos could not start the installer'); }
      catch { /* the flag is already released; the original throw is the one to report */ }
    }
    throw err;
  }
}

function beginInstallOnce(opts) {
  // ⚠️ Single-flight. available() stays truthy until the new server is up,
  // so a double click or a second tab would spawn a SECOND detached
  // installer racing the first through the stage-and-swap. One per server
  // lifetime; the flag dies with the process the installer restarts.
  if (installStarted) return;
  /* kosmos#9557 (review 5): on Windows the install is refused here too, not only by its two callers' gates, as
     beginRollback is: a sandboxed board never starts the swap, whoever calls. */
  if (updatePlatform() === 'win32') {
    const who = installOwner();
    if (who !== 'this') {
      const at = new Date().toISOString();
      lastAttempt = { startedAt: at, endedAt: at, code: null, because: ownerRefusal(who), log: null };
      return;
    }
  }
  // kosmos#8786 review 5: read BEFORE this press takes the single-flight, which externalInstallUnderWay reads as its own.
  if (updatePlatform() === 'linux' && externalInstallUnderWay()) throw new Error(EXTERNAL_INSTALL_SENTENCE);
  installStarted = true;
  installLaunched = false;
  inFlightKindVar = 'update';
  /* A fresh press starts a fresh record: the previous attempt's failure
     is history, not a verdict on this one. */
  lastAttempt = { startedAt: new Date().toISOString(), endedAt: null, code: null, because: null, log: null };
  /* 🛑 AN INJECTED RUNNER GOES THROUGH THE SAME WIRING, and it did not before.
     This returned immediately on `installRunner`, so the two handlers below --
     the ones that release the single-flight flag and stamp the automatic
     backoff -- were unreachable from any test. Both of tonight's mutations
     against that backoff stayed GREEN for exactly that reason: the second look
     was blocked by a flag that had never been released, not by the guard the
     test claimed to be measuring.
     🔑 A test double that skips the code around it is not a double, it is a
     bypass. If the runner hands back something child-shaped, it is treated as
     a child. */
  if (installRunner) {
    const fake = installRunner(setupUrl());
    installLaunched = true;
    if (fake && typeof fake.on === 'function') { wireChild(fake, opts); return fake; }
    return fake;
  }
  /* 🪟 S4: win32 replaces its own copy through win32update.begin(), never through `/bin/sh`. The
     branch is here, AFTER the single-flight flag, the fresh record, and the installRunner seam (so a
     Mac-style test double still runs on either OS) and BEFORE the `/bin/sh` spawn wiring, none of
     which applies on Windows. In production installRunner is null, so a real win32 board reaches this
     and a real Mac board falls through to the spawn below. */
  if (updatePlatform() === 'win32') {
    /* #6903: beginWindowsInstall launches its helper asynchronously, so a synchronous throw from it means nothing
       launched and the flag is released; once it returns, the launch is under way. */
    const begun = beginWindowsInstall(opts);
    installLaunched = true;
    return begun;
  }
  // The URL travels as a positional parameter, never interpolated into the
  // command that runs the installer (run-setup, #6468; it used to end in `| sh`); and KOSMOS_RELEASE_BASE
  // rides along so the installer stages its tarballs from the SAME host the
  // script came from (the app's env override and the installer's default
  // could otherwise split-brain a staging deployment).
  /* The exit code and the start stamp land in install.status whatever
     happens to this server; the file is the only witness a failed update
     leaves for the next board. Positional parameters, never interpolated
     into the command that runs the installer. */
  const statusFile = installStatusFile() || '/dev/null';
  /* #1728: the shell removes the in-flight marker (written by wireChild) when
     the attempt finishes -- whichever way the pipeline exited, since the tail of
     the command always runs. A surviving marker therefore means an interruption.
     The `if [ "$4" != /dev/null ]` guard matters twice when there is no installed
     root (marker falls back to /dev/null): it never tries to UNLINK the /dev/null
     sentinel (a destructive op that could bite if the board ever ran as root), and
     the `if` exits 0 rather than letting a failed `rm -f /dev/null` (non-zero as a
     non-root user) reach wireChild's exit listener and record a false failure. */
  const startedMarker = installStartedFile() || '/dev/null';
  /* 🛑 #570: AND THE PLATFORM, REFUSED BEFORE THE SPAWN FOR THE SAME REASON THE
     LIVE-EXECUTION GATE IS. The next statement spawns `/bin/sh`, which
     on Windows can only ENOENT; `engine/platform.js` is the single source of
     truth for what an OS can do here, and `canSelfInstall` is the name for this
     question (`isSupported` is true on win32 and would wave this straight
     through). Same shape as connect.js's and runners.js's download refusals:
     refuse BEFORE anything moves, in a sentence naming the next act.
     📌 AND NO COMMENT IN THIS FILE MAY SPELL THE INSTALLER CALL LITERALLY --
     the shell name, quoted, immediately after the spawn function's name. That
     exact character sequence is what update.test.js keys on to find the reviewed
     command shape (it indexes the source for it and slices FORWARD), so a comment
     carrying the same characters becomes the first hit and that guard silently
     reads prose instead of the call. Found by making exactly that mistake here.
     ⚠️ IT SITS HERE, AFTER THE `installRunner` SEAM, ON PURPOSE. An injected
     runner is not `/bin/sh` and is not subject to its absence, and gating it
     would make every existing double refuse on a Windows host for a reason that
     has nothing to do with what the double is measuring.
     ⚠️ AND IT RELEASES SINGLE-FLIGHT BEFORE THROWING. `installStarted` was set
     true at the top of this function; a refusal that left it true would answer
     every later press "already updating" for the life of the board -- the exact
     stranded-flag failure the two child listeners exist to prevent. */
  const refusal = selfInstallRefusal();
  if (refusal) {
    installStarted = false;
    /* The record the status payload already carries (`updateAttempt`), so the
       refusal is observable to a screen without one being built here. */
    const at = new Date().toISOString();
    lastAttempt = { startedAt: (lastAttempt && lastAttempt.startedAt) || at, endedAt: at, code: null, because: refusal, log: null };
    throw new Error(refusal);
  }
  /* 🛑 #1726: THE GATE GOES HERE, AND THIS CALL SITE NEEDS IT MORE THAN THE ONES
     THAT ALREADY HAD IT. `create.js` (#1598), `remove.js` and `delete-leftover.js`
     all gate an exec whose child this process still holds. THIS ONE IS
     `detached: true` + `unref()` + `stdio: 'ignore'`, so the moment it spawns it
     has LEFT: a killed board, an aborted test or a Ctrl-C stops nothing, and no
     stream records what it did.
     ⇒ Every other gate prevents an action that is merely wrong. This one prevents
     an action THAT CANNOT BE RECALLED, which is why it is fail-closed BEFORE the
     spawn rather than anywhere after it.
     📌 The gate keys on an EXPLICIT production opt-in - `server.js`'s real-start
     path calls `allowLiveExecution()` - not on inferring intent from the
     environment, so a test process cannot satisfy it by accident and a real board
     cannot be refused by one. Verified before writing this: server.js:7452 makes
     that call, and live-execution.js requires nothing, so there is no cycle. */
  if (!liveExec.liveExecutionAllowed()) {
    /* In a test process this THROWS, which is the point: a suite that reaches
       here has spawned the real production installer, and failing loudly is
       better than a green run that curled a remote script into sh. In production
       it WARNS and we return without spawning, leaving the update un-started
       rather than half-started. */
    liveExec.refuseOrWarn('engine/update.js', '/bin/sh', ['-c', 'run-setup (installer)']);
    return;
  }
  /* #6468 ask 3: never `curl | sh` any more. THIS (installed) copy's node and engine/manifest-verify.js download the
     installer and the target version's signed manifest, check the installer against it, and only then run it with sh
     (run-setup). Exit 97 is "not run" (refused), recorded like any other code; readStatusRecord words it. */
  const target = cache && cache.latest && cache.latest.version ? String(cache.latest.version) : '';
  const child = spawn('/bin/sh', ['-c', '"$5" "$6" run-setup "$1" "$7" "$8" "$9"; code=$?; printf "%s %s\n" "$code" "$3" > "$2"; if [ "$4" != /dev/null ]; then rm -f "$4"; fi', 'sh', setupUrl(), statusFile, lastAttempt.startedAt, startedMarker, process.execPath, path.join(__dirname, 'manifest-verify.js'), releaseBase(), target, installedHomeAsInstalled() || ''], {
    detached: true,
    stdio: 'ignore',
    // #2036: pass the channel so the spawned setup.sh re-reads the SAME pointer this refresh
    // decided on. Without it, a staging update would fetch latest-staging.json here but setup.sh
    // would re-fetch latest.json and install the PROD artifact -- a split-brain update.
    // #2969: the POINTER the offer came from (prod, when a staging subscriber is offered a newer
    // prod build), and separately the channel to STAMP, so taking a prod hotfix does not quietly
    // turn a staging subscriber into a prod one. setup.sh reads KOSMOS_SOURCE_CHANNEL for the stamp.
    // #4675: KOSMOS_UPDATE_BY_BOARD tells setup.sh that nobody is reading this run's output, so a stop at its pause
    // must be recorded where the board can show it. A pasted install line does not carry it.
    env: { ...process.env, KOSMOS_RELEASE_BASE: releaseBase(), KOSMOS_UPDATE_CHANNEL: installPointer(), KOSMOS_SOURCE_CHANNEL: updateChannel(), KOSMOS_UPDATE_BY_BOARD: '1' },
  });
  installLaunched = true;
  wireChild(child, opts);
  child.unref();
}

/* Test hooks. Production code never calls these, except engine/update-ifnewer.js (#4382), which
   calls setFetcher (a file:// release base) and setAutoPref (so its look never starts an install). */
function setBase(b) { baseOverride = b || null; }
function setPlatform(p, arch) { platformOverride = p || null; archOverride = (p && arch) || null; }
function setWindowsBundleRoot(f) { windowsBundleRootFn = f; }
function setWindowsInstaller(f) { windowsInstallerFn = typeof f === 'function' ? f : null; }
function setWindowsRollback(f) { windowsRollbackFn = typeof f === 'function' ? f : null; }
function setKeptPreviousBuild(f) { keptPreviousBuildFn = typeof f === 'function' ? f : null; }
function setWindowsHelperWitnessMs(ms) { windowsHelperWitnessMsOverride = Number.isFinite(ms) ? ms : null; }
function setBoardContext(ctx) { boardContext = { port: ctx && ctx.port, pid: ctx && ctx.pid }; }
function setInstallRunner(f) { installRunner = f; }
function setAutoPref(f) { autoPrefFn = f; }
let autoDefer = null;   // #6173: () => true while the automatic install should wait (server.js: an account move runs)
function setAutoDefer(f) { autoDefer = typeof f === 'function' ? f : null; }
function setInstalledRoot(f) { installedRootFn = f; }
/* kosmos#5960 review 4: put an update or rollback in flight here (kind) or end it (null), for the gates that refuse during one. */
function setInFlightForTests(kind) { installStarted = !!kind; inFlightKindVar = kind || null; }
function setFetcher(f) { fetcher = f; }
/* #2969: which pointer the installer reads: the one this box's last look took its offer from
   (so the installer installs exactly the version the card offered), else the subscription. */
function installPointer() {
  const sub = updateChannel();
  return cache && cache.channel === sub && (cache.pointer === 'prod' || cache.pointer === 'staging') ? cache.pointer : sub;
}
function setRecordedChannel(f) { recordedChannelFn = f; }   // #2969: null restores the real stamp
function resetCache() { cache = emptyCache(); inFlight = null; installStarted = false; inFlightKindVar = null; windowsJournalReadOverride = null; rollbackAnswerWaitOverride = null; autoFailedAt = 0; autoFailureSeeded = false; lastAttempt = null; linuxPressMemo = null; }

/**
 * #2934: has the build this box is RUNNING been published on prod?
 *
 * Returns true / false / null, where **null means "cannot tell"** and is the answer
 * whenever this cache cannot speak to the question: we have never looked, the host was
 * unreachable, the pointer was unreadable, or the look went to the STAGING pointer (whose
 * version says nothing about what prod publishes). The caller treats null as "keep what
 * you already believed", so an unknown can never darken a badge.
 *
 * 🛑 EQUALITY, NOT ">=", AND THE DIFFERENCE IS THE WHOLE POINT. "prod publishes something
 * at least as new as us" is NOT "our bytes reached prod": a staging build that was
 * ABANDONED rather than promoted, while prod later published a different, newer build,
 * satisfies the >= test while this box runs bytes that never went to prod at all. That is
 * exactly the box the STAGING badge exists for. Only equality is sound, and it is sound
 * precisely because of #2036's invariant: the same bytes are promoted with no rebuild, so
 * the prod pointer naming our exact version means our bytes ARE the prod bytes.
 *
 * ⏳ IT IS TRUE OF A MOMENT, NOT FOREVER, AND THAT WINDOW IS ACCEPTED. Two states answer
 * false: bytes that never reached prod, and OUR bytes, promoted, since SUPERSEDED by a
 * newer prod release. The second means a correctly-promoted box reads 'staging' again from
 * the moment prod moves on until this box takes that update, which rewrites the stamp to
 * prod via setup.sh and ends it. It self-heals, and no weaker comparison avoids it without
 * reintroducing the abandoned-build error above, so it is the accepted cost rather than an
 * oversight. Anyone seeing #2934's symptom right after a release should look here first.
 *
 * 🔭 SCOPE: this asks nothing about `cache.base`. A board pointed at a mirror via
 * AGENT_WORKFORCE_RELEASE_BASE answers relative to THAT host's prod pointer, which is the
 * self-consistent answer: the base is where this box actually updates from, so it is the
 * prod that means anything to it. Deliberate, not an omission.
 *
 * Living here rather than in the caller is deliberate (one derivation of one fact): the
 * cache's shape is this module's business. `cache.latest` is the validated MANIFEST OBJECT
 * ({version} on mac, plus sha256/versioned on win32), and an earlier draft of this feature
 * handed that object straight to `newer()`, where `parts()` returns null and `newer()` then
 * returns false for EVERY input -- a comparison that cannot fire, reading as "prod caught
 * up", darkening the badge on exactly the pre-release box it exists for. Keeping the
 * comparison inside the module that owns the shape is what makes that unrepeatable, rather
 * than a warning comment at a boundary.
 */
function prodPublishesRunning() {
  if (cache.channel !== 'prod') return null;
  if (!cache.latest || typeof cache.latest.version !== 'string') return null;
  /* TRIMMED, because parts() trims and this must not become a second answer to the same
     fact. readManifest's mac arm stores body.version VERBATIM (only the win32 arm insists
     it is already trimmed), so a pointer published as " 0.6.60" validates and is cached
     with its space. Comparing raw, this would say false while available()/newer() -- which
     trim inside parts() -- say the box is up to date. Same module, two answers, which is
     the defect this module's own layout exists to avoid. */
  return cache.latest.version.trim() === String(RUNNING).trim();
}

/** kosmos#6620: the last look found the fleet's updates paused. */
function paused() { return cache.paused === true; }

/** kosmos#6620: a person's Install press asks the coordinator NOW, not the last look's answer, so a pause lifted since
 *  that look (up to a TTL ago) does not refuse an install run-setup would allow. Returns the refusal sentence or null;
 *  fails open (no answer is not paused), and an install already under way is joined, never refused. */
async function pauseRefusalNow({ fetchImpl } = {}) {
  if (alreadyInstalling()) return null;
  const mine = cache;
  const p = await manifestVerify.pausedAsync(fetchImpl ? { fetchImpl } : {});
  if (cache === mine) cache.paused = p;
  return p ? manifestVerify.PAUSED_SENTENCE.charAt(0).toUpperCase() + manifestVerify.PAUSED_SENTENCE.slice(1) + '.' : null;
}

module.exports = {
  canPressUpdate, boardUnitInCgroup, setLinuxPress, setLinuxPressReaders, // kosmos#8786 slice 1: the Linux press
  noteAutoUpdateAtBoot, setAutoLog, // kosmos#8421: the board log says an automatic update started, and how it ended
  rolledBackTo, // kosmos#9980: What's New does not announce a rollback as an update
  windowsJournalRead,   // kosmos#11104: the helper's own last outcome, for GET /api/update/state
  paused, pauseRefusalNow, // kosmos#6620
  PAUSED_SENTENCE: manifestVerify.PAUSED_SENTENCE, // kosmos#6620

  installedHomeAsInstalled /* #6659: the home as the installer knows it; exported so a test RUNS its fallbacks */, setInstalledHomeAsInstalled,
  available, poke, startPolling, refresh, newer, installedRoot, setupUrl, beginInstall, lastAttempt: lastAttemptView, installLog,
  pointerFamily, linuxBuildName, // kosmos#7281: the release family a platform+arch reads, and its tarball name
  pointerFor, pointerUrl, readManifest, updateChannel, releaseBase, manualOffer, windowsBuildName, windowsGenericName, // the per-platform check (win32-update-check)
  installOffer, // S4: the [Update] offer (installedRoot AND not a refused win32 location); one derivation
  rollbackOffer, sweepOldBuilds /* kosmos#5960 */, oldBuildsState, removeOldBuilds, setOldBuildsChildForTests, setInFlightForTests, beginRollback, setRollbackAnswerWaitForTests, setWindowsJournalReadForTests /* kosmos#11076 */, inFlightKind, updateOwnerRefusal /* kosmos#9557 */, // S5 (#3017): the kept-previous-build offer, the user-initiated rollback, and which op holds single-flight
  windowsLocationRefusal, // S4: decision 5 -- the OneDrive/Program Files refusal sentence, or null
  updatePhase, // S4: the win32 update journal phase for the client, or null
  setBoardContext, // S4: server tells update.js its own {port, pid} at listen time
  setPlatform, setWindowsBundleRoot, setWindowsInstaller, setWindowsRollback, setKeptPreviousBuild, setWindowsHelperWitnessMs,
  updateAbort, // #2055, #4675: the durable stopped-at-the-pause marker ({count,reason,same,port,ts} or null)
  updateRefused, // #6149 point 8: why an update refused before removing anything ({why,at,parts,paths,ts} or null)
  installStartedFile, // #1728: the durable in-flight marker path (tests + direct readers)
  installStatusFile,  // kosmos#8423: for its absolute-root test
  selfInstallRefusal, // #570: null where self-update works, else the sentence to show
  alreadyInstalling, setBase, setFetcher, setInstallRunner, setInstalledRoot, setInstallOwnerCheckForTests, OTHER_BOARD_NO_UPDATE, UNKNOWN_BOARD_NO_UPDATE,
  autoHeldHere, AUTO_HELD_HERE, // kosmos#10026
  setAutoPref, setAutoDefer,
  resetCache, RUNNING, TTL, lastLook, checkNow,
  prodPublishesRunning, // #2934: has prod published the build we are running? true/false/null(unknown)
  readSourceChannelAt, setRecordedChannel, installPointer, // #2969: the install stamp the Mac channel falls back to, its test seam, and the pointer the installer reads
};
