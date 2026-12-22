#!/usr/bin/env node
'use strict';
/**
 * #3955: release.sh step 1b-ii. Is web/whats-new.json the highlights for the version being cut?
 *
 *   node tools/whats-new-check.js <version> [file] [--platform=mac|windows]
 *
 * Exit 0 when it is. Exit 3 (round 13: not 1, which node itself gives any crash), with the reasons,
 * when it is missing, for another version, or not a file the window can show, or (#5224, with --platform, which
 * release.sh and the Windows build pass) it has no highlight for that platform: the cut stops before anything is
 * built or bumped, so the operator
 * writes the file (or, for a hotfix with nothing to announce, sets KOSMOS_CUT_NO_WHATS_NEW=1, which
 * release.sh handles before calling this). Exit 2 on a usage error.
 *
 * kosmos#11703: the file must also agree with the What's New pool it is built from (release/whats-new-pool.json): no
 * highlight may be one the pool says an earlier prod version already showed, or holds back. The pool is read when the file checked is
 * web/whats-new.json itself, or from --pool=<file>; a highlight the pool does not name is noted, not refused.
 */
const fs = require('node:fs');
const path = require('node:path');

const USAGE = 'usage: node tools/whats-new-check.js <version like 0.6.98> [file] [--platform=mac|windows] [--pool=<file>]\n';
const POOL = path.join(__dirname, '..', 'release', 'whats-new-pool.json');
const NOT_READY = 3;   // the file is not ready for this version (every other nonzero means the check could not run)

function main(argvIn) {
  const whatsnew = require('../engine/whatsnew');   // inside main, so a broken module is a thrown error below (exit 2)
  // #5224: --platform=mac|windows names the platform being cut; that platform must show at least one highlight.
  const flags = argvIn.filter((a) => a.startsWith('--platform='));
  const poolFlags = argvIn.filter((a) => a.startsWith('--pool='));
  const argv = argvIn.filter((a) => !a.startsWith('--platform=') && !a.startsWith('--pool='));
  if (argv.some((a) => a.startsWith('--'))) {   // e.g. "--platform windows" (no "="): never run with no platform by mistake
    process.stderr.write(USAGE);
    return 2;
  }
  const platform = flags.length ? flags[flags.length - 1].slice('--platform='.length) : null;
  if (platform !== null && !whatsnew.PLATFORMS.includes(platform)) {
    process.stderr.write('usage: --platform must be one of ' + whatsnew.PLATFORMS.join(', ') + '\n');
    return 2;
  }
  const version = argv[0];
  const file = argv[1] || whatsnew.FILE;
  const name = path.relative(process.cwd(), file) || file;   // the file actually read, in the messages
  if (!version || !whatsnew.VERSION_RE.test(version)) {
    process.stderr.write(USAGE);
    return 2;
  }
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e && e.code !== 'ENOENT') {   // round 12: a permissions or folder problem is not "missing"
      process.stderr.write(name + ' could not be read (' + e.code + ').\n');
      return 2;   // the check could not read it: not an answer about the file
    }
    process.stderr.write(name + ' is missing. Write the highlights for ' + version
      + ' (1 to 5: an icon, a short title and one line each) and commit it before cutting, or set'
      + ' KOSMOS_CUT_NO_WHATS_NEW=1 to cut with no "Kosmos has been updated" window; a Mac cut then also needs KOSMOS_CUT_NO_WHATS_NEW_WHY="<why>".\n');
    return NOT_READY;
  }
  let obj;
  try { obj = JSON.parse(raw); } catch {
    process.stderr.write(name + ' is not valid JSON.\n');
    return NOT_READY;
  }
  const bad = whatsnew.problems(obj, version);
  if (bad.length) {
    process.stderr.write(name + ' is not ready for ' + version + ':\n' + bad.map((b) => '  - ' + b).join('\n') + '\n'
      + 'Fix it and commit it before cutting, or set KOSMOS_CUT_NO_WHATS_NEW=1 to cut with no "Kosmos has been updated" window; a Mac cut then also needs KOSMOS_CUT_NO_WHATS_NEW_WHY="<why>".\n');
    return NOT_READY;
  }
  // kosmos#11703: against the pool. 8 hours on 12-21, main's 0.8.71 window kept a line the pool had marked shown in 0.8.70.
  const poolFile = poolFlags.length ? poolFlags[poolFlags.length - 1].slice('--pool='.length)
    : (path.resolve(file) === path.resolve(whatsnew.FILE) ? POOL : null);
  if (poolFile !== null) {
    const poolName = path.relative(process.cwd(), poolFile) || poolFile;
    let pool;
    try { pool = JSON.parse(fs.readFileSync(poolFile, 'utf8')); } catch (e) {
      process.stderr.write(poolName + ' could not be read as the What\'s New pool (' + ((e && e.code) || 'not valid JSON') + '), so '
        + name + ' cannot be checked against it.\n');
      return 2;
    }
    if (!pool || !Array.isArray(pool.items)) {
      process.stderr.write(poolName + ' has no items list, so ' + name + ' cannot be checked against it.\n');
      return 2;
    }
    const byTitle = new Map(pool.items.map((it) => [it.title, it]));
    const own = [obj.version, ...(Array.isArray(obj.also) ? obj.also : [])];
    const stale = [];
    for (const h of obj.highlights) {
      const it = byTitle.get(h.title);
      if (!it) process.stderr.write('note: "' + h.title + '" is not in ' + poolName + '; titles and lines are edited there, never in ' + name + '.\n');
      // A window for the very version that showed it is that version's own (0.8.70's window after 0.8.70 is promoted);
      // its "also" numbers (#4928) name the same window.
      else if (it.status === 'shown' && own.includes(it.shownIn)) continue;
      else if (it.status !== 'pending') stale.push('"' + h.title + '" is ' + it.status + (it.shownIn ? ' (shown in ' + it.shownIn + ')' : '') + ' in ' + poolName);
    }
    if (stale.length) {
      process.stderr.write(name + ' does not match ' + poolName + ' for ' + version + ':\n' + stale.map((b) => '  - ' + b).join('\n') + '\n'
        + 'Rebuild it from the pool (node tools/whats-new-pool.js build ' + version + ') and commit both files.\n');
      return NOT_READY;
    }
  }
  const per = whatsnew.countsByPlatform(obj);   // #5224: a Mac-only highlight is not shown on Windows
  process.stdout.write(name + ': ' + obj.highlights.length + ' highlight(s) for ' + version + ' ('
    + Object.entries(per).map(([p, c]) => p + ' ' + c).join(', ') + ')\n');
  if (platform !== null && !per[platform]) {
    process.stderr.write(name + ' has no highlight for ' + platform + ': every one is tagged for another platform, so ' + platform
      + ' would show no "Kosmos has been updated" window. Tag one for ' + platform + ', or set KOSMOS_CUT_NO_WHATS_NEW=1 to cut with none; a Mac cut then also needs KOSMOS_CUT_NO_WHATS_NEW_WHY="<why>".\n');
    return NOT_READY;
  }
  for (const [p, c] of Object.entries(per)) {
    if (!c) process.stderr.write('note: every highlight is for another platform, so ' + p + ' shows no "Kosmos has been updated" window,'
      + ' and a ' + p + ' cut of this file will stop unless a highlight is tagged for ' + p + ' or KOSMOS_CUT_NO_WHATS_NEW=1 is set.\n');
  }
  return 0;
}

if (require.main === module) {
  let code;
  try { code = main(process.argv.slice(2)); } catch (e) {
    process.stderr.write('the highlights check could not run: ' + ((e && e.message) || e) + '\n');
    code = 2;
  }
  process.exit(code);
}
module.exports = { main, NOT_READY };
