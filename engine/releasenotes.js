'use strict';
/**
 * kosmos#7411: release notes an agent (or a person) can read for every version, and which fixes need a running agent
 * restarted. `kosmos whats-new [--since <version>] [--json]` prints them.
 *
 * The source is release/whats-new-pool.json: every highlight with the version it was written in (`since`) and, once
 * a release that carried it is recorded as prod, the version that shipped it (`shipped`, kosmos#9829; filedUnder
 * below says which a note is filed under). The app does
 * NOT ship the pool itself: it also holds `held` items (features Josh held or dropped) and pending ones newer than a
 * build, which must not reach users. Each build writes app/release-notes.json with notesFor(pool, its version), and a
 * source checkout with no such file derives the same list from the pool (the same filter, so the two cannot differ).
 *
 * A pool item may carry `restart: "agents"`: a running agent keeps the old behaviour until it restarts (an instruction
 * section, a hook, its launch command). It is set beside the item's words, by whoever writes the fix. It makes Kosmos
 * ask the person about restarting agents, so it is for a FIX only, something that is wrong in a running agent until it
 * restarts, and never for a new skill, which arrives when the agent next starts (kosmos#10843). So a marked item must
 * also carry `until`, one sentence saying what is wrong until then; with nothing to write there, it needs no mark.
 *
 * kosmos#11609: a pool item may carry `output`, the commands whose EXISTING output the change alters, each
 * "kosmos <words>" ("kosmos task list"). An empty list is an answer too: checked, and no command prints anything
 * different. outputByVersion says per version what an agent that parses command output needs: which commands, or
 * "none" ONLY when every note of that version was checked (a "none" nobody checked is worse than saying nothing).
 * It covers the notes, not the release: a change with no note is not in it. The text line is for reading; an agent
 * that parses it should use `--json`, whose titles are not split by `;` or `(`.
 */
const fs = require('fs');
const path = require('path');

const RESTART = ['agents'];
// The statuses whose items a build may ship. An allowlist, so a status added later (held's cousins) stays out until
// someone decides it ships: the filter fails closed.
const SHIPS = ['shown', 'pending'];

function parseVersion(v) {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v || ''));
  return m ? m.slice(1).map(Number) : null;
}
function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

// The build platforms. A pool item tagged `platforms` (engine/whatsnew.js: mac, windows) is for those only; Linux is
// never a tag, so a Linux build keeps only the untagged items.
const BUILD_PLATFORMS = ['mac', 'windows', 'linux'];

/** The notes a build of `version` for `platform` contains: every pool item not held, written at or before it, and
 *  for that platform (an untagged item is for all), oldest first (rank within a version). Only the fields a reader
 *  needs; nothing about status, shownIn or rank leaves.
 *  kosmos#9829 item 5: each note's version is the release that shipped it, as filedUnder says. Two keys, on purpose:
 *  WHETHER a build carries a note is decided by since (written at or before it); WHICH version it is filed and sorted
 *  under is filedUnder's. */
function notesFor(pool, version, platform) {
  if (!parseVersion(version)) throw new Error('not a version: ' + JSON.stringify(version));
  if (!BUILD_PLATFORMS.includes(platform)) throw new Error('not a build platform: ' + JSON.stringify(platform) + ' (' + BUILD_PLATFORMS.join(', ') + ')');
  const items = (pool && Array.isArray(pool.items)) ? pool.items : [];
  const forPlatform = (it) => !(Array.isArray(it.platforms) && it.platforms.length) || it.platforms.includes(platform);
  const filed = (it) => filedUnder(pool, it, version, platform);
  return items
    .filter((it) => it && SHIPS.includes(it.status) && parseVersion(it.since) && compareVersions(it.since, version) <= 0 && forPlatform(it))
    .sort((a, b) => compareVersions(filed(a), filed(b)) || ((a.rank || 0) - (b.rank || 0)))
    .map((it) => {
      const n = { version: filed(it), title: it.title, line: it.line || '' };
      if (Array.isArray(it.platforms) && it.platforms.length) n.platforms = it.platforms.slice();
      if (RESTART.includes(it.restart)) { n.restart = it.restart; n.until = it.until || ''; }
      if (Array.isArray(it.output)) n.output = it.output.slice();
      return n;
    });
}

/** kosmos#9829 item 5: the release a note belongs to, in a build of `version` for `platform` (Linux reads the Mac's).
 *  1. Stamped (tools/whats-new-pool.js `build` writes shipped[platform] when it records that platform's prod release):
 *     that release; or the build itself when the stamp is newer than it (an older build carries it unreleased).
 *  2. Unstamped and not yet shown on this platform (a shown item was released there): once the platform has stamps
 *     (pool.stampsFloor), the build; before any stamp, the build only when written at or after the last recorded
 *     release. A note the first stamp found older is marked "before-stamps" and files under since.
 *     The item is in this build and not yet released; its promote stamps it, so it does not move later. An aborted
 *     cut leaves it unstamped, so the next build files it under itself, which is right: the aborted one never shipped.
 *  2b. Unstamped and shown on this platform in a release after the floor (kosmos#9841: the release was recorded without a
 *     stamp): the release that showed it (shownIn, or since when that is newer), or the build, when the build is older.
 *  3. Otherwise `since`, as before the stamps (items older than them). */
function filedUnder(pool, it, version, platform) {
  const key = platform === 'windows' ? 'windows' : 'mac';
  const stamp = it.shipped && typeof it.shipped === 'object' ? it.shipped[key] : null;
  if (stamp === 'before-stamps') return it.since;   // review 4: shipped in a release older than the platform's first stamp
  if (parseVersion(stamp)) return compareVersions(stamp, version) <= 0 ? stamp : version;
  const lastRaw = pool ? (key === 'windows' ? (pool.lastProdWin || pool.lastProd) : pool.lastProd) : null;
  /* Review 3: once a platform has stamps, its floor (the release before the first one) is the line, not the last
     release: a note merged after a cut with an older since was not in that release, so it is the build's. */
  const floor = pool && pool.stampsFloor && typeof pool.stampsFloor === 'object' ? pool.stampsFloor[key] : null;
  /* Review 1 (wnshipped): `shown` says what the MAC showed, except for a Windows-only item, which Windows showed. So an
     item counts as released on this platform only by its own platform's record; a Mac promote never makes a Windows
     build file a note under a release Windows never had. (notesFor keeps only since <= version, so since >= lastRaw
     already means the build is past the last release.) */
  // The same rule as tools/whats-new-pool.js windowsOnly (review 6): tagged for Windows and not for the Mac.
  const windowsOnly = Array.isArray(it.platforms) && it.platforms.includes('windows') && !it.platforms.includes('mac');
  const releasedHere = it.status === 'shown' && (key === 'windows' ? windowsOnly : !windowsOnly);
  /* Review 4: once the platform has stamps, every note the first stamp found older is marked, so a note with no stamp
     and not released here is in no release yet: the build's, whatever its since. Before any stamp, the last release. */
  if (!releasedHere && parseVersion(floor)) return version;
  /* kosmos#9841: after the stamps began, a note a release showed but nobody stamped (its build commit could not be read)
     files under the release that showed it: read from that build's own window, a release only shows what it carries,
     so never early (unless its platform tags changed after it was shown: shownIn does not say which platform's
     release showed it, review 7; the old rule, since, was earlier still). It is the LATEST release the note can have shipped in (the window holds 5 of the notes a release
     carries, so an earlier release may have carried it unshown): a later stamp of that earlier release moves it
     earlier, never later (review 5). since could be older than any release that carried it.
     A promote recorded with `shown --from` reads a file, which can list a note merged after the cut; such a note files
     under shownIn here, never earlier than since would have filed it (review 1; not a regression). A note shown at or before
     the floor keeps since (in the old history shownIn trails shipping by up to 80 versions, measured on #9829). */
  // Only a note released here reaches this line once a floor exists (the line above returns for the rest).
  if (parseVersion(floor) && parseVersion(it.shownIn) && compareVersions(it.shownIn, floor) > 0) {
    // Review 2: never before it was written (a window can trail a version bump, so shownIn can be older than since).
    const shown = compareVersions(it.shownIn, it.since) >= 0 ? it.shownIn : it.since;
    return compareVersions(shown, version) <= 0 ? shown : version;
  }
  if (!releasedHere && parseVersion(lastRaw) && compareVersions(it.since, lastRaw) >= 0) return version;
  return it.since;
}

/** The notes this install holds: app/release-notes.json when built, else derived from a source checkout's pool.
 *  `appRoot` is the folder holding engine/ (the installed app, or a checkout). Throws when neither is there. */
function readNotes(appRoot) {
  const built = path.join(appRoot, 'release-notes.json');
  if (fs.existsSync(built)) {
    const d = JSON.parse(fs.readFileSync(built, 'utf8'));
    if (!d || !Array.isArray(d.notes) || !parseVersion(d.version)
      || !d.notes.every((n) => n && typeof n.title === 'string' && parseVersion(n.version) && typeof n.line === 'string'
        && (n.restart === undefined || RESTART.includes(n.restart))
        && (n.until === undefined || typeof n.until === 'string')
        && (n.output === undefined || (Array.isArray(n.output) && n.output.every((x) => typeof x === 'string')))
        && (n.platforms === undefined || (Array.isArray(n.platforms) && n.platforms.every((x) => typeof x === 'string'))))) {
      throw new Error('its release notes file is damaged (every note needs a title, a version and a line)');
    }
    // A notes file left beside a newer app would answer for the wrong version: refuse it rather than mislead. (A
    // layout with no package.json beside the notes has nothing to compare with, so the check is skipped there.)
    const pkg = path.join(appRoot, 'package.json');
    const installed = fs.existsSync(pkg) ? JSON.parse(fs.readFileSync(pkg, 'utf8')).version : null;
    if (installed && installed !== d.version) throw new Error('its release notes are for ' + d.version + ', but this install is ' + installed);
    return d;
  }
  const poolFile = path.join(appRoot, 'release', 'whats-new-pool.json');
  if (!fs.existsSync(poolFile)) throw new Error('this install has no release notes file');
  const pool = JSON.parse(fs.readFileSync(poolFile, 'utf8'));
  const version = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version;
  const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux';
  return { version, notes: notesFor(pool, version, platform) };
}

/** The newest version's own notes: the default view, whatever number came before it (Mac and Windows share one
 *  numbering, so the previous release is not always the patch before). */
function latest(notes) {
  if (!notes.length) return [];
  const top = notes.reduce((m, n) => (compareVersions(n.version, m) > 0 ? n.version : m), notes[0].version);
  return notes.filter((n) => n.version === top);
}

/** The notes newer than `sinceVersion`. A `sinceVersion` that is not a version (empty included) is refused. */
function since(notes, sinceVersion) {
  if (!parseVersion(sinceVersion)) throw new Error('--since needs a version like 0.7.60, not ' + JSON.stringify(sinceVersion));
  return notes.filter((n) => compareVersions(n.version, sinceVersion) > 0);
}

/** kosmos#11609: per version, oldest first, what changed in commands' existing output: { version, changed: [{ command,
 *  title }], checked: true when every note of that version carries `output` }. A version no note of which carries it
 *  is left out: nobody said, so nothing is claimed. Read `checked` beside `changed`: an empty `changed` means "none"
 *  only when `checked` is true. */
function outputByVersion(notes) {
  const out = [];
  const seen = new Map();   // by version, not by neighbour: a version split in two must not read as checked
  for (const n of notes) {
    let v = seen.get(n.version);
    if (!v) { v = { version: n.version, changed: [], checked: true, any: false }; seen.set(n.version, v); out.push(v); }
    if (Array.isArray(n.output)) {
      v.any = true;
      for (const command of n.output) v.changed.push({ command, title: n.title });
    } else v.checked = false;
  }
  return out.filter((v) => v.any).map((v) => ({ version: v.version, changed: v.changed, checked: v.checked }));
}

/** The one line `kosmos whats-new` prints for a version's output changes, or '' when no note of it says. */
function outputLine(v) {
  if (!v) return '';
  if (!v.changed.length) return v.checked ? '  Command output changed, per these notes: none' : '';
  return '  Command output changed, per these notes: ' + v.changed.map((c) => c.command + ' (' + c.title + ')').join('; ')
    + (v.checked ? '' : '; the other notes were not checked');
}

/** The text `kosmos whats-new` prints: one block per version, oldest first, a restart line where one is needed, and
 *  a line saying which commands print something different (kosmos#11609) where the notes say. */
function format(notes, installed) {
  if (!notes.length) return 'Nothing new to show for Kosmos ' + installed + '.\n';
  const out = [];
  const byVersion = new Map(outputByVersion(notes).map((v) => [v.version, v]));
  const lastOf = new Map(notes.map((n, i) => [n.version, i]));   // a version's line goes after its LAST note only
  let at = null;
  for (const [i, n] of notes.entries()) {
    if (n.version !== at) {
      const line = at !== null && lastOf.get(at) === i - 1 ? outputLine(byVersion.get(at)) : '';
      if (line) out.push(line);
      out.push((out.length ? '\n' : '') + 'Kosmos ' + n.version); at = n.version;
    }
    out.push('  - ' + n.title + (n.line ? ': ' + n.line : ''));
    if (n.restart === 'agents') out.push('    An agent running since before this update gets it at its next start.' + (n.until ? ' ' + n.until : ''));
  }
  const last = outputLine(byVersion.get(at));
  if (last) out.push(last);
  return out.join('\n') + '\n';
}

/** What `kosmos whats-new` answers, for both CLIs (install/kosmos and the Windows one), so they cannot drift.
 *  opts: { since: string|null (null: the newest version's own notes), json: bool }. -> { code, out, err }. */
function render(appRoot, opts) {
  let d;
  try { d = readNotes(appRoot); } catch (e) { return { code: 1, out: '', err: 'Kosmos could not read its release notes: ' + e.message }; }
  let notes;
  if (opts.since === null || opts.since === undefined) notes = latest(d.notes);
  else { try { notes = since(d.notes, opts.since); } catch (e) { return { code: 1, out: '', err: e.message }; } }
  if (opts.json) return { code: 0, out: JSON.stringify({ installed: d.version, since: opts.since == null ? null : opts.since, notes, outputByVersion: outputByVersion(notes) }, null, 2) + '\n', err: '' };
  // The default view, when the installed version added no notes of its own: say so, so an older block is not read as
  // this update's.
  const older = (opts.since == null && notes.length && notes[0].version !== d.version)
    ? 'Kosmos ' + d.version + ' added no notes of its own; the newest are from ' + notes[0].version + '.\n\n' : '';
  return { code: 0, out: older + format(notes, d.version), err: '' };
}

module.exports = { notesFor, readNotes, latest, since, format, outputByVersion, render, compareVersions, parseVersion, RESTART, BUILD_PLATFORMS };
