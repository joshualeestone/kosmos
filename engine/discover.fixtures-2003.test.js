'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#2003 - the discovery test-fixture set, self-verifying.
 *
 * Josh wanted "a variety of test agent markdown files that indicate things in
 * different ways", scattered by hand, "to see if Kosmos is able to pick them up
 * automatically". The whole value of the set is that EVERY fixture ships with its
 * expected outcome: without it, "Kosmos did not pick it up" cannot be told apart
 * from "Kosmos correctly ignored it".
 *
 * This test reads the SAME files a person scatters (test-support/discovery-fixtures/
 * - no second copy of the content) and runs them through the real discover.found()
 * and discover.scan(), asserting the measured outcome for each shape. So the
 * README table cannot rot silently: if discovery changes and a shape's behaviour
 * flips, this reds and names which shape.
 *
 * 🔑 THE LOAD-BEARING ASSERTION is the negative control (#7): a discovery that
 * offered every file indiscriminately would pass every other row here. #7 failing
 * to be ignored is the one that catches over-eagerness.
 *
 * 🛑 FRESH files only. #1 (the Kosmos-created / #1938 Lil-Pixel shape), #5 (the
 * #1493 hand-written lowercase-name case, named `pip` on purpose, not `lilpixel`),
 * and #6 (the Casey second-profile shape) are synthetic stand-ins - never the
 * preserved REAL files on Casey's machine (the live #1938 evidence).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FIX = path.join(__dirname, '..', 'test-support', 'discovery-fixtures');
const read = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fixtures-2003-'));
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, 'claude');
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
const CONFIG = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
const DISK = path.join(SB, 'disk');
fs.mkdirSync(path.join(CONFIG, 'projects'), { recursive: true });
fs.mkdirSync(DISK, { recursive: true });

const discover = require('./discover');

/* Place a fixture folder; `as` is the instruction filename (CLAUDE.md/AGENTS.md),
   `content` its text (null = no instruction file), `record` gives it a Claude
   session so found() reaches it (omit for the scan-only population). */
function place(name, { as = 'CLAUDE.md', content, record } = {}) {
  const dir = path.join(DISK, name);
  fs.mkdirSync(dir, { recursive: true });
  if (content != null) fs.writeFileSync(path.join(dir, as), content);
  if (record) {
    const key = name.replace(/[^A-Za-z0-9]/g, '-');
    const proj = path.join(CONFIG, 'projects', key);
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, `${key}-sess.jsonl`),
      JSON.stringify({ type: 'summary', cwd: dir }) + '\n' +
      JSON.stringify({ cwd: dir, timestamp: new Date().toISOString() }) + '\n');
  }
  return dir;
}

place('1-kosmos-created', { record: true, content: read('1-kosmos-created.md') });
place('2-current', { record: true, content: read('2-current-agent.md') });
place('3-no-file', { record: true, content: null });
place('4-codex', { record: true, as: 'AGENTS.md', content: read('4-codex-AGENTS.md') });
place('5-handwritten-lowercase', { record: true, content: read('5-handwritten-lowercase.md') });
place('6-second-profile', { content: read('6-second-profile-agent.md') }); // no record -> scan-only
place('7-not-an-agent', { record: true, content: read('7-not-an-agent.md') });
place('7b-you-are-an-expert', { record: true, content: read('7b-you-are-an-expert.md') });

const found = discover.found();
const named = new Map((found.agents || []).map((a) => [path.basename(a.dir || a.cwd || ''), a]));
const adoptable = new Set((found.adoptable || []).map((d) => path.basename((d && d.dir) || String(d))));
const scanned = new Set(((discover.scan({ roots: [{ dir: DISK, maxDepth: 6 }] }) || {}).candidates || [])
  .map((c) => path.basename(c.dir || String(c))));

test.after(() => { try { fs.rmSync(SB, { recursive: true, force: true }); } catch { /* best-effort */ } });

test('#2 the positive control is found BY NAME (if not, discovery is broken)', () => {
  assert.ok(named.has('2-current'), 'the current-format agent must be a named agent');
  assert.equal(named.get('2-current').name, 'Fixture Nova');
});

test('#1 a Kosmos-created file is found as a NAMED agent, NOT adoptable (#1938 stands)', () => {
  // It has a readable bold name, so it is a NAMED agent (found().agents), NEVER in the
  // adoptable set - consistent with #1938 (a cleanly-named agent is never adoptable). The
  // kosmos:* markers do NOT change that classification. `already` flags whether it is
  // currently running (the runtime roster); what the adopt UI does with a found-but-not-
  // running named agent is a separate flow this set does NOT measure - so this is not an
  // adoptable-set re-offer, and does not refute #1938.
  assert.ok(named.has('1-kosmos-created'), 'a Kosmos-created file is a named agent, found by name');
  assert.ok(!adoptable.has('1-kosmos-created'), 'a cleanly-named agent is NOT in the adoptable set (#1938)');
  assert.equal(named.get('1-kosmos-created').already, false, 'with no running pane, already=false');
});

test('#3 no-file and #5 lowercase-name are ADOPTABLE (offered, empty name)', () => {
  assert.ok(adoptable.has('3-no-file'), 'a folder with no CLAUDE.md is adoptable (#1531)');
  assert.ok(adoptable.has('5-handwritten-lowercase'), '"You are pip" is adoptable with an empty name (#1493)');
  // Neither becomes a NAMED agent (never a guessed name).
  assert.ok(!named.has('5-handwritten-lowercase'), 'a lowercase name is never guessed into a named agent');
});

test('#4 an AGENTS.md agent name IS readable via the Codex identity path', () => {
  // The real Codex path (codexIdentity/foundCodex, discover.js:230-236) reads
  // <cwd>/AGENTS.md through identityFromText, so the name IS read by the product.
  const status = require('./status');
  const id = status.identityFromText(read('4-codex-AGENTS.md'));
  assert.ok(id && id.displayName === 'Fixture Codex',
    'the AGENTS.md name is readable - do NOT report it as "not read"');
  // In THIS hermetic sandbox, found() sees no CLAUDE.md (so it offers the folder
  // empty-name) and foundCodex short-circuits (no ~/.codex rollout; DATA under tmp),
  // so the full foundCodex enumeration is not exercised here - the name-READABILITY
  // above is what this shape asserts, not a claim that discovery cannot read it.
  assert.ok(adoptable.has('4-codex'), 'via found() (no CLAUDE.md) the folder is offered empty-name');
});

test('#6 a folder Claude never recorded is found by SCAN only (#1938)', () => {
  assert.ok(scanned.has('6-second-profile'), 'the scan reaches a CLAUDE.md with no session record');
  assert.ok(!named.has('6-second-profile'), 'found() is blind to it (no record)');
});

test('#7 THE NEGATIVE CONTROL: a doc with no "You are" is IGNORED everywhere', () => {
  // The load-bearing assertion - a discovery that offered everything passes the
  // rest and fails only here.
  assert.ok(!named.has('7-not-an-agent'), 'must not be a named agent');
  assert.ok(!adoptable.has('7-not-an-agent'), 'must not be adoptable');
  assert.ok(!scanned.has('7-not-an-agent'), 'must not be a scan candidate');
});

test('#7b "You are an expert ..." is OFFERED (documented over-eager false-positive)', () => {
  assert.ok(adoptable.has('7b-you-are-an-expert'),
    'a role-not-a-person template is offered because it opens with "You are" - documented, not desired');
});
