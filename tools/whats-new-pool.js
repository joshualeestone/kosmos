#!/usr/bin/env node
'use strict';
/**
 * #5711 (Josh 2026-10-09 14:43): What's New is ONE list of the top 4 or 5 highlights, chosen cumulatively across every
 * version since the last release that reached PROD, not 4 or 5 per version. A person who skips builds still sees the
 * best of them.
 *
 * The pool, release/whats-new-pool.json, holds every highlight once: { title, line, icon, platforms?, badge?, rank, since,
 * status, restart?, until?, output?, notesOnly?, shipped? }. rank 1 is the most important. status is
 *   pending  not yet shown to prod users: eligible
 *   shown    shown by a release that reached prod (shownIn names it): never chosen again
 *   held     a feature that is held or dropped (conversation mode, Josh 10:49): never chosen, whatever its rank
 * restart (optional, kosmos#7411) is "agents" when something is WRONG in a running agent until it restarts. It makes
 * Kosmos ask the person, so never for a new skill (kosmos#10843): a marked item must carry until, one sentence starting
 * "Until then", saying what is wrong.
 * output (optional, kosmos#11609) lists the commands whose EXISTING output the change alters, each "kosmos <words>";
 * [] means checked, and no command prints anything different. `kosmos whats-new` says "none" for a version only when
 * every note of it carries output, so leave it off rather than guess.
 * notesOnly (optional, kosmos#7411) is true for a note meant for `kosmos whats-new` only (an agent's command): `build`
 * never puts it in the window, whatever its rank, and the release notes keep it.
 * shipped (kosmos#9829) is { mac?, windows? }: the release that shipped the note on that platform (Linux reads mac), or
 * "before-stamps" for a note that shipped before the stamps began. Written when a promote is recorded (build's sync,
 * `shown --promoted --from-history`, or `stamp`), from the pool at the build's commit, and never moved by the tool.
 * The pool's stampsFloor { mac?, windows? } is the release before each platform's first stamp. since stays the
 * version a note was written in; engine/releasenotes.js filedUnder says which version a note is filed under.
 * "prod" (lastProd) here is the Mac prod family (promote-channel.sh without --family win); Windows prod is recorded apart (lastProdWin, below). Windows is promoted on its own and
 * shows whichever list is current when its build is made (its number goes in the built file's "also", by hand,
 * on the release branch, tools/windows/RELEASING.md).
 * kosmos#8924: a Windows-only highlight (tagged windows, not mac) is never shown by the Mac, so `build` also reads what
 * WINDOWS prod serves (latest-win.json, its manifest's app commit, and the What's New at that commit) and marks that
 * window's Windows-only highlights shown, with shownIn the Windows version, recording it as lastProdWin. Nothing is
 * retired by hand any more; `prod-check` refuses (3) when Windows prod is newer than lastProdWin.
 * A Windows pointer, manifest or window that cannot be read exactly refuses `build` (exit 3), as the Mac side does:
 * build again when the site answers, or pass --offline (the cut's prod-check then holds it until the pool is current).
 * `prod-check` reads the Windows pointer only once the Mac side is current, and answers 4 when it cannot read it, which
 * the cut's step 1b-ii takes as a note and goes on, as it does for the Mac.
 * A highlight tagged for ONE platform still takes one of the 5 slots of the one file both platforms read (the engine
 * caps the file, not each platform's view), so that platform's window shows fewer. Tag an item only when it truly is
 * one platform's; build refuses a list that leaves a platform with none.
 *
 *   node tools/whats-new-pool.js notes <version> --platform=mac|linux|windows --out=<file> [--pool=<file>]
 *       kosmos#7411: writes the release notes a build of <version> for that platform ships (app/release-notes.json):
 *       nothing held, nothing newer than it, nothing for another platform; `kosmos whats-new` reads it. Every build runs it.
 *   node tools/whats-new-pool.js build <version> [--max=5] [--pool=<file>] [--out=<file>] [--offline]
 *       #5713: FIRST it reads what Mac PROD serves (installkosmos.com's prod pointer and its manifest, which names the
 *       app commit the build was cut from) and, if that is newer than the pool's lastProd, marks that version's
 *       highlights shown (read at that commit) and records it, so nothing is run by hand after a promote; commit the pool
 *       with the build. It refuses, writing nothing, when it cannot read prod or match what prod showed; --offline builds
 *       without checking, and says so. Then:
 *       writes web/whats-new.json: the top --max pending highlights by rank (ties: newest first), checked with
 *       engine/whatsnew.js's own rules (the cut's step 1b-ii runs the same check).
 *   node tools/whats-new-pool.js shown <version> --promoted --none [--pool=<file>]
 *       #5713: records a version that reached prod with NO What's New (a cut with KOSMOS_CUT_NO_WHATS_NEW=1), nothing marked.
 *       kosmos#9779: no longer needed for the version prod serves: `build` records it by itself, on the Mac and on
 *       Windows, and `prod-check` lets the very next version through, both reading what that build showed at its own
 *       commit (showedAt). A version promoted in between that showed nothing needs nothing (review 5): once lastProd
 *       is past it there is nothing to record, and `shown` refuses it then anyway.
 *   node tools/whats-new-pool.js prod-check [--pool=<file>]
 *       #5713, the cut's read-only check (release.sh 1b-ii): exit 0 when the pool records what Mac prod and (kosmos#8924) Windows prod serve
 *       (kosmos#9779: or the very next version, when that build showed no What's New at its own commit), 3 when
 *       either is newer (build again and commit the pool), 4 when either cannot be read. Writes nothing.
 *   node tools/whats-new-pool.js shown <version> --promoted [--pool=<file>] (--from-history --ref=<frozen sha> | --from=<file>)
 *       after <version> is PROMOTED to prod: every pool entry whose title is in that version's What's New becomes
 *       shown (shownIn <version>), and lastProd becomes <version>. Run it from the promote, not the cut: --promoted is
 *       required, so it is never run by reflex after a cut (that would retire highlights prod users never saw).
 *       Prefer --from-history --ref: --from reads any file you name (by default main's working-tree web/whats-new.json,
 *       which can differ from what was cut).
 *       --from-history reads that version's What's New from git, EXACTLY at --ref (required), refusing a file there
 *       for another version; there are no per-version tags to read it from. Give --ref=<the cut's frozen sha> (7 to 40
 *       hex characters; a branch or tag name is refused and nothing is marked, kosmos#9841)
 *       (the cut prints it at step 2b, "frozen at <sha>", and ~/.claude/logs/cut-suite-runs.log on THE BOX THAT RAN
 *       THE CUT records it as frozen_sha=) so a wording changed on main AFTER the freeze is not read as
 *       what prod showed.
 *
 *   node tools/whats-new-pool.js stamp <version> --platform=mac|windows --ref=<commit sha> [--after=<version>] [--pool=<file>]
 *       stamps the notes a release recorded by hand carried (the refusals that send you to record one print it with
 *       the real values). --ref is the commit it was built from: a sha (7 to 40 characters), checked against prod's manifest while
 *       prod serves it. --after (the release before it) is given only before that platform's first stamp.
 *
 * Exit 0 on success, 3 when the pool cannot make a showable list (no eligible highlight, or one the window rejects),
 * 2 on a usage error.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BEFORE_STAMPS = 'before-stamps';   // kosmos#9829 review 4: shipped[platform] for a note older than that platform's first stamp
const POOL = path.join(ROOT, 'release', 'whats-new-pool.json');
const STATUSES = ['pending', 'shown', 'held'];

function readPool(file) {
  const pool = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!pool || !Array.isArray(pool.items)) throw new Error(file + ' has no items list');
  for (const it of pool.items) {
    if (!it || typeof it.title !== 'string' || !STATUSES.includes(it.status) || !Number.isFinite(it.rank)
      || typeof it.since !== 'string' || !/^\d+\.\d+\.\d+$/.test(it.since)) {
      throw new Error(file + ': every item needs a title, a numeric rank, a since version and a status (' + STATUSES.join(', ') + ')');
    }
  }
  // kosmos#9829 review 3: stampsFloor { mac?, windows? }: the release before the first stamp on each platform (see stampShipped).
  if (pool.stampsFloor !== undefined) {
    const f = pool.stampsFloor;
    const ok = f && typeof f === 'object' && !Array.isArray(f)
      && Object.keys(f).every((k) => (k === 'mac' || k === 'windows') && typeof f[k] === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(f[k]));
    if (!ok) throw new Error(file + ': stampsFloor is ' + JSON.stringify(f) + '; it is { "mac": "<version>", "windows": "<version>" }, either or both');
  }
  // kosmos#7411: `restart`, when present, says what a running agent needs to pick the fix up. Only "agents" today.
  for (const it of pool.items) {
    if (it.restart !== undefined && it.restart !== 'agents') {
      throw new Error(file + ': "' + it.title + '" has restart ' + JSON.stringify(it.restart) + '; the only value is "agents"');
    }
    // kosmos#10843: the mark makes Kosmos ask people to restart their agents, so it is for a fix only.
    const until = typeof it.until === 'string' ? it.until.trim() : '';
    if (it.restart !== undefined && !(/^Until then\b.{10,140}\.$/.test(until))) {
      throw new Error(file + ': "' + it.title + '" has restart "agents" but no `until`: one sentence, "Until then ...", saying what is wrong in a running agent until it restarts. A new skill is not wrong: it takes no restart mark');
    }
    if (it.restart === undefined && it.until !== undefined) {
      throw new Error(file + ': "' + it.title + '" has `until` but no restart "agents"; they go together');
    }
    // kosmos#11609: `output`, when present, is a list (empty means checked, nothing changed) of distinct commands.
    if (it.output !== undefined && !(Array.isArray(it.output)
      && it.output.every((c) => typeof c === 'string' && /^kosmos [a-z][a-z0-9-]*( [a-z][a-z0-9-]*){0,4}$/.test(c) && c.length <= 60)
      && new Set(it.output).size === it.output.length)) {
      throw new Error(file + ': "' + it.title + '" has output ' + JSON.stringify(it.output) + '; it is a list of distinct commands like ["kosmos task list"] (the command alone, no flags), or [] when checked and no output changed');
    }
  }
  if (pool.lastProd !== undefined && (typeof pool.lastProd !== 'string' || !/^\d+\.\d+\.\d+$/.test(pool.lastProd))) {
    throw new Error(file + ': lastProd must be a version like 0.7.35, not ' + JSON.stringify(pool.lastProd));
  }
  if (pool.lastProdWin !== undefined && (typeof pool.lastProdWin !== 'string' || !/^\d+\.\d+\.\d+$/.test(pool.lastProdWin))) {
    throw new Error(file + ': lastProdWin must be a version like 0.8.16, not ' + JSON.stringify(pool.lastProdWin));
  }
  for (const it of pool.items) {
    if (it.notesOnly !== undefined && it.notesOnly !== true) {
      throw new Error(file + ': "' + it.title + '" has notesOnly ' + JSON.stringify(it.notesOnly) + '; it is true or left out');
    }
    // kosmos#9829: { mac?, windows? }, each the version that shipped it to that platform's prod, written by `build`.
    if (it.shipped !== undefined) {
      const ok = it.shipped && typeof it.shipped === 'object' && !Array.isArray(it.shipped)
        && Object.keys(it.shipped).every((k) => (k === 'mac' || k === 'windows') && typeof it.shipped[k] === 'string' && (it.shipped[k] === BEFORE_STAMPS || /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(it.shipped[k])));
      if (!ok) throw new Error(file + ': "' + it.title + '" has shipped ' + JSON.stringify(it.shipped) + '; it is { "mac": "<version>", "windows": "<version>" }, either or both, each a version or "before-stamps"');
    }
  }
  // kosmos#10681: a badge is one the page draws (engine/whatsnew.js BADGES), and at most one pending item the window could
  // show (not notesOnly) carries one, as the built file may hold only one; caught here, at the pool, rather than at the cut.
  const { BADGES } = require('../engine/whatsnew');
  const badged = pool.items.filter((it) => it.badge !== undefined);
  for (const it of badged) {
    if (!BADGES.includes(it.badge)) throw new Error(file + ': "' + it.title + '" has badge ' + JSON.stringify(it.badge) + '; it is one of ' + BADGES.join(', '));
  }
  if (badged.filter((it) => it.status === 'pending' && it.notesOnly !== true).length > 1) throw new Error(file + ': more than one pending item carries a badge; the window shows one');
  // Titles are how `shown` finds what prod showed: two items with one title would be marked together.
  const seen = new Set();
  for (const it of pool.items) {
    if (seen.has(it.title)) throw new Error(file + ': the title "' + it.title + '" appears twice');
    seen.add(it.title);
  }
  return pool;
}

const newerFirst = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
  return 0;
};

/** The highlights a cut shows: pending only and never a notes-only one, by rank, newest first on a tie, at most `max`. */
function choose(pool, max) {
  return pool.items
    .filter((it) => it.status === 'pending' && it.notesOnly !== true)
    .sort((a, b) => a.rank - b.rank || newerFirst(a.since, b.since) || (a.title < b.title ? -1 : 1))
    .slice(0, max)
    .map((it) => {
      const h = { icon: it.icon, title: it.title, line: it.line };
      if (Array.isArray(it.platforms) && it.platforms.length) h.platforms = it.platforms;
      if (it.badge !== undefined) h.badge = it.badge;   // kosmos#10681: the window's App Store badge
      return h;
    });
}

/**
 * The What's New <version> shipped: web/whats-new.json EXACTLY at `ref`, the cut's frozen sha, or null when the file
 * there is not for that version. Review 11: it never walks back. A later commit (HEAD, origin/main) would otherwise
 * yield main's post-freeze wording, and a highlight removed after the freeze would stay pending though prod showed it.
 * The cut refuses a frozen tree whose file is for another version (release.sh step 2b re-check), so the frozen sha
 * always qualifies.
 */
function fromHistory(version, root, ref) {
  const { execFileSync } = require('node:child_process');
  let obj;
  try {
    obj = JSON.parse(execFileSync('git', ['-C', root, 'show', ref + ':web/whats-new.json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }));
  } catch { return null; }   // no such commit, no such file there, or not JSON
  return obj && obj.version === version ? obj : null;
}

/**
 * Mark what Mac PROD version `version` showed (shownObj, its What's New) as shown, in place. { ok, marked } or
 * { ok: false, because }. Refuses, marking nothing, for another version's file, a version older than the recorded prod,
 * or a shown title the pool does not have. Shared by `shown` and the #5713 sync before a build.
 */
function markShown(pool, version, shownObj, from) {
  if (!shownObj || shownObj.version !== version || !Array.isArray(shownObj.highlights)) {
    return { ok: false, because: from + ' is not the What\'s New of ' + version + '; nothing marked' };
  }
  if (pool.lastProd && newerFirst(version, pool.lastProd) > 0) {   // > 0: lastProd is the newer of the two
    return { ok: false, because: 'the pool already records prod ' + pool.lastProd + ', newer than ' + version + '; nothing marked' };
  }
  // Every highlight prod showed must be found in the pool, or a reworded one would stay pending and show again.
  const byTitle = new Set(pool.items.map((it) => it.title));
  const unmatched = shownObj.highlights.map((h) => h.title).filter((t) => !byTitle.has(t));
  if (unmatched.length) {
    return { ok: false, because: 'these highlights of ' + version + ' are not in the pool (reworded after the build?): '
      + unmatched.map((t) => '"' + t + '"').join(', ') + '. Make the pool titles match, then run this again; nothing marked' };
  }
  const titles = new Set(shownObj.highlights.map((h) => h.title));
  let marked = 0;
  for (const it of pool.items) {
    // Review 9: the pool tracks MAC prod, and the Mac never shows a highlight tagged for other platforms only, so a
    // Mac promote leaves it pending for the platform that has not shown it yet.
    const onMac = !Array.isArray(it.platforms) || !it.platforms.length || it.platforms.includes('mac');
    if (titles.has(it.title) && it.status === 'pending' && onMac) { it.status = 'shown'; it.shownIn = version; marked++; }
  }
  pool.lastProd = version;
  return { ok: true, marked };
}

function stampCommand(pool, platform, version, commit, before) {
  const floor = pool && pool.stampsFloor && pool.stampsFloor[platform];
  return 'node tools/whats-new-pool.js stamp ' + version + ' --platform=' + platform + ' --ref=' + commit
    + (floor ? '' : before && newerFirst(version, before) < 0 ? ' --after=' + before : ' --after=<the ' + platform + ' release before it>');
}
/* Review 7: what happens to a release's notes if they are never stamped, which depends on whether the platform has
   stamps yet (engine/releasenotes.js filedUnder). Recording the release marks its window's notes shown, and since
   kosmos#9841 a shown note with no stamp files under the release that showed it once the platform has stamps. */
function neverStamped(pool, platform) {
  return pool.stampsFloor && pool.stampsFloor[platform]
    ? 'the ones still pending are filed under each later build and stamped by the next release recorded here, one release'
      + ' late or more, and the ones it marked shown file under the release that showed them (or the version each was'
      + ' written in, when that is later)'
    : 'they stay filed under the version each was written in';
}
/* Review 4: what a refusal that sends a person to record a release by hand adds, with the real version and commit; the
   release before it only when it is the very next one (otherwise a version in between may be it). */
function stampHint(pool, platform, served, unread) {
  const last = platform === 'windows' ? pool.lastProdWin : pool.lastProd;
  return '. Once ' + served.version + ' is recorded by hand' + (unread ? ' and that commit is fetched' : '') + ', stamp its notes: '
    + stampCommand(pool, platform, served.version, served.commit, last && nextPatch(last, served.version) ? last : null)
    + (unread ? ' (if it can never be fetched, ' + neverStamped(pool, platform) + ')' : '');   // review 5
}
function stampWords(st, version, where) {
  const names = (list) => list.map((t) => JSON.stringify(t)).join(', ');
  return st.stamped + ' note(s) stamped as shipped in ' + version + (where || '')
    + (st.legacy ? ' (and ' + st.legacy + ' older note(s) marked as shipped before the stamps began)' : '')
    /* Review 5: named, so a wrong --ref, --after or first-stamp guess can be seen and its "shipped" corrected by hand.
       Review 7: every one, except the marked notes already shown (only counted: a release before the stamps showed
       them, so they shipped by then); the marked notes never shown are the ones a person may need to move. */
    + (st.stampedTitles && st.stampedTitles.length ? '; stamped: ' + names(st.stampedTitles) : '')
    + (st.earlierTitles && st.earlierTitles.length ? '; stamped as shipped in the release that showed them (or the version each was written in, when that is later): ' + names(st.earlierTitles) : '')
    + (st.legacyTitles && st.legacyTitles.length ? '; marked older and never shown (check these): ' + names(st.legacyTitles) : '')
    + (st.missing && st.missing.length ? '; carried by ' + version + ' but not in the pool now (renamed or removed), so not stamped: ' + names(st.missing) : '')
    // kosmos#9859: named, since each needs a hand stamp.
    + (st.ambiguous && st.ambiguous.length ? '; carried under a title that is not one note\'s alone, or by a note edited since (duplicated,'
      + ' reused after a rename, or its since or line changed), so which note shipped cannot be told and the ones with no stamp'
      + ' were left (the note that shipped may now have another title). Set "shipped" on the right one in'
      + ' release/whats-new-pool.json by hand; until then a pending one files under every later build' + (where || '')
      + ' and may be stamped a release late: ' + names(st.ambiguous) : '')
    + (st.olderReworded && st.olderReworded.length ? '; written before the stamps began and reworded since, so not marked older:'
      + ' if each is the same note reworded, set its "shipped" to "before-stamps" by hand, or a pending one files'
      + ' under every later build' + (where || '') + ': ' + names(st.olderReworded) : '')
    + (st.held && st.held.length ? '; its title was carried by ' + version + ' but the note is held now, so not stamped (the first'
      + ' release that carries it after it is released will be stamped on it, late): ' + names(st.held) : '');
}
/* kosmos#9841: a commit sha or a unique prefix of one (7 to 40 hex characters, as a manifest may name it), never a name,
   resolved to the full sha. `need` says what it must be, for the refusal. -> { full } or { problem } */
function resolveSha(ref, root, need) {
  ref = String(ref).toLowerCase();   // review 2: a pasted sha may be upper case
  if (/^[0-9a-f]{1,6}$/.test(ref)) return { problem: ref + ' is too short: --ref must be ' + need + ' (7 to 40 hex characters)' };   // review 6
  if (!/^[0-9a-f]{7,40}$/.test(ref)) return { problem: '--ref must be ' + need + ' (7 to 40 hex characters), not a branch or a name' };
  const git = (args) => {
    try {
      return require('node:child_process').execFileSync('git', ['-C', root].concat(args),
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) }).trim();
    } catch { return null; }
  };
  const full = git(['rev-parse', '--verify', '--quiet', ref + '^{commit}']);
  // Review 4: a branch or tag with a hex name wins over a sha prefix in rev-parse; what it names must start with ref.
  if (full && !full.startsWith(ref)) {
    // Review 6: an annotated tag's own sha peels to its commit; say so rather than "give more of the sha".
    // Review 7: only when ref is the tag object's own sha; a hex-NAMED annotated tag is a name (the refusal below).
    const tagObj = git(['rev-parse', '--verify', '--quiet', ref + '^{tag}']);
    if (tagObj && tagObj.startsWith(ref)) return { problem: ref + ' is a tag object, not a commit: give the commit it points at, ' + full };
    return { problem: ref + ' is the name of a branch or tag (it points at ' + full.slice(0, 12) + '), not a commit sha: give more of the sha' };
  }
  if (full) return { full };
  const type = git(['cat-file', '-t', ref]);
  if (type) return { problem: ref + ' is a ' + type + ', not a commit: give ' + need };   // review 4: not "fetch it"
  return { problem: ref + ' is not a commit this checkout has (fetch it, or give more of the sha if it is ambiguous)' };
}
/* Why `ref` cannot be taken as the commit `version` was built from on `platform`, or { full } (the resolved sha) when it can. A later main
   commit would stamp notes written after the cut, which files them early (review 5), and git alone cannot tell
   (review 6: main keeps reading V until the next bump, and a build is cut from main some commits past its bump). So:
   a sha (7 to 40 hex characters, as short as a manifest may name it, kosmos#9841) that resolves to a commit, which is
   then used resolved everywhere; while prod serves V, the commit its manifest names; prod must be readable to say which
   (review 7: a silent skip let a wrong ref through on a network failure); and package.json at it names V. */
function buildRefProblem(platform, version, ref, root) {   // -> { problem } or { full }, the resolved sha (kosmos#9841)
  const r = resolveSha(ref, root, 'the commit ' + version + ' was built from (its manifest\'s app.commit)');
  if (r.problem) return r;
  const full = r.full;
  const servedNow = platform === 'windows' ? servedWinProd() : servedProd();
  if (!servedNow || !servedNow.ok) return { problem: platform + ' prod could not be read (' + ((servedNow && servedNow.because) || 'no answer') + '), so ' + ref + ' cannot be checked as the build of ' + version + '; run it again when prod answers' };
  if (servedNow.version === version && !full.startsWith(servedNow.commit)) return { problem: platform + ' prod serves ' + version + ' built from ' + servedNow.commit + ', not ' + ref + ': give that commit' };
  let refVersion = null;
  try {
    refVersion = JSON.parse(require('node:child_process').execFileSync('git', ['-C', root, 'show', full + ':package.json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) })).version;
  } catch { refVersion = null; }
  if (refVersion === version) return { full };
  return { problem: refVersion ? 'package.json at ' + ref + ' says ' + refVersion + ', not ' + version + ': give the commit ' + version + ' was built from'
    : 'package.json at ' + ref + ' could not be read (fetch that commit), so it cannot be checked as the build of ' + version };
}
/* kosmos#9829 item 5: which release shipped each note. When `build` records that a platform's prod serves `version`, cut
   from `commit`, the pool AS IT WAS AT THAT COMMIT lists exactly the items that build carried: each of those for this
   platform with no stamp yet gets shipped[platform] = version. Written once and never moved, so a note's release does
   not change from one build to the next (feedback-9829 review 1). Best-effort: a pool this checkout cannot read at that
   commit stamps nothing and says so; those items then read as unstamped (engine/releasenotes.js).
   The first stamp (reviews 3 and 4): pool.stampsFloor[platform] is set ONCE, at the first stamp on that platform, to
   `before` (that platform's last recorded release before this one), and each carried note written before it is marked
   "before-stamps" (it shipped in a release that predates the stamps; it files under since). After that every carried
   note with no stamp is this release's, whatever its since, except a note shown in an earlier release: it is stamped
   as filedUnder files it (kosmos#9841: the newer of shownIn and since, or, shown at or before the floor, since or
   before-stamps), so a stamp never moves a note later. Never a held note, or one whose title another of this platform's
   notes has or whose since or line changed since the build's commit, except a note shown here in an earlier release,
   which is stamped from its own shown record (kosmos#9859: which shipped cannot be told; named instead). With no floor and no
   earlier release, nothing is stamped. The titles marked, stamped and carried-but-missing are listed in the note
   (review 5), so a wrong guess can be seen and corrected by hand. -> { stamped, legacy, stampedTitles, legacyTitles, earlierTitles, missing, ambiguous, held, olderReworded } or { stamped: 0, note } */
function stampShipped(pool, platform, version, root, commit, before) {
  const had = pool.stampsFloor && pool.stampsFloor[platform];
  const floor = had || before;
  if (!floor) {
    /* Review 6: with no earlier release there is no --after to give, so no command: the notes stay filed under the
       version each was written in, and the next release recorded on this platform starts the stamps. */
    return { stamped: 0, note: 'no earlier ' + platform + ' release is recorded, so no note was stamped as shipped in ' + version
      + ': they stay filed under the version each was written in, and the next ' + platform + ' release recorded here starts the stamps' };
  }
  if (!had && newerFirst(version, floor) >= 0) {
    return { stamped: 0, note: 'the release before ' + version + ' is not known (the pool records ' + floor + '), so no note was stamped as shipped in it: '
      + stampCommand(pool, platform, version, commit, null) };
  }
  let then;
  try {
    then = JSON.parse(require('node:child_process').execFileSync('git', ['-C', root, 'show', commit + ':release/whats-new-pool.json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20, timeout: 60000,
        env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) }));
  } catch { then = null; }
  /* Review 1: exactly what that build's notes held (engine/releasenotes.notesFor at that commit: nothing held, nothing
     newer than it, this platform's only), not every title in the file. */
  let carried = null;
  try { if (then && Array.isArray(then.items)) carried = new Set(require('../engine/releasenotes').notesFor(then, version, platform).map((n) => n.title)); } catch { carried = null; }
  if (!carried) {
    return { stamped: 0, note: 'the pool at ' + commit + ' could not be read, so no note was stamped as shipped in ' + version
      + '. Its notes read as older than they are until it is: fetch that commit, then ' + stampCommand(pool, platform, version, commit, before)
      + ' (if that commit can never be fetched, ' + neverStamped(pool, platform) + ')' };
  }
  let stamped = 0, legacy = 0;
  const stampedTitles = [], legacyTitles = [], earlierTitles = [], ambiguous = [];
  const now = new Set(pool.items.map((it) => it.title));
  /* kosmos#9859: carried is a set of TITLES. A title is only proof of which note shipped when one note of this platform
     has it, in the pool now AND at the build's commit, and it is the same note as far as the pool can show: the same
     since and the same line (review 2: nothing enforces either, so this is a heuristic, not proof; a reworded note is
     left for a hand stamp, which is late, never early). Otherwise (a duplicate, a title reused by a new note after a
     rename, or a note edited since) which shipped cannot be told, so it is not stamped here and is named for a hand
     edit: late is tolerated, early is not. readPool
     already refuses a title twice in today's pool (the "appears twice" check); the pool at the commit was never read
     through it, and stampShipped is called with pools built in memory too, so both are counted here, per platform. */
  const onPlatform = (it) => it && (!Array.isArray(it.platforms) || !it.platforms.length || it.platforms.includes(platform));
  const dupTitles = new Set(), thenNote = new Map();
  for (const list of [pool.items, then.items]) {
    const seen = new Set();
    for (const it of list) {
      if (!onPlatform(it)) continue;
      if (seen.has(it.title)) dupTitles.add(it.title);
      seen.add(it.title);
    }
  }
  for (const it of then.items) if (onPlatform(it) && carried.has(it.title)) thenNote.set(it.title, it);
  const same = (it) => { const t = thenNote.get(it.title); return !!t && t.since === it.since && (t.line || '') === (it.line || ''); };
  /* Review 4: a note shown on THIS platform in a release OLDER than this one is stamped below from its own shown record
     (with shownIn, or since when that is later: the release that showed it carried it), never with this version, so a
     reworded one needs no identity check. Review 5: only then. Shown in this release or a later one, it would be
     stamped with this version, which only the title match vouches for, so it needs the same-note check like any
     other. A duplicate title always does, since marking it shown matched by title. */
  const shownHere = (it) => it.status === 'shown' && (platform === 'windows') === windowsOnly(it) && !!it.shownIn
    && newerFirst(it.shownIn, version) > 0;
  const held = [], olderReworded = [];
  const missing = [...carried].filter((t) => !now.has(t));   // review 5: renamed or removed since that commit
  for (const it of pool.items) {
    /* kosmos#9841 review 4: carried is this platform's notes at the build's commit; this skips a note retagged away from
       the platform since then, which no build of it reads now, so it is neither stamped nor counted as stamped. */
    const tags = Array.isArray(it.platforms) && it.platforms.length ? it.platforms : null;
    if (tags && !tags.includes(platform)) continue;
    if (!carried.has(it.title) || (it.shipped && it.shipped[platform])) continue;
    /* kosmos#9859: carried then, held now: it files under nothing while held, and is stamped by the first release that
       carries it once released (late, tolerated). Named, ahead of every other check, so it is never listed twice. */
    if (it.status !== 'shown' && it.status !== 'pending') { held.push(it.title); continue; }
    if (dupTitles.has(it.title) || (!shownHere(it) && !same(it))) {
      /* Review 3: on the first stamp, a note written before the floor whose since is unchanged and only its line differs
         would have been marked before-stamps; named apart, with that value, or the floor makes it file under every
         later build. (A note shown here never reaches this: it took the line above's exception.) */
      const t = thenNote.get(it.title);
      if (!had && !dupTitles.has(it.title) && t && t.since === it.since && newerFirst(it.since, floor) > 0) olderReworded.push(it.title);
      else if (!ambiguous.includes(it.title)) ambiguous.push(it.title);
      continue;
    }
    /* Past here a note is either shown here in an older release (stamped from that record below, never with this
       version) or the carried note itself (same since and line, which notesFor only carried with a since not newer
       than this release), so no since check is needed. */
    /* Review 4: only the FIRST stamp needs the floor. A carried note written before it shipped in a release that
       predates the stamps: it is marked so, once, and files under since. After that every carried note with no stamp
       is this release's, whatever its since (a note merged after a cut can carry any since). */
    if (!had && newerFirst(it.since, floor) > 0) { it.shipped = Object.assign({}, it.shipped, { [platform]: BEFORE_STAMPS }); legacy++; if (it.status !== 'shown') legacyTitles.push(it.title); continue; }
    /* Review 2: shown on this platform in an earlier release (shown is the Mac's record, except for a Windows-only
       item), so it shipped no later than that: a stamp of this version would be late. Review 7: it is stamped with the
       release that showed it, not left to since, which can be older than any release that carried it (a release
       recorded without a stamp in between). A release only shows what it carries, so that is never early (and never
       before since: kosmos#9841 review 3), unless the note's platform tags changed after it was shown (review 7). */
    if (it.status === 'shown' && (platform === 'windows') === windowsOnly(it) && it.shownIn && newerFirst(it.shownIn, version) > 0) {
      // kosmos#9841 review 3: never before it was written (a window can trail a version bump), as filedUnder files it.
      const shipped = newerFirst(it.shownIn, it.since) > 0 ? it.since : it.shownIn;   // since newer than shownIn: since
      /* Review 6: shown at or before the floor, filedUnder keeps since (shownIn trails shipping in the old history), so
         the stamp must too, or it would move the note later: since itself, or before-stamps when since is not newer. */
      if (had && newerFirst(floor, it.shownIn) <= 0) {   // only once a floor exists; the first stamp takes the line below
        // Review 7: named with the others stamped earlier, so the message lists every note it stamped.
        if (newerFirst(floor, it.since) > 0) { it.shipped = Object.assign({}, it.shipped, { [platform]: it.since }); earlierTitles.push(it.title); }
        else { it.shipped = Object.assign({}, it.shipped, { [platform]: BEFORE_STAMPS }); legacy++; }
        continue;
      }
      it.shipped = Object.assign({}, it.shipped, { [platform]: shipped }); earlierTitles.push(it.title); continue;
    }
    it.shipped = Object.assign({}, it.shipped, { [platform]: version });
    stamped++; stampedTitles.push(it.title);
  }
  if (!had) pool.stampsFloor = Object.assign({}, pool.stampsFloor, { [platform]: floor });
  return { stamped, legacy, stampedTitles, legacyTitles, earlierTitles, missing, ambiguous, held, olderReworded };
}

function writePool(pool, poolFile) {
  // Temp file then rename: a crash mid-write must not truncate the only record of what prod showed.
  const tmpFile = poolFile + '.tmp-' + process.pid;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(pool, null, 2) + '\n');
    fs.renameSync(tmpFile, poolFile);
  } finally { fs.rmSync(tmpFile, { force: true }); }
}

/* #5713: what Mac PROD serves, read from the site itself: the prod pointer names the version and its manifest, and
   the manifest names the app commit that build was cut from (the cut's frozen sha). KOSMOS_PROD_POINTER_URL points
   elsewhere for a test (curl reads file:// too). { ok, version, commit } or { ok: false, because }. */
const PROD_POINTER_URL = 'https://installkosmos.com/dist/latest.json';
const fetchJson = (u) => JSON.parse(require('node:child_process').execFileSync('curl', ['-sfL', '--max-time', '20', u],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 }));
/* The prod pointer alone: { ok, version, manifest, url } (review 3: prod-check needs only the version). */
function servedPointer(env = process.env) {
  const url = env.KOSMOS_PROD_POINTER_URL || PROD_POINTER_URL;
  let ptr;
  try { ptr = fetchJson(url); } catch { return { ok: false, because: 'could not read what prod serves (' + url + ')' }; }
  if (!ptr || typeof ptr.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(ptr.version)) {
    return { ok: false, because: 'the prod pointer (' + url + ') names no version we can read' };
  }
  return { ok: true, version: ptr.version, manifest: ptr.manifest, url };
}
function servedProd(env = process.env) {
  const p = servedPointer(env);
  if (!p.ok) return p;
  const ptr = p, url = p.url, get = fetchJson;
  if (typeof ptr.manifest !== 'string' || !/^[A-Za-z0-9._-]+$/.test(ptr.manifest) || /\.\./.test(ptr.manifest)) {
    return { ok: false, because: 'the prod pointer (' + url + ') names no manifest we can read' };
  }
  const mUrl = url.replace(/[^/]*$/, '') + ptr.manifest;
  let man;
  try { man = get(mUrl); } catch { return { ok: false, because: 'could not read prod\'s manifest (' + mUrl + ')' }; }
  const commit = man && man.app && typeof man.app.commit === 'string' && /^[0-9a-f]{7,40}$/.test(man.app.commit) ? man.app.commit : null;
  if (!commit) return { ok: false, because: 'prod\'s manifest (' + mUrl + ') names no app commit' };
  // Review 3: a build from a dirty tree is not exactly its commit, so what it showed cannot be read from history.
  if (man.app.dirty === true) return { ok: false, because: 'prod\'s manifest (' + mUrl + ') says its build was made from a changed tree, so its commit is not what shipped' };
  return { ok: true, version: ptr.version, commit };
}

/* #5713: before a build, bring the pool up to what Mac PROD has shown, so a promote needs no hand step: if prod serves a
   version newer than the pool's lastProd, its highlights (read at that build's own commit) are marked shown and the
   pool is written. Refuses, writing nothing, when that cannot be done exactly. { ok, note } or { ok: false, because }. */
/* Review 3: is b the very next patch after a (no version can sit between them)? */
function nextPatch(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  return x[0] === y[0] && x[1] === y[1] && y[2] === x[2] + 1;
}

/* What version `version` showed, read at `commit`: its own What's New there, or (review 3 of #5713) another version's
   file whose "also" lists it, as the cut's check accepts. null when neither. Shared by the Mac and Windows syncs. */
function shownAt(version, root, commit) {
  const own = fromHistory(version, root, commit);
  if (own) return own;
  try {
    const f = JSON.parse(require('node:child_process').execFileSync('git', ['-C', root, 'show', commit + ':web/whats-new.json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }));
    if (f && Array.isArray(f.also) && f.also.includes(version) && Array.isArray(f.highlights)) return { version, highlights: f.highlights };
  } catch { /* no such commit or file, or not JSON */ }
  return null;
}

/* kosmos#9779: did `version`, built from `commit`, show NO What's New window at all? Read at that very commit, by the
   file's structure only (review 1: never today's engine rules, which may differ from the rules that build ran): the
   app opens its window only for a web/whats-new.json that names its version, itself or in "also". So:
   'nothing'   the commit has web/ but no web/whats-new.json, or the file does not parse, or it names another version
               and its "also" (when it is a list) does not name this one;
   'something' the file names this version and today's window rules pass it (then shownAt and markShown read it);
   'rejected'  (review 2, 3) a file that names this version but today's rules reject: the build's own rules may have
               shown it or not, so a person decides (its messages say how, either way);
   'unknown'   anything this checkout cannot answer exactly: the commit, its web/ folder or the file's bytes missing
               (a fetch, a partial clone) or a git error. Neither is ever read as 'nothing'. */
function showedAt(version, root, commit) {
  const cp = require('node:child_process');
  // Review 9: the cut's gate runs this, so a partial clone's lazy fetch must not prompt or hang it (either throws: 'unknown').
  const git = (args) => cp.execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20,
    timeout: 60000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) });
  let listed;
  try {
    git(['cat-file', '-e', commit + '^{commit}']);
    // The top level names the web folder; that folder's own listing names the file (a path filter lists only files).
    if (!git(['ls-tree', '--name-only', commit]).split('\n').includes('web')) return 'unknown';   // no web/ at all: not a build we can read
    listed = git(['ls-tree', '--name-only', commit, 'web/']).split('\n');
  } catch { return 'unknown'; }
  if (!listed.includes('web/whats-new.json')) return 'nothing';
  let text;
  try { text = git(['show', commit + ':web/whats-new.json']); } catch { return 'unknown'; }
  let obj;
  try { obj = JSON.parse(text); } catch { return 'nothing'; }   // the app cannot draw a file it cannot parse
  if (!obj || typeof obj !== 'object') return 'nothing';
  if (obj.version !== version && !(Array.isArray(obj.also) && obj.also.includes(version))) return 'nothing';
  return require('../engine/whatsnew').problems(obj, version).length ? 'rejected' : 'something';
}

/* kosmos#9779 review 3: what to do when the file at prod's commit names it but today's rules reject it: whether it showed
   cannot be told here, so both ways forward are named, the one for "it showed" first. */
function rejectedWords(family, served) {
  const head = family + ' serves ' + served.version + ' (built from ' + served.commit + '), and the What\'s New there names it, but today\'s window rules reject it,'
    + ' so whether that build showed it cannot be told here. ';
  // Review 4: `shown` moves the Mac record (lastProd), so it is never the way forward for Windows.
  if (family !== 'prod') {
    return head + 'If it showed its window, set its Windows-only lines in release/whats-new-pool.json to "status": "shown", "shownIn": "' + served.version
      + '" by hand; either way, set "lastProdWin": "' + served.version + '" by hand and commit it';
  }
  return head + 'If it showed its window, record it with node tools/whats-new-pool.js shown ' + served.version + ' --promoted --from-history --ref=' + served.commit
    + ' (when that file names ' + served.version + ' only in "also", mark its lines that are not Windows-only shown by hand and set "lastProd" instead)'
    + '; ONLY if it showed none, shown ' + served.version + ' --promoted --none';
}

function syncWithProd(pool, poolFile, env = process.env, root = ROOT) {
  // Review 3: the version first; the manifest (and its commit) only when there is something to record.
  const ptr = servedPointer(env);
  if (!ptr.ok) return { ok: false, because: ptr.because + '. Build again when the site answers, or pass --offline (the cut\'s prod-check then holds it until the pool is current)' };
  if (pool.lastProd && newerFirst(ptr.version, pool.lastProd) >= 0) {
    return { ok: true, note: 'prod serves ' + ptr.version + '; the pool already records prod ' + pool.lastProd };
  }
  const served = servedProd(env);
  if (!served.ok) return { ok: false, because: served.because + '. Build again when the site answers, or pass --offline (the cut\'s prod-check then holds it until the pool is current)' };
  const showed = showedAt(served.version, root, served.commit);
  const obj = showed === 'something' ? shownAt(served.version, root, served.commit) : null;
  if (showed === 'rejected') return { ok: false, because: rejectedWords('prod', served) + stampHint(pool, 'mac', served) };
  if (showed === 'unknown') {
    return { ok: false, because: 'prod serves ' + served.version + ' (cut from ' + served.commit + '), but this checkout cannot read that commit\'s What\'s New exactly'
      + ' (not fetched, a partial clone, or a commit with no web/ folder): git fetch, then build again. If that commit was never pushed, push it from the machine that cut ' + served.version + ' first.'
      + ' ONLY if that build cannot be read at all: if it showed no What\'s New, node tools/whats-new-pool.js shown ' + served.version + ' --promoted --none;'
      + ' if it did, set its lines that are not Windows-only shown by hand and set "lastProd": "' + served.version + '"' + stampHint(pool, 'mac', served, true) };
  }
  // Review 5: showedAt has just read this file and passed it, so only a git read failing in between lands here.
  if (!obj && showed === 'something') return { ok: false, because: 'prod serves ' + served.version + ' (cut from ' + served.commit + '), and a git read of its What\'s New there failed just now: build again' };
  const before = pool.lastProd || null;
  /* Review 10: a release that showed nothing is recorded by itself only as the very next version. Further past, a version
     in between may have shown highlights, and recording this one first would leave `shown` refusing that one. */
  if (showed === 'nothing' && !(before && nextPatch(before, served.version))) {
    return { ok: false, because: 'prod serves ' + served.version + ' (cut from ' + served.commit + '), which showed no What\'s New, but the pool records '
      + (before || 'no prod release') + ', so a version in between may have reached prod and shown highlights. Record each one that did first,'
      + ' oldest first (node tools/whats-new-pool.js shown <that version> --promoted --from-history --ref=<its commit>, or --none if it showed none),'
      + ' then build again; if none did, node tools/whats-new-pool.js shown ' + served.version + ' --promoted --none' + stampHint(pool, 'mac', served) };
  }
  // kosmos#9779: a release that showed no What's New is recorded with nothing marked, by itself (it was a hand step).
  const r = showed === 'nothing'
    ? markShown(pool, served.version, { version: served.version, highlights: [] }, 'no What\'s New')
    : markShown(pool, served.version, obj, 'the What\'s New at ' + served.commit);
  if (!r.ok) return { ok: false, because: 'prod serves ' + served.version + ', and recording what it showed failed: ' + r.because };
  const st = stampShipped(pool, 'mac', served.version, root, served.commit, before);   // kosmos#9829
  writePool(pool, poolFile);
  /* Review 1: only the version prod serves NOW can be read here; one promoted in between (two promotes before a build)
     is not, so the note says how to record it. */
  return { ok: true, wrote: served.version, note: 'prod serves ' + served.version + (showed === 'nothing'
    ? ', which showed no What\'s New (none at ' + served.commit + ' for it): recorded with nothing marked'
    : ': ' + r.marked + ' highlight(s) marked shown there')
    + (r.marked === 0 && showed !== 'nothing' ? ' (every one was already recorded, or is Windows-only)' : '')
    + ', and the pool now records it (commit release/whats-new-pool.json with the build)'
    + (st.note ? '. ' + st.note : '; ' + stampWords(st, served.version))
    // Review 5: `shown` refuses a version older than lastProd, which the pool now records, so the way is by hand.
    + (before && !nextPatch(before, served.version) ? '. If a version between ' + before + ' and ' + served.version + ' also reached prod and showed a What\'s New,'
      + ' set its lines that are not Windows-only to "status": "shown", "shownIn": "<that version>" in release/whats-new-pool.json by hand (one that showed none needs nothing).'
      + (st.stamped ? ' Notes that version carried were just stamped as shipped in ' + served.version + ', one release late; correct their "shipped" by hand' : '') : '')
    + (env.KOSMOS_PROD_POINTER_URL ? ' [prod read from ' + env.KOSMOS_PROD_POINTER_URL + ']' : '') };
}

/* kosmos#8924: what WINDOWS prod serves, so a Windows-only highlight retires itself once Windows prod has shown it
   (it used to be retired by hand). The Windows pointer, latest-win.json, has a URL beside the Mac one but redirects to R2 (another host), and names no manifest,
   so the manifest is named from its version and arch, as the Windows build names it (tools/build-kosmos-windows.sh).
   KOSMOS_PROD_WIN_POINTER_URL points elsewhere for a test; with only KOSMOS_PROD_POINTER_URL set, the Windows pointer
   is read from the same folder, so a test that fakes Mac prod never reaches the live site for Windows. */
const PROD_WIN_POINTER_URL = 'https://installkosmos.com/dist/latest-win.json';
function winPointerUrl(env = process.env) {
  if (env.KOSMOS_PROD_WIN_POINTER_URL) return env.KOSMOS_PROD_WIN_POINTER_URL;
  if (env.KOSMOS_PROD_POINTER_URL) return env.KOSMOS_PROD_POINTER_URL.replace(/[^/]*$/, '') + 'latest-win.json';
  return PROD_WIN_POINTER_URL;
}
function servedWinPointer(env = process.env) {
  const url = winPointerUrl(env);
  let ptr;
  try { ptr = fetchJson(url); } catch { return { ok: false, because: 'could not read what Windows prod serves (' + url + ')' }; }
  if (!ptr || typeof ptr.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(ptr.version)) {
    return { ok: false, because: 'the Windows prod pointer (' + url + ') names no version we can read' };
  }
  const arch = ptr.arch === undefined ? 'x64' : ptr.arch;
  if (typeof arch !== 'string' || !/^[a-z0-9]+$/.test(arch)) return { ok: false, because: 'the Windows prod pointer (' + url + ') names no arch we can read' };
  return { ok: true, version: ptr.version, arch, url };
}
function servedWinProd(env = process.env) {
  const p = servedWinPointer(env);
  if (!p.ok) return p;
  const mUrl = p.url.replace(/[^/]*$/, '') + 'kosmos-' + p.version + '-win-' + p.arch + '.manifest.json';
  let man;
  try { man = fetchJson(mUrl); } catch { return { ok: false, because: 'could not read Windows prod\'s manifest (' + mUrl + ')' }; }
  const commit = man && man.app && typeof man.app.commit === 'string' && /^[0-9a-f]{7,40}$/.test(man.app.commit) ? man.app.commit : null;
  if (!commit) return { ok: false, because: 'Windows prod\'s manifest (' + mUrl + ') names no app commit' };
  if (man.app.dirty === true) return { ok: false, because: 'Windows prod\'s manifest (' + mUrl + ') says its build was made from a changed tree, so its commit is not what shipped' };
  return { ok: true, version: p.version, commit };
}

/* kosmos#8924: tagged for Windows and not for the Mac, so only a Windows promote can show it. A line every platform
   shows stays recorded by the Mac promote, as before. */
const windowsOnly = (it) => Array.isArray(it.platforms) && it.platforms.includes('windows') && !it.platforms.includes('mac');

/**
 * kosmos#8924: mark the Windows-only highlights Windows prod version `version` showed (shownObj, its What's New) as
 * shown, in place, and record it as lastProdWin. { ok, marked } or { ok: false, because }. A Windows-only highlight of
 * that window the pool does not have refuses, as markShown does for the Mac, so a reworded one cannot show again.
 */
function markShownWin(pool, version, shownObj, from) {
  if (!shownObj || shownObj.version !== version || !Array.isArray(shownObj.highlights)) {
    return { ok: false, because: from + ' is not the What\'s New of ' + version + '; nothing marked' };
  }
  if (pool.lastProdWin && newerFirst(version, pool.lastProdWin) > 0) {
    return { ok: false, because: 'the pool already records Windows prod ' + pool.lastProdWin + ', newer than ' + version + '; nothing marked' };
  }
  const byTitle = new Set(pool.items.map((it) => it.title));
  const unmatched = shownObj.highlights.filter((h) => windowsOnly(h)).map((h) => h.title).filter((t) => !byTitle.has(t));
  if (unmatched.length) {
    return { ok: false, because: 'these Windows-only highlights of ' + version + ' are not in the pool (reworded after the build?): '
      + unmatched.map((t) => '"' + t + '"').join(', ') + '. Make the pool titles match, then run this again; nothing marked' };
  }
  const titles = new Set(shownObj.highlights.map((h) => h.title));
  let marked = 0;
  for (const it of pool.items) {
    if (titles.has(it.title) && it.status === 'pending' && windowsOnly(it)) { it.status = 'shown'; it.shownIn = version; marked++; }
  }
  pool.lastProdWin = version;
  return { ok: true, marked };
}

/* kosmos#8924: the Windows half of #5713's sync, run by build after the Mac half. The same refusals: what Windows prod
   served must be read exactly, or nothing is written. */
function syncWithWinProd(pool, poolFile, env = process.env, root = ROOT) {
  const ptr = servedWinPointer(env);
  if (!ptr.ok) return { ok: false, because: ptr.because + '. Build again when the site answers, or pass --offline (the cut\'s prod-check then holds it until the pool is current)' };
  if (pool.lastProdWin && newerFirst(ptr.version, pool.lastProdWin) >= 0) {
    return { ok: true, note: 'Windows prod serves ' + ptr.version + '; the pool already records Windows prod ' + pool.lastProdWin };
  }
  const served = servedWinProd(env);
  if (!served.ok) return { ok: false, because: served.because + '. Build again when the site answers, or pass --offline (the cut\'s prod-check then holds it until the pool is current).'
    + ' A manifest that names no app commit, or a dirty one, does not change by building again: ONLY if that Windows release cannot be read at all,'
    + ' set "lastProdWin": "' + ptr.version + '" in release/whats-new-pool.json by hand and commit it, and retire its Windows-only lines by hand' };
  const showed = showedAt(served.version, root, served.commit);
  const obj = showed === 'something' ? shownAt(served.version, root, served.commit) : null;
  if (showed === 'rejected') return { ok: false, because: rejectedWords('Windows prod', served) + stampHint(pool, 'windows', served) };
  if (!obj && showed === 'something') return { ok: false, because: 'Windows prod serves ' + served.version + ' (built from ' + served.commit + '), and a git read of its What\'s New there failed just now: build again' };
  if (showed === 'unknown') {
    return { ok: false, because: 'Windows prod serves ' + served.version + ' (built from ' + served.commit + '), but this checkout cannot read that commit\'s What\'s New exactly (not fetched, or a partial clone). It may be on a Windows release branch that was never pushed: push it, git fetch, then build again.'
      + ' ONLY if that Windows release cannot be read at all, set "lastProdWin": "' + served.version + '" in release/whats-new-pool.json by hand and commit it, and retire its Windows-only lines by hand (nothing else records a Windows release)' + stampHint(pool, 'windows', served, true) };
  }
  const before = pool.lastProdWin || null;
  // Review 10: as on the Mac, a Windows release that showed nothing is recorded by itself only as the very next version.
  if (showed === 'nothing' && !(before && nextPatch(before, served.version))) {
    return { ok: false, because: 'Windows prod serves ' + served.version + ' (built from ' + served.commit + '), which showed no What\'s New, but the pool records '
      + (before ? 'Windows prod ' + before : 'no Windows prod release') + ', so a Windows version in between may have shown Windows-only highlights.'
      + ' Set the Windows-only lines each one showed to "status": "shown", "shownIn": "<that version>" in release/whats-new-pool.json by hand,'
      + ' then set "lastProdWin": "' + served.version + '" by hand and commit it' + stampHint(pool, 'windows', served) };
  }
  // kosmos#9779: a Windows release that showed no What's New moves lastProdWin with nothing marked, by itself.
  const r = markShownWin(pool, served.version, showed === 'nothing' ? { version: served.version, highlights: [] } : obj,
    showed === 'nothing' ? 'no What\'s New' : 'the What\'s New at ' + served.commit);
  if (!r.ok) return { ok: false, because: 'Windows prod serves ' + served.version + ', and recording what it showed failed: ' + r.because };
  const st = stampShipped(pool, 'windows', served.version, root, served.commit, before);   // kosmos#9829
  writePool(pool, poolFile);
  /* Review 3: only the version Windows prod serves NOW can be read here, as on the Mac (#5713 review 1), so a
     Windows-only line shown only by a version promoted in between is not seen; the note says so. */
  return { ok: true, wrote: served.version, note: 'Windows prod serves ' + served.version + (showed === 'nothing'
    ? ', which showed no What\'s New (none at ' + served.commit + ' for it): recorded with nothing marked'
    : ': ' + r.marked + ' Windows-only highlight(s) marked shown there') + ', and the pool now records it'
    + (st.note ? '. ' + st.note : '; ' + stampWords(st, served.version, ' on Windows'))
    + (before && !nextPatch(before, served.version) ? '. If a Windows version between ' + before + ' and ' + served.version + ' also reached Windows prod, set the Windows-only lines its window showed to "status": "shown", "shownIn": "<that version>" by hand'
      + (st.stamped ? '. Notes that version carried were just stamped as shipped in ' + served.version + ' on Windows, one release late; correct their "shipped" by hand' : '') : '')   // review 5
    + (env.KOSMOS_PROD_WIN_POINTER_URL || env.KOSMOS_PROD_POINTER_URL ? ' [Windows prod read from ' + winPointerUrl(env) + ']' : '') };
}

function opt(args, name, dflt) {
  const a = args.find((x) => x.startsWith('--' + name + '='));
  return a ? a.slice(name.length + 3) : dflt;
}

/* #5713 review 1, kosmos#9779: the body of `prod-check`, with the history root and the environment given (a test reads
   its own repo). Returns the exit code; writes its answer to stdout and stderr. */
function prodCheck(pool, env = process.env, root = ROOT) {
  const served = servedPointer(env);   // review 3: the version first; a manifest only for the next-patch case below
  if (!served.ok) { process.stderr.write(served.because + '\n'); return 4; }
  /* kosmos#9779: prod one version ahead of the pool, where that release showed NO What's New (read at its own commit),
     has nothing to record that could show again: it is not a reason to stop the cut (the next build records it).
     Only the very next version, so a release in between that did show something is never passed over. */
  // Review 7: { commit } when it passes, else { why } (or null when it is not the next version at all), so the stop says why.
  const showedNothing = (last, ptrVersion, read) => {
    if (!last) return null;
    // Review 11: say so, since build then refuses a release that showed nothing (it names what to record by hand).
    if (!nextPatch(last, ptrVersion)) return { why: 'more than one version past the pool: if it showed no What\'s New, build names what to record by hand' };
    const at = read();
    if (!at.ok) return { why: at.because };
    if (at.version !== ptrVersion) return { why: 'prod changed while it was read (' + ptrVersion + ', then ' + at.version + '): cut again' };
    const s = showedAt(ptrVersion, root, at.commit);
    if (s === 'nothing') return { commit: at.commit };
    return { why: s === 'unknown' ? 'this checkout cannot read ' + at.commit + ' (git fetch, or push it from the machine that cut ' + ptrVersion + ')'
      : s === 'rejected' ? 'its What\'s New at ' + at.commit + ' names it but today\'s rules reject it (build: its message says what to do)'
      : 'it showed a What\'s New at ' + at.commit };
  };
  const why = (c) => (c && c.why ? (/^more than one/.test(c.why) ? ' (' + c.why + ')' : ' (one past the pool, but ' + c.why + ')') : '');
  const notes = [];
  let macCurrent = pool.lastProd && newerFirst(served.version, pool.lastProd) >= 0;
  let macPast = null;
  if (!macCurrent) {
    macPast = showedNothing(pool.lastProd, served.version, () => servedProd(env));
    if (macPast && macPast.commit) { macCurrent = true; notes.push('prod serves ' + served.version + ', one past the pool\'s ' + pool.lastProd + ', and it showed no What\'s New (none at ' + macPast.commit + ' for it): nothing to record before this cut; the next build records it'); }
  }
  if (macCurrent) {
    // kosmos#8924: Windows prod too, read the same way: a Windows promote since the last build is a rebuild as well.
    const win = servedWinPointer(env);
    if (!win.ok) { for (const n of notes) process.stdout.write(n + '\n'); process.stderr.write(win.because + '\n'); return 4; }
    let winPast = null;
    let winCurrent = !!pool.lastProdWin && newerFirst(win.version, pool.lastProdWin) >= 0;
    if (!winCurrent) {
      winPast = showedNothing(pool.lastProdWin, win.version, () => servedWinProd(env));
      if (winPast && winPast.commit) { winCurrent = true; notes.push('Windows prod serves ' + win.version + ', one past the pool\'s ' + pool.lastProdWin + ', and it showed no What\'s New (none at ' + winPast.commit + ' for it): nothing to record before this cut; the next build records it'); }
    }
    if (!winCurrent) {
      for (const n of notes) process.stdout.write(n + '\n');   // review 7: the Mac half's note, even when Windows stops
      process.stderr.write('Windows prod serves ' + win.version + ' but the pool records ' + (pool.lastProdWin ? 'Windows prod ' + pool.lastProdWin : 'no Windows prod release')
        + ': its Windows-only highlights are not recorded as shown, so this What\'s New may show them again. Run node tools/whats-new-pool.js build <version> and commit'
        + ' release/whats-new-pool.json and web/whats-new.json to main, then cut again' + why(winPast) + '\n');
      return 3;
    }
    process.stdout.write('the pool records prod ' + pool.lastProd + '; prod serves ' + served.version + '; the pool records Windows prod ' + pool.lastProdWin + '; Windows prod serves ' + win.version + '\n');
    for (const n of notes) process.stdout.write(n + '\n');
    return 0;
  }
  process.stderr.write('prod serves ' + served.version + ' but the pool records ' + (pool.lastProd || 'no prod release') + ': its highlights are not'
    + ' recorded as shown, so this What\'s New may show them again. Run node tools/whats-new-pool.js build <version> and commit'
    + ' release/whats-new-pool.json and web/whats-new.json to main, then cut again' + why(macPast) + '\n');
  return 3;
}

function main(argv, root = ROOT) {   // root: the checkout whose git history `stamp` and `shown --from-history` read (tests pass a temp repo)
  const whatsnew = require('../engine/whatsnew');
  // Only --name=value flags this tool knows: a typo (`--outt=`) or `--max 4` must not silently do something else.
  const unknown = argv.filter((a) => a.startsWith('--') && !/^--(max|pool|out|from|ref|platform|after)=./.test(a) && a !== '--promoted' && a !== '--from-history' && a !== '--offline' && a !== '--none');
  if (unknown.length) {
    process.stderr.write('unknown or malformed option(s): ' + unknown.join(' ') + ' (use --max=N, --pool=FILE, --out=FILE, --platform=P, --from=FILE, --from-history, --ref=COMMIT, --after=VERSION, --promoted, --offline, --none)\n');
    return 2;
  }
  const positional = argv.filter((a) => !a.startsWith('--'));
  // Review 3: each command's own flags only.
  const wrongFor = (cmd0) => (cmd0 === 'build' ? ['--promoted', '--from-history', '--none'] : cmd0 === 'shown' ? ['--offline'] : ['--promoted', '--from-history', '--none', '--offline']);
  const misplaced = wrongFor(positional[0]).filter((f) => argv.includes(f))
    .concat(!['notes', 'stamp'].includes(positional[0]) && argv.some((a) => a.startsWith('--platform=')) ? ['--platform'] : [])   // kosmos#7411
    .concat(positional[0] !== 'stamp' && argv.some((a) => a.startsWith('--after=')) ? ['--after'] : []);   // kosmos#9829
  if (misplaced.length) {
    process.stderr.write(misplaced.join(' ') + ' does not go with ' + (positional[0] || 'that') + '; nothing done\n');
    return 2;
  }
  /* kosmos#7411: `notes <version> --platform=mac|linux|windows --out=FILE` writes the release notes that build ships as
     app/release-notes.json (engine/releasenotes.js notesFor: nothing held, nothing newer than the build). Every build
     (Mac, Linux, Windows) runs it, so the app never ships the pool itself. */
  if (positional.length === 2 && positional[0] === 'notes') {
    const out = opt(argv, 'out', '');
    const platform = opt(argv, 'platform', '');
    if (!out || !platform) { process.stderr.write('notes needs --platform=mac|linux|windows and --out=FILE\n'); return 2; }
    const pool = readPool(opt(argv, 'pool', POOL));
    let notes;
    try { notes = require('../engine/releasenotes').notesFor(pool, positional[1], platform); } catch (e) { process.stderr.write(e.message + '\n'); return 2; }
    try { fs.writeFileSync(out, JSON.stringify({ version: positional[1], notes }, null, 2) + '\n'); } catch (e) { process.stderr.write('could not write ' + out + ': ' + e.message + '\n'); return 2; }
    process.stdout.write(out + ': ' + notes.length + ' release notes up to ' + positional[1] + '\n');
    return 0;
  }
  /* kosmos#9829 review 1: `stamp <version> --platform=mac|windows --ref=<that build's commit> [--after=<the release
     before it>]` stamps by hand what `build` stamps by itself, for a release recorded by hand or one whose commit build
     could not read. The same rule (stampShipped); it never moves an existing stamp, so running it twice changes nothing.
     --after is needed only before the first stamp on that platform (review 3), and only a version the pool already
     records as that platform's prod, or older, can be stamped. */
  if (positional.length === 2 && positional[0] === 'stamp') {
    const platform = opt(argv, 'platform', ''); const ref = opt(argv, 'ref', ''); const after = opt(argv, 'after', '');
    if (!['mac', 'windows'].includes(platform) || !ref || !whatsnew.VERSION_RE.test(positional[1]) || (after && !whatsnew.VERSION_RE.test(after))) {
      process.stderr.write('stamp needs <version> --platform=mac|windows --ref=<the commit that version was built from>, and --after=<the release before it on that platform> until that platform has its first stamp; nothing stamped\n');
      return 2;
    }
    const foreign = argv.filter((a) => /^--(max|out|from)=/.test(a));   // the flag-only options are refused above (wrongFor)
    if (foreign.length) { process.stderr.write(foreign.join(' ') + ' does not go with stamp; nothing stamped\n'); return 2; }
    if (after && newerFirst(positional[1], after) >= 0) { process.stderr.write('--after=' + after + ' is not older than ' + positional[1] + '; nothing stamped\n'); return 2; }   // --after the same as, or newer than, the version
    const poolFile = opt(argv, 'pool', POOL);
    const pool = readPool(poolFile);
    const recorded = platform === 'windows' ? pool.lastProdWin : pool.lastProd;
    if (!recorded || newerFirst(recorded, positional[1]) > 0) {
      process.stderr.write(positional[1] + ' is not recorded as ' + platform + ' prod (the pool records ' + (recorded || 'none') + '); record it first; nothing stamped\n');
      return 2;
    }
    const floorNow = pool.stampsFloor && pool.stampsFloor[platform];
    if (floorNow && after) { process.stderr.write(platform + ' has had stamps since ' + floorNow + ', so --after is not used; run it without --after; nothing stamped\n'); return 2; }
    if (floorNow && newerFirst(positional[1], floorNow) >= 0) { process.stderr.write(positional[1] + ' is not newer than ' + platform + '\'s stamp floor ' + floorNow + ': its notes shipped before the stamps began; nothing stamped\n'); return 2; }
    if (!floorNow && !after) {
      process.stderr.write(platform + ' has no stamp yet, so give --after=<the ' + platform + ' release before ' + positional[1] + '>; nothing stamped\n');
      return 2;
    }
    const chk = buildRefProblem(platform, positional[1], ref, root);
    if (chk.problem) { process.stderr.write(chk.problem + '; nothing stamped\n'); return 2; }
    const st = stampShipped(pool, platform, positional[1], root, chk.full, after || null);   // the resolved sha: a short one can be ambiguous as <sha>:<path>
    if (st.note) { process.stderr.write(st.note + '\n'); return 3; }
    writePool(pool, poolFile);
    process.stdout.write(stampWords(st, positional[1], ' on ' + platform) + ': commit release/whats-new-pool.json on a branch and merge it to main\n');
    return 0;
  }
  /* #5713 review 1, kosmos#8924, kosmos#9779: `prod-check` is the cut's read-only check (release.sh 1b-ii); see prodCheck. */
  if (positional.length === 1 && positional[0] === 'prod-check') return prodCheck(readPool(opt(argv, 'pool', POOL)));
  const [cmd, version] = positional;
  if (positional.length !== 2 || !['build', 'shown'].includes(cmd) || !version || !whatsnew.VERSION_RE.test(version)) {
    process.stderr.write('usage: node tools/whats-new-pool.js prod-check | notes <version> --platform=mac|linux|windows --out=<file> | stamp <version> --platform=mac|windows --ref=<commit sha> [--after=<version>, only before the first stamp on that platform] | build|shown <version like 0.7.36> [--max=5] [--pool=<file>] [--out=<file>] [--promoted] [--from-history --ref=<frozen sha> | --from=<file>]\n');
    return 2;
  }
  const poolFile = opt(argv, 'pool', POOL);
  const pool = readPool(poolFile);
  if (cmd === 'build') {
    /* #5713: first, what Mac prod has already shown leaves the eligible set (no hand step after a promote). --offline
       skips it on purpose, and says so. */
    // Review 1: usage first, so a typo never leaves a synced pool behind a refusal.
    const max = Number(opt(argv, 'max', String(whatsnew.MAX_HIGHLIGHTS)));
    if (!Number.isInteger(max) || max < 1 || max > whatsnew.MAX_HIGHLIGHTS) {
      process.stderr.write('--max must be 1 to ' + whatsnew.MAX_HIGHLIGHTS + '\n');
      return 2;
    }
    let syncNote = '';
    let synced = null;
    if (argv.includes('--offline')) syncNote = 'Built --offline: the pool was not checked against what prod serves.';
    else {
      const sync = syncWithProd(pool, poolFile, process.env, root);
      if (!sync.ok) { process.stderr.write(sync.because + '; nothing written\n'); return 3; }
      syncNote = sync.note[0].toUpperCase() + sync.note.slice(1) + '.';
      synced = sync.wrote ? 'prod ' + sync.wrote : null;   // kosmos#8924: each record carries its own label
      // kosmos#8924: then what Windows prod has shown, so a Windows-only line retires itself.
      const winSync = syncWithWinProd(pool, poolFile, process.env, root);
      if (!winSync.ok) {
        process.stderr.write(winSync.because + '; the Windows record was not written' + (synced ? ' (The pool was already updated to record ' + synced + ': commit release/whats-new-pool.json to main.) ' + syncNote : '') + '\n');   // review 5: with what the sync stamped
        return 3;
      }
      syncNote += ' ' + winSync.note[0].toUpperCase() + winSync.note.slice(1) + '.';
      if (winSync.wrote) synced = (synced ? synced + ' and ' : '') + 'Windows prod ' + winSync.wrote;   // "prod 0.8.17 and Windows prod 0.8.17", or "Windows prod 0.8.17" alone
    }
    /* Review 1: a refusal AFTER the sync wrote the pool says so, or the next build would report "already records"
       and the pool's change would never be committed. */
    const refuse = (msg, code) => {
      process.stderr.write(msg + (synced ? ' (The pool was already updated to record ' + synced + ': commit release/whats-new-pool.json to main.) ' + syncNote : '') + '\n');   // review 5: the stamp note too; no later build repeats it
      return code;
    };
    // Every pending item must be one the window can show, checked now rather than the day it reaches the top 5.
    // (Only on build: a malformed pending item must not stop `shown` recording what prod showed.)
    for (const it of pool.items.filter((i) => i.status === 'pending')) {
      const h = { icon: it.icon, title: it.title, line: it.line };
      if (Array.isArray(it.platforms) && it.platforms.length) h.platforms = it.platforms;   // as choose() does
      if (it.badge !== undefined) h.badge = it.badge;   // kosmos#10681, as choose() does
      const bad = whatsnew.problems({ version, highlights: [h] }, version);
      if (bad.length) return refuse('the pool item "' + it.title + '" is not one the window can show: ' + bad.join('; '), 3);
    }
    // A What's New is for a version AFTER the last prod release (the window shows what is new since it).
    if (pool.lastProd && newerFirst(version, pool.lastProd) >= 0) {
      return refuse(version + ' is not newer than the last PROD release the pool records (' + pool.lastProd + '); nothing written', 3);
    }
    const obj = { version, highlights: choose(pool, max) };
    const bad = whatsnew.problems(obj, version);
    // The cut also checks each platform has a highlight (release.sh --platform=mac; the Windows build --platform=windows).
    const per = whatsnew.countsByPlatform(obj);
    for (const p of whatsnew.PLATFORMS) if (!per[p]) bad.push('no highlight for ' + p + ' (every chosen one is tagged for another platform)');
    if (bad.length) return refuse('the pool cannot make a What\'s New for ' + version + ':\n' + bad.map((b) => '  - ' + b).join('\n'), 3);
    const out = opt(argv, 'out', whatsnew.FILE);
    const tmpOut = out + '.tmp-' + process.pid;
    try {
      fs.writeFileSync(tmpOut, JSON.stringify(obj, null, 2) + '\n');
      fs.renameSync(tmpOut, out);
    } finally { fs.rmSync(tmpOut, { force: true }); }
    const rel = path.relative(process.cwd(), out);
    process.stdout.write((rel.startsWith('..') ? out : rel) + ': ' + obj.highlights.length + ' highlight(s) for ' + version
      + ':\n' + obj.highlights.map((h) => '  - ' + h.title).join('\n') + '\n'
      + syncNote + '\n'
      + 'Eligible means not yet ANNOUNCED to PROD users: a prod user may already have a feature listed here (it shipped in an\n'
      + 'earlier prod build whose window did not name it) and is being told about it now, as Josh asked on #5711.\n'
      + 'Edit titles and lines in release/whats-new-pool.json and build again, never in the built file: `shown` matches by title.\n');
    return 0;
  }
  // shown: the titles this PROD version showed leave the pool's eligible set for good.
  if (!argv.includes('--promoted')) {
    process.stderr.write('shown retires highlights for good: run it only after ' + version + ' is PROMOTED to prod, and say so with'
      + ' --promoted. Nothing marked.\n');
    return 2;
  }
  /* #5713 review 2: a version that reached prod with NO What's New (cut with KOSMOS_CUT_NO_WHATS_NEW=1) has nothing to read
     anywhere, so it is recorded as prod with nothing marked, or lastProd could never pass it. */
  if (argv.includes('--none')) {
    if (argv.includes('--from-history') || opt(argv, 'from', null) !== null || opt(argv, 'ref', null) !== null) {
      process.stderr.write('--none records a prod version that showed no highlights; it takes no --from, --from-history or --ref. Nothing marked\n');
      return 2;
    }
    const before = pool.lastProd || null;   // kosmos#9829 review 3: read before markShown moves it
    const r = markShown(pool, version, { version, highlights: [] }, 'no What\'s New');
    if (!r.ok) { process.stderr.write(r.because + '\n'); return 3; }
    writePool(pool, poolFile);
    process.stdout.write('prod ' + version + ' recorded with no highlights shown. Its notes are not stamped as shipped in it: '
      + stampCommand(pool, 'mac', version, '<the commit it was built from>', before && nextPatch(before, version) ? before : null) + '\n');   // kosmos#9829
    return 0;
  }
  const fromHist = argv.includes('--from-history');
  if (fromHist && opt(argv, 'from', null) !== null) {
    process.stderr.write('give --from=<file> or --from-history, not both; nothing marked\n');
    return 2;
  }
  if (!fromHist && opt(argv, 'ref', null) !== null) {
    process.stderr.write('--ref only goes with --from-history; nothing marked\n');
    return 2;
  }
  // Review 9: HEAD is main's LATEST wording for that version, which can differ from what was cut (0.7.34 lost an item
  // after its first commit). The frozen sha is the only honest answer, so it is required, never defaulted.
  if (fromHist && opt(argv, 'ref', null) === null) {
    process.stderr.write('--from-history needs --ref=<the cut\'s frozen sha> (step 2b of the cut, or frozen_sha= in the cut box\'s'
      + ' ~/.claude/logs/cut-suite-runs.log); nothing marked\n');
    return 2;
  }
  /* kosmos#9841 review 4: the frozen sha is resolved before anything is read or marked (buildRefProblem checks it again), so a hex-named branch or
     tag cannot stand in for it. */
  let histRef = null;
  if (fromHist) {
    const r = resolveSha(opt(argv, 'ref', ''), root, 'the cut\'s frozen sha');
    if (r.problem) { process.stderr.write(r.problem + '; nothing marked\n'); return 2; }
    histRef = r.full;
  }
  const from = fromHist ? 'git history at ' + histRef : opt(argv, 'from', whatsnew.FILE);
  const shownObj = fromHist ? fromHistory(version, root, histRef) : JSON.parse(fs.readFileSync(from, 'utf8'));
  const prevProd = pool.lastProd || null;   // read before markShown moves it
  const r = markShown(pool, version, shownObj, from);
  if (!r.ok) { process.stderr.write(r.because + '\n'); return 3; }
  const marked = r.marked;
  // kosmos#9829 review 1: a promote recorded here stamps as build's does; with --from there is no commit to read.
  /* Review 7: --ref here is the cut's frozen sha, read for its What's New; it is stamped from only when it passes the
     same check as `stamp` (a later main commit still shows V's What's New and would stamp notes written after the cut). */
  const chk = fromHist ? buildRefProblem('mac', version, histRef, root) : {};
  const refBad = chk.problem || null;
  const st = fromHist && !refBad ? stampShipped(pool, 'mac', version, root, chk.full, prevProd)
    : fromHist ? { note: 'no note was stamped as shipped in ' + version + ' (' + refBad + '): ' + stampCommand(pool, 'mac', version, '<the commit it was built from>', prevProd && nextPatch(prevProd, version) ? prevProd : null) }
    : { note: 'no note was stamped as shipped in ' + version + ' (--from names no commit): ' + stampCommand(pool, 'mac', version, '<the commit it was built from>', prevProd && nextPatch(prevProd, version) ? prevProd : null) };
  writePool(pool, poolFile);
  process.stdout.write(marked + ' highlight(s) marked shown in prod ' + version + ' (read from ' + from + ')'
    + (marked === 0 ? ': every one was already recorded (or is Windows-only)' : '')
    + (st.note ? '. ' + st.note : '; ' + stampWords(st, version)) + '\n');
  return 0;
}

if (require.main === module) {
  let code;
  try { code = main(process.argv.slice(2)); } catch (e) {
    process.stderr.write('whats-new-pool could not run: ' + ((e && e.message) || e) + '\n');
    code = 2;
  }
  process.exit(code);
}
module.exports = { main, prodCheck, showedAt, choose, readPool, newerFirst, fromHistory, markShown, stampShipped, stampWords, servedPointer, servedProd, syncWithProd, PROD_POINTER_URL, markShownWin, servedWinPointer, servedWinProd, syncWithWinProd, winPointerUrl, PROD_WIN_POINTER_URL };
