'use strict';
/**
 * kosmos#9929: the BOARD RENDERS record, defined ONCE for its writer (tools/board-render-check.js, run by
 * tools/board-render-auto.sh) and its gate (tools/board-render-verified.sh, read by promote-channel.sh).
 *
 * WHY. Every other promote gate talks HTTP (#2063's nonce redemption with curl, #9018's sign-in through the board's
 * API with fetch). A build whose page loads but whose script dies on first paint (a syntax error in web/index.html,
 * a module that 404s, a redirect loop) passes all of them. This record says a real browser opened the staged build's
 * own board and the page ran.
 *
 * WHERE: <dir>/board-render-<sha256>.json, beside the first Kosmos+ sign-in record (one directory, one rule:
 * tools/lib/plus-signin-record.js recordDir), one file per artifact sha.
 *
 * SHAPE: { version, sha256, board, at, browser, steps: [{ id, result, detail? }], result }
 *   board:   the answering board's identity header (x-kosmos-board), whose version must be the pointer's;
 *   browser: the engine and its version, as Playwright reports it ("chromium 131.0.6778.33");
 *   checker: the git commit of the checker that ran (its selectors are its own, not the build's), or null;
 *   steps:   every id in STEPS once, each 'pass' or 'fail';
 *   result:  'pass' only when every step passed.
 */
const fs = require('node:fs');
const path = require('node:path');
const plus = require('./plus-signin-record');

/* In order. `fresh`: a new browser context with no cookie opened the board's first-run address. `rendered`: the page's
   own script lifted the boot cover (#1553: in the HTML from the first frame, hidden only by revealBoot()), and no
   uncaught page error or failed same-origin request fired. `action`: one click on the first-run's Next made the page's
   own script call a sensitive route (/api/accounts) that answered 2xx, and the first-run moved on. `control`: the same
   address with JavaScript off left the cover up, so a pass above means the page ran, not that the check looked away. */
const STEPS = ['fresh', 'rendered', 'action', 'control'];
const SHA = /^[0-9a-f]{64}$/;

function recordPath(sha, env = process.env) {
  if (!SHA.test(String(sha))) throw new Error('not a sha256: ' + sha);
  return path.join(plus.recordDir(env), 'board-render-' + sha + '.json');
}

/** { ok: true } or { ok: false, why } for a record against the pointer's version and sha. */
function validate(rec, { version, sha256 }) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return { ok: false, why: 'the record is not an object' };
  if (rec.sha256 !== sha256) return { ok: false, why: 'the record names sha256 ' + rec.sha256 + ', not ' + sha256 };
  if (rec.version !== version) return { ok: false, why: 'the record names version ' + rec.version + ', not ' + version };
  if (typeof rec.at !== 'string' || Number.isNaN(Date.parse(rec.at))) return { ok: false, why: 'the record has no time' };
  if (plus.boardVersion(rec.board) !== version) return { ok: false, why: 'the record was made on a board reporting ' + JSON.stringify(rec.board) + ', not version ' + version };
  if (!Array.isArray(rec.steps)) return { ok: false, why: 'the record has no steps' };
  const seen = new Map();
  for (const s of rec.steps) {
    if (!s || !STEPS.includes(s.id)) return { ok: false, why: 'the record has an unknown step: ' + JSON.stringify(s && s.id) };
    if (seen.has(s.id)) return { ok: false, why: 'the record lists step ' + s.id + ' twice' };
    if (s.result !== 'pass' && s.result !== 'fail') return { ok: false, why: 'step ' + s.id + ' has no pass/fail result' };
    seen.set(s.id, s.result);
  }
  const missing = STEPS.filter((id) => !seen.has(id));
  if (missing.length) return { ok: false, why: 'the record is missing step(s): ' + missing.join(', ') };
  const allPass = STEPS.every((id) => seen.get(id) === 'pass');
  if (rec.result === 'pass' && !allPass) return { ok: false, why: 'the record says pass but a step failed' };
  if (rec.result !== 'pass' && rec.result !== 'fail') return { ok: false, why: 'the record result is ' + JSON.stringify(rec.result) };
  return { ok: true };
}

function write(rec, env = process.env) {
  const f = recordPath(rec.sha256, env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + '\n');
  fs.renameSync(tmp, f);
  return f;
}

module.exports = { STEPS, recordPath, validate, write };

/* CLI for the gate: `node board-render-record.js check <version> <sha256>` prints one line and exits 0 (pass) / 1
   (fail, ambiguous, or a record that exists but cannot be read) / 2 (cannot tell: no record, or bad arguments). */
if (require.main === module) {
  // An unexpected crash here measured nothing: cannot tell (2), never a refusal that reads as a measured break.
  process.on('uncaughtException', (e) => { console.log('board-render-verified: the record reader crashed (' + (e && e.message || e) + ') - cannot tell'); process.exit(2); });
  const [cmd, version, sha256] = process.argv.slice(2);
  if (cmd !== 'check' || !version || !SHA.test(String(sha256))) { console.log('board-render-verified: bad arguments - cannot tell'); process.exit(2); }
  const f = recordPath(sha256);
  let raw;
  // Only a MISSING record is "cannot tell". One that exists but cannot be read may be a FAIL: refuse (the sign-in
  // record's rule, for the same reason).
  try { raw = fs.readFileSync(f, 'utf8'); } catch (e) {
    if (!e || e.code !== 'ENOENT') { console.log('board-render-verified: the record at ' + f + ' exists but cannot be read (' + ((e && e.code) || 'unknown error') + ') - refusing'); process.exit(1); }
    console.log('board-render-verified: no record for ' + sha256 + ' at ' + f + ' - not verified (to verify, run tools/board-render-auto.sh --pointer <this pointer> on a Mac with the pinned Playwright, kosmos#9929, and copy its record here)');
    process.exit(2);
  }
  let rec;
  try { rec = JSON.parse(raw); } catch { console.log('board-render-verified: the record at ' + f + ' is not JSON - refusing'); process.exit(1); }
  const v = validate(rec, { version, sha256 });
  if (!v.ok) { console.log('board-render-verified: ambiguous record (' + v.why + ') at ' + f + ' - refusing'); process.exit(1); }
  if (rec.result !== 'pass') {
    const failed = rec.steps.filter((s) => s.result !== 'pass').map((s) => s.id + (s.detail ? ' (' + s.detail + ')' : ''));
    console.log('board-render-verified: the board did NOT render and run in a real browser on ' + version + ': ' + failed.join('; ') + ' (checker ' + (rec.checker || 'unknown') + ', ' + rec.at + ') - refusing');
    process.exit(1);
  }
  console.log('board-render-verified: a real browser opened ' + version + "'s board and its page ran (" + (rec.browser || 'browser not named') + ', checker ' + (rec.checker || 'unknown') + ', ' + rec.at + ')');
  process.exit(0);
}
