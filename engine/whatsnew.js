'use strict';
/**
 * #3955: the release's highlights, for the "Kosmos has been updated" window.
 *
 * web/whats-new.json is committed to main before a cut, beside the versions entry (agreed with Baron,
 * 2026-09-26 08:32 CDT). Since #5711 it is BUILT from release/whats-new-pool.json by tools/whats-new-pool.js (one
 * cumulative top 5 since the last PROD release): edit wording in the pool, never in the built file. release.sh
 * never writes it: it is ruled, user-facing wording. Its shape:
 *
 *   {"version":"0.6.98","highlights":[{"icon":"spark","title":"...","line":"..."}]}
 *   (a highlight about one platform adds "platforms":["mac"] or ["windows"], #5224 below;
 *   one with Apple's App Store badge adds "badge":"app-store", kosmos#10681)
 *
 * #4928: a platform cut on another number from the same work (Windows on 0.7.13 while the Mac is on
 * 0.7.16) is named in an optional "also": ["0.7.13"], so the same highlights show on both. Without it
 * the file is for one number only, and the other platform's people saw no window at all. A malformed
 * "also" fails the whole file (no window on either number), as any other problem does: fail closed.
 *
 * One definition of "a file the window can show", used twice: by the board (read, below, which
 * serves nothing it cannot draw) and by the cut (tools/whats-new-check.js, which refuses a cut
 * whose file is not for the version being cut).
 *
 * #5224: a highlight that is about one platform carries "platforms": ["mac"] (or ["windows"]), and
 * the board shows it only on that platform. A title or line that names a platform (PLATFORM_WORDS) must
 * carry a tag listing exactly the platforms it names, so a Windows user is never told about their Mac. A
 * highlight with no tag shows everywhere. The words are a list, not a guarantee: "Finder" or "Start menu"
 * name no platform here, so whoever writes the file still reads it as each platform's user.
 */
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'web', 'whats-new.json');
let fileForTests = null;   // a test points the board at its own file; never the repo's
/* The icons the app draws (Mona Lisa's set, #3955), so a release never needs new artwork. */
const ICONS = Object.freeze(['swarm', 'tasks', 'phone', 'list', 'chat', 'shield', 'spark']);
const MAX_HIGHLIGHTS = 5;
/* kosmos#10681: a highlight may carry a badge the page draws beside it, by name; the page owns where it links, so the
   file can never send a reader anywhere. 'app-store': Apple's "Download on the App Store" badge to the iPhone app. */
const BADGES = Object.freeze(['app-store']);
const MAX_TITLE = 48;    // "about 40", with room for a word
const MAX_LINE = 140;    // one sentence of about 90 to 120
/* An em dash in any of its spellings (the house rule): the character, and the escapes a hand
   edit could leave in JSON. */
const EM_DASH = /\u2014|&mdash;|&#8212;|&#x2014;/i;
/* A version like 0.6.98: the one pattern for this module and tools/whats-new-check.js (round 12). */
const VERSION_RE = /^\d+\.\d+\.\d+$/;
/* #5224: the platforms a highlight can be for, and the words that name each. */
const PLATFORMS = Object.freeze(['mac', 'windows']);
/* Matched in any case ("macos", "MacOS", "PCS", and "MAC" too), except the all-lower-case words in
   NOT_PLATFORM_WORDS. So a careless "on a mac" or "on windows" is NOT caught. "OS X" is matched as a pair. */
const PLATFORM_WORDS = Object.freeze({
  mac: ['Mac', 'Macs', 'macOS', 'MacOSX', 'Macintosh', 'MacBook', 'MacBooks', 'iMac', 'iMacs', 'OSX'],
  windows: ['Windows', 'PC', 'PCs'],
});
const NOT_PLATFORM_WORDS = Object.freeze(['mac', 'macs', 'windows']);

/** #5224: the platforms a text names, in PLATFORMS order (runs of ASCII letters: "Mac's" and "MacOS" are Mac, "mac" is not). */
function platformsNamed(text) {
  const s = String(text);
  const words = new Set(s.split(/[^A-Za-z]+/).filter((w) => !NOT_PLATFORM_WORDS.includes(w)).map((w) => w.toLowerCase()));
  if (/\bOS[\s\u00a0]+X\b/i.test(s)) words.add('osx');   // callers pass the title and the line separately, so they cannot join into "OS X"
  return PLATFORMS.filter((p) => PLATFORM_WORDS[p].some((w) => words.has(w.toLowerCase())));
}

/** #5224: the board's platform as a PLATFORMS value, or null on any other (only untagged highlights show there). */
function platformOf(nodePlatform) {
  return nodePlatform === 'darwin' ? 'mac' : nodePlatform === 'win32' ? 'windows' : null;
}

/** Every problem with a parsed file, as sentences; an empty list means it is good for `version`. */
function problems(obj, version) {
  const out = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['it is not a JSON object'];
  if (typeof obj.version !== 'string' || !VERSION_RE.test(obj.version)) out.push('its "version" is not a version like 0.6.98');
  const also = obj.also === undefined ? [] : obj.also;
  if (!Array.isArray(also) || also.some((v) => typeof v !== 'string' || !VERSION_RE.test(v))) {
    out.push('its "also" is not a list of versions like 0.6.98');
  } else if (version && typeof obj.version === 'string' && VERSION_RE.test(obj.version)
      && obj.version !== version && !also.includes(version)) {
    out.push('it is for ' + [obj.version, ...also].join(' and ') + ', not ' + version);
  }
  const h = obj.highlights;
  if (!Array.isArray(h) || h.length < 1) { out.push('it has no highlights (1 to ' + MAX_HIGHLIGHTS + ')'); return out; }
  if (h.length > MAX_HIGHLIGHTS) out.push('it has ' + h.length + ' highlights; the window shows at most ' + MAX_HIGHLIGHTS);
  h.forEach((x, i) => {
    const n = 'highlight ' + (i + 1);
    if (!x || typeof x !== 'object') { out.push(n + ' is not an object'); return; }
    if (!ICONS.includes(x.icon)) out.push(n + '\'s icon "' + x.icon + '" is not one the app draws (' + ICONS.join(', ') + ')');
    for (const [key, max] of [['title', MAX_TITLE], ['line', MAX_LINE]]) {
      const v = x[key];
      if (typeof v !== 'string' || !v.trim()) { out.push(n + ' has no ' + key); continue; }
      if (v.length > max) out.push(n + '\'s ' + key + ' is ' + v.length + ' characters (at most ' + max + ')');
      if (EM_DASH.test(v)) out.push(n + '\'s ' + key + ' has an em dash');
    }
    if (x.badge !== undefined && !BADGES.includes(x.badge)) out.push(n + '\'s badge "' + x.badge + '" is not one the page draws (' + BADGES.join(', ') + ')');
    const tag = x.platforms;
    if (tag !== undefined && (!Array.isArray(tag) || tag.length < 1 || tag.some((p) => !PLATFORMS.includes(p))
        || new Set(tag).size !== tag.length)) {
      out.push(n + '\'s "platforms" is not a list drawn from ' + PLATFORMS.join(', '));
      return;
    }
    const named = PLATFORMS.filter((p) => [x.title, x.line].some((t) => typeof t === 'string' && platformsNamed(t).includes(p)));
    if (named.length && tag === undefined) {
      out.push(n + ' names ' + named.join(' and ') + ' but has no "platforms", so it would show on every platform:'
        + ' tag it with the platforms it is about, or reword it if it is not about one');
    } else if (named.length && named.some((p) => !tag.includes(p))) {
      out.push(n + ' is for ' + tag.join(' and ') + ' but names ' + named.join(' and ')
        + ': reword it to name only the platforms it is for');
    } else if (named.length && tag.some((p) => !named.includes(p))) {
      out.push(n + ' is for ' + tag.join(' and ') + ' but names only ' + named.join(' and ')
        + ': take the other platform out of its "platforms", or name it in the line');
    }
  });
  // kosmos#10681: one badge a file; the page draws it first, across both columns.
  if (Array.isArray(obj && obj.highlights) && obj.highlights.filter((x) => x && x.badge !== undefined).length > 1) out.push('more than one highlight carries a badge (one a file)');
  return out;
}

/**
 * The highlights to show for `version`, or null: null when there is no file, it cannot be read,
 * it is for another version (last release's text can never appear), or it has any problem.
 */
function read(version, file, nodePlatform) {
  const got = readFull(version, file, nodePlatform);
  return got && got.highlights;
}

/** #5224: how many highlights each platform shows, e.g. { mac: 5, windows: 3 } (for the cut's report). Takes a file problems() passed. */
function countsByPlatform(obj) {
  const out = {};
  for (const p of PLATFORMS) out[p] = obj.highlights.filter((x) => x.platforms === undefined || x.platforms.includes(p)).length;
  return out;
}

/**
 * read(), with the file's main "version" from the same parse (#4928): { key, highlights } or null.
 * #5224: only the highlights for `nodePlatform` (default: this process's), and null when none are left.
 */
function readFull(version, file, nodePlatform = require('./platform').describe().platform) {   // the platform server.js stamps on the page
  const at = file || fileForTests || FILE;
  let raw;
  try { raw = fs.readFileSync(at, 'utf8'); } catch (e) {
    if (!e || e.code !== 'ENOENT') logOnce(at + ' could not be read (' + ((e && e.code) || 'unknown') + ')');
    return null;
  }
  let obj;
  try { obj = JSON.parse(raw); } catch { logOnce(at + ' is not valid JSON'); return null; }
  if (!version) return null;
  const bad = problems(obj, version);
  if (bad.length) {
    // Another version's file is the ordinary state between cuts, so it is not logged; a broken one is.
    if (!(bad.length === 1 && /^it is for /.test(bad[0]))) logOnce(at + ': ' + bad[0]);
    return null;
  }
  const here = platformOf(nodePlatform);
  const shown = obj.highlights.filter((x) => x.platforms === undefined || x.platforms.includes(here));
  if (!shown.length) return null;
  return { key: obj.version, highlights: shown.map((x) => {
    const h = { icon: x.icon, title: x.title.trim(), line: x.line.trim() };
    if (x.badge !== undefined) h.badge = x.badge;   // kosmos#10681: problems() above allowed only a badge the page draws
    return h;
  }) };
}

/**
 * #4928: which highlights `version` would show, as the file's main "version", or null. Two numbers in one
 * file's "also" show the SAME words, so the board records this key when a window is dismissed and does not
 * open the same words again on the next number (Windows on 0.7.13, then 0.7.16, from one file).
 */
function key(version, file, nodePlatform) {
  const got = readFull(version, file, nodePlatform);
  return got ? got.key : null;
}

/* Round 12: a highlights file that exists but cannot be shown leaves one line in the board's log (once
   per problem, not per page load), so a window that did not appear can be traced. */
let lastLogged = null;
function logOnce(line) {
  if (line === lastLogged) return;
  lastLogged = line;
  try { console.warn('whats-new: ' + line); } catch { /* no console */ }
}
function setFileForTests(f) { fileForTests = f || null; lastLogged = null; }

/* kosmos#9901: which kind of window a "seen" record came from, in fixed words for board.log, so a Mac app held on an old
   version by an open What's New can be told apart from a browser that opened it. onThisComputer: a loopback peer that came
   through no forwarder (Kosmos+ remote access reaches the board over loopback too). The app window is matched positively:
   WKWebView's own user agent names AppleWebKit and no browser, and main.swift sets no other
   (engine/whatsnew-seenby-9901.test.js checks). Anything else here (a browser, curl, a test) is 'a browser or other program'. */
function seenBy(onThisComputer, userAgent) {
  if (!onThisComputer) return 'a page through remote access';
  const ua = String(userAgent || '');
  const app = /\bAppleWebKit\//.test(ua) && !/\b(?:Safari|Chrome|Chromium|CriOS|Firefox|FxiOS|Edg|EdgiOS|OPR)\//.test(ua);
  return app ? 'the Kosmos app window on this computer' : 'a browser or other program on this computer';
}

/**
 * kosmos#9980 review 2: the seen record a rollback to `to` should leave, or null to leave it as it is. After a rollback the
 * board and page that run are the OLDER build's, which may not know rolledBack (update.rolledBackTo), and their page
 * announces any version newer than the one last seen: on the Windows box seen was 0.8.40, so 0.8.46 came up as
 * "Kosmos has been updated to 0.8.46". Recording `to` as seen before the rollback starts makes every page, old or new,
 * return quietly (its seen === current check). Only ever raised to `to`: a record at or above it is left alone, so a
 * rollback that does not take (Kosmos stays on the newer version) loses nothing a person had not already seen. Pure.
 * `rec` is the parsed seen-version.json (or null); `newer(a, b)` is update.js's version compare.
 */
function seenAfterRollback(rec, to, newer) {
  if (typeof to !== 'string' || !VERSION_RE.test(to)) return null;
  const seen = rec && typeof rec.version === 'string' ? rec.version : null;
  /* Review 3: no record at all is left alone. A page with none records its version quietly as a fresh install, and a
     record written here for a rollback that then did not start would turn that into "updated to" the newer version. */
  if (!seen || !newer(to, seen)) return null;
  return recordOf(to, rec.highlightsFor, rec.shownAt, keptOf(rec, to, newer));
}

/* kosmos#10848: the window opens at most once a week. Kosmos can update every day, and a window every day is one people
   close unread. A version that arrives within the week opens nothing: its highlights are kept in seen-version.json, and
   the next window shows them together with its own. Versions no page was opened on are not in it, as before. */
const WINDOW_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
const KEPT_MAX = 14;
const str = (v) => (typeof v === 'string' ? v : '');
/* The kept entries of a record, oldest first, each { version, key, highlights }. Read from a file on disk, so anything the
   window cannot draw is left out; and nothing from a version newer than `version` (Kosmos was rolled back since). */
function keptOf(rec, version, newer) {
  const list = rec && Array.isArray(rec.kept) ? rec.kept : [];
  return list.filter((e) => e && VERSION_RE.test(str(e.version)) && VERSION_RE.test(str(e.key)) && newer(e.version, version) !== true && Array.isArray(e.highlights))
    .map((e) => ({ version: e.version, key: e.key, highlights: e.highlights.filter((h) => h && ICONS.includes(h.icon)
      && str(h.title).trim() && h.title.length <= MAX_TITLE && str(h.line).trim() && h.line.length <= MAX_LINE && (h.badge === undefined || BADGES.includes(h.badge))) }))
    .filter((e) => e.highlights.length).slice(-KEPT_MAX);
}
function recordOf(version, highlightsFor, shownAt, kept) {
  return { version, ...(str(highlightsFor) ? { highlightsFor } : {}), ...(str(shownAt) ? { shownAt } : {}), ...(kept && kept.length ? { kept } : {}) };
}
/* Every version's first highlight, newest version first, then every second one, and so on, up to what the window holds. A
   title once; one badge, the newest (the page draws it across both columns). */
function together(lists) {
  const out = [];
  for (let i = 0; i < MAX_HIGHLIGHTS; i += 1) {
    for (const l of lists) {
      const h = l[i];
      if (h && out.length < MAX_HIGHLIGHTS && !out.some((x) => x.title === h.title || (x.badge && h.badge))) out.push(h);
    }
  }
  return out;
}
/**
 * kosmos#10848: what the window shows now, or null for no window. `rec`: the parsed seen-version.json (or null); `got`:
 * readFull(version); `newer(a, b)`: update.js's compare. A version with no highlights opens nothing, whatever is kept.
 */
function offer({ rec, got, version, now, newer }) {
  if (!got) return null;
  const last = Date.parse(str(rec && rec.shownAt));
  if (last <= now && now - last < WINDOW_EVERY_MS) return null;   // no date, or one in the future, holds nothing back
  const kept = keptOf(rec, version, newer);
  const own = got.key === (rec && rec.highlightsFor) || kept.some((e) => e.key === got.key) ? [] : [got.highlights];
  const all = together([...own, ...kept.map((e) => e.highlights).reverse()]);
  return all.length ? all : null;
}
/** The record after a page has seen `version`: `shown` when its window opened. Else an update's highlights are kept for the next one. */
function seenNext({ rec, got, version, shown, rolledBack, now, newer }) {
  const before = rec && str(rec.version) ? rec : null;
  const key = got ? got.key : before && before.highlightsFor;
  if (shown) return recordOf(version, key, new Date(now).toISOString());
  if (!before) return recordOf(version, key);   // a fresh install: installed, not updated
  const kept = keptOf(before, version, newer);
  const update = !rolledBack && newer(version, before.version) === true;
  if (update && got && got.key !== before.highlightsFor) kept.push({ version, key: got.key, highlights: got.highlights });
  return recordOf(version, key, before.shownAt, kept.slice(-KEPT_MAX));
}

module.exports = { seenAfterRollback, offer, seenNext, WINDOW_EVERY_MS, FILE, ICONS, BADGES, MAX_HIGHLIGHTS, MAX_TITLE, MAX_LINE, VERSION_RE, PLATFORMS, PLATFORM_WORDS, platformsNamed, platformOf, countsByPlatform, problems, read, readFull, key, seenBy, setFileForTests };
