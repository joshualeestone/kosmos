'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #3568: engine/agystatus.js, is Gemini on a Google subscription (agy) ready on this Mac. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/* Sandbox the data root BEFORE anything reads it (repo convention 2, review round 8): the round-4
   test below checks the real-record guard, and with this a regressed guard would touch a temp
   folder, never the person's own Kosmos folder. */
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'agystatus-data-'));
const agystatus = require('./agystatus');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');
test.after(() => agystatus.resetForTests());   // no stub outlives this file

function withFakeAgy(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agystatus-test-'));
  // The basename must be agy, and on Windows agy.exe (runners.resolveBin refuses any other name there).
  const bin = path.join(dir, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  const done = () => {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; else process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = was;
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return Promise.resolve().then(() => fn(bin)).finally(done);
}

test('not installed: says so, and never runs anything', async () => {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = path.join(os.tmpdir(), 'no-such-dir-' + process.pid, 'agy');
  let ran = 0;
  agystatus.setRunnerForTests((bin, done) => { ran += 1; done(null, 'ok'); });
  try {
    const r = await agystatus.check();
    assert.equal(r.installed, false);
    assert.equal(r.signedIn, false);
    assert.equal(ran, 0, 'a missing agy was asked a question');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; else process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = was;
  }
});

test('installed and answering "ok": signed in', () => withFakeAgy(async (bin) => {
  if (process.platform !== 'darwin') return;   // offered on a Mac only
  let asked = null;
  agystatus.setRunnerForTests((b, done) => { asked = b; done(null, 'ok\n'); });
  const r = await agystatus.check();
  assert.deepEqual(r, { installed: true, signedIn: true });
  assert.equal(asked, bin, 'it must ask the agy the resolver found');
  assert.equal(agystatus.installed().installed, true);
}));

test('installed but no answer (signed out, offline, slow): could not confirm, never a confident signed-out', () => withFakeAgy(async () => {
  if (process.platform !== 'darwin') return;   // offered on a Mac only
  agystatus.setRunnerForTests((b, done) => done(Object.assign(new Error('timed out'), { killed: true }), ''));
  const r = await agystatus.check();
  assert.equal(r.installed, true);
  assert.equal(r.signedIn, null, 'a failure must read as unknown, not signed out');
  assert.match(r.because, /may need signing in/);
  // CONTROL: an answer that is not "ok" is not signed in either.
  agystatus.setRunnerForTests((b, done) => done(null, 'Please sign in to continue'));
  assert.equal((await agystatus.check()).signedIn, null);
  // Only the whole answer "ok" is signed in (review round 7).
  for (const said of ['Not ok', 'Please sign in. Press OK', 'ok, but first sign in']) {
    agystatus.setRunnerForTests((b, done) => done(null, said));
    assert.equal((await agystatus.check()).signedIn, null, JSON.stringify(said) + ' read as signed in');
  }
  agystatus.setRunnerForTests((b, done) => done(null, '  OK.\n'));
  assert.equal((await agystatus.check()).signedIn, true, 'CONTROL: a bare OK is signed in');
}));

test('two asks at once share one check (it costs a prompt on the person\'s subscription)', () => withFakeAgy(async () => {
  if (process.platform !== 'darwin') return;   // offered on a Mac only
  let runs = 0;
  agystatus.setRunnerForTests((b, done) => { runs += 1; setTimeout(() => done(null, 'ok'), 20); });
  const [a, b] = await Promise.all([agystatus.check(), agystatus.check()]);
  assert.equal(runs, 1);
  assert.equal(a.signedIn, true);
  assert.equal(b.signedIn, true);
}));

test('install: runs Google\'s installer only when agy is missing, and trusts only finding agy afterwards', async () => {
  if (process.platform !== 'darwin') return;
  assert.equal(agystatus.INSTALL_URL, 'https://antigravity.google/cli/install.sh', 'the installer URL is fixed to Google\'s own');
  // Already installed: nothing is run.
  await withFakeAgy(async () => {
    let runs = 0;
    agystatus.setInstallerForTests((done) => { runs += 1; done(null); });
    assert.deepEqual(await agystatus.install(), { ok: true, installed: true });
    assert.equal(runs, 0, 'an installed agy was installed again');
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-install-'));
  const bin = path.join(dir, 'agy');
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  try {
    // A board pointed at another home refuses, and runs nothing (review round 3).
    let ran = 0;
    agystatus.setInstallerForTests((done) => { ran += 1; done(null); });
    const refused = await agystatus.install();
    assert.equal(refused.ok, false);
    assert.match(refused.because, /different home/);
    assert.equal(ran, 0, 'a sandboxed board ran the installer');
    agystatus.allowSandboxInstallForTests(true);   // the rest drives the installer in this sandbox
    // The installer "succeeds" but puts nothing there: not installed, and it says so.
    agystatus.setInstallerForTests((done) => done(null));
    const empty = await agystatus.install();
    assert.equal(empty.ok, false);
    assert.match(empty.because, /not found/);
    // The installer fails: nothing changed.
    agystatus.setInstallerForTests((done) => done(new Error('curl: (6)')));
    assert.match((await agystatus.install()).because, /did not finish/);
    // The installer puts agy in place: installed.
    agystatus.setInstallerForTests((done) => { fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); done(null); });
    assert.deepEqual(await agystatus.install(), { ok: true, installed: true });
  } finally {
    agystatus.allowSandboxInstallForTests(false);
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; else process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = was;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('not offered (switched off, or not a Mac): the screen is told so, and the check runs nothing', async () => {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY = '0';
  let ran = 0;
  agystatus.setRunnerForTests((b, done) => { ran += 1; done(null, 'ok'); });
  try {
    const s = agystatus.installedForScreen();
    assert.equal(s.enabled, false);
    assert.equal(s.installed, false, 'a switched-off runner must not read as installed');
    const r = await agystatus.check();
    assert.equal(r.offered, false);
    assert.equal(ran, 0);
    assert.equal((await agystatus.install()).ok, false);
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = was; }
});

test('#3998: the last confident answer is remembered for the account row, and "could not confirm" never overwrites it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-last-'));
  agystatus.setLastFileForTests(() => path.join(dir, 'last.json'));
  try {
    assert.equal(agystatus.lastKnown(), null, 'CONTROL: nothing before any answer');
    agystatus.remember({ installed: true, signedIn: true });
    assert.equal(agystatus.lastKnown().signedIn, true);
    agystatus.remember({ installed: true, signedIn: null, because: 'may need signing in' });
    assert.equal(agystatus.lastKnown().signedIn, true, 'an unconfirmed check erased a known sign-in');
    agystatus.remember({ installed: false, signedIn: false });
    assert.equal(agystatus.lastKnown().signedIn, false, 'an uninstalled agy still read as signed in');
    agystatus.forget();
    assert.equal(agystatus.lastKnown(), null, 'forget left the row behind');
    agystatus.remember({ installed: false, signedIn: false, offered: false });
    assert.equal(agystatus.lastKnown(), null, '"not offered here" was remembered as a signed-out sign-in');
  } finally { agystatus.setLastFileForTests(null); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#3998 review round 4: a test process never reads or writes the real board\'s remembered sign-in', () => {
  const real = path.join(require('./store').ROOT, 'agy-account', 'last.json');
  const before = fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : null;
  agystatus.setLastFileForTests(null);
  agystatus.remember({ installed: true, signedIn: true });
  assert.equal(fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : null, before, 'a test wrote the person\'s own record');
  assert.equal(agystatus.lastKnown(), null, 'a test read the person\'s own record');
  agystatus.forget();
  assert.equal(fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : null, before, 'a test removed the person\'s own record');
});

test('kosmos#9796: a recent check makes the row green; days later, or with no date, it is the muted "Signed in" again, never "not confirmed since"', () => {
  const now = Date.parse('2026-12-03T14:10:00.000Z');
  const at = (ms) => new Date(now - ms).toISOString();
  // The sign-in Josh did: checked two minutes ago by a real request.
  const fresh = agystatus.connectionFor({ signedIn: true, at: at(120000) }, now);
  assert.deepEqual(fresh, { state: 'connected', checkedLive: true, checkedAt: at(120000), badge: 'working', observedFrom: 'check', observedAgeMs: 120000 });
  // The edge: exactly the window is still green, one millisecond past is not.
  assert.equal(agystatus.connectionFor({ signedIn: true, at: at(agystatus.SEEN_FRESH_MS) }, now).badge, 'working');
  const stale = agystatus.connectionFor({ signedIn: true, at: at(agystatus.SEEN_FRESH_MS + 1) }, now);
  assert.equal(stale.badge, 'signed_in_unverified', 'a check older than the window still read green');
  // Review 1: no since-when. Only a check renews this record, so "not confirmed since" would nag working agents.
  assert.equal('notConfirmedSince' in stale, false, 'a stale row asked for the amber "Not confirmed since"');
  assert.equal(stale.checkedAt, at(agystatus.SEEN_FRESH_MS + 1), 'the row lost the date its tooltip shows');
  assert.equal(stale.checkedLive, false);
  assert.equal('observedAgeMs' in stale, false, 'a stale row carried a "confirmed ... ago" age');
  // A record dated well after now (a clock set back) is not green; a few minutes' step back still is, as "just now".
  const ahead = agystatus.connectionFor({ signedIn: true, at: new Date(now + agystatus.CLOCK_SLACK_MS + 1).toISOString() }, now);
  assert.equal(ahead.badge, 'signed_in_unverified');
  assert.equal('notConfirmedSince' in ahead, false);
  const nudged = agystatus.connectionFor({ signedIn: true, at: new Date(now + 60000).toISOString() }, now);
  assert.equal(nudged.badge, 'working', 'a one-minute clock step back turned a just-confirmed sign-in grey');
  assert.equal(nudged.observedAgeMs, 0, 'the age went negative');
  // No date, an unreadable date, or nothing at all: the muted "Signed in", with no since-when to show.
  for (const last of [{ signedIn: true }, { signedIn: true, at: 'not a date' }, null]) {
    const c = agystatus.connectionFor(last, now);
    assert.equal(c.badge, 'signed_in_unverified', JSON.stringify(last));
    assert.equal('notConfirmedSince' in c, false, JSON.stringify(last));
  }
  // A signed-out record is never green, however recent (the caller lists no row for it; this is the belt).
  assert.equal(agystatus.connectionFor({ signedIn: false, at: at(1000) }, now).badge, 'signed_in_unverified');
});

test('kosmos#9796 review 2: a check that cannot confirm after a yes takes the green away (a signed-out Antigravity answers exactly so), and the next yes brings it back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-doubt-'));
  agystatus.setLastFileForTests(() => path.join(dir, 'last.json'));
  try {
    agystatus.remember({ installed: true, signedIn: null, because: 'may need signing in' });
    assert.equal(agystatus.lastKnown(), null, 'CONTROL: an unconfirmed check with no sign-in on record writes nothing');
    agystatus.remember({ installed: true, signedIn: true });
    assert.equal(agystatus.connectionFor(agystatus.lastKnown()).badge, 'working', 'CONTROL: a fresh yes is green');
    const at = agystatus.lastKnown().at;
    agystatus.remember({ installed: true, signedIn: null, because: 'may need signing in' });
    const doubted = agystatus.lastKnown();
    assert.equal(doubted.signedIn, true, 'the known sign-in was erased (#3998 forbids that)');
    assert.equal(doubted.at, at, 'the date of the last yes was lost');
    const c = agystatus.connectionFor(doubted);
    assert.equal(c.badge, 'signed_in_unverified', 'the row stayed green after a check that could not confirm it');
    assert.equal(c.checkedAt, at);
    assert.equal(c.checkedLive, false);
    assert.equal(c.lastCheckUnconfirmedAt, doubted.unconfirmedAt, 'the row cannot say its last check failed');
    // Review 3: written whole (a rename), private, with no temp file left beside it.
    // kosmos#9689: Windows keeps no owner-only mode bits (a writable file reads 0o666 there, never 0o600), so the
    // private-mode line is checked where the mode exists; the whole-write and no-temp-file line below runs everywhere.
    if (!NO_POSIX_MODES) assert.equal(fs.statSync(path.join(dir, 'last.json')).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(dir), ['last.json']);
    // "Not offered here" is no evidence either way, and leaves the note and the green alone.
    agystatus.remember({ installed: true, signedIn: true });
    agystatus.remember({ installed: false, signedIn: false, offered: false });
    assert.equal(agystatus.connectionFor(agystatus.lastKnown()).badge, 'working', 'the next yes did not bring the green back, or "not offered" took it');
    assert.equal('lastCheckUnconfirmedAt' in agystatus.connectionFor(agystatus.lastKnown()), false, 'a confirmed row still says its last check failed');
    // A doubt OLDER than the yes does not count (the pure function, with explicit dates).
    const now = Date.parse('2026-12-03T14:10:00.000Z');
    const iso = (ms) => new Date(now - ms).toISOString();
    assert.equal(agystatus.connectionFor({ signedIn: true, at: iso(1000), unconfirmedAt: iso(5000) }, now).badge, 'working');
    assert.equal(agystatus.connectionFor({ signedIn: true, at: iso(5000), unconfirmedAt: iso(1000) }, now).badge, 'signed_in_unverified');
    // Review 4: a days-old row whose check just failed still says so (the stale answer used to drop the note).
    const old = agystatus.connectionFor({ signedIn: true, at: iso(4 * 864e5), unconfirmedAt: iso(1000) }, now);
    assert.equal(old.badge, 'signed_in_unverified');
    assert.equal(old.lastCheckUnconfirmedAt, iso(1000), 'a stale row lost the note that its last check failed');
    assert.equal('lastCheckUnconfirmedAt' in agystatus.connectionFor({ signedIn: true, at: iso(4 * 864e5) }, now), false, 'CONTROL: a stale row never checked since carries no such note');
    // Review 4: the note is never dated before the yes it doubts, even if the clock stepped back in between.
    fs.writeFileSync(path.join(dir, 'last.json'), JSON.stringify({ signedIn: true, at: new Date(Date.now() + 120000).toISOString() }));
    agystatus.remember({ installed: true, signedIn: null });
    const stepped = agystatus.lastKnown();
    assert.ok(Date.parse(stepped.unconfirmedAt) >= Date.parse(stepped.at), 'the doubt was dated before the yes');
    assert.equal(agystatus.connectionFor(stepped).badge, 'signed_in_unverified', 'a clock step back kept the row green after a failed check');
  } finally { agystatus.setLastFileForTests(null); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#9809 review 4: a check already running when the sign-in is forgotten does not put it back, and answers "could not confirm"', async () => {
  await withFakeAgy(async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agystatus-9809-')), 'last.json');
    agystatus.setLastFileForTests(() => file);
    let answer = null;
    agystatus.setRunnerForTests((bin, done) => { answer = done; });
    // Offered on a Mac and on Windows only; elsewhere the check is answered before any run, so the test runs as a Mac.
    if (process.platform !== 'win32') agystatus.setPlatformForTests('darwin');
    try {
      const before = agystatus.check();            // started while the earlier account is signed in
      await new Promise((r) => setImmediate(r));
      assert.equal(typeof answer, 'function', 'CONTROL: the check is in flight');
      agystatus.forget();                           // Use a different account signs agy out
      const first = answer;
      const joined = agystatus.check();            // asked AFTER the sign-out: it must not share the run from before it
      first(null, 'ok');                            // the earlier account's yes
      const a = await before;
      assert.equal(a.signedIn, null, 'the earlier account\'s yes was passed on after the sign-in was forgotten');
      assert.equal(agystatus.lastKnown(), null, 'the forgotten sign-in came back');
      /* Review 5: the later caller asks afresh once the old run has ended, and gets the NEW sign-in's own answer. */
      for (let i = 0; i < 20 && answer === first; i++) await new Promise((r) => setImmediate(r));
      assert.notEqual(answer, first, 'a caller that arrived after the forget was answered by the run from before it');
      answer(null, 'ok');
      assert.equal((await joined).signedIn, true, 'a good new sign-in read as "could not confirm"');
      agystatus.forget();
      // CONTROL: a check started after the forget is remembered as ever.
      const after = agystatus.check();
      await new Promise((r) => setImmediate(r));
      answer(null, 'ok');
      assert.equal((await after).signedIn, true);
      assert.equal(agystatus.lastKnown().signedIn, true, 'CONTROL: a fresh yes is remembered');
    } finally { agystatus.setLastFileForTests(null); agystatus.resetForTests(); }
  });
});
