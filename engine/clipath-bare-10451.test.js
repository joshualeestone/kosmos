'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10451: the instructions Kosmos writes for an agent spell its command `kosmos` (bare) where everything that
 * agent can run under that name is this same file, and keep the full path everywhere else. A person's permission rule
 * for the bare `kosmos` then matches, and a different `kosmos` (or none) is never taught.
 *
 * Every part of the machine is stood in through _bareForTest: the installed CLI, the agent's job file, the shell's
 * answer and the answers file. No real shell starts and no real job file is read.
 *
 *   node --test engine/clipath-bare-10451.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clipath-10451-board-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { kosmosCliShown, kosmosCliShownFor, onBareWithdrawn, _bareForTest } = require('./clipath');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
// Every arm but the last builds launchd job files, symlinked CLIs and /bin/sh stand-in shells, none of which exist on
// Windows; there kosmosCliShownFor teaches the full path before it reads any of them, which the last arm checks on the
// host itself.
const MAC_ONLY = skipOnWin32('it builds launchd job files, symlinked CLIs and /bin/sh stand-in shells, which do not exist on Windows (the last arm checks Windows itself)');
const projects = require('./projects');
const messages = require('./messages');
const fleet = require('../test-support/fleet');
let board;
test.before(() => { board = fleet.install([fleet.agent('otto', { state: 'idle' })]); });
test.after(() => { _bareForTest(null); board.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const MARK = '@@kosmos-cli-10451@@';
/* Every stand-in names no tmux folders unless it says so: this Mac's /opt/homebrew/bin must not decide a test. */
function stand(s) { _bareForTest(s ? { tmuxDirs: [], ...s } : null); }

function tmp() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clipath-10451-'))); }
function exe(file, body) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body || '#!/bin/sh\n', { mode: 0o755 }); return file; }

/* A machine: the installed CLI at <root>/home/bin/kosmos, and a ~/.local/bin holding a link to it. */
function machine() {
  const root = tmp();
  const cli = exe(path.join(root, 'home', 'bin', 'kosmos'));
  const local = path.join(root, 'local-bin');
  fs.mkdirSync(local);
  fs.symlinkSync(cli, path.join(local, 'kosmos'));
  return { root, cli, local };
}
function plistWith(pathValue) {
  return '<plist><dict><key>EnvironmentVariables</key><dict><key>PATH</key><string>' + pathValue + '</string></dict></dict></plist>';
}
/* Makes every kept answer old, as after a board that was off for hours, so the next ask happens at once. */
function ageAnswers(file) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of Object.keys(saved)) saved[k].at = Date.now() - 7 * 60 * 60 * 1000;
  fs.writeFileSync(file, JSON.stringify(saved));
}
function said(found, pathValue, before) { return (before || '') + '\n' + MARK + '\n' + found + '\n' + pathValue + '\n'; }

/* Asks once (starting the lookup, which the seam answers at once), then once more. */
function shown(m, { jobPath, shell, err, answersFile = null, name = 'ada', platform = 'darwin' }) {
  stand({
    platform,
    cli: m.cli,
    plist: (n) => (n === name && jobPath !== null ? plistWith(jobPath) : null),
    lookup: (_p, done) => done(err || null, shell === undefined ? '' : shell),
    answersFile,
  });
  kosmosCliShownFor(name);
  const v = kosmosCliShownFor(name);
  _bareForTest(null);
  return v;
}

const FULL = kosmosCliShown();

test('the full path is what an agent is taught today, so the arms below can tell the two apart', { skip: MAC_ONLY }, () => {
  assert.notStrictEqual(FULL, 'kosmos');
});

test('bare arm: the job PATH and the shell both find this same file (through ~/.local/bin\'s link)', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  assert.strictEqual(shown(m, { jobPath, shell: said(path.join(m.local, 'kosmos'), jobPath) }), 'kosmos');
});

test('bare arm: a profile that prints its own lines first is read past', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath, 'Welcome back\nlast login\n') }), 'kosmos');
});

test('full-path arm: the job PATH holds no kosmos at all (a runner that runs bash -c would not find it)', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = '/usr/bin:/bin';
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, m.local + ':' + jobPath) }), FULL);
});

test('full-path arm: the job PATH finds a DIFFERENT kosmos first, or anywhere', { skip: MAC_ONLY }, () => {
  const m = machine();
  const other = path.join(m.root, 'other');
  exe(path.join(other, 'kosmos'), '#!/bin/sh\necho another\n');
  for (const jobPath of [other + ':' + m.local, m.local + ':' + other]) {
    assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath) }), FULL, jobPath);
  }
});

test('full-path arm: the shell finds an alias, a function, nothing, another file, or does not answer', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const other = exe(path.join(m.root, 'other', 'kosmos'));
  const cases = [
    { shell: said('alias kosmos=/somewhere/kosmos', jobPath) },
    { shell: said('kosmos', jobPath) },            // a function: command -v prints the bare name
    { shell: said('', jobPath) },
    { shell: said(other, jobPath) },
    { shell: 'no marker at all\n' },
    { shell: said(m.cli, jobPath), err: new Error('timed out') },
  ];
  for (const c of cases) assert.strictEqual(shown(m, { jobPath, ...c }), FULL, JSON.stringify(c.shell));
});

test('full-path arm: the shell\'s own PATH (after the profile) holds an empty or relative entry, or another kosmos', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const other = path.join(m.root, 'other');
  exe(path.join(other, 'kosmos'));
  for (const after of [':' + jobPath, jobPath + ':', 'node_modules/.bin:' + jobPath, '.:' + jobPath, jobPath + ':' + other]) {
    assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, after) }), FULL, after);
  }
});

test('full-path arm: no job file, no PATH in it, not a Mac, or no agent name', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const shell = said(m.cli, jobPath);
  assert.strictEqual(shown(m, { jobPath: null, shell }), FULL);
  assert.strictEqual(shown(m, { jobPath, shell, platform: 'linux' }), FULL);
  stand({ cli: m.cli, platform: 'darwin', plist: () => '<plist></plist>', lookup: (_p, d) => d(null, shell), answersFile: null });
  kosmosCliShownFor('ada');
  assert.strictEqual(kosmosCliShownFor('ada'), FULL, 'a job file with no PATH');
  assert.strictEqual(kosmosCliShownFor(''), FULL, 'no name');
  _bareForTest(null);
});

test('a source checkout is not installed: the full path, even where the job PATH and the shell would agree', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  // Everything but the CLI is stood in, and agrees; the CLI is this checkout's own (not installed).
  stand({ platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath)), answersFile: null });
  kosmosCliShownFor('ada');
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  stand(null);
});

test('until the shell has answered the full path is taught, and the lookup is asked once, not once per line', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  let calls = 0;
  let answer = null;
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { calls += 1; answer = done; }, answersFile: null });
  for (let i = 0; i < 5; i++) assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  assert.strictEqual(calls, 1);
  answer(null, said(m.cli, jobPath));
  for (let i = 0; i < 5; i++) assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
  assert.strictEqual(calls, 1, 'a fresh answer is reused');
  _bareForTest(null);
});

test('a lookup that fails keeps the last answer instead of flipping the spelling', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const answersFile = path.join(tmp(), 'answers.json');
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath), answersFile }), 'kosmos');
  // A board that starts again hours later has the kept answer; its new lookup fails.
  ageAnswers(answersFile);
  let answer = null;
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { answer = done; }, answersFile });
  assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
  answer(new Error('timed out'), '');
  assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos', 'a failed lookup did not flip it');
  _bareForTest(null);
});

test('CONTROL: a lookup that ANSWERS differently does flip it', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const answersFile = path.join(tmp(), 'answers.json');
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath), answersFile }), 'kosmos');
  ageAnswers(answersFile);
  let answer = null;
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { answer = done; }, answersFile });
  kosmosCliShownFor('ada');
  answer(null, said('alias kosmos=/elsewhere', jobPath));
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  _bareForTest(null);
});

test('the answers file: a board that starts again teaches what it last knew, and does not ask while it is fresh', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const answersFile = path.join(tmp(), 'answers.json');
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath), answersFile }), 'kosmos');
  assert.ok(fs.existsSync(answersFile), 'the answer was kept');
  let asked = 0;
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: () => { asked += 1; }, answersFile });
  assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos', 'the kept answer is used');
  assert.strictEqual(asked, 0, 'a fresh kept answer ran the profile again');
  // An answer kept from long ago is used, and asked again at once.
  const saved = JSON.parse(fs.readFileSync(answersFile, 'utf8'));
  for (const k of Object.keys(saved)) saved[k].at = Date.now() - 7 * 60 * 60 * 1000;
  fs.writeFileSync(answersFile, JSON.stringify(saved));
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: () => { asked += 1; }, answersFile });
  assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
  assert.strictEqual(asked, 1, 'an old kept answer was not asked again');
  _bareForTest(null);
});

test('a kept answer does not outvote the job PATH, which is read live: a kosmos added there since keeps the full path', { skip: MAC_ONLY }, () => {
  const m = machine();
  const other = path.join(m.root, 'other');
  fs.mkdirSync(other);
  const jobPath = other + ':' + m.local;
  const answersFile = path.join(tmp(), 'answers.json');
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath), answersFile }), 'kosmos');
  exe(path.join(other, 'kosmos'));
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: () => {}, answersFile });
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  _bareForTest(null);
});

test('under a test run with nothing stood in for the shell, the person\'s login shell is never started', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const cp = require('node:child_process');
  const orig = cp.spawn;
  let started = 0;
  cp.spawn = () => { started += 1; throw new Error('stubbed: no shell starts in this test'); };
  try {
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), answersFile: null });
    kosmosCliShownFor('ada');
    assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  } finally { cp.spawn = orig; _bareForTest(null); }
  assert.strictEqual(started, 0);
});

/* Stands in a machine where `name` runs the same file, with its answer already in. */
function bareFor(m, name) {
  const jobPath = m.local + ':/usr/bin';
  stand({ cli: m.cli, platform: 'darwin', plist: (n) => (n === name ? plistWith(jobPath) : null), lookup: (_p, done) => done(null, said(m.cli, jobPath)), answersFile: null });
  kosmosCliShownFor(name);
}

test('the colleagues block: the bare word for an agent that runs the same file, the path when unnamed', { skip: MAC_ONLY }, () => {
  const m = machine();
  bareFor(m, 'otto');
  try {
    assert.match(messages.blockBody('otto'), /^ {4}kosmos msg /m);
    assert.ok(messages.blockBody().includes(FULL + ' msg '), 'no name: the path, as at birth');
    assert.ok(messages.blockBody('someone-else').includes(FULL + ' msg '), 'another agent: the path');
    const text = 'x\n' + messages.START + '\nold\n' + messages.END + '\n';
    assert.match(projects.healColleagues(text, 'otto'), /^ {4}kosmos msg /m);
  } finally { _bareForTest(null); }
});

test('the projects section: a change of spelling alone is written, and owes no re-read', { skip: MAC_ONLY }, () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'CLAUDE.md');
  fs.writeFileSync(file, '# otto\n\nYou work here.\n');
  const folder = path.join(SANDBOX, 'work', 'Spell');
  fs.mkdirSync(folder, { recursive: true });
  const p = projects.create({ name: 'Spell', folder, agents: ['otto'] });
  _bareForTest(null);
  projects.syncAgent('otto', board.roster);
  assert.ok(fs.readFileSync(file, 'utf8').includes(FULL + ' post ' + p.id), 'fixture: the full path first');
  const m = machine();
  bareFor(m, 'otto');
  try {
    const r = projects.syncAgent('otto', board.roster);
    const now = fs.readFileSync(file, 'utf8');
    assert.ok(now.includes('`kosmos post ' + p.id) && !now.includes(FULL + ' post '), 'then the bare word: ' + now);
    assert.equal(r.rulesChanged, false, 'a change of spelling was read as a changed rule');
    assert.equal(r.changed, false, 'a change of spelling was reported as a change to its projects');
    const w = require('./instructions').wroteBy('otto', fs.statSync(file).mtimeMs);
    assert.ok(w && w.quiet === true, 'a change of spelling was not a quiet write: ' + JSON.stringify(w));
  } finally { _bareForTest(null); }
  // Back to the full path (the bare word stopped being safe): the running agent must re-read it.
  const back = projects.syncAgent('otto', board.roster);
  assert.ok(fs.readFileSync(file, 'utf8').includes(FULL + ' post ' + p.id), 'and back');
  assert.equal(back.rulesChanged, true, 'a change back to the full path owed no re-read');
  const wb = require('./instructions').wroteBy('otto', fs.statSync(file).mtimeMs);
  assert.ok(wb && wb.quiet !== true, 'a change back to the full path was quiet');
});

/* ── the real lookup, through a stand-in shell (seams.shell): it is passed -i -l -c <command> as a login shell is ── */

function standIn(dir, body, name) {
  return exe(path.join(dir, name || 'zsh'), '#!/bin/sh\n' + body + '\n');
}
async function until(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return fn();
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function pidIn(file) { try { return Number(fs.readFileSync(file, 'utf8').trim()) || 0; } catch { return 0; } }

test('the real lookup: a shell that runs the command is read, and the bare word follows', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const shell = standIn(m.root, 'shift 3\nexec /bin/sh -c "$1"');
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), shell, answersFile: null });
  try {
    assert.strictEqual(kosmosCliShownFor('ada'), FULL, 'not yet answered');
    assert.ok(await until(() => kosmosCliShownFor('ada') === 'kosmos', 5000), 'the real answer never arrived');
  } finally { _bareForTest(null); }
});

test('the real lookup: a shell that hangs is killed with its children at the bound, and the path stays', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const kid = path.join(m.root, 'kid.pid');
  const self = path.join(m.root, 'self.pid');
  const shell = standIn(m.root, 'sleep 30 &\necho $! > "' + kid + '"\necho $$ > "' + self + '"\nexec sleep 30');
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), shell, lookupMs: 300, answersFile: null });
  try {
    kosmosCliShownFor('ada');
    assert.ok(await until(() => pidIn(kid) && pidIn(self), 3000), 'fixture: the stand-in started');
    assert.ok(await until(() => !alive(pidIn(kid)) && !alive(pidIn(self)), 3000), 'the hung shell or its child outlived the bound');
    assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  } finally {
    for (const p of [pidIn(kid), pidIn(self)]) if (p && alive(p)) process.kill(p, 'SIGKILL');
    _bareForTest(null);
  }
});

test('the real lookup: a daemon in its own session that holds the output open does not cost the answer', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const daemon = path.join(m.root, 'daemon.pid');
  // perl's setsid takes the daemon out of the shell's process group, as ssh-agent or gpg-agent do; it keeps stdout.
  const shell = standIn(m.root, '/usr/bin/perl -MPOSIX -e \'POSIX::setsid(); open(my $f, ">", $ARGV[0]); print $f "$$\\n"; close $f; sleep 30\' "' + daemon + '" &\n' +
    // Answers only once the daemon is in its own session (perl writes its pid after setsid), as a real one would be.
    'i=0; while [ ! -s "' + daemon + '" ] && [ $i -lt 150 ]; do i=$((i+1)); /bin/sleep 0.02; done\n' +
    'shift 3\n/bin/sh -c "$1"\nexit 0');
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), shell, lookupMs: 3000, answersFile: null });
  try {
    kosmosCliShownFor('ada');
    assert.ok(await until(() => pidIn(daemon) > 0, 3000), 'fixture: the daemon started');
    assert.ok(alive(pidIn(daemon)), 'fixture: the daemon is still holding the output');
    assert.ok(await until(() => kosmosCliShownFor('ada') === 'kosmos', 2000), 'the answer waited for the daemon (or the bound) instead of the shell');
  } finally {
    const p = pidIn(daemon);
    if (p && alive(p)) process.kill(p, 'SIGKILL');
    _bareForTest(null);
  }
});

test('a lookup that failed is asked again sooner, backing off: 1, 5, 30 minutes, then the long refresh', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  let calls = 0;
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  const MIN = 60 * 1000;
  try {
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { calls += 1; done(new Error('timed out'), ''); }, answersFile: null });
    kosmosCliShownFor('ada');
    assert.strictEqual(calls, 1);
    for (const [wait, expect] of [[0.5, 1], [0.6, 2], [4, 2], [1.1, 3], [29, 3], [1.1, 4], [60, 4], [6 * 60, 5]]) {
      now += wait * MIN;
      kosmosCliShownFor('ada');
      assert.strictEqual(calls, expect, 'after ' + wait + ' more minutes');
    }
  } finally { Date.now = realNow; stand(null); }
});

test('a safe answer that no lookup has confirmed for two long refreshes is not kept, and the board is told', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  let ok = true;
  const told = [];
  const off = onBareWithdrawn((p) => told.push(p));
  try {
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => (ok ? done(null, said(m.cli, jobPath)) : done(new Error('timed out'), '')), answersFile: null });
    kosmosCliShownFor('ada');
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
    ok = false;
    now += 6 * 60 * 60 * 1000 + 1000;   // due; the ask fails, but one missed refresh keeps the answer
    kosmosCliShownFor('ada');
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos', 'one failed refresh withdrew the answer');
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(told, []);
    now += 6 * 60 * 60 * 1000;           // twelve hours unconfirmed: withdrawn
    kosmosCliShownFor('ada');
    assert.strictEqual(kosmosCliShownFor('ada'), FULL);
    await new Promise((r) => setImmediate(r));
    assert.ok(told.includes(jobPath), JSON.stringify(told));
  } finally { off(); Date.now = realNow; stand(null); }
});

test('the board is told when an answer flips from safe to not safe, and not when it stays or turns safe', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  let answer = null;
  const told = [];
  const off = onBareWithdrawn((p) => told.push(p));
  try {
    const answersFile = path.join(tmp(), 'answers.json');
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { answer = done; }, answersFile });
    kosmosCliShownFor('ada');
    answer(null, said(m.cli, jobPath));   // nothing to safe: no notice
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(told, []);
    ageAnswers(answersFile);
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { answer = done; }, answersFile });
    kosmosCliShownFor('ada');
    answer(null, said('alias kosmos=/elsewhere', jobPath));   // safe to not safe
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(told, [jobPath]);
  } finally { off(); stand(null); }
});

test('the installed CLI must be the one this code would name: an installed CLI elsewhere keeps the full path', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  stand({ installed: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath)), answersFile: null });
  kosmosCliShownFor('ada');
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  stand(null);
});
test('spellingOnly: true only when the texts differ in how the command is spelled', { skip: MAC_ONLY }, () => {
  const a = 'run ' + FULL + ' post p1 "hi"\nand ' + FULL + ' msg ada';
  const b = 'run kosmos post p1 "hi"\nand kosmos msg ada';
  assert.strictEqual(projects.spellingOnly(a, b), true);
  assert.strictEqual(projects.spellingOnly(b, a), false, 'back to the full path is not a quiet respelling');
  assert.strictEqual(projects.spellingOnly(a, a), false, 'no change at all is not a respelling');
  assert.strictEqual(projects.spellingOnly(a, b + '\nmore'), false, 'a respelling plus another change');
  // A writer heals only its own block: one place respelled, the other still the path, is still only a respelling.
  const half = 'run kosmos post p1 "hi"\nand ' + FULL + ' msg ada';
  assert.strictEqual(projects.spellingOnly(a, half), true, 'a partial respelling toward the bare word');
  assert.strictEqual(projects.spellingOnly(half, a), false, 'a partial respelling back to the path');
});

test('full-path arm: a tmux folder the supervisor may put first holds a different kosmos', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const brew = path.join(m.root, 'brew');
  exe(path.join(brew, 'kosmos'));
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath)), answersFile: null, tmuxDirs: [brew] });
  kosmosCliShownFor('ada');
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  stand(null);
});

test('a kept answer: the folders the shell PATH named are walked again, so a kosmos put there since keeps the full path', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const extra = path.join(m.root, 'profile-bin');
  fs.mkdirSync(extra);
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath + ':' + extra)), answersFile: null });
  kosmosCliShownFor('ada');
  assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
  exe(path.join(extra, 'kosmos'));
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  stand(null);
});

test('only zsh is asked: a login shell that is bash keeps the full path, even when it would agree', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin:/bin';
  const shell = standIn(m.root, 'shift 3\nexec /bin/sh -c "$1"', 'bash');
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), shell, answersFile: null });
  try {
    kosmosCliShownFor('ada');
    await new Promise((r) => setTimeout(r, 300));
    assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  } finally { stand(null); }
});

/* The two other writers that heal the colleagues block: a respelling alone is quiet and owes no re-read. */
for (const [label, mod] of [['you.tellAgent', require('./you')], ['policy.tellAgent', require('./policy')]]) {
  test(label + ': a respelling alone is a quiet write with changed: false; with a real change, changed: true', { skip: MAC_ONLY }, () => {
    const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'CLAUDE.md');
    stand(null);
    const fullBlock = messages.START + '\n' + messages.blockBody('otto') + '\n' + messages.END;
    assert.ok(fullBlock.includes(FULL + ' msg '), 'fixture: the full path first');
    fs.writeFileSync(file, '# otto\n\nYou work here.\n\n' + fullBlock + '\n');
    const m = machine();
    bareFor(m, 'otto');
    try {
      const r = mod.tellAgent('otto', board.roster);
      assert.equal(r.changed, false, label + ' reported a respelling as a change: ' + JSON.stringify(r));
      assert.match(fs.readFileSync(file, 'utf8'), /^ {4}kosmos msg /m, 'fixture: it was respelled');
      const w = require('./instructions').wroteBy('otto', fs.statSync(file).mtimeMs);
      assert.ok(w && w.quiet === true, label + ': not a quiet write: ' + JSON.stringify(w));
      // CONTROL: a respelling plus a real change (a stale block of this writer, which it takes out) is a change.
      const stale = (label.startsWith('you') ? projects.YOU_START : projects.POLICY_START) + '\nold\n' + (label.startsWith('you') ? projects.YOU_END : projects.POLICY_END);
      fs.writeFileSync(file, '# otto\n\nYou work here.\n\n' + stale + '\n\n' + fullBlock + '\n');
      const r2 = mod.tellAgent('otto', board.roster);
      assert.equal(r2.changed, true, label + ': a real change was not reported: ' + JSON.stringify(r2));
      // Back to the full path is not this writer's: it leaves the block bare (its own re-read debt would name its own
      // section and be dropped), and respellEveryone, which owes the colleagues section, does it.
      stand(null);
      const r3 = mod.tellAgent('otto', board.roster);
      assert.match(fs.readFileSync(file, 'utf8'), /^ {4}kosmos msg /m, label + ' respelled the block back itself');
      assert.ok(!r3.changed, label + ': ' + JSON.stringify(r3));
      const owed = [];
      projects.respellEveryone(board.roster, (v, section) => owed.push([section, v.filter((x) => x.changed).map((x) => x.agent)]));
      assert.ok(fs.readFileSync(file, 'utf8').includes(FULL + ' msg '), 'respellEveryone did not take it back to the path');
      assert.deepStrictEqual(owed.find((o) => o[0] === 'colleagues'), ['colleagues', ['otto']]);
      // A heal that changes the text AND puts the path back is left alone too (it would owe this writer's section).
      bareFor(m, 'otto');
      const bareBlock = messages.START + '\n' + messages.blockBody('otto') + '\nan old line\n' + messages.END;
      fs.writeFileSync(file, '# otto\n\nYou work here.\n\n' + bareBlock + '\n');
      stand(null);
      const r4 = mod.tellAgent('otto', board.roster);
      assert.ok(fs.readFileSync(file, 'utf8').includes('an old line'), label + ' healed a block back to the path itself');
      assert.ok(!r4.changed, label + ': ' + JSON.stringify(r4));
      const owed2 = [];
      projects.respellEveryone(board.roster, (v, section) => owed2.push([section, v.filter((x) => x.changed).map((x) => x.agent)]));
      const after = fs.readFileSync(file, 'utf8');
      assert.ok(after.includes(FULL + ' msg ') && !after.includes('an old line'), 'respellEveryone did not heal it');
      assert.deepStrictEqual(owed2.find((o) => o[0] === 'colleagues'), ['colleagues', ['otto']]);
    } finally { stand(null); }
  });
}

test('respellEveryone: when the bare word is withdrawn, the projects section and the colleagues block go back to the path, each owing a re-read', { skip: MAC_ONLY }, () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'CLAUDE.md');
  const folder = path.join(SANDBOX, 'work', 'Withdraw');
  fs.mkdirSync(folder, { recursive: true });
  const m = machine();
  bareFor(m, 'otto');
  let p;
  try {
    fs.writeFileSync(file, '# otto\n\nYou work here.\n\n' + messages.START + '\n' + messages.blockBody('otto') + '\n' + messages.END + '\n');
    p = projects.create({ name: 'Withdraw', folder, agents: ['otto'] });
    projects.syncAgent('otto', board.roster);
    const bare = fs.readFileSync(file, 'utf8');
    assert.ok(bare.includes('`kosmos post ' + p.id) && /^ {4}kosmos msg /m.test(bare), 'fixture: both taught bare');
  } finally { stand(null); }
  const owed = [];
  const r = projects.respellEveryone(board.roster, (verdicts, section) => owed.push([section, verdicts.filter((v) => v.changed).map((v) => v.agent)]));
  const now = fs.readFileSync(file, 'utf8');
  assert.ok(now.includes(FULL + ' post ' + p.id), 'the projects section is back to the path');
  assert.ok(now.includes(FULL + ' msg '), 'the colleagues block is back to the path');
  assert.deepStrictEqual(owed, [['projects', ['otto']], ['colleagues', ['otto']]]);
  assert.ok(r.colleagues.some((c) => c.agent === 'otto' && c.changed === true));
  // CONTROL: nothing left to respell owes nothing.
  const again = [];
  projects.respellEveryone(board.roster, (verdicts, section) => again.push([section, verdicts.filter((v) => v.changed).length]));
  assert.deepStrictEqual(again, [['projects', 0], ['colleagues', 0]]);
});

test('the board runs respellEveryone with the re-read debt: on a withdrawal, at start, and on a timer', { skip: MAC_ONLY }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('const respellNow = () => {');
  assert.ok(at > 0, 'server.js has no respell step');
  const body = src.slice(at, at + 1200);
  assert.match(body, /projects\.respellEveryone\(safeRoster\(\), instructionRereadOweEach\)/);
  assert.match(body, /onBareWithdrawn\(respellNow\)/, 'not on a withdrawal');
  assert.match(body, /\n    respellNow\(\);\n/, 'not at start');
  assert.match(body, /setInterval\(respellNow, RESPELL_MS\)/, 'not on a timer');
});

test('a kept safe answer past the keep window is not used while it is asked again', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  const answersFile = path.join(tmp(), 'answers.json');
  assert.strictEqual(shown(m, { jobPath, shell: said(m.cli, jobPath), answersFile }), 'kosmos');
  const saved = JSON.parse(fs.readFileSync(answersFile, 'utf8'));
  for (const k of Object.keys(saved)) { saved[k].at = Date.now() - 3 * 24 * 60 * 60 * 1000; saved[k].okAt = saved[k].at; }
  fs.writeFileSync(answersFile, JSON.stringify(saved));
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: () => {}, answersFile });
  assert.strictEqual(kosmosCliShownFor('ada'), FULL);
  stand(null);
});

test('an edited profile is asked again at once: the kept answer holds only while that ask runs', { skip: MAC_ONLY }, () => {
  const m = machine();
  const jobPath = m.local + ':/usr/bin';
  let stamp = 'a';
  let pending = null;
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, done) => { pending = done; }, answersFile: null, profileStamp: () => stamp });
  try {
    kosmosCliShownFor('ada');
    pending(null, said(m.cli, jobPath));
    pending = null;
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
    assert.strictEqual(pending, null, 'CONTROL: asked again with nothing changed');
    stamp = 'b';
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos', 'an edit alone flipped the spelling');
    assert.ok(pending, 'the edited profile was not asked');
    pending(null, said('alias kosmos=/elsewhere', jobPath));   // the edit added an alias
    pending = null;
    assert.strictEqual(kosmosCliShownFor('ada'), FULL, 'the answer under the new profile was not used');
    // An ask that fails under an edited profile vouches for nothing.
    stamp = 'c';
    kosmosCliShownFor('ada');
    pending(null, said(m.cli, jobPath));
    pending = null;
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos', 'fixture: safe under c');
    stamp = 'd';
    kosmosCliShownFor('ada');
    pending(new Error('timed out'), '');
    assert.strictEqual(kosmosCliShownFor('ada'), FULL, 'a failed ask under an edited profile kept the bare word');
  } finally { stand(null); }
});

test('a kosmos that appears in a job folder tells the board at the next line built, not only at the next lookup', { skip: MAC_ONLY }, async () => {
  const m = machine();
  const other = path.join(m.root, 'other-bin');
  fs.mkdirSync(other);
  const jobPath = m.local + ':' + other + ':/usr/bin';
  const told = [];
  const off = onBareWithdrawn((p) => told.push(p));
  try {
    stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath)), answersFile: null });
    kosmosCliShownFor('ada');
    assert.strictEqual(kosmosCliShownFor('ada'), 'kosmos');
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(told, [], 'CONTROL: told with nothing withdrawn');
    exe(path.join(other, 'kosmos'));
    assert.strictEqual(kosmosCliShownFor('ada'), FULL);
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(told, ['ada']);
  } finally { off(); stand(null); }
});

test('respellEveryone rewrites only an agent still taught the bare word: other drift in its blocks is left for the usual writers', { skip: MAC_ONLY }, () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'CLAUDE.md');
  const folder = path.join(SANDBOX, 'work', 'Drift');
  fs.mkdirSync(folder, { recursive: true });
  // Unsafe now (another kosmos ahead in the job PATH), with blocks in the full spelling and a title that names a command.
  const m = machine();
  const other = path.join(m.root, 'other-bin');
  exe(path.join(other, 'kosmos'));
  const jobPath = other + ':' + m.local + ':/usr/bin';
  stand({ cli: m.cli, platform: 'darwin', plist: () => plistWith(jobPath), lookup: (_p, d) => d(null, said(m.cli, jobPath)), answersFile: null });
  assert.strictEqual(kosmosCliShownFor('otto'), FULL, 'fixture: unsafe');
  fs.writeFileSync(file, '# otto\n\nYou work here.\n\n' + messages.START + '\n' + messages.blockBody('otto') + '\n' + messages.END + '\n');
  projects.create({ name: 'Fix kosmos post retries', folder, agents: ['otto'] });
  projects.syncAgent('otto', board.roster);
  const text = fs.readFileSync(file, 'utf8');
  const drifted = text.replace(projects.BLOCK_START + '\n', projects.BLOCK_START + '\na drifted line\n')
    .replace(messages.END, 'another drifted line\n' + messages.END);
  assert.notStrictEqual(drifted, text, 'fixture: drift');
  fs.writeFileSync(file, drifted);
  const owed = [];
  projects.respellEveryone(board.roster, (v, section) => owed.push([section, v.filter((x) => x.changed).length]));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), drifted, 'the timer refreshed a block that taught no bare word');
  assert.deepStrictEqual(owed, [['projects', 0], ['colleagues', 0]]);
  stand(null);
});

test('an agent still on the bare word heals an old colleagues block through the ordinary writers', { skip: MAC_ONLY }, () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'CLAUDE.md');
  const m = machine();
  bareFor(m, 'otto');
  try {
    const bareBody = messages.blockBody('otto');
    const lines = bareBody.split('\n');
    const i = lines.findIndex((l) => /^ {4}kosmos msg /.test(l));
    assert.ok(i >= 0, 'fixture: a bare example');
    const old = lines.slice(0, i).concat(['    kosmos msg someone an example since dropped'], lines.slice(i)).join('\n');
    fs.writeFileSync(file, '# otto\n\n' + messages.START + '\n' + old + '\n' + messages.END + '\n');
    require('./you').tellAgent('otto', board.roster);
    const now = fs.readFileSync(file, 'utf8');
    assert.ok(!now.includes('an example since dropped'), 'the old block was not healed');
    assert.match(now, /^ {4}kosmos msg /m, 'still the bare word');
  } finally { stand(null); }
});

test('respellEveryone: a file whose projects section alone teaches the bare word is taken back to the path', { skip: MAC_ONLY }, () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'otto');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'CLAUDE.md');
  const folder = path.join(SANDBOX, 'work', 'OnlyProjects');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, '# otto\n\nNo colleagues block here.\n');
  const m = machine();
  bareFor(m, 'otto');
  let p;
  try {
    p = projects.create({ name: 'OnlyProjects', folder, agents: ['otto'] });
    projects.syncAgent('otto', board.roster);
    assert.ok(fs.readFileSync(file, 'utf8').includes('`kosmos post ' + p.id), 'fixture: taught bare');
  } finally { stand(null); }
  const owed = [];
  projects.respellEveryone(board.roster, (v, section) => owed.push([section, v.filter((x) => x.changed).map((x) => x.agent)]));
  assert.ok(fs.readFileSync(file, 'utf8').includes(FULL + ' post ' + p.id), 'not taken back to the path');
  assert.deepStrictEqual(owed, [['projects', ['otto']], ['colleagues', []]]);
});

test('off a Mac nothing is looked up and the bare word is never chosen, even where everything else would allow it (runs on every host)', () => {
  // A setup that WOULD give the bare word past the platform gate: the CLI alone in the job PATH, the shell agreeing.
  // Linux everywhere but Windows (on a Mac a stand-in, on Linux the host itself); Windows is its own subject.
  const dir = tmp();
  const cli = exe(path.join(dir, 'kosmos'));
  let asked = 0;
  _bareForTest({ cli, platform: process.platform === 'win32' ? 'win32' : 'linux', plist: () => plistWith(dir), lookup: (_p, done) => { asked += 1; done(null, said(cli, dir)); }, answersFile: null, tmuxDirs: [] });
  try {
    kosmosCliShownFor('ada');
    const got = kosmosCliShownFor('ada');
    assert.strictEqual(asked, 0, 'a shell was asked off a Mac');
    // On Windows the machine-wide spelling is itself the bare word (a backslash path is never typed), so only the
    // lookup count can speak there; elsewhere the answer must be the path.
    if (kosmosCliShown() !== 'kosmos') assert.strictEqual(got, kosmosCliShown());
    else assert.strictEqual(got, 'kosmos');
  } finally { _bareForTest(null); }
});
