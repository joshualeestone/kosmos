'use strict';
/**
 * kosmos#9980: after a rollback, the What's New window said "Kosmos has been updated to" the version it rolled back to.
 * Seen live on the Windows box (12-05 02:46 UTC): rolled back from 0.8.47 to 0.8.46 (the helper's record: "Kosmos has
 * rolled back to 0.8.46."), and the window then opened titled "Kosmos has been updated to 0.8.46". The page already
 * keeps a move DOWN quiet (#3955), but it compares with the version last recorded as seen, which on that box was 0.8.40
 * (0.8.47 ran for a minute and no window recorded it), so 0.8.40 -> 0.8.46 read as an update.
 *
 * Now the board says when the running version is where a rollback landed (update.rolledBackTo, from the Windows
 * helper's update-status.json), and the page records it quietly.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// The engine arms read the update anchor, which follows AGENT_WORKFORCE_DATA: a sandbox, set before anything freezes it,
// and never a named Kosmos's markers (they would take it back out to the real anchor).
delete process.env.KOSMOS_PRE_WORLD_ROOTS; delete process.env.KOSMOS_WORLD;
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-whatsnew-9980-'));
const update = require('./engine/update');
const win32anchor = require('./engine/win32anchor');
const win32apply = require('./engine/win32apply');
const WIN_ONLY = process.platform !== 'win32' ? { skip: 'the win32 anchor path is not a real path on this host' } : {};
test.after(() => { fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true }); });

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);
const H1 = [{ icon: 'spark', title: 'A thing', line: 'It does a thing.' }];

async function check(answer, baked) {
  const posts = [];
  const opened = [];
  const fetchStub = async (url, opts) => {
    if (opts && opts.method === 'POST') { posts.push([url, opts.body]); return { ok: true, text: async () => '' }; }
    return { ok: true, json: async () => answer };
  };
  const run = new Function('fetch', 'bakedVersion', 'wnOpen', page.liftAll(SCRIPT, ['wnNewer', 'whatsNewCheck']) + '\nreturn whatsNewCheck();');
  await run(fetchStub, () => baked || answer.current, (v, h) => opened.push([v, h]));
  await new Promise((r) => setImmediate(r));
  return { posts, opened };
}

test('kosmos#9980: a version the board says a rollback landed on is recorded quietly, however old the seen record (the measured case)', async () => {
  const r = await check({ current: '0.8.46', seen: '0.8.40', highlights: H1, rolledBack: true });
  assert.deepEqual(r.opened, [], 'a rollback was announced as "Kosmos has been updated to 0.8.46"');
  assert.deepEqual(r.posts, [['/api/whats-new/seen', JSON.stringify({ version: '0.8.46' })]], 'the rolled-back version was not recorded as seen');
});

test('kosmos#9980 (control): the same answer without rolledBack is a real update and opens the window', async () => {
  const r = await check({ current: '0.8.46', seen: '0.8.40', highlights: H1 });
  assert.equal(r.opened.length, 1, 'a real update no longer opens What\'s New');
  assert.equal(r.opened[0][0], '0.8.46');
  // and a rolledBack that is not exactly true is not taken for one
  assert.equal((await check({ current: '0.8.46', seen: '0.8.40', highlights: H1, rolledBack: 'yes' })).opened.length, 1);
});

/* ---- the board's answer (Windows: the helper's record) ---------------------------------------------------- */

const ANCHOR = win32anchor.anchorDir('win32', os.homedir(), process.env);
const STATUS = win32apply.statusPathFor(ANCHOR);
function record(status) { fs.mkdirSync(ANCHOR, { recursive: true }); fs.writeFileSync(STATUS, JSON.stringify(status)); }
function asWindows(fn) {
  update.setPlatform('win32', 'x64');
  try { return fn(); } finally { update.setPlatform(null); try { fs.rmSync(STATUS, { force: true }); } catch { /* none */ } }
}

test('kosmos#9980: the instrument: the record is read from the sandbox\'s anchor, never this machine\'s', WIN_ONLY, () => {
  assert.ok(nodePath.resolve(ANCHOR).toLowerCase().startsWith(nodePath.resolve(process.env.AGENT_WORKFORCE_DATA).toLowerCase() + nodePath.sep), 'the anchor is not inside the sandbox: ' + ANCHOR);
});

test('kosmos#9980: an "updated" record that went DOWN names a rollback, for the version it landed on only', WIN_ONLY, () => {
  asWindows(() => {
    record({ outcome: 'updated', version: '0.8.46', from: '0.8.47', to: '0.8.46', sentence: 'Kosmos has rolled back to 0.8.46.', at: '2026-12-05T02:46:10.000Z' });
    assert.equal(update.rolledBackTo('0.8.46'), true, 'the measured rollback is not read as one');
    assert.equal(update.rolledBackTo('0.8.47'), false, 'another version read as the one rolled back to');
  });
});

test('kosmos#9980 (controls): a forward update, a rollback that did not take, a missing or torn record, and off Windows are not rollbacks', WIN_ONLY, () => {
  asWindows(() => {
    record({ outcome: 'updated', from: '0.8.46', to: '0.8.47', at: '2026-12-05T02:52:10.000Z' });
    assert.equal(update.rolledBackTo('0.8.47'), false, 'a forward update read as a rollback');
    record({ outcome: 'rolled-back', from: '0.8.47', to: '0.8.46', at: '2026-12-05T02:46:10.000Z' });
    assert.equal(update.rolledBackTo('0.8.46'), false, 'an outcome that is not "updated" read as a rollback that landed');
    record({ outcome: 'updated', from: '0.8.47', to: '0.8.46', rollback: true });
    assert.equal(update.rolledBackTo('0.8.46'), true, 'the helper\'s own rollback flag is not read');
    fs.rmSync(STATUS, { force: true });
    assert.equal(update.rolledBackTo('0.8.46'), false, 'no record read as a rollback');
    fs.writeFileSync(STATUS, '{ torn');
    assert.equal(update.rolledBackTo('0.8.46'), false, 'a torn record read as a rollback');
  });
  record({ outcome: 'updated', from: '0.8.47', to: '0.8.46' });
  try {
    update.setPlatform('darwin', 'arm64');
    assert.equal(update.rolledBackTo('0.8.46'), false, 'a Mac read the Windows record');
  } finally { update.setPlatform(null); fs.rmSync(STATUS, { force: true }); }
});

/* Review 1: the helper writes update-status.json only after it has proved the new board, and the page reloads the moment
   the version changes, so the journal (written before the swap, kept after) decides when it names this version. */
const JOURNAL = win32apply.journalPathFor(ANCHOR);
function rollbackJournal(toVersion, rollback) {
  const root = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-whatsnew-9980-root-'));
  fs.mkdirSync(ANCHOR, { recursive: true });
  fs.writeFileSync(nodePath.join(ANCHOR, win32anchor.POINTER_NAME), nodePath.join(root, 'app', 'engine'));
  win32apply.writeRollbackJournal(JOURNAL, {
    root, anchor: ANCHOR, fromVersion: '0.8.47', fromIdentity: 'kosmos:default',
    to: { version: toVersion, identity: 'kosmos:default' }, runtimeChanged: false, board: { pid: 1, port: 16180 }, now: Date.now(),
  });
  if (!rollback) { const j = JSON.parse(fs.readFileSync(JOURNAL, 'utf8')); delete j.rollback; fs.writeFileSync(JOURNAL, JSON.stringify(j)); }
  assert.equal(win32apply.readJournal(JOURNAL).state, 'unfinished', 'control: the planted journal is not a valid one');
}
function clearJournal() { for (const f of [JOURNAL, nodePath.join(ANCHOR, win32anchor.POINTER_NAME)]) { try { fs.rmSync(f, { force: true }); } catch { /* none */ } } }

test('kosmos#9980 review 1: a rollback the helper has not recorded yet is read from its journal', WIN_ONLY, () => {
  try {
    asWindows(() => {
      rollbackJournal('0.8.46', true);
      assert.equal(update.rolledBackTo('0.8.46'), true, 'a rollback with no update-status.json yet read as an update');
      assert.equal(update.rolledBackTo('0.8.47'), false);
    });
  } finally { clearJournal(); }
});

test('kosmos#9980 review 1 (controls): a forward journal for this version beats an older rollback record; a journal for another version leaves it to the record', WIN_ONLY, () => {
  try {
    asWindows(() => {
      rollbackJournal('0.8.46', false);   // the newest attempt went forward to 0.8.46
      record({ outcome: 'updated', from: '0.8.47', to: '0.8.46' });   // an older rollback record
      assert.equal(update.rolledBackTo('0.8.46'), false, 'an older rollback record hid a forward update to the same version');
      rollbackJournal('0.8.45', true);   // the newest journal names another version
      record({ outcome: 'updated', from: '0.8.47', to: '0.8.46' });
      assert.equal(update.rolledBackTo('0.8.46'), true, 'a journal for another version hid the record');
    });
  } finally { clearJournal(); }
});

/* Review 2: after a rollback the OLDER build's page runs, and it may not know rolledBack. So the rollback press (in the
   newer build) records the version rolled back to as seen; every page returns quietly when seen === current. */
test('kosmos#9980 review 2: the rollback press raises the seen record to the version rolled back to, never lowers it', () => {
  const { seenAfterRollback } = require('./engine/whatsnew');
  const { newer } = update;
  assert.deepEqual(seenAfterRollback({ version: '0.8.40' }, '0.8.46', newer), { version: '0.8.46' }, 'the measured case: 0.8.40 is not raised to 0.8.46');
  assert.equal(seenAfterRollback(null, '0.8.46', newer), null, 'review 3: no record was written (a failed rollback would then announce the newer version)');
  assert.deepEqual(seenAfterRollback({ version: '0.8.40', highlightsFor: '0.8.39' }, '0.8.46', newer), { version: '0.8.46', highlightsFor: '0.8.39' }, 'the dismissed highlights were dropped');
  assert.equal(seenAfterRollback({ version: '0.8.47' }, '0.8.46', newer), null, 'a newer seen record was lowered (a rollback that does not take would then announce 0.8.47 again)');
  assert.equal(seenAfterRollback({ version: '0.8.46' }, '0.8.46', newer), null, 'an equal record was rewritten');
  assert.equal(seenAfterRollback({ version: '0.8.9' }, '0.8.10', newer).version, '0.8.10', 'versions compared as text');
  assert.equal(seenAfterRollback({ version: '0.8.40' }, 'not-a-version', newer), null);
});

test('kosmos#9980 review 2: an OLD page (no rolledBack in its answer) opens nothing once the press recorded the version', async () => {
  const r = await check({ current: '0.8.46', seen: '0.8.46', highlights: H1 });
  assert.deepEqual(r.opened, [], 'the old page announced the version the press recorded as seen');
});

test('kosmos#9980 review 2: the rollback route records the version as seen once the rollback has been started', () => {
  const server = fs.readFileSync(nodePath.join(__dirname, 'server.js'), 'utf8');
  const at = server.indexOf("if (pathname === '/api/update/rollback' && req.method === 'POST')");
  assert.notEqual(at, -1);
  const end = server.indexOf("}).catch((err) => updatePressThrew(res, say, 'rollback', err));", at);
  assert.notEqual(end, -1, 'the rollback route\'s end was not found, so the checks below would read the rest of server.js');
  const route = server.slice(at, end);
  const began = route.indexOf('try { started = updates.beginRollback(); }');
  /* kosmos#11076 review 1: and BEFORE the press waits for the helper's first word, which can stop this board first. */
  const waits = route.indexOf('Promise.resolve(started).then(');
  const seen = route.indexOf("require('./engine/whatsnew').seenAfterRollback(rec, rollback.version, updates.newer)");
  assert.ok(began !== -1 && seen > began, 'the seen record is not raised after beginRollback in the rollback route');
  assert.ok(waits !== -1 && seen < waits, 'the seen record waits for the helper, which can stop the board before it is written');
  assert.match(route.slice(seen), /store\.saveFlushed\(seenFile, JSON\.stringify\(next\) \+ '\\n'\)/);
});

test('kosmos#9980: /api/whats-new carries rolledBack only when the engine says so', () => {
  const server = fs.readFileSync(nodePath.join(__dirname, 'server.js'), 'utf8');
  const at = server.indexOf("if (pathname === '/api/whats-new' && (req.method === 'GET' || req.method === 'HEAD'))");
  assert.notEqual(at, -1);
  const route = server.slice(at, server.indexOf('return;\n  }', at));
  assert.match(route, /rolledBack = require\('\.\/engine\/update'\)\.rolledBackTo\(version\) === true;/);
  assert.match(route, /sendJson\(res, 200, \{ current: version, seen, highlights, \.\.\.\(rolledBack \? \{ rolledBack: true \} : \{\}\) \}\);/);
});
