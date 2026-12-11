'use strict';

/**
 * The projects routes, driven against the real server.
 *
 * A SEPARATE FILE from `server.test.js`, on purpose. The `restart` branch has
 * been parked for days on a merge of two versions of one test file whose blocks
 * had been restructured on both sides — four scripted approaches failed, and
 * the closest three-way still cut conflict boundaries through the middle of
 * test bodies. PR #28 adds 516 lines to `server.test.js`. This feature adds
 * none, so the union is a file list rather than a merge.
 *
 * ⚠️ SANDBOX ALL THREE ROOTS BEFORE ANY REQUIRE. The instruction files these
 * routes write are the ones live agents boot from: an unsandboxed run does not
 * litter, it changes how working agents behave the next time they start.
 *
 *   node --test server.projects.test.js
 */

/* kosmos#7442: FIRST, so SANDBOX below lands inside this process's own temp directory, which is removed when the
   process exits. The after hook's rmSync runs before the board's own timers stop: one that writes its state later
   (prompter-nudges.json, board-alive.json, setup-guide-state.json were found) re-created the folder, and the #4273
   leak check then saw aw-projects-*. The exit sweep runs after every in-process timer; a child process that outlives
   this file is not covered (#6362), and none here does (stubbed reveal, fake tmux, DRY_RUN). */
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-projects-'));
// ⚠️ HOME IS SANDBOXED TOO, and it is not a nicety. `/api/folders` is rooted at
// `os.homedir()`, which on POSIX reads `$HOME` — so without this the folder
// tests built their fixtures in the OPERATOR'S REAL HOME, including a symlink
// pointing outside home. A crash between creating that and the `finally` would
// leave it sitting there. The plan's own rule is to sandbox every root the
// code writes to, and this route reads one the others do not.
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;   // kosmos#8378: os.homedir() reads USERPROFILE on Windows, not HOME
// #2724: SEAL THE ENGINE'S HOME SEAM TOO, not only the OS home. `accounts.js`
// resolves `AGENT_WORKFORCE_HOME || os.homedir()`, so sealing `$HOME` alone
// leaves the account lookup steerable by an ambient `AGENT_WORKFORCE_HOME` --
// and then this file's own seeded `.claude.json` below is NOT the file that is
// read, the create route reports "no Claude account signed in on this computer",
// and the #166/#732/#2279 arms below 400 instead of 200. That is the suite rule
// engine/create.no-account-2145.test.js already states in so many words: "an
// unsealed home reads the operator's real accounts". Sealed here so these arms
// depend on the fixture rather than on what the machine running them happens to
// have signed in.
process.env.AGENT_WORKFORCE_HOME = HOME;
// #2145: a signed-in DEFAULT Claude account beside the sandbox HOME. The create
// route now refuses a Claude create on a machine with NO Claude account at all
// (accountConnectable, the sibling of #1903's dead-account gate). The #166/#732
// seed tests below create the first agent over the wire and mean to SUCCEED, so
// name the account a real machine would have. The liveness probe runs the fake
// claude bin (AGENT_WORKFORCE_CLAUDE_BIN, a test-support/runnerstub stub) -> not a dead sign-in -> the
// create proceeds. accounts.js reads the default account at <HOME>/.claude.json.
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'route-test@example.com' } }));
fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
// ⚠️ THE FOURTH ROOT, and it is new on this branch. Creating a project with no
// folder makes one under `~/Kosmos/Projects` — so without this the suite would
// leave real directories in the operator's home, named after test fixtures. The
// rule is every root the code writes to, and the code grew one.
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = require('./test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin'), 'claude');   // kosmos#9262: runnable on Windows too

/* ⚠️ A FAKE TMUX, NOT /bin/echo (#332). echo stubbed the writes and printed
   its arguments to the reads, which the parser refused, so every read fell
   through to the real tmux on the PATH and these tests measured the
   operator's live fleet. The fake answers reads from fixtures (none set here:
   an empty board) and echoes everything else, so write-side receipts hold. */
process.env.AGENT_WORKFORCE_TMUX_BIN = require('node:path').join(__dirname, 'test-support', 'fake-tmux.sh');
// ⚠️ Belt AND braces, same as chat.test.js (round 24): the echo stub above
// is justified in-file for create.js and remove.js, so without this line
// the only thing keeping a test process from typing into live agents was a
// variable whose stated purpose is a different module. chat.js reads this
// from its first require.
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
// The #166 seed test below creates agents over the wire, so Claude Code's own
// config is sandboxed too (the fixture-discipline fourth root): without this,
// running the suite writes into the operator's real ~/.claude.json.
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = require('node:path').join(require('node:os').tmpdir(), 'aw-spj-claude-' + process.pid + '.json');

// ⚠️ THAT VARIABLE DOES NOT STUB THE STATUS ENGINE, and a comment here used to
// claim it did. `engine/status.js` calls `sh('tmux', …)` directly and never
// reads `AGENT_WORKFORCE_TMUX_BIN` — only `create.js` and `remove.js` do. So
// the roster in these tests is whatever the HOST's real tmux answers, which
// makes results machine-dependent and means the header's claim about what this
// file exercises was a claim about a world that does not exist.
//
// That is the same shape as the defect this branch was just fixed for, in the
// comment written about it. The seam tests at the bottom of this file stub
// `setPaneSource` explicitly — the seam the engine actually reads — so both the
// real-board and the could-not-look paths are exercised on purpose rather than
// by accident of the host.

const test = require('node:test');
const assert = require('node:assert/strict');
/* kosmos#9262: on Windows, fake tmux's reads served in process and jobfixture's stand-in Task Scheduler, so a create
   registers its task in the sandbox (the launch folder is made everywhere; the other two do nothing off Windows).
   After every variable above: serveOnWindows loads engine/chat, which reads AGENT_WORKFORCE_DRY_RUN once, at load. */
require('./test-support/faketmux-win').serveOnWindows();
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });
require('./test-support/jobfixture').useJobStore();
const { start, server, setAgentRunawayLimitForTests } = require('./server');
const projects = require('./engine/projects');
/* win32-board-copy: the reveal routes below assert the Mac opener (/usr/bin/open), so
   the file states that platform; the Windows arm is engine/projects.win32-reveal.test.js. */
projects.setRevealPlatform('darwin');
const fleet = require('./test-support/fleet');
const { appendMany } = require('./test-support/thread-fixture');   // #6059

const WORK = path.join(SANDBOX, 'work');
fs.mkdirSync(WORK, { recursive: true });

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function req(p, options) {
  const res = await fetch(base + p, options);
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
}
const json = (r) => JSON.parse(r.body);

async function post(p, body) {
  return req(p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body || {}),
  });
}

function folder(name) {
  const dir = path.join(WORK, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function reset() {
  try { fs.rmSync(projects.file()); } catch { /* nothing yet */ }
}

// #2456: a self-report PERSISTS across tests in one data dir (reset() clears
// projects, not reports), so a test that writes one would classify a later
// test's agent off the leftover. withThread clears the spec's record in its
// finally so no report outlives the test that wrote it. Same rmSync the report
// tests in server.test.js use.
function clearReport(name) {
  try { fs.rmSync(require('./engine/selfreport').fileFor(name), { force: true }); }
  catch { /* no record kept yet */ }
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

test('the list answers as JSON, and as an empty list before anything exists', async () => {
  reset();
  const res = await req('/api/projects');
  assert.ok(res.type.includes('application/json'));
  assert.deepEqual(json(res).projects, []);
});

test('a project can be created and read back', async () => {
  reset();
  const dir = folder('henderson');
  const made = await post('/api/projects', { name: 'Henderson lease', folder: dir });
  assert.equal(made.status, 200);
  assert.equal(json(made).project.name, 'Henderson lease');

  const list = json(await req('/api/projects')).projects;
  assert.equal(list.length, 1);
  assert.equal(list[0].folderState.state, projects.FOLDER.READABLE);
});

test('a project pointed at a folder that is not there is refused with a sentence, not a stack', async () => {
  reset();
  const res = await post('/api/projects', { name: 'Ghost', folder: path.join(WORK, 'nope') });
  assert.equal(res.status, 400);
  assert.match(json(res).error, /no folder at that path/);
  assert.ok(!/Error:|at Object\./.test(json(res).error), 'our sentence, never a raw throw');
});

test('a project whose folder disappears is still listed, and says so', async () => {
  reset();
  const dir = folder('vanishing');
  await post('/api/projects', { name: 'Vanishing', folder: dir });

  // The control: readable first, or "missing" afterwards proves nothing.
  assert.equal(json(await req('/api/projects')).projects[0].folderState.state, projects.FOLDER.READABLE);

  fs.rmSync(dir, { recursive: true });

  const after = json(await req('/api/projects')).projects;
  assert.equal(after.length, 1, 'a project is not dropped because we cannot see its folder');
  assert.equal(after[0].folderState.state, projects.FOLDER.MISSING);
});

test('a project id that does not exist answers 404 as JSON, not the page at 200', async () => {
  const res = await req('/api/project/nothing-here');
  assert.equal(res.status, 404);
  assert.ok(res.type.includes('application/json'));
});

test('a query string does not fall through to the HTML page', async () => {
  // The bug this whole test file's sibling exists for: routes matched against
  // `req.url` stop matching the moment a caller appends anything, and the
  // server answers an API call with HTML at 200.
  const res = await req('/api/projects?t=12345');
  assert.ok(res.type.includes('application/json'), res.type);
});

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

test('an agent can be put on a project and taken off again', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Members', folder: folder('members') })).project;

  const added = await post(`/api/project/${made.id}/agent/mara`);
  assert.equal(added.status, 200);
  // Control before absence: assert it is actually on before asserting it comes off.
  assert.deepEqual(json(added).project.agents.map((a) => a.sessionName), ['mara']);

  const removed = await req(`/api/project/${made.id}/agent/mara`, {
    method: 'DELETE', headers: { origin: base },
  });
  assert.equal(removed.status, 200);
  assert.deepEqual(json(removed).project.agents, []);
});

test('putting an agent on a project reports whether we could tell it', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Telling', folder: folder('telling') })).project;
  const res = await post(`/api/project/${made.id}/agent/nobody-here`);

  assert.equal(res.status, 200, 'an agent we cannot tell is still a membership');
  const told = json(res).told;
  assert.equal(told.state, projects.TOLD.COULD_NOT);
  assert.ok(told.because, 'and the screen is given the reason, because it has to say one');
});

test('a project is still created when its agents are ones we cannot tell', async () => {
  reset();
  // ⚠️ Recording a membership and announcing it are two acts, and the second
  // failing must not undo the first. Without this test, a change that made
  // creation depend on the announcement would refuse the whole project — and
  // the person would be told their project could not be made because an agent
  // has no instruction file, which is not a reason they can act on.
  const res = await post('/api/projects', {
    name: 'Untellable', folder: folder('untellable'), agents: ['nobody-here', 'nor-here'],
  });
  assert.equal(res.status, 200, res.body);
  assert.deepEqual(
    json(res).project.agents.map((a) => a.sessionName).sort(), ['nobody-here', 'nor-here'],
  );
  assert.equal(json(await req('/api/projects')).projects.length, 1, 'and it survives a reload');
});

test('removing a project keeps the folder and everything in it', async () => {
  reset();
  const dir = folder('deleteme');
  fs.writeFileSync(path.join(dir, 'work.txt'), 'the user’s actual work');
  const made = json(await post('/api/projects', { name: 'Delete', folder: dir })).project;

  const res = await req(`/api/project/${made.id}`, { method: 'DELETE', headers: { origin: base } });
  assert.equal(res.status, 200);
  assert.deepEqual(json(await req('/api/projects')).projects, []);
  assert.ok(fs.existsSync(path.join(dir, 'work.txt')), 'this product does not delete anybody’s work');
});

test('a write from another site is refused before it reaches the engine', async () => {
  reset();
  const res = await req('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
    body: JSON.stringify({ name: 'Evil', folder: folder('evil') }),
  });
  assert.equal(res.status, 403);
  assert.deepEqual(json(await req('/api/projects')).projects, [], 'and nothing was written');
});

// ---------------------------------------------------------------------------
// Choosing a folder — the new safety code, attacked rather than exercised
// ---------------------------------------------------------------------------

test('the folder list starts at home and offers only folders', async () => {
  fs.mkdirSync(path.join(HOME, 'work'), { recursive: true });
  fs.mkdirSync(path.join(HOME, '.hidden'), { recursive: true });
  const res = await req('/api/folders');
  assert.equal(res.status, 200);
  const body = json(res);
  assert.equal(body.path, fs.realpathSync(HOME));
  assert.equal(body.parent, null, 'there is no "up" from home, so there is no way out of it');
  assert.ok(body.folders.some((f) => f.name === 'work'), 'the control: a real folder IS offered');
  assert.ok(!body.folders.some((f) => f.name === '.hidden'), 'no dotfiles');
});

test('only real folders are offered, and a link to a FILE is not one', async () => {
  // ⚠️ Aimed at the failure rather than at the mechanism. An earlier version
  // asserted "everything offered is a directory" against a folder that
  // contained no link-to-a-file, so it could not fail, and a mutation that
  // dropped the directory check passed it.
  const root = path.join(HOME, 'browse-fixture');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(root, 'a-real-folder'));
  fs.writeFileSync(path.join(root, 'a-file.txt'), 'x');
  fs.symlinkSync(path.join(root, 'a-file.txt'), path.join(root, 'link-to-a-file'));
  fs.symlinkSync(path.join(root, 'a-real-folder'), path.join(root, 'link-to-a-folder'));

  const body = json(await req(`/api/folders?path=${encodeURIComponent(root)}`));
  assert.deepEqual(body.folders.map((f) => f.name).sort(), ['a-real-folder', 'link-to-a-folder'],
    'a link to a folder is an ordinary way to keep work; a link to a file is not a folder');
  assert.equal(body.truncated, false, 'and a short listing is not reported as cut');
});

test('a listing longer than the limit says it was cut', async () => {
  // A silent cut makes a folder that exists but sorts past the limit
  // indistinguishable from one that is not there.
  const root = path.join(HOME, 'many');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  for (let i = 0; i < 520; i += 1) fs.mkdirSync(path.join(root, `f${String(i).padStart(4, '0')}`));

  const body = json(await req(`/api/folders?path=${encodeURIComponent(root)}`));
  assert.equal(body.truncated, true);
  assert.equal(body.showing, 500);
  // ⚠️ NOT a number. We stopped after typing 500 entries, so the remaining 20
  // were never checked for being folders at all -- reporting "of 520" was a
  // count of things nobody had looked at, and in a directory holding
  // links-to-files it announced folders that do not exist.
  assert.equal(body.total, null, 'a total we did not count must not be reported as one');
});

test('a cut listing does not report a total it never counted', async () => {
  // The control for the assertion above: 500 real folders plus entries that are
  // NOT folders. `readdir` sees 520; only folders may be claimed.
  const root = path.join(HOME, 'many-mixed');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  for (let i = 0; i < 500; i += 1) fs.mkdirSync(path.join(root, `d${String(i).padStart(4, '0')}`));
  // ⚠️ SYMLINKS to files, not plain files. `readdir` types a plain file
  // immediately and it never enters the candidate list at all, so it could not
  // have inflated the count -- the entries that DO get in and are only rejected
  // by the per-entry `statSync` are the ones typed as symlinks. A control built
  // from plain files exercises nothing (measured: `truncated` came back false).
  const target = path.join(root, 'd0000', 'a-file.txt');
  fs.writeFileSync(target, 'x');
  for (let i = 0; i < 20; i += 1) fs.symlinkSync(target, path.join(root, `zz-link-${i}`));

  const body = json(await req(`/api/folders?path=${encodeURIComponent(root)}`));
  assert.equal(body.truncated, true, 'the control: this listing really was cut');
  assert.equal(body.showing, 500);
  assert.equal(body.total, null,
    'the route reported 520 folders for a directory holding 500 folders and 20 files');
});

test('home reached through a SYMLINK still browses, rather than refusing itself', async () => {
  // ⚠️ The regression this exists for: `home` was compared un-resolved against
  // a resolved path, so on a machine whose home is behind a symlink the route
  // 403'd its own home folder and the add-project flow was dead. The old test
  // compared against `realpathSync(homedir())`, so it could only ever pass.
  const realHome = fs.realpathSync(HOME);
  const res = await req('/api/folders');
  assert.equal(res.status, 200, res.body);
  assert.equal(json(res).path, realHome);
  assert.notEqual(json(res).folders.length, 0);
});

test('a folder inside home can be opened', async () => {
  const inside = path.join(HOME, 'work');
  fs.mkdirSync(inside, { recursive: true });
  const res = await req(`/api/folders?path=${encodeURIComponent(inside)}`);
  assert.equal(res.status, 200, 'the control: an allowed path really is allowed');
  assert.ok(json(res).parent, 'and below home there IS an up');
});

test('a folder named ..something inside home is not mistaken for a climb', async () => {
  const odd = path.join(HOME, '..archive');
  fs.mkdirSync(odd, { recursive: true });
  const res = await req(`/api/folders?path=${encodeURIComponent(odd)}`);
  assert.equal(res.status, 200, 'the climb is the segment "..", not the two characters');
});

test('climbing out of home with .. is refused', async () => {
  const res = await req(`/api/folders?path=${encodeURIComponent(path.join(HOME, '..', '..'))}`);
  assert.equal(res.status, 403, res.body);
  assert.match(json(res).error, /only look inside your home folder/);
});

test('an absolute path outside home is refused', async () => {
  for (const p of ['/etc', '/', '/var/root', '/Users']) {
    const res = await req(`/api/folders?path=${encodeURIComponent(p)}`);
    assert.ok(res.status === 403 || res.status === 400, `${p} answered ${res.status}`);
    assert.ok(!/"folders"/.test(res.body), `${p} must not list anything`);
  }
});

test('a SYMLINK inside home pointing outside it is refused', async () => {
  // ⚠️ The case every string-level check misses, and the reason containment is
  // asserted on the resolved path rather than on the spelling asked for. This
  // link is inside home by every prefix test there is.
  const link = path.join(HOME, 'escape-hatch');
  fs.rmSync(link, { force: true });
  // kosmos#8378: a real folder beside home on every platform (Windows has no /etc); a junction needs no privilege
  // there, and the type is ignored elsewhere.
  const outside = path.join(SANDBOX, 'outside-home');
  fs.mkdirSync(outside, { recursive: true });
  fs.symlinkSync(outside, link, 'junction');
  const res = await req(`/api/folders?path=${encodeURIComponent(link)}`);
  assert.equal(res.status, 403, res.body);
  assert.ok(!/"folders"/.test(res.body), 'and nothing outside home was listed');
});

test('a path with a null byte is refused rather than truncated', async () => {
  // ⚠️ A REAL null byte, written as an ESCAPE. An earlier version carried the
  // byte literally in the source, which made the whole test file register as
  // binary -- `grep` stopped matching it and `file` reported `data`.
  const res = await req(`/api/folders?path=${encodeURIComponent(HOME + '\0/etc')}`);
  assert.ok(res.status === 400 || res.status === 403, `answered ${res.status}`);
  assert.ok(!/"folders"/.test(res.body));
});

test('a path that does not exist is refused', async () => {
  const res = await req(`/api/folders?path=${encodeURIComponent(path.join(HOME, 'definitely-not-real-xyz'))}`);
  assert.equal(res.status, 400);
});

test('a file is refused as somewhere to browse', async () => {
  const f = path.join(HOME, 'a-plain-file');
  fs.writeFileSync(f, 'x');
  const res = await req(`/api/folders?path=${encodeURIComponent(f)}`);
  assert.equal(res.status, 400, res.body);
});

test('renaming a project that does not exist answers 404, like GET and DELETE', async () => {
  const res = await req('/api/project/no-such-project', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'Whatever' }),
  });
  assert.equal(res.status, 404, res.body);
});

test('renaming a project keeps its id, and reaches its members', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Before', folder: folder('renaming'), agents: ['nobody-here'] })).project;
  const res = await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'After' }),
  });
  assert.equal(res.status, 200, res.body);
  assert.equal(json(res).project.name, 'After');
  assert.equal(json(res).project.id, made.id, 'the id is what membership points at');
});

test('the description travels the routes: created, carried, updated alone, cleared', async () => {
  reset();
  const made = json(await post('/api/projects', {
    name: 'Q4 Marketing Plan', folder: folder('q4'),
    description: '  Build the campaign calendar and track deadlines.  ',
  })).project;
  assert.equal(made.description, 'Build the campaign calendar and track deadlines.');
  // GET carries it (the card and the detail read this list).
  const listed = json(await req('/api/projects')).projects.find((p) => p.id === made.id);
  assert.equal(listed.description, 'Build the campaign calendar and track deadlines.');
  // Description-only PUT: the name must not move, and the request must not
  // need to carry one (the old route ran rename unconditionally).
  const put1 = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ description: 'Second wording.' }),
  });
  assert.equal(put1.status, 200, put1.body);
  assert.equal(json(put1).project.description, 'Second wording.');
  assert.equal(json(put1).project.name, 'Q4 Marketing Plan', 'a description-only save must not touch the name');
  // Name-only PUT preserves the description it never mentioned.
  const put2 = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'Q4 Plan' }),
  });
  assert.equal(put2.status, 200, put2.body);
  assert.equal(json(put2).project.description, 'Second wording.', 'a rename must not blank the description');
  // Explicit empty clears -- deliberate, per the engine's own rule.
  const put3 = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ description: '' }),
  });
  assert.equal(put3.status, 200, put3.body);
  assert.strictEqual(json(put3).project.description, '');
});

test('a rename re-tells members and a description-only save leaves their files alone', async () => {
  reset();
  // ⚠️ Both directions of the re-tell gate, neither previously held: delete
  // the gate and the second assertion reds; invert it and the third does.
  const board = fleet.install([fleet.agent('telltest', { state: 'working' })]);
  try {
  const wdir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'telltest');
  fs.mkdirSync(wdir, { recursive: true });
  const file = path.join(wdir, 'CLAUDE.md');
  fs.writeFileSync(file, '# telltest\n');
  const made = json(await post('/api/projects', { name: 'Before name', folder: folder('retell'), agents: ['telltest'] })).project;
  const afterCreate = fs.readFileSync(file, 'utf8');
  assert.match(afterCreate, /Before name/, 'the premise: creation reached the member boot file');

  // ⚠️ The gate is held by the TOLD STAMP, not by byte-comparing the file:
  // blockBody carries only name and folder, so a re-tell fired on a
  // description-only save splices back identical text and the byte
  // comparison measures idempotence, never the gate (round 4 deleted the
  // gate outright and the file comparison stayed green). syncAgent stamps
  // told[key].at on EVERY call, so the stamp moves iff the re-tell fired.
  const stampOf = () => projects.readAll().find((x) => x.id === made.id).told.telltest.at;
  const stampAfterCreate = stampOf();
  assert.ok(stampAfterCreate, 'the premise: creation stamped the told verdict');
  // The breath goes HERE, before the description-only PUT: the equality
  // below is the assertion that catches a deleted gate, and it needs the
  // clock's millisecond granularity cleared far more than the notEqual
  // does (round 5: the two stamps ran 1ms apart under load).
  await new Promise((r) => setTimeout(r, 5));

  const descOnly = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ description: 'display-side words' }),
  });
  assert.equal(descOnly.status, 200, descOnly.body);
  assert.equal(stampOf(), stampAfterCreate,
    'a description-only save re-told the member (the stamp moved)');
  assert.equal(fs.readFileSync(file, 'utf8'), afterCreate,
    'a description-only save rewrote a boot file the block does not mention');

  // The stamp has millisecond resolution; two writes inside one ms read
  // equal and flake the inequality below. A 5ms breath is not a sleep-based
  // assertion, it is the clock's own granularity.
  await new Promise((r) => setTimeout(r, 5));
  const renamed = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'After name' }),
  });
  assert.equal(renamed.status, 200, renamed.body);
  assert.notEqual(stampOf(), stampAfterCreate,
    'the rename did not re-tell the member (the stamp never moved)');
  const afterRename = fs.readFileSync(file, 'utf8');
  assert.match(afterRename, /After name/, 'the rename never reached the member');
  assert.ok(!/Before name/.test(afterRename), 'the boot file still names a project that no longer goes by that');
  } finally {
    board.restore();
  }
});

test('a save that would move nothing is refused, not answered "saved"', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Immovable', folder: folder('immovable'), description: 'stays' })).project;
  // {} and a typo'd key both carry no field we recognise -- reporting 200
  // for either is a save the person believes happened.
  for (const body of [{}, { descrption: 'typo' }]) {
    const res = await req(`/api/project/${made.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} should be refused: ${res.body}`);
  }
  const list = json(await req('/api/projects')).projects;
  assert.equal(list[0].description, 'stays');
  assert.equal(list[0].name, 'Immovable');
});

test('a name has to be words at the ROUTE boundary too, on both routes', async () => {
  reset();
  const posted = await post('/api/projects', { name: { a: 1 }, folder: folder('typed-name') });
  assert.equal(posted.status, 400, posted.body);
  const made = json(await post('/api/projects', { name: 'Typed name', folder: folder('typed-name') })).project;
  const put = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: ['x'] }),
  });
  assert.equal(put.status, 400, put.body);
  assert.equal(json(await req('/api/projects')).projects[0].name, 'Typed name');
});

test('one rule for what a description IS, on both routes: words or refused', async () => {
  reset();
  // POST: String() used to store "[object Object]" while PUT silently
  // dropped the same value -- one field, two rules, split across routes.
  const posted = await post('/api/projects', { name: 'Typed', folder: folder('typed-desc'), description: { not: 'words' } });
  assert.equal(posted.status, 400, posted.body);
  const made = json(await post('/api/projects', { name: 'Typed', folder: folder('typed-desc'), description: 'real words' })).project;
  for (const bad of [{ not: 'words' }, ['a', 'b'], 7, true]) {
    const res = await req(`/api/project/${made.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ description: bad }),
    });
    assert.equal(res.status, 400, `description ${JSON.stringify(bad)} should be refused: ${res.body}`);
  }
  const after = json(await req('/api/projects')).projects[0];
  assert.equal(after.description, 'real words', 'a refused write changes nothing');
  // Over-length is refused at the route with the sentence, not cut.
  const long = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ description: 'x'.repeat(1001) }),
  });
  assert.equal(long.status, 400, long.body);
  assert.match(json(long).error, /longer than 1000/);
  // And null clears, as absence: the one field where null meant malformed.
  const nulled = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ description: null }),
  });
  assert.equal(nulled.status, 200, nulled.body);
  assert.strictEqual(json(nulled).project.description, '');
});

test('a failed half of a two-field save applies NOTHING, not the readable half', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Whole', folder: folder('whole-put'), description: 'original' })).project;
  // The name is valid, the description is refused: the rename must not have
  // happened when the route answers failure -- a 400 about a save that half
  // landed tells the caller a lie in the other direction.
  const res = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'Renamed anyway', description: 42 }),
  });
  assert.equal(res.status, 400, res.body);
  const after = json(await req('/api/projects')).projects[0];
  assert.equal(after.name, 'Whole', 'the valid half of a refused save must not land');
  assert.equal(after.description, 'original');
});

test('an archive-only PUT archives without renaming, and restore brings it back', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Season', folder: folder('archiving') })).project;

  const on = await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ archived: true }),
  });
  assert.equal(on.status, 200, on.body);
  assert.equal(json(on).project.archived, true);
  assert.ok(json(on).project.archivedAt);
  assert.equal(json(on).project.name, 'Season', 'a PUT with no name does not touch the name');

  const off = await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ archived: false }),
  });
  assert.equal(off.status, 200, off.body);
  assert.equal(json(off).project.archived, false);
  assert.equal(json(off).project.archivedAt, null);
});

test('a rename-only PUT does not touch archived', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Kept', folder: folder('kept-archived') })).project;
  await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ archived: true }),
  });
  const res = await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'Kept still' }),
  });
  assert.equal(res.status, 200, res.body);
  assert.equal(json(res).project.name, 'Kept still');
  assert.equal(json(res).project.archived, true, 'an absent field means leave it alone, never clear it');
});

test('a save that would move nothing is refused, not answered "saved"', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Immovable', folder: folder('immovable') })).project;
  // {} and a capitalised typo both carry no field we recognise -- 200 for
  // either is a save the person believes happened. On main the same {} was
  // already refused (rename ran unconditionally); conditional fields must
  // not turn that refusal into a silent success.
  for (const body of [{}, { Archived: true }]) {
    const res = await req(`/api/project/${made.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} should be refused: ${res.body}`);
  }
  // A carried name of the wrong type is refused loudly, not skipped.
  const bad = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 42 }),
  });
  assert.equal(bad.status, 400, bad.body);
  const list = json(await req('/api/projects')).projects;
  assert.equal(list[0].name, 'Immovable', 'a refused write changes nothing');
  assert.equal(list[0].archived, false);
});

test('an archive-only PUT leaves member instruction files untouched', async () => {
  reset();
  // The comment beside the re-tell gate claims it; this holds it.
  const board = fleet.install([fleet.agent('archtell', { state: 'working' })]);
  try {
    const wdir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'archtell');
    fs.mkdirSync(wdir, { recursive: true });
    const file = path.join(wdir, 'CLAUDE.md');
    fs.writeFileSync(file, '# archtell\n');
    const made = json(await post('/api/projects', { name: 'Quiet archive', folder: folder('quiet-archive'), agents: ['archtell'] })).project;
    const afterCreate = fs.readFileSync(file, 'utf8');
    assert.match(afterCreate, /Quiet archive/, 'the premise: creation reached the boot file');
    const res = await req(`/api/project/${made.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(res.status, 200, res.body);
    assert.equal(fs.readFileSync(file, 'utf8'), afterCreate,
      'archiving rewrote a boot file about a project whose name did not move');
  } finally {
    board.restore();
  }
});

test('a mixed body with one bad field applies NOTHING, not the good half', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Whole', folder: folder('whole-mixed') })).project;
  // The name is valid, archived is refused: the rename must not have landed
  // when the route answers failure -- a 400 about a save that half applied
  // tells the caller a lie in the other direction.
  const res = await req(`/api/project/${made.id}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ name: 'Renamed anyway', archived: 'yes' }),
  });
  assert.equal(res.status, 400, res.body);
  const after = json(await req('/api/projects')).projects[0];
  assert.equal(after.name, 'Whole', 'the valid half of a refused save must not land');
  assert.equal(after.archived, false);
});

test('archived refuses anything but a boolean, because "false" the string is not false', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Strict', folder: folder('strict-put') })).project;
  const res = await req(`/api/project/${made.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ archived: 'false' }),
  });
  assert.equal(res.status, 400, res.body);
  const list = json(await req('/api/projects')).projects;
  assert.equal(list[0].archived, false, 'a refused write changes nothing');
});

test('a name that cannot be decoded is refused rather than guessed at', async () => {
  const res = await req('/api/project/%ZZ');
  assert.equal(res.status, 400);
  assert.ok(res.type.includes('application/json'));
});

// ---------------------------------------------------------------------------
// A store we cannot read. Every route has to survive it, and none may pretend.
// ---------------------------------------------------------------------------

async function withCorruptStore(fn) {
  const f = projects.file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const had = fs.existsSync(f) ? fs.readFileSync(f) : null;
  fs.writeFileSync(f, '{corrupt');
  try { await fn(); } finally {
    if (had === null) { try { fs.rmSync(f); } catch { /* nothing to restore */ } }
    else fs.writeFileSync(f, had);
  }
}

test('a corrupt store does not kill the board, on any projects route', async () => {
  // ⚠️ MEASURED before the fix: the list route answered its honest 500 and the
  // very next request for ONE project took the whole process down (exit 9).
  // The app that watches the fleet dying on a plain read is worse than every
  // state the guards around it protect.
  await withCorruptStore(async () => {
    // ⚠️ The THREAD routes are in this list. Its first version enumerated
    // five routes under a name promising "any projects route", and the two
    // thread routes plus the folder preview were not among them -- round 14
    // replaced the thread GET's unreadable-500 with a 200 carrying an empty
    // conversation and the suite stayed green. An enumerating test's name is
    // a promise about the enumeration.
    const routes = [
      ['/api/projects', undefined],
      ['/api/project/anything', undefined],
      ['/api/project/anything/agent/mara', { method: 'POST', headers: { origin: base } }],
      ['/api/project/anything/agent/mara', { method: 'DELETE', headers: { origin: base } }],
      ['/api/project/anything', { method: 'DELETE', headers: { origin: base } }],
      ['/api/project/anything/thread/mara', undefined],
      ['/api/project/anything/thread/mara', {
        method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'hello' }),
      }],
    ];
    for (const [p, opts] of routes) {
      const res = await req(p, opts);
      // Exactly 500 (round 37): server.js argues at length that a store WE
      // cannot read must not answer 400, because 400 puts "we will not
      // overwrite your projects file" in front of somebody as if it were a
      // complaint about what they had typed. `>= 400` could not hold that
      // line -- inverting the status pick left it green.
      assert.equal(res.status, 500, `${p} answered ${res.status}, and an unreadable store is OUR fault, not the request's`);
      assert.ok(res.type.includes('application/json'), `${p} must still answer as JSON`);
      assert.ok(!/"projects":\s*\[\]/.test(res.body), `${p} must not report an empty list for a store it cannot read`);
    }
    // ⚠️ The control that matters: the server is STILL SERVING afterwards --
    // a corrupt projects file once killed the board process outright (exit 9)
    // through the one read that did not catch.
    //
    // ⚠️ This assertion could not fail. It read
    // `status < 500 || type.includes('application/json')`, and /api/status sets
    // that content-type on BOTH its 200 path and its 500 catch — so the right
    // disjunct is true for every response the route can produce, and the only
    // thing being tested was that `fetch` did not reject. It passed with the
    // route arbitrarily broken. Asked as what a dead or damaged board would
    // actually fail: a 200 carrying a real board.
    const alive = await req('/api/status');
    assert.equal(alive.status, 200, 'the board stopped answering after a corrupt projects file');
    assert.ok(alive.type.includes('application/json'));
    assert.ok(Array.isArray(JSON.parse(alive.body).agents),
      'the board answered, but not with a board');
  });
});

test('an unreadable store answers 500, never an empty list', async () => {
  await withCorruptStore(async () => {
    const res = await req('/api/projects');
    assert.equal(res.status, 500);
    assert.equal(json(res).projectsUnreadable, true);
    assert.ok(!('projects' in json(res)), '"you have none" is not something we know');
  });
});

test('taking an agent off returns the verdict for the instruction write too', async () => {
  reset();
  const made = json(await post('/api/projects', { name: 'Verdicts', folder: folder('verdicts'), agents: ['nobody-here'] })).project;
  const res = await req(`/api/project/${made.id}/agent/nobody-here`, {
    method: 'DELETE', headers: { origin: base },
  });
  assert.equal(res.status, 200);
  // ⚠️ Removing an agent also takes the block back OUT of its instruction file,
  // and that write can fail for every reason the add can. The page used to
  // check only `res.ok` and repaint as success, leaving a block naming a
  // project the agent is no longer on, silently. The route has to hand the
  // verdict over or the page cannot say so.
  assert.ok(json(res).told, 'the route reports what happened to the instruction file');
  assert.equal(json(res).told.state, projects.TOLD.COULD_NOT);
  assert.ok(json(res).told.because);
});

test('removing a project reports which members it could not re-tell', async () => {
  reset();
  const made = json(await post('/api/projects', {
    name: 'Leaving', folder: folder('leaving-route'), agents: ['nobody-here', 'nor-here'],
  })).project;

  const res = await req(`/api/project/${made.id}`, { method: 'DELETE', headers: { origin: base } });
  assert.equal(res.status, 200);
  const told = json(res).told;
  assert.equal(told.length, 2, 'one verdict per member, not a single summary');
  assert.ok(told.every((t) => t.state === projects.TOLD.COULD_NOT && t.because));
  assert.deepEqual(told.map((t) => t.agent).sort(), ['nobody-here', 'nor-here']);
});

test('creating a project reports the instruction-write verdicts as well', async () => {
  reset();
  const res = await post('/api/projects', {
    name: 'Made', folder: folder('made-route'), agents: ['nobody-here'],
  });
  assert.equal(res.status, 200);
  assert.equal(json(res).told[0].state, projects.TOLD.COULD_NOT);
  assert.equal(json(res).told[0].agent, 'nobody-here');
});

test('with a real board, a member row carries the display name and state', async () => {
  reset();
  // ⚠️ The other half of the seam. `/bin/echo` stands in for tmux everywhere
  // else in this file, which makes the roster permanently null -- so the routes
  // could describe members against a shape that has no display name at all and
  // every test here still passed. This one supplies a real pane listing.
  const board = fleet.install([fleet.agent('zeta', { state: 'working' })]);
  try {
    const made = json(await post('/api/projects', {
      name: 'Seam', folder: folder('seam-route'), agents: ['zeta'],
    })).project;

    const member = made.agents[0];
    assert.equal(member.present, true, 'a real card resolves through the route');
    assert.ok(member.name, 'the row has a display name to speak');
    // ⚠️ Against the CARD the fixture really produced, not against a string
    // typed here. `ok(member.state)` alone passes for any non-empty state, so
    // it would have gone on passing had the route started reporting every
    // member as `unknown` — which is the shape of the defect this test was
    // added for, one step milder.
    assert.equal(member.state, board.card('zeta').state);
    assert.equal(member.state, 'working');

    const list = json(await req('/api/projects'));
    assert.equal(list.agentsUnreadable, false, 'and the list says the look succeeded');
  } finally {
    board.restore();
  }
});

test('a roster we could not read is reported, never rendered as an empty fleet', async () => {
  reset();
  // ⚠️ The other half of the seam, and the path the header used to claim was
  // saturated when in fact nothing exercised it. `setPaneSource` returning null
  // is "tmux could not be asked", which must reach the page as "we could not
  // see them" and never as "you have none of them".
  let blind = null;
  try {
    const made = json(await post('/api/projects', {
      name: 'Blind', folder: folder('blind-route'), agents: ['zeta'],
    })).project;

    blind = fleet.blind();
    const res = await req('/api/projects');
    assert.equal(res.status, 200, 'the record is still readable');
    const body = json(res);
    assert.equal(body.agentsUnreadable, true, 'and the response says the look failed');
    const member = body.projects.find((p) => p.id === made.id).agents[0];
    assert.equal(member.present, false);
    assert.match(member.because, /cannot see this agent|never seen/);
  } finally {
    if (blind) blind.restore();
  }
});

test('an agent the person removed does not appear on a project row', async () => {
  reset();
  // ⚠️ Two derivations of "the fleet" is this codebase's worst habit, and the
  // projects roster was one: the board filters removed agents out and called
  // that "the whole user-visible half of a removal", while a project row still
  // showed the same agent as present with a live state -- and the write gate
  // still permitted splicing the block into its boot file. Kosmos would have
  // edited the instructions of an agent it had told the person was gone.
  const removal = require('./engine/remove');
  const board = fleet.install([fleet.agent('zeta', { state: 'working' })]);
  try {
    const made = json(await post('/api/projects', {
      name: 'Removed', folder: folder('removed-route'), agents: ['zeta'],
    })).project;
    // The control: while it is on the board, it reads as present.
    assert.equal(made.agents[0].present, true, 'the control: present before the removal');

    // Written through the store the removal engine reads, since `recordRemoval`
    // is deliberately not exported (removing is a route, not a library call).
    const removedFile = path.join(require('./engine/store').ROOT, 'removed.json');
    fs.mkdirSync(path.dirname(removedFile), { recursive: true });
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zeta', shownAs: 'zeta', stopped: true }]));
    assert.ok(removal.removedAgents().some((r) => r.name === 'zeta'), 'the control: the engine sees the removal');

    const after = json(await req('/api/projects')).projects.find((p) => p.id === made.id);
    assert.equal(after.agents[0].present, false, 'a removed agent is not present on a project row either');
  } finally {
    try { fs.rmSync(path.join(require('./engine/store').ROOT, 'removed.json')); } catch { /* never written */ }
    board.restore();
  }
});

// ---------------------------------------------------------------------------
// Talking to ONE agent on ONE project
//
// ⚠️ EVERY TEST BELOW ARMS THE tmux SEAM EXPLICITLY, and that is not optional
// here the way it is elsewhere in this file. `AGENT_WORKFORCE_TMUX_BIN` is
// `/bin/echo` for these tests, and `/bin/echo` EXITS ZERO — so an unarmed send
// would report `placed` for a keystroke that reached nothing, which is the one
// verdict this whole feature exists not to invent. The seam is installed per
// test and torn down in a `finally`, because a leaked runner would let a later
// test in this process type into whatever tmux is really on the machine.
// ---------------------------------------------------------------------------

const chat = require('./engine/chat');

/**
 * Arm the chat seam with a scripted tmux, and hand back what was called.
 *
 * ⚠️ THE JUST-BEFORE-SENDING PROBE IS ANSWERED SEPARATELY, and healthy by
 * default. `deliver` asks the pane about itself immediately before typing (see
 * `verifyAtSend` in engine/chat.js), so without this the first scripted answer
 * would be eaten by a read-only check and every send test would be measuring a
 * refusal instead of the send it was written for. Tests that care about the
 * probe pass one.
 */
function armChat(answers, probe) {
  const calls = [];
  const answerProbe = probe === undefined
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : probe;
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return answerProbe;
    /* #6249: the input-box read (capture-pane -e) is answered apart from the script, as the probe is, with a blank
       screen: no box to read, so each route test keeps the verdict it was written for. */
    if (args[0] === 'capture-pane' && args.includes('-e')) return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    // kosmos#10797: and so is the look for a question between the text and its Enter.
    const last = calls.slice(0, -1).reverse().find((c) => c[0] === 'paste-buffer' || c[0] === 'send-keys');
    if (args[0] === 'capture-pane' && last && last[0] === 'paste-buffer') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    return answers.length ? answers.shift() : { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  // The sends only, so an assertion about what was typed is not confused by the
  // read-only probe in front of it.
  calls.sends = () => calls.filter((args) => args[0] === 'send-keys');
  /* #3419: the body is now PASTED (set-buffer -b <buf> -- <chunk> then paste-buffer),
     with only the submit Enter left as a send-keys. `pastedMessages()` reassembles
     the pasted chunks into one whole message per Enter so a text assertion reads the
     delivered body. */
  calls.pastedMessages = () => {
    const out = [];
    let cur = '';
    let has = false;
    for (const a of calls) {
      if (a[0] === 'set-buffer') { cur += a[a.length - 1]; has = true; }
      else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && has) { out.push(cur); cur = ''; has = false; }
    }
    if (has) out.push(cur);
    return out;
  };
  return calls;
}
const said = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });

/**
 * A project with one agent on it, and the seam armed. Always torn down.
 *
 * ⚠️ THE THREAD STORE IS CLEARED TOO, and finding out why was worth the
 * paragraph. `reset()` removes `projects.json` only, and a project id is
 * derived from its NAME — so every test here rebuilt the SAME id and inherited
 * the previous test's messages. Three tests read another test's history and two
 * of them asserted the wrong verdict off it. A fixture that carries state
 * between tests is measuring a world the next test did not arrange.
 */
async function withThread(spec, answers, fn) {
  try { fs.rmSync(path.join(require('./engine/store').ROOT, 'chats'), { recursive: true, force: true }); }
  catch { /* nothing kept yet */ }
  const board = fleet.install([spec]);
  let calls;
  try {
    /* ⚠️ The script is armed AFTER the create, not before (#430): creating a
       project with a running member now types a pane line into that member,
       and armed first, that send SHIFTED the script -- ten tests measured a
       screen whose answer the setup had eaten. The create runs on the un-armed
       chat (dry-run in tests), which also keeps `calls.sends()` about the test
       body's own sends, the thing every zero-send assertion here counts. */
    const made = json(await post('/api/projects', {
      name: 'Thread ' + spec.name, folder: folder('thread-' + spec.name), agents: [spec.name],
      // #2707: a description makes this generic fixture a normal BRIEFED project, so the
      // brief-pending room note does not fire and pollute the many tests that use withThread
      // to assert on an otherwise-empty room. The note's own behavior is covered directly by
      // the dedicated #2707 tests, which create brief-LESS projects on purpose.
      // #4583: and a done, for the same reason: a goal with no done posts the done note.
      description: 'A briefed test project.', done: 'The test says so.',
    })).project;
    calls = armChat(answers);
    return await fn({ board, calls, project: made });
  } finally {
    chat.resetForTests();
    board.restore();
    clearReport(spec.name); // #2456: no self-report outlives the test that wrote it
  }
}

/* The raw-window tests below run with Engineering mode ON: eng-mode
   gates the SERVED viewport (never the capture the question derives
   from), and these assert the window's own mechanics. Each test writes
   the mode explicitly rather than assuming a default, and the Off
   serving gets its own test after them. */
function withEngMode(on) {
  const engmodeEngine = require('./engine/engmode');
  assert.equal(engmodeEngine.write({ on }).ok, true);
  return () => { try { fs.rmSync(engmodeEngine.FILE, { force: true }); } catch { /* fresh */ } };
}

test('the thread shows what the agent’s screen shows, labelled as the screen and not as speech', async () => {
  const restoreEng = withEngMode(true);
  reset();
  try {
  await withThread(fleet.agent('zeta', { state: 'working' }), [said('Reading the lease\n· Working\n')],
    async ({ project, calls }) => {
      const res = await req(`/api/project/${project.id}/thread/zeta`);
      assert.equal(res.status, 200);
      const body = json(res);
      assert.equal(body.agent.sessionName, 'zeta');
      assert.equal(body.viewport.text, 'Reading the lease\n· Working');
      assert.equal(body.viewport.because, null);
      assert.deepEqual(body.messages, [], 'nothing has been said to it yet');
      assert.equal(body.asking, false);
      assert.equal(body.question, null);
      // The capture is a capture, pinned to the exact pane.
      assert.equal(calls[0][0], 'capture-pane');
      assert.ok(calls[0].includes('-J'));
      assert.ok(calls[0].some((a) => typeof a === 'string' && a.startsWith('=zeta-discord:')));
    });
  } finally { restoreEng(); }
});

test('an agent the board calls "Needs you" hands the thread the question region', async () => {
  reset();
  // The stranded state: from the card that says "Needs you", the thread has to
  // be able to show WHAT it is asking. Same screen, same markers.
  await withThread(fleet.agent('zeta', { state: 'needs_you' }),
    [said('I want to delete the old build folder.\n\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n')],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.agent.state, 'needs_you');
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the thread must not be empty under a card that says it is asking');
      assert.match(body.question.text, /Do you want to proceed\?/);
      assert.match(body.question.text, /delete the old build folder/);
      assert.equal(body.questionBecause, null);
    });
});

test('#4006: a restart that did not come back reads needs_you but its thread does not claim a question', async () => {
  reset();
  const disruption = require('./engine/disruption');
  await withThread(fleet.agent('zeta', { state: 'stopped' }), [said('')], async ({ project }) => {
    disruption.begin('zeta', 'restart');
    disruption.fail('zeta', null);
    try {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.agent.state, 'needs_you', 'precondition: the failed restart reads needs_you');
      assert.equal(body.asking, false, 'the thread claims the agent is asking');
      assert.equal(body.questionBecause, null, 'the thread says it is waiting on an answer');
    } finally { disruption.clear('zeta'); }
  });
});

test('with Engineering mode off the served window is the truth in words, and the QUESTION still flows', async () => {
  const restoreEng = withEngMode(false);
  reset();
  try {
  await withThread(fleet.agent('zeta', { state: 'needs_you' }),
    [said('Do you want to proceed?\n \u276f 1. Yes\n 2. No\n')],
    async ({ project }) => {
      const res = await req(`/api/project/${project.id}/thread/zeta`);
      assert.equal(res.status, 200);
      const body = json(res);
      // The window is gated in words, never silently absent.
      assert.equal(body.viewport.text, null);
      assert.match(body.viewport.because, /engineering mode is off/);
      // ⚠️ THE CONTROL that makes the gate safe: the question derives
      // from the same capture, and Off must not blind it -- the first
      // cut of this gate did exactly that.
      assert.ok(body.question && /Do you want to proceed/.test(body.question.text),
        'Off blinded the needs-you question (safety gated as chrome)');
    });
  } finally { restoreEng(); }
});

test('kosmos#10790 a Codex member with a hook page open says which screen it is, not that no question was found', async () => {
  const page = '  SubagentStop hooks\n  Turn hooks on or off. Your changes are saved automatically.\n\n\u203a [x]  1  Unnamed hook\n\n  space/enter toggle \u00b7 esc back';
  reset();
  await withThread(fleet.agent('zeta', { state: 'needs_you', runner: 'codex', command: 'codex', screen: page }), [said(page)],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.question, null);
      assert.equal(body.questionBecause, 'one of Codex\u2019s hook pages is open there; press Escape in its Terminal until it closes');
    });
  // The waiting list has its own buttons, and Escape there means going on without the hooks.
  reset();
  const list = require('node:fs').readFileSync(require('node:path').join(__dirname, 'test-support', 'codex-screens', 'hook-review-table-80cols-0.169.0.txt'), 'utf8');
  await withThread(fleet.agent('zeta', { state: 'needs_you', runner: 'codex', command: 'codex', screen: list }), [said(list)],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.doesNotMatch(String(body.questionBecause), /Escape/);
    });
});

test('a card that says "Needs you" over a screen we cannot read SAYS so, rather than showing nothing', async () => {
  const restoreEng = withEngMode(true);
  reset();
  // The two reads are milliseconds apart and the pane redraws between them. A
  // silent empty question box under a "Needs you" card is the stranded state
  // rebuilt one step further in.
  try {
  await withThread(fleet.agent('zeta', { state: 'needs_you' }),
    [{ ran: true, status: 1, out: '', err: 'no server running' }],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.asking, true);
      assert.equal(body.question, null);
      // ⚠️ The COULD-NOT-READ sentence, not the not-in-the-capture one. One
      // string used to serve both facts, so a failed capture rendered as a
      // claim about what IS on a screen nobody read (round 14). The two
      // sentences are asserted apart here and in the test below.
      assert.match(body.questionBecause, /could not read its screen just now/);
      assert.doesNotMatch(body.questionBecause, /cannot find the question on its screen/);
      assert.equal(body.viewport.text, null);
      assert.match(body.viewport.because, /could not read its window/);
    });
  } finally { restoreEng(); }
});

/* #5223: the fixture cannot build a REPORTED needs_you (how a Windows agent asks), so the engine's Windows
   answer stands in for chat.viewport; engine/chat.test.js pins where that answer comes from (the
   reachedByChannel card). These pin that each route honours the flag rather than falling through to the
   could-not-read clause on a null text. The two routes compose the clause separately, so both are pinned. */
async function withNoWindowViewport(path, fn) {
  const restoreEng = withEngMode(true);
  reset();
  const real = chat.viewport;
  chat.viewport = () => ({ text: null, noWindow: true, because: chat.NO_WINDOW_BECAUSE });
  try {
    await withThread(fleet.agent('zeta', { state: 'needs_you' }),
      [{ ran: true, status: 1, out: '', err: 'no server running' }],
      async ({ project }) => fn(json(await req(path(project)))));
  } finally { chat.viewport = real; restoreEng(); }
}
function assertNoWindowClause(body) {
  assert.equal(body.asking, true);
  assert.equal(body.question, null);
  assert.match(body.questionBecause, /on Windows there is no screen to read the question from/);
  assert.doesNotMatch(body.questionBecause, /could not read/);
}

test('#5223: on the project thread, a Windows agent asking with no words says there is no screen, never could-not-read', () =>
  withNoWindowViewport((project) => `/api/project/${project.id}/thread/zeta`, (body) => {
    assertNoWindowClause(body);
    assert.equal(body.viewport.noWindow, true, 'the page reads the flag to drop its "right now" lead');
  }));

test('#5223: on the agent thread, a Windows agent asking with no words says there is no screen, never could-not-read', () =>
  withNoWindowViewport(() => '/api/agent/zeta/thread', assertNoWindowClause));

test('a "Needs you" card over a READABLE screen missing the markers says that, not could-not-read', async () => {
  const restoreEng = withEngMode(true);
  reset();
  // The other half of the split: the capture SUCCEEDED and the question
  // markers are not in it (the pane redrew between the two reads).
  try {
  await withThread(fleet.agent('zeta', { state: 'needs_you' }),
    [said('an ordinary screen with no prompt on it')],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.asking, true);
      assert.equal(body.question, null);
      assert.match(body.questionBecause, /cannot find the question on its screen/);
      assert.doesNotMatch(body.questionBecause, /could not read its screen/);
      assert.ok(body.viewport.text != null, 'control: the screen really was read');
    });
  } finally { restoreEng(); }
});

// ---------------------------------------------------------------------------
// #2456: a REPORTED needs_you handed us its question in the card's own
// `because`. When the live pane no longer shows it (a report does not decay,
// the TUI redrew past the marker), the thread shows those reported words
// rather than "we cannot find the question on its screen" - the three-surfaces
// -disagree gap Josh hit on the 0.6.47 re-test (the pill says needs-you, the
// header quotes a question, and the banner denied one existed).
//
// withThread clears each spec's self-report in its finally (see reset() above),
// so these arms need no per-test cleanup - a report written in one does not
// leak into the next.
// ---------------------------------------------------------------------------

test('#2456 (project) a reported needs_you shows its reported question when the live pane redrew past it', async () => {
  const restoreEng = withEngMode(true);
  reset();
  try {
  // The pane scrapes IDLE (no marker); the agent REPORTED needs_you with a
  // real question. So the fallback question comes from the report, not a menu.
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    [said('an ordinary screen, nothing waiting on it\n')],
    async ({ project }) => {
      const rec = require('./engine/selfreport').record('zeta',
        { state: 'needs_you', because: 'What should this project produce?' });
      assert.equal(rec.recorded, true, 'the report was not kept: ' + JSON.stringify(rec));
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      // Controls: the needs_you is REPORTED (not scraped) and the live pane
      // genuinely has no question, so the ONLY source left is the report.
      assert.equal(body.agent.state, 'needs_you');
      // Control via /api/status: the roster card carries `stateReported` (the
      // reduced project membership does not), and it confirms this needs_you is
      // REPORTED - the property the reported-question fallback turns on.
      const card1 = json(await req('/api/status')).agents.find((a) => a.sessionName === 'zeta');
      assert.equal(card1.stateReported, true, 'control: the needs_you is reported, not scraped');
      assert.equal(body.asking, true);
      assert.ok(body.question, 'a reported needs_you must not leave an empty question box');
      assert.equal(body.question.text, 'What should this project produce?');
      assert.equal(body.question.reported, true, 'tagged reported: the page says it told us, not that it is on screen');
      assert.equal(body.questionBecause, null, 'we are not failing to find a question the agent handed us');
    });
  } finally { restoreEng(); }
});

test('#2456 (project) a SCRAPED needs_you with no on-screen markers still says cannot-find, never a fabricated question', async () => {
  const restoreEng = withEngMode(true);
  reset();
  try {
  // The don't-regress arm: NO report, so stateReported is false and there are
  // no reported words to fall back to. The honest "cannot find" clause must
  // stand exactly as before - the fix must not invent a question from nothing.
  await withThread(fleet.agent('zeta', { state: 'needs_you' }),
    [said('an ordinary screen with no prompt on it')],
    async ({ project }) => {
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      const card2 = json(await req('/api/status')).agents.find((a) => a.sessionName === 'zeta');
      assert.equal(card2.stateReported, false, 'control: this needs_you is SCRAPED, so no reported words exist');
      assert.equal(body.asking, true);
      assert.equal(body.question, null, 'no report + no on-screen marker = no question, not a fabricated one');
      assert.match(body.questionBecause, /cannot find the question on its screen/);
    });
  } finally { restoreEng(); }
});

test('#2456 (project) a reported needs_you whose because is only the generic placeholder is not offered as a question', async () => {
  const restoreEng = withEngMode(true);
  reset();
  try {
  // The defensive gate: a `because` equal to the board's generic ASKING_GENERIC
  // carries no more than "it is asking, in general", so it is not shown as the
  // question the person should answer - the honest clause stands instead.
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    [said('an ordinary screen, nothing waiting on it\n')],
    async ({ project }) => {
      const rec = require('./engine/selfreport').record('zeta',
        { state: 'needs_you', because: require('./engine/status').ASKING_GENERIC });
      assert.equal(rec.recorded, true, 'the report was not kept: ' + JSON.stringify(rec));
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      const card3 = json(await req('/api/status')).agents.find((a) => a.sessionName === 'zeta');
      assert.equal(card3.stateReported, true, 'control: the needs_you is reported');
      assert.equal(body.asking, true);
      assert.equal(body.question, null, 'the generic placeholder is not a question to answer');
      assert.match(body.questionBecause, /cannot find the question on its screen/);
    });
  } finally { restoreEng(); }
});

test('#2456 (agent thread) a reported needs_you shows the reported question and draws no menu buttons', async () => {
  reset();
  // The agent-DM route runs the same fallback AND computes `options`. A
  // reported question is prose with no on-screen numbers, so it never draws
  // buttons even though a question is shown.
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    [said('an ordinary screen, nothing waiting on it\n')],
    async () => {
      const rec = require('./engine/selfreport').record('zeta',
        { state: 'needs_you', because: 'No brief for Project 1C. What should it produce?' });
      assert.equal(rec.recorded, true, 'the report was not kept: ' + JSON.stringify(rec));
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the agent thread must not leave an empty question box either');
      assert.equal(body.question.text, 'No brief for Project 1C. What should it produce?');
      assert.equal(body.question.reported, true);
      assert.equal(body.questionBecause, null);
      assert.equal(body.options, null, 'a reported prose question carries no numbered menu');
    });
});

test('#2456 (agent thread) a LIVE pane menu wins over the reported words, and still draws its buttons', async () => {
  reset();
  // Precedence: when the pane really is showing a menu now, that is the prompt
  // in front of the person and the only source that can carry buttons - it wins
  // over the reported words, which are the fallback for when it does not.
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    [said('I want to delete the old build folder.\n\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n')],
    async () => {
      const rec = require('./engine/selfreport').record('zeta',
        { state: 'needs_you', because: 'stale reported words that must NOT win' });
      assert.equal(rec.recorded, true, 'the report was not kept: ' + JSON.stringify(rec));
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the live pane question must show');
      assert.match(body.question.text, /Do you want to proceed\?/, 'the LIVE pane question wins, not the report');
      assert.doesNotMatch(body.question.text, /stale reported words/);
      assert.ok(!body.question.reported, 'a pane question is not tagged reported');
      assert.ok(body.options && body.options.length === 2, 'the live menu still draws its buttons');
    });
});

test('a POST to a project that is not there is the 404 sentence, not a raw throw', async () => {
  reset();
  // Round 14: deleting this guard left the suite green -- the GET sibling was
  // covered "on both verbs" in name only. Without it the caller gets a 400
  // carrying a raw TypeError string.
  const res = await post('/api/project/never-existed/thread/zeta', { text: 'hello' });
  assert.equal(res.status, 404);
  assert.match(json(res).error, /no project by that name/);
  assert.ok(!/TypeError|undefined/.test(json(res).error), 'our sentence, never a raw throw');
});

test('a blind roster reaches BOTH thread routes as agentsUnreadable, never as an empty fleet', async () => {
  reset();
  // Round 14: hardcoding agentsUnreadable:false on both thread routes left
  // the suite green -- fleet.blind() was only ever pointed at /api/projects.
  let blind = null;
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said(), said('screen')],
    async ({ project }) => {
      try {
        blind = fleet.blind();
        const got = json(await req(`/api/project/${project.id}/thread/zeta`));
        assert.equal(got.agentsUnreadable, true, 'the GET must say the look failed');
        const sent = json(await post(`/api/project/${project.id}/thread/zeta`, { text: 'while blind' }));
        assert.equal(sent.agentsUnreadable, true, 'the POST must say the look failed');
      } finally {
        if (blind) blind.restore();
      }
    });
});

/**
 * #2005: the project thread routes (read presence 7761, send presence 7965,
 * trust-hold 7975) now resolve a name the way the #989 recovery route does --
 * exact-first, then case-fold, never safeKey-strip, ours-preferring -- so every
 * send route agrees on which card a name reaches. Three arms: a mis-cased name
 * REACHES; a strip-only name does NOT (the case-fold-not-strip boundary #989
 * drew); and a case-folded NON-ours match passes presence but is still refused
 * at delivery, so the looser presence gate opens no send hole.
 */
test('#2005: a mis-cased name reaches the project agent on both the read and send routes', async () => {
  reset();
  await withThread(fleet.agent('mara', { state: 'idle' }), [said('on the lease'), said(), said()],
    async ({ project, calls }) => {
      // READ (server.js:7761): a mis-cased GET resolves to the real card, not a 404.
      const read = await req(`/api/project/${project.id}/thread/Mara`);
      assert.equal(read.status, 200, 'the READ route must resolve a mis-cased name (#2005)');
      assert.equal(json(read).agent.sessionName, 'mara', 'resolved to the card, not the typed case');
      // SEND (server.js:7965): a mis-cased POST places the text into the agent.
      const sent = json(await post(`/api/project/${project.id}/thread/Mara`, { text: 'have a look' }));
      assert.equal(sent.delivery.state, 'placed', 'the send must reach an OURS agent under a mis-cased name');
      assert.equal(calls.sends()[0][0], 'send-keys', 'and the text was actually typed');
    });
});

test('#2005: a strip-only name does NOT resolve on the thread routes (case-fold, never safeKey)', async () => {
  reset();
  // `Ma.ra` sanitises to `mara` under store.safeKey but does not CASE-FOLD to it.
  // #989 keeps the send path stricter than the route gate: a name that merely
  // strips to a live agent must be refused, or a send types into a conversation it
  // was never aimed at. resolveCard case-folds only, so this stays a 404 on both.
  await withThread(fleet.agent('mara', { state: 'idle' }), [said(), said()],
    async ({ project }) => {
      assert.equal((await req(`/api/project/${project.id}/thread/Ma.ra`)).status, 404,
        'a strip-only name must not resolve on the READ route');
      assert.equal((await post(`/api/project/${project.id}/thread/Ma.ra`, { text: 'x' })).status, 404,
        'nor on the SEND route');
    });
});

test('#2005: a case-folded NON-ours match passes presence but is refused at delivery', async () => {
  reset();
  // The send-path safety the case-fold must not break: a pane holding somebody
  // else's session under one of our names resolves for PRESENCE (resolveCard) but
  // is refused at DELIVERY (chat.deliver -> addressable requires isNamedOurs), so
  // the mis-cased presence gate opens no send hole.
  await withThread(fleet.stranger('mara', { state: 'idle' }), [said(), said()],
    async ({ project }) => {
      const sent = json(await post(`/api/project/${project.id}/thread/Mara`, { text: 'hello' }));
      assert.equal(sent.delivery.state, 'could_not',
        'a NON-ours like-named pane is refused at delivery even when presence case-folds');
    });
});

test('#2005: a mis-cased send RECORDS under the canonical name, and a mis-cased read FINDS it (no false "unfilable")', async () => {
  reset();
  // The thread file keys on the canonical name (threadFile requires safeKey(key)===key),
  // so once presence case-folds, the read/write must use member.sessionName or a filable
  // agent (mara) is wrongly called unfilable for a mis-cased URL (Mara) -- the send would
  // deliver but not record, and the read would show an empty "we cannot keep a conversation"
  // panel. Round-trip proves both routes file under the canonical name.
  await withThread(fleet.agent('mara', { state: 'idle' }), [said(), said(), said(), said(), said()],
    async ({ project }) => {
      const sent = json(await post(`/api/project/${project.id}/thread/Mara`, { text: 'have a look' }));
      assert.equal(sent.delivery.state, 'placed');
      assert.equal(sent.recorded, true, 'a mis-cased send must RECORD, not just deliver (#2005 sibling)');
      // a DIFFERENTLY mis-cased read finds the canonically-filed message, not an empty unfilable panel
      const read = json(await req(`/api/project/${project.id}/thread/MARA`));
      assert.deepEqual(read.messages.map((m) => m.text), ['have a look'],
        'the mis-cased read finds the message filed under the canonical name');
      assert.notEqual(read.historyUnfilable, true, 'a filable agent must not be called unfilable for a mis-cased URL');
      // and the exact-case read agrees -- same file
      const exact = json(await req(`/api/project/${project.id}/thread/mara`));
      assert.deepEqual(exact.messages.map((m) => m.text), ['have a look']);
    });
});

test('#2005: a mis-cased URL to a CAPITALIZED ours agent stays unfilable (canonical name, not a lowercased key)', async () => {
  reset();
  // The fix files under member.sessionName. For an ours agent whose canonical name is
  // itself non-safeKey (a capital), that name is GENUINELY unfilable, and the fix must
  // PRESERVE that -- resolving 'casey' -> card 'Casey' must stay unfilable, not get
  // silently filed under the lowercased key a safeKey-based fix would have produced.
  // (This is the case-fold-not-safeKey boundary, one layer in: it pins that the record
  // key is the resolved canonical name, not store.safeKey(name).)
  await withThread(fleet.agent('Casey', { state: 'idle' }), [said(), said(), said()],
    async ({ project }) => {
      const sent = json(await post(`/api/project/${project.id}/thread/casey`, { text: 'hi' }));
      assert.equal(sent.delivery.state, 'placed', 'delivery still works (deliver case-folds to the pane)');
      assert.equal(sent.recorded, false, 'a genuinely-unfilable ours name is not silently filed under a lowercased key');
      const read = json(await req(`/api/project/${project.id}/thread/CASEY`));
      assert.equal(read.historyUnfilable, true, 'the genuinely-unfilable state is preserved for a capitalized ours name');
    });
});

test('sending places the text into the agent’s own session, and says only that', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said()],
    async ({ project, calls }) => {
      const res = await post(`/api/project/${project.id}/thread/zeta`, { text: 'have a look at the lease' });
      assert.equal(res.status, 200);
      const body = json(res);
      // ⚠️ Membership FIRST, then the exact state (round 24): asserted the
      // other way round, the membership check sat below a line that had
      // already pinned 'placed', so it could only fail if the line above
      // already had -- unfalsifiable, inside the docblock diagnosing
      // exactly that shape.
      assert.ok(Object.values(chat.DELIVERY).includes(body.delivery.state),
        `the route answered a verdict the engine does not define: ${body.delivery.state}`);
      assert.equal(body.delivery.state, 'placed');
      assert.equal(body.recorded, true);
      // The POST answers a VERDICT, not the record (round 38): it used to
      // carry the whole thread (up to 1000 rows, ~2MB) in a `messages`
      // field nothing read, on the sibling of the GET that round 36 had
      // just bounded with TAIL. The page refreshes through the GET.
      assert.ok(!('messages' in body),
        'the POST response carries the thread again, an unread unbounded payload');
      /**
       * ⚠️ THE VOCABULARY IS ASSERTED, because the whole discipline of this
       * feature is what the answer is allowed to CLAIM: anything meaning
       * "received", "read" or "delivered to the agent" would be a claim about a
       * program's understanding that a keystroke cannot support.
       *
       * ⚠️ AGAINST THE ENGINE'S OWN SET, and the previous version of this line
       * was wrong twice over. It hard-coded `['placed', 'could_not']` under a
       * comment calling them "the only two verdicts" — which had stopped being
       * true when `unconfirmed` landed, so the enumeration was stale — and it
       * sat three lines below an assertion that the state equals `placed`, so
       * it could not have failed whatever the set said. An unfalsifiable check
       * guarding a stale fact is worse than no check: it reads as coverage.
       */
      // #3419: the text is PASTED, then a separate Enter submits it.
      assert.equal(calls.pastedMessages()[0], 'have a look at the lease');
      const sends = calls.sends();
      assert.deepEqual(sends[0].slice(-1), ['Enter'], 'the only send-keys is the submit Enter');
      // And the pane was asked about itself first, read-only, before any keystroke.
      assert.equal(calls[0][0], 'display-message');
    });
});

test('reusing a project name moves the earlier conversation aside, and the ROUTE says so', async () => {
  reset();
  // ⚠️ The engine's supersededBecause was pinned (engine/chat.test.js) and
  // the route forwarding it was pinned by nothing: nulling the field in
  // server.js left 718 tests green (round 24) while the page lost the one
  // sentence accounting for a file renamed on somebody's disk. This drives
  // the whole story over routes: same name, freed id, second conversation.
  const spec = fleet.agent('zeta', { state: 'idle' });
  try { fs.rmSync(path.join(require('./engine/store').ROOT, 'chats'), { recursive: true, force: true }); }
  catch { /* nothing kept yet */ }
  const board = fleet.install([spec]);
  armChat([said(), said()]);
  try {
    const first = json(await post('/api/projects', {
      name: 'Twice told', folder: folder('twice-told'), agents: ['zeta'] })).project;
    const one = json(await post(`/api/project/${first.id}/thread/zeta`, { text: 'to the first' }));
    assert.equal(one.recorded, true);
    assert.equal(one.supersededBecause, null, 'nothing to move aside on a fresh conversation');
    await req(`/api/project/${first.id}`, { method: 'DELETE', headers: { origin: base } });
    armChat([said(), said()]);
    const second = json(await post('/api/projects', {
      name: 'Twice told', folder: folder('twice-told'), agents: ['zeta'] })).project;
    // The control that makes this the supersede case at all: the reused
    // name takes the freed id, so the second conversation lands on the
    // first one's file.
    assert.equal(second.id, first.id, 'the reused name must take the freed id for this test to test anything');
    const two = json(await post(`/api/project/${second.id}/thread/zeta`, { text: 'to the second' }));
    assert.equal(two.recorded, true);
    assert.match(String(two.supersededBecause), /kept aside/,
      'the route must carry the moved-aside sentence to the page');
  } finally {
    chat.resetForTests();
    board.restore();
  }
});

test('what was sent is kept, with the verdict on sending it, and read back on the next look', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said(), said('screen')],
    async ({ project }) => {
      await post(`/api/project/${project.id}/thread/zeta`, { text: 'first thing' });
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.messages.length, 1);
      assert.equal(body.messages[0].text, 'first thing');
      assert.equal(body.messages[0].delivery.state, 'placed');
      assert.ok(body.messages[0].at);
    });
});

test('a send that could NOT be delivered is recorded too, so the thread does not rewrite its own history', async () => {
  reset();
  // A pane we cannot tie to the name: refused before tmux is touched, and the
  // attempt is still the person's to see later.
  await withThread(fleet.stranger('zeta', { state: 'working' }), [],
    async ({ project, calls }) => {
      const body = json(await post(`/api/project/${project.id}/thread/zeta`, { text: 'are you there' }));
      assert.equal(body.delivery.state, 'could_not');
      assert.match(body.delivery.because, /cannot tell that it is this agent/);
      assert.equal(body.recorded, true);
      assert.equal(calls.sends().length, 0, 'nothing was typed anywhere');
      const back = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(back.messages[0].delivery.state, 'could_not');
    });
});

test('an empty message is refused before anything is looked up', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project, calls }) => {
    const res = await post(`/api/project/${project.id}/thread/zeta`, { text: '   ' });
    assert.equal(res.status, 400);
    assert.match(json(res).error, /write something to send/);
    assert.equal(calls.sends().length, 0);
  });
});

test('a thread for an agent that is not on the project is a 404, on both verbs', async () => {
  reset();
  // ⚠️ A ROUTING RULE, NOT A PERMISSION. Nothing here confines an agent to a
  // project. What it refuses is turning this route into a general "type into
  // any agent on this machine" endpoint that merely takes a project id.
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project, calls }) => {
    const got = await req(`/api/project/${project.id}/thread/nobody-here`);
    assert.equal(got.status, 404);
    assert.match(json(got).error, /not on this project/);
    const sent = await post(`/api/project/${project.id}/thread/nobody-here`, { text: 'hello' });
    assert.equal(sent.status, 404);
    assert.equal(calls.sends().length, 0, 'a refused route types nothing');
  });
});

test('a thread on a project that does not exist is a 404, not a blank screen', async () => {
  reset();
  const got = await req('/api/project/no-such-project/thread/zeta');
  assert.equal(got.status, 404);
  assert.match(json(got).error, /no project by that name/);
});

test('sending is a WRITE, so another website cannot fire it', async () => {
  /**
   * ⚠️ THE STRONGEST WRITE ON THIS SERVER, asserted rather than inherited. Every
   * other route here got its cross-site guard by being a POST and was tested
   * for it; this one arrived later and would have inherited the guard silently
   * — the new-sibling-does-not-inherit shape this repo has shipped before
   * (the removal routes joined neither the borrowed-name gate nor its "every
   * write route" test).
   *
   * ⚠️ AND THE STATUS IS ASSERTED, not merely "not 200". A 404 would also
   * satisfy `notEqual(200)` while meaning the guard never ran at all — the
   * refusal has to be the cross-site one, on a route and a project that exist.
   */
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project, calls }) => {
    // The control: the same request from this origin is accepted, so the
    // refusal below is the guard and not a broken route.
    const fine = await post(`/api/project/${project.id}/thread/zeta`, { text: 'from the page itself' });
    assert.equal(fine.status, 200, 'the control: this route works from its own page');

    const res = await req(`/api/project/${project.id}/thread/zeta`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
      body: JSON.stringify({ text: 'do something regrettable' }),
    });
    assert.equal(res.status, 403, `a cross-site POST was answered ${res.status}, not refused`);
    // #3419: exactly one message reached the keyboard — the control. The
    // cross-site POST added none.
    assert.equal(calls.pastedMessages().length, 1,
      'a cross-site request reached an agent’s keyboard (the control send is the only one expected)');
  });
});

test('a conversation we cannot read is reported as unreadable, never as nothing said', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said(), said('screen')],
    async ({ project }) => {
      await post(`/api/project/${project.id}/thread/zeta`, { text: 'something worth keeping' });
      // The control: it reads back before the file is damaged.
      assert.equal(json(await req(`/api/project/${project.id}/thread/zeta`)).messages.length, 1);

      const file = chat.threadFile(project.id, 'zeta');
      fs.writeFileSync(file, '{ not json');
      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.messages, null, 'null is "we could not read them"; [] would be a claim');
      assert.match(body.historyBecause, /cannot make sense of it/);
      // ⚠️ The OTHER TWO channels are asserted off, here and in each
      // sibling: the three history sentences were built to be mutually
      // exclusive, and nothing held that -- round 14 set all three true in
      // one arm and the suite stayed green, which is the all-three-sentences
      // -on-one-screen collapse this branch was built around.
      assert.equal(body.historyOther, false);
      assert.equal(body.historyUnfilable, false);
      // And the rest of the screen still renders: the agent's side is a
      // different object with a different owner, and it failed nothing.
      assert.equal(body.agent.sessionName, 'zeta');
    });
});

// ---------------------------------------------------------------------------
// Creating a project without a folder picker
// ---------------------------------------------------------------------------

test('a project created with no folder gets one made for it, and says where', async () => {
  reset();
  const res = await post('/api/projects', { name: 'No picker' });
  assert.equal(res.status, 200);
  const made = json(res).project;
  assert.equal(made.folder, path.join(projects.projectsRoot(), 'No picker'));
  assert.equal(made.folderState.state, projects.FOLDER.READABLE, 'and it is really there');
});

test('the route says where a project WOULD go, and makes nothing while it answers', async () => {
  // ⚠️ ONE derivation. The add screen shows this path before creating, and a
  // copy of the rule in the page would drift from the directory on disk the
  // first time the rule changed.
  const res = await req('/api/project-folder?name=' + encodeURIComponent('Q3/Q4 planning'));
  assert.equal(res.status, 200);
  const body = json(res);
  assert.equal(body.problem, null);
  // "Asking must not create" is asserted BEFORE the act-agreement check
  // below, because that check performs the act. The order is the test.
  assert.ok(body.path && !fs.existsSync(body.path), 'asking must not create');
  // Agreement with the act, not a restated spelling (round 37, same shape as
  // the case-correction test below): `path.join(root, 'Q3-Q4 planning')`
  // re-derived the `/ -> -` fold in the test, so the pair could drift from
  // the directory the button actually makes and both would stay green.
  assert.equal(body.path, projects.makeFolder('Q3/Q4 planning'),
    'the route previewed one path and the act produced another');
});

test('a name we cannot make a folder out of comes back as a SENTENCE at 200, not an error', async () => {
  // It goes under a field somebody is still typing in. A 500 there would make
  // the screen catch and render an error state over a half-typed name.
  const res = await req('/api/project-folder?name=' + encodeURIComponent('..'));
  assert.equal(res.status, 200);
  assert.equal(json(res).path, null);
  assert.match(json(res).problem, /already has a meaning/);
});

test('a path-hostile name is refused by the create route too, with a sentence', async () => {
  reset();
  const res = await post('/api/projects', { name: '..' });
  assert.equal(res.status, 400);
  assert.match(json(res).error, /already has a meaning/);
  assert.ok(!/Error:|at Object\./.test(json(res).error), 'our sentence, never a raw throw');
});

test('the folder route answers as JSON with a query string, like every sibling', async () => {
  const res = await req('/api/project-folder?name=Lease&t=1');
  assert.ok(res.type.includes('application/json'), res.type);
});

test('a send we could not confirm is NOT reported as a failure, or the person sends it twice', async () => {
  reset();
  /**
   * ⚠️ THE WHOLE POINT OF THE THIRD STATE, at the route. The text reached the
   * composer and the Enter did not go through — so "could not deliver" is both
   * untrue and dangerous: the obvious next thing a person does is send it
   * again, and on a permission prompt the second copy answers a question the
   * first one already answered.
   */
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    // #3419: set-buffer OK, paste-buffer OK (text reached the composer), then the
    // submit Enter fails — the "landed but not submitted" case.
    [said(), said(), { ran: true, spawnFailed: false, status: 1, out: '', err: 'no current session' }],
    async ({ project }) => {
      const body = json(await post(`/api/project/${project.id}/thread/zeta`, { text: 'answer this' }));
      assert.equal(body.delivery.state, 'unconfirmed');
      assert.notEqual(body.delivery.state, 'could_not');
      assert.match(body.delivery.because, /may be sitting in its composer unsent/);
      // ⚠️ The route carries the FACT. Where to look is the page's sentence,
      // asserted on the rendered page by docs/browser-checks/render-thread.js —
      // an engine that also gave instructions produced three of them, stacked,
      // pointing somewhere different each time.
      assert.ok(!/screen is below|conversation above/i.test(body.delivery.because));
      // And it is kept that way, so a later read does not turn it back into a
      // failure the person would act on.
      const back = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(back.messages[0].delivery.state, 'unconfirmed');
    });
});

test('#10792 a person\'s line to a member in its place in a project may answer the question that member has open', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const real = chat.deliverAsync;
    let opts = null;
    chat.deliverAsync = (...a) => { opts = a[5]; return real(...a); };
    try { await post(`/api/project/${project.id}/thread/zeta`, { text: '2' }); } finally { chat.deliverAsync = real; }
    assert.equal(opts && opts.mayAnswer, true);
  });
});

test('a send that never reached tmux IS a failure, because re-sending is the right thing to do', async () => {
  reset();
  // The other side of the line: nothing was typed, so the person should send
  // again — and the verdict is the one that tells them so.
  await withThread(fleet.agent('zeta', { state: 'idle' }),
    [{ ran: false, spawnFailed: true, status: null, out: '', err: 'ENOENT' }],
    async ({ project }) => {
      const body = json(await post(`/api/project/${project.id}/thread/zeta`, { text: 'hello' }));
      assert.equal(body.delivery.state, 'could_not');
    });
});

test('the verdict says what the agent was doing, and keeps saying it on every later read', async () => {
  reset();
  // ⚠️ "Placed with zeta" is exactly true and invites the wrong
  // inference — that zeta is reading it. A Claude that is mid-task does not
  // consume its composer until it finishes.
  await withThread(fleet.agent('zeta', { state: 'working' }), [said(), said(), said('screen')],
    async ({ project, board }) => {
      const body = json(await post(`/api/project/${project.id}/thread/zeta`, { text: 'have a look at the lease' }));
      assert.equal(body.delivery.state, 'placed');
      // Against the card the fixture really produced, so the thread and the
      // agent's own card cannot disagree about what it was doing.
      assert.equal(body.delivery.paneState, board.card('zeta').state);
      assert.match(body.delivery.paneNote, /mid-task/);

      const back = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.match(back.messages[0].delivery.paneNote, /mid-task/,
        '"why did nothing happen?" is asked an hour later, so the note has to survive the read');
    });
});

test('a project reusing an earlier name says its OWN conversation is empty, not that we cannot read it', async () => {
  /**
   * ⚠️ THREE FALSE SENTENCES CAME OUT OF ONE COLLAPSED BRANCH. Reported through
   * the same channel as a corrupt file, this state told the person "We cannot
   * read what you have sent this agent" — we read it perfectly well and chose
   * not to show it — and then "this is not saying you have sent nothing", which
   * manufactures the opposite wrong idea, because for THIS project they have
   * sent nothing and that is the useful fact.
   *
   * Withheld and unreadable are different answers, so they travel separately.
   */
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said(), said('screen')],
    async ({ project }) => {
      await post(`/api/project/${project.id}/thread/zeta`, { text: 'said to the first project' });
      // The control: this project reads its own message back.
      assert.equal(json(await req(`/api/project/${project.id}/thread/zeta`)).messages.length, 1);

      // Re-stamp the stored thread as belonging to an EARLIER project of this
      // name, which is what a remove-and-recreate leaves behind.
      const file = chat.threadFile(project.id, 'zeta');
      const was = JSON.parse(fs.readFileSync(file, 'utf8'));
      was.projectBornAt = '2020-01-01T00:00:00.000Z';
      fs.writeFileSync(file, JSON.stringify(was));

      const body = json(await req(`/api/project/${project.id}/thread/zeta`));
      assert.equal(body.historyOther, true, 'the withheld state is not distinguished from unreadable');
      assert.deepEqual(body.messages, [],
        'this project has genuinely sent nothing, and an empty list is the true answer');
      assert.equal(body.historyBecause, null,
        'a state we read and withheld must not be reported as one we could not read');
      assert.equal(body.historyUnfilable, false, 'the channels stay mutually exclusive');
    });
});

test('the folder-preview ROUTE answers the case-corrected path, not the raw derivation', async () => {
  // ⚠️ The route's docblock is where "the path shown is the path the act
  // produces" is promised, and swapping folderPathPreview back to
  // folderPathFor there failed nothing (round 13) -- the engine function was
  // covered, its one caller was not. Same volume-portable shape as the
  // engine test: the assertion is agreement with the act, not a spelling.
  reset();
  fs.mkdirSync(path.join(projects.projectsRoot(), 'Lease'), { recursive: true });
  // #5424: whether `lease` opens `Lease` is the disk's answer (yes on macOS and Windows, no on Linux).
  const sameFolder = fs.existsSync(path.join(projects.projectsRoot(), 'lease'));
  const body = json(await req('/api/project-folder?name=lease'));
  assert.equal(body.problem, null);
  assert.equal(body.exists, sameFolder, 'the route previews ADOPT exactly when this name opens a folder (round 17)');
  const made = projects.makeFolder('lease');
  assert.equal(body.path, made, 'the route previewed one path and the act produced another');
  assert.equal(path.basename(made), sameFolder ? 'Lease' : 'lease',
    'a case-insensitive disk adopts Lease; a case-sensitive one makes lease beside it');
  const fresh = json(await req('/api/project-folder?name=Entirely%20new%20here'));
  assert.equal(fresh.exists, false, 'control: a fresh name previews as make');
});

test('the folder-preview ROUTE carries the blocked arm, not just the engine', async () => {
  // ⚠️ Same round-13 shape as the test above: the engine's third arm is
  // covered (engine/projects.test.js), but `blocked: preview.blocked || null`
  // in the route was held by nothing -- hardcoding `blocked: null` there left
  // the whole suite green while the add screen went back to promising
  // "Kosmos will make this at X" over a path makeFolder refuses (round 37).
  reset();
  fs.writeFileSync(path.join(projects.projectsRoot(), 'Occupied'), 'a file, not a folder');
  const body = json(await req('/api/project-folder?name=Occupied'));
  assert.equal(typeof body.blocked, 'string',
    'a FILE at the path must reach the page as the engine\'s own refusal sentence');
  assert.ok(body.blocked.length > 0, 'the refusal is a sentence, not an empty flag');
  // The control, so this cannot pass by the route answering blocked for
  // everything: a makeable name previews with the arm empty.
  const clear = json(await req('/api/project-folder?name=Makeable%20here'));
  assert.equal(clear.blocked, null, 'control: a makeable path previews unblocked');
});

test('an undecodable segment on the THREAD verbs is refused, both verbs', async () => {
  // The plain project route's %ZZ test does not cover these: each verb calls
  // decodeSegment on its own two segments and answers its own 400 (round 37).
  const got = await req('/api/project/%ZZ/thread/zeta');
  assert.equal(got.status, 400);
  assert.ok(got.type.includes('application/json'));
  const posted = await req('/api/project/abc/thread/%ZZ', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ text: 'hello' }),
  });
  assert.equal(posted.status, 400);
  assert.ok(posted.type.includes('application/json'));
});

test('the POST route really stamps projectBornAt, read off the file it wrote', async () => {
  /**
   * ⚠️ THE WIRING, not the guard. The engine's reuse guard is well covered,
   * but every test of it re-stamped the file BY HAND, overwriting whatever
   * the route had written -- so dropping `project.createdAt` from the route's
   * appendMessage call left the whole suite green (measured, round 12) while
   * every new thread was born with projectBornAt null, which makes the
   * mismatch check inert for all of them: a recreated project of the same
   * name would inherit the earlier project's conversation, the exact defect
   * the guard exists for. This reads the file the route ACTUALLY wrote.
   */
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [said(), said(), said('screen')],
    async ({ project }) => {
      await post(`/api/project/${project.id}/thread/zeta`, { text: 'stamp me' });
      const was = JSON.parse(fs.readFileSync(chat.threadFile(project.id, 'zeta'), 'utf8'));
      assert.ok(project.createdAt, 'control: the project carries a createdAt to stamp');
      assert.equal(was.projectBornAt, project.createdAt,
        'the route must stamp the thread with the project’s own birth time');
    });
});

test('an agent whose name cannot be FILED under is told the truth, not the two false sentences', async () => {
  /**
   * ⚠️ THE CASE THAT SLIPPED PAST EVERY EARLIER ROUND. `chat.threadFile`
   * refuses an agent whose session name is not already its own store key — a
   * capital or a dot — which is exactly what adopting the pre-existing
   * `-discord` fleet produces, and exactly the capitalised names Josh asked to
   * be able to use. The refusal is RIGHT: relaxing it would fold `MyBot` and
   * `mybot` onto one file, which is the case-collision blocker this branch
   * already killed.
   *
   * What was wrong was the reporting. The refusal went down the same channel as
   * a corrupt file, so the screen said "We cannot read what you have sent this
   * agent" (there is no file to read, and never will be) and "this is not
   * saying you have sent nothing" (nothing is kept for this agent anywhere).
   * Both false, in opposite directions, on the one screen this branch built to
   * stop exactly that.
   *
   * ⚠️ The "corrupt file" test does NOT cover this, which is how it slipped:
   * that one plants a damaged file under a filable name.
   */
  for (const name of ['MyBot', 'my.bot']) {
    reset();
    await withThread(fleet.agent(name, { state: 'idle' }), [said(), said(), said('screen')],
      async ({ project }) => {
        const body = json(await req(`/api/project/${project.id}/thread/${encodeURIComponent(name)}`));
        assert.equal(body.historyUnfilable, true, `${name}: the unfilable state has no channel of its own`);
        assert.deepEqual(body.messages, [], `${name}: an empty list is the honest shape when no file exists`);
        assert.equal(body.historyOther, false, `${name}: this is not an earlier project's conversation`);
        // historyBecause is non-null here BY DESIGN (the unfilable sentence
        // rides that channel); exclusivity for this arm is the Other flag.
        assert.match(body.historyBecause, /agent name we can keep a thread under/);
        // ⚠️ AND IT PROMISES NOTHING ABOUT DELIVERY. This state fires on the
        // SHAPE OF THE NAME and knows nothing about whether the agent is
        // reachable — a member with no such session answers could_not on every
        // send, so a standing 'messages are delivered' promise here is false
        // exactly when the person most needs the screen to be right.
        assert.ok(!/delivered/i.test(JSON.stringify(body)),
          `${name}: the unfilable answer promises delivery it cannot know about`);

        // ⚠️ AND SENDING STILL WORKS. The words reach the agent's session; only
        // the keeping does not, and the send-time answer says both.
        const sent = json(await post(`/api/project/${project.id}/thread/${encodeURIComponent(name)}`,
          { text: 'this reaches you but is not kept' }));
        assert.equal(sent.delivery.state, 'placed', `${name}: delivery must not be collateral damage`);
        assert.equal(sent.recorded, false, `${name}: nothing can be recorded under this name`);
        assert.match(sent.recordedBecause, /agent name we can keep a thread under/);
      });
  }
});

test('the thread GET returns a bounded tail with the older count stated, never the whole 1000', async () => {
  // ⚠️ Round 36: the poll fetched the entire array every five seconds; at
  // the engine's own ceilings that is ~2MB of parse-and-stringify per tick
  // on a synchronous server. The tail is 200 and `olderCount` carries the
  // truth the page states.
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const chat = require('./engine/chat');
    /* #6059: one write after the first append, not 205 appends: that loop between two requests is the gap the CI
       ECONNRESET runs listed in test-support/thread-fixture.js share. The rows are the engine's own first row with
       only the text and time changed. */
    const seeded = appendMany(chat, project.id, 'zeta', Array.from({ length: 205 }, (_, i) => ({
      text: 'row ' + i, delivery: { state: chat.DELIVERY.PLACED },
    })), project.createdAt);
    assert.equal(seeded.via, 'one write', 'fixture: the fast seed fell back to 205 appends');
    const body = json(await req(`/api/project/${project.id}/thread/zeta`));
    assert.equal(body.messages.length, 200, 'the tail must be bounded');
    assert.equal(body.olderCount, 5, 'and the count of unshown rows stated');
    assert.equal(body.messages[0].text, 'row 5', 'the tail is the NEWEST 200');
    assert.equal(body.messages[199].text, 'row 204');
  });
});

test('the task routes: create over the wire, refusals write nothing, close and reopen, guard inherited', async () => {
  const projects = require('./engine/projects');
  const made = json(await post('/api/projects', { name: 'Task Wire' }));

  // ⚠️ Guard first, and by count of persisted state, not adjacency: this is
  // a new POST sibling and a sibling does not inherit a guard by proximity.
  const cross = await req(`/api/project/${made.project.id}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ sentence: 'evil task' }),
  });
  assert.equal(cross.status, 403, 'a cross-site page can write a task');

  // Refusals: whole-or-not-at-all, proven on the stored record.
  for (const [label, body, want] of [
    ['no sentence', {}, /say what needs doing/],
    ['blank sentence', { sentence: '  ' }, /say what needs doing/],
    // #6921: an oversize title is shortened now; it is refused only when moving it overflows the detail.
    ['oversize sentence that overflows the detail', { sentence: 'x'.repeat(201), detail: 'y'.repeat(1900) }, /with it moved into the detail/],
  ]) {
    const r = await post(`/api/project/${made.project.id}/tasks`, body);
    assert.equal(r.status, 400, `${label} was accepted`);
    assert.match(json(r).error, want, `${label}: wrong sentence`);
  }
  let stored = projects.readAll().find((x) => x.id === made.project.id);
  assert.equal((stored.tasks || []).length, 0, 'a refusal wrote a task');

  // A real create, with detail and nobody on it. No assignee, no told:
  // there was nobody to tell, and the response must not invent a verdict.
  const r1 = json(await post(`/api/project/${made.project.id}/tasks`, {
    sentence: 'Rewrite the handoff checklist',
    detail: 'The old one mentions the removed billing screen.',
  }));
  const t1 = r1.task;
  assert.equal(t1.number, 1);
  assert.equal(t1.who, null);
  assert.equal(r1.told, undefined, 'an unassigned create invented a told verdict');

  // And one given to somebody; the number advances. Assignment requires
  // membership (a non-member told would be a block write that never
  // happened), so april joins first and a stranger is refused.
  await post(`/api/project/${made.project.id}/agent/april`, {});
  const refused = await post(`/api/project/${made.project.id}/tasks`, {
    sentence: 'For a stranger', who: 'nobody-here',
  });
  assert.equal(refused.status, 400, 'a non-member assignment was accepted');
  assert.match(json(refused).error, /not on this project/);
  const r2 = json(await post(`/api/project/${made.project.id}/tasks`, {
    sentence: 'Settle the trial length', who: 'april',
  }));
  const t2 = r2.task;
  assert.equal(t2.number, 2);
  assert.equal(t2.who, 'april');
  // An assigned create carries the block write's real outcome. A LIVE sync
  // can only answer told or could_not -- not_tried is the stored-verdict
  // word, and its appearance here would mean a stored shape leaked into a
  // live response.
  assert.ok(r2.told && typeof r2.told.state === 'string', 'an assigned create carried no told verdict');
  assert.ok(['told', 'could_not'].includes(r2.told.state),
    `told.state outside the TOLD vocabulary: ${r2.told && r2.told.state}`);

  // Close, reopen, and an honest 404 for a number that never existed.
  const rClose = json(await post(`/api/project/${made.project.id}/task/2/close`, {}));
  const closed = rClose.task;
  assert.ok(closed.closedAt, 'close did not stamp over the wire');
  assert.ok(rClose.told && ['told', 'could_not'].includes(rClose.told.state),
    'closing an assigned task did not carry the assignee re-tell verdict');
  const rReopen = json(await post(`/api/project/${made.project.id}/task/2/reopen`, {}));
  const reopened = rReopen.task;
  assert.equal(reopened.closedAt, null);
  assert.ok(rReopen.told && ['told', 'could_not'].includes(rReopen.told.state),
    'reopening an assigned task did not carry the assignee re-tell verdict');
  const gone = await post(`/api/project/${made.project.id}/task/99/close`, {});
  assert.equal(gone.status, 404);
  assert.match(json(gone).error, /no task by that number/);

  // The tasks ride the served project payload (the screen reads them there).
  const listed = json(await req('/api/projects', {})).projects.find((x) => x.id === made.project.id);
  assert.equal((listed.tasks || []).length, 2, 'the payload does not carry the tasks');
  assert.equal(listed.taskCounter, 2);
});

test('the chats-reveal route: global by name, honest about an empty install, guard inherited (#969)', async () => {
  /**
   * 🛑 THE ROUTE IS GLOBAL AND THE TEST PINS THAT IT IS. Every room's thread
   * lives in ONE directory, one file per room, so a per-project path here would
   * be a URL promising something the storage cannot give. The button sits in a
   * project's settings and its label says "every project" for the same reason.
   */
  const projects = require('./engine/projects');
  const chat = require('./engine/chat');
  const fsx = require('node:fs');
  const dir = chat.chatsDir();
  try {
    // Guard, by count: this POST opens an app.
    let ran = 0;
    let opened = null;
    projects.setRevealRunner((_bin, args) => { ran += 1; opened = args && args[0]; return { ok: true }; });

    const cross = await req('/api/chats/reveal', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    assert.equal(cross.status, 403, 'a cross-site page can open Finder');
    assert.equal(ran, 0, 'the guard answered 403 but Finder opened anyway');

    /* ⚠️ THE EMPTY ARM IS AN ANSWER, NOT AN ERROR. Kosmos makes this directory
       on the first message, so "not there" means nobody has said anything yet,
       and `open` on a missing path would report a Finder failure for a working
       install. */
    if (fsx.existsSync(dir)) fsx.rmSync(dir, { recursive: true, force: true });
    const empty = await post('/api/chats/reveal', {});
    assert.equal(empty.status, 409, 'a machine with no conversations yet was not told so');
    assert.match(json(empty).error, /nothing to show you/i);
    assert.equal(ran, 0, 'it tried to open a folder that does not exist');

    fsx.mkdirSync(dir, { recursive: true });
    const ok = await post('/api/chats/reveal', {});
    assert.equal(ok.status, 200);
    assert.equal(ran, 1, 'the folder exists and nothing opened');
    assert.equal(opened, dir, `it opened ${opened} rather than the chats directory`);
    assert.equal(json(ok).where, dir);

    /* A Finder that refuses is reported in words, not as a success. */
    projects.setRevealRunner(() => ({ ok: false, because: 'Finder did not open' }));
    const refused = await post('/api/chats/reveal', {});
    assert.equal(refused.status, 409);
    assert.match(json(refused).error, /Finder/);
  } finally {
    projects.setRevealRunner(null);
  }
});

test('the task-chats-reveal route: global by name, honest about an empty install, guard inherited (#992)', async () => {
  /**
   * The task-side companion to the chats-reveal route above. Every task's
   * transcript is one flat file in ONE directory (<data>/task-chats), and this
   * codebase opens the FOLDER rather than open -R a file, so like the chats
   * route this is global by name; a per-task URL would promise a destination the
   * storage does not give. The button lives in the task view for the same reason
   * the chats button lives in project settings.
   */
  const projects = require('./engine/projects');
  const taskchat = require('./engine/taskchat');
  const fsx = require('node:fs');
  const dir = taskchat.taskChatsDir();
  try {
    // Guard, by count: this POST opens an app.
    let ran = 0;
    let opened = null;
    projects.setRevealRunner((_bin, args) => { ran += 1; opened = args && args[0]; return { ok: true }; });

    const cross = await req('/api/task-chats/reveal', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    assert.equal(cross.status, 403, 'a cross-site page can open Finder');
    assert.equal(ran, 0, 'the guard answered 403 but Finder opened anyway');

    /* The empty arm is an answer, not an error: taskchat.record() makes this
       directory on the first lifecycle event, so "not there" means no task has
       recorded anything, and open on a missing path would report a Finder
       failure for a working install. */
    if (fsx.existsSync(dir)) fsx.rmSync(dir, { recursive: true, force: true });
    const empty = await post('/api/task-chats/reveal', {});
    assert.equal(empty.status, 409, 'a machine with no task conversations yet was not told so');
    assert.match(json(empty).error, /nothing to show you/i);
    assert.equal(ran, 0, 'it tried to open a folder that does not exist');

    fsx.mkdirSync(dir, { recursive: true });
    const ok = await post('/api/task-chats/reveal', {});
    assert.equal(ok.status, 200);
    assert.equal(ran, 1, 'the folder exists and nothing opened');
    assert.equal(opened, dir, `it opened ${opened} rather than the task-chats directory`);
    assert.equal(json(ok).where, dir);

    /* A Finder that refuses is reported in words, not as a success. */
    projects.setRevealRunner(() => ({ ok: false, because: 'Finder did not open' }));
    const refused = await post('/api/task-chats/reveal', {});
    assert.equal(refused.status, 409);
    assert.match(json(refused).error, /Finder/);
  } finally {
    projects.setRevealRunner(null);
  }
});

test('the reveal-folder route: guard inherited, server-derived path, honest refusals', async () => {
  const projects = require('./engine/projects');
  const made = json(await post('/api/projects', { name: 'Reveal Wire' }));
  try {
    // Guard, by count: this POST opens an app.
    let ran = 0;
    projects.setRevealRunner(() => { ran += 1; return { ok: true }; });
    const cross = await req(`/api/project/${made.project.id}/reveal-folder`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    assert.equal(cross.status, 403, 'a cross-site page can open Finder');
    assert.equal(ran, 0, 'the guard answered 403 but Finder opened anyway');

    // Happy path: the runner gets plain open with the STORED folder,
    // nothing from the request -- inside the folder, not its parent (#762).
    let args = null;
    projects.setRevealRunner((cmd, a) => { args = [cmd, a]; return { ok: true }; });
    const ok = await post(`/api/project/${made.project.id}/reveal-folder`, {});
    assert.equal(ok.status, 200);
    const stored = projects.readAll().find((x) => x.id === made.project.id);
    assert.deepEqual(args, ['/usr/bin/open', [stored.folder]]);

    // A project that is not there: 404 with the usual sentence.
    const gone = await post('/api/project/no-such/reveal-folder', {});
    assert.equal(gone.status, 404);
  } finally {
    projects.setRevealRunner(null);
  }
});

/* ── the thread between the person and ONE agent ─────────────────────────── */
/**
 * ⚠️ THESE LIVE IN THE PROJECTS SUITE, and the branch plan said `server.test.js`.
 * The reason is that everything they need is here: `withThread`'s chats-store
 * clear, `armChat`'s runner seam with its just-before-sending probe, and the
 * `fleet` fixtures. Moving them would mean a second copy of all three, which is
 * the habit this codebase keeps paying to remove. Recorded rather than left as
 * a silent departure from the plan.
 */

/**
 * The agent's own thread needs no project, which is the point of it. The chats
 * store is cleared for the same reason `withThread` clears it: the direct
 * thread's filename is derived from the NAME alone, so every test here would
 * otherwise inherit the previous one's messages and measure a world it did not
 * arrange.
 */
async function withAgent(spec, answers, fn) {
  try { fs.rmSync(path.join(require('./engine/store').ROOT, 'chats'), { recursive: true, force: true }); }
  catch { /* nothing kept yet */ }
  const board = fleet.install([spec]);
  const calls = armChat(answers);
  try {
    return await fn({ board, calls });
  } finally {
    chat.resetForTests();
    board.restore();
    clearReport(spec.name); // #2456: no self-report outlives the test that wrote it
  }
}

test('the agent’s own thread hands back the question AND its options, when the menu is certain', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said('I want to delete the old build folder.\n\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n')],
    async () => {
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the panel must not be empty under a card that says it is asking');
      assert.deepEqual(body.options, [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }]);
      assert.equal(body.questionBecause, null);
      assert.equal(body.presence, 'on');
    });
});

test('a question with no menu we can be sure of serves NO options, which is today’s screen', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said('Do you want to proceed? Tell me in your own words what I should do.\n')],
    async () => {
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the question still shows');
      assert.equal(body.options, null, 'no buttons is the honest answer; a guessed button answers for the person');
    });
});

test('an agent that is not asking anything is offered no options at all', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'idle' }),
    [said('❯ 1. Yes\n  2. No\n')],
    async () => {
      const body = json(await req('/api/agent/zeta/thread'));
      // ⚠️ The menu IS on the screen and is still not offered: the board's
      // word decides whether a question is live, so the panel cannot
      // contradict the card that sent the person here.
      assert.equal(body.asking, false);
      assert.equal(body.options, null);
      assert.equal(body.question, null);
    });
});

test('a STOPPED agent keeps its thread, and the composer is told what is wrong with the window', async () => {
  reset();
  // ⚠️ THE RECORD OUTLIVES THE CONVERSATION. Gating this route on
  // `knownAgent` (which the branch plan asked for) would hide a stopped
  // agent's own thread -- the commitments route learned this first.
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said(), said()], async () => {
    const sent = json(await post('/api/agent/zeta/thread', { text: 'before you stopped' }));
    assert.equal(sent.recorded, true);
    // The SAME agent, its Claude now gone from the pane. The thread store is
    // untouched; only the board changes.
    const stopped = fleet.install([fleet.agent('zeta', { state: 'stopped' })]);
    try {
      const res = await req('/api/agent/zeta/thread');
      assert.equal(res.status, 200, 'a stopped agent’s conversation is still the person’s to read');
      const body = json(res);
      assert.equal(body.presence, 'off');
      // ⚠️ The SEND GATE's own sentence, not a second derivation of it: a
      // stopped agent's pane is alive and its name is ours, so a
      // card-exists check answered 'on' and the composer invited a message
      // deliver would refuse. And the sentence tells apart the two ways a
      // pane can be unreachable, which "the agent is off" cannot.
      assert.match(body.presenceBecause, /no Claude running in its window/);
      assert.equal(body.messages.length, 1, 'and the message is still in it');
      assert.equal(body.messages[0].text, 'before you stopped');
    } finally {
      stopped.restore();
    }
  });
});

test('a pane holding the name untied is refused, on the read as well as the write', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { ours: false, state: 'idle' }), [said()], async () => {
    const res = await req('/api/agent/zeta/thread');
    assert.equal(res.status, 404, 'a stranger’s pane must not serve this agent’s private thread');
    // kosmos#8719: the iPhone shows this text, so it says why, not "no agent by that name".
    assert.equal(json(res).error, "Kosmos cannot confirm it started the window running as zeta, so it does not show or change zeta's conversation here.");
    // The STANDING half of the pair above: this name answers 404 every time.
    assert.equal(json(res).because, 'borrowed');
    const sent = await post('/api/agent/zeta/thread', { text: 'are you there' });
    // kosmos#8719: still refused, nothing typed, but as 409 'untied' with the reason, not as a missing name.
    assert.equal(sent.status, 409);
    assert.equal(json(sent).because, 'untied');
  });
});

test('a button answer that never reached the pane is still recorded, wire and all', async () => {
  reset();
  /**
   * ⚠️ THE GAP THIS FILLS WAS FOUND ON A SCREEN, not here: the thread drew
   * "sent as 1" beside "Could not deliver", because the row's wire suffix was
   * unconditional. The PAGE is fixed; this pins the half that belongs to the
   * record, which is the opposite half. `could_not` means nothing reached the
   * pane, and the record still keeps BOTH the words chosen and the digit that
   * would have been typed -- a thread that remembers only the successes
   * rewrites its own history. The screen decides what to SAY about it; the
   * store decides what is KEPT, and they are not the same decision.
   */
  /* THREE runner entries, because a `chose` send captures the pane FIRST to check
     the words against the visible menu, and (#5743) the delivery floor reads a
     needs_you card's screen again before typing. One entry was eaten by the
     capture and the send got a default success -- which the control below
     caught, on its first run, and again when the floor's read was added. */
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said(), said(), { ran: true, spawnFailed: false, status: 1, out: '', err: 'no such pane' }],
    async () => {
      const res = json(await post('/api/agent/zeta/thread', { text: '1', chose: '14 days' }));
      /* ⚠️ THE EXACT STATE, not "not placed". `unconfirmed` is also not placed and
       it is the state where the text DID reach the pane -- so a control that
       only excludes `placed` is blind to the one distinction this test exists
       beside, in the same commit whose whole subject is that the two must be
       treated differently on screen. */
    assert.equal(res.delivery.state, 'could_not', 'CONTROL: this send was supposed to reach nothing');
      assert.equal(res.recorded, true);
      const back = json(await req('/api/agent/zeta/thread'));
      assert.equal(back.messages[0].text, '14 days', 'the bubble keeps the words the person chose');
      assert.equal(back.messages[0].wire, '1', 'and the digit that would have been typed');
      assert.equal(back.messages[0].delivery.state, res.delivery.state);
    });
});

test('a name NO pane runs at all reads as an empty conversation and refuses the send', async () => {
  reset();
  /**
   * ⚠️ THE ASYMMETRY IS WRITTEN INTO THE ROUTE AND WAS HELD BY NOTHING. Its
   * comment states it exactly: a name with no pane behind it passes the read
   * gate and answers 200 with an empty thread, while the POST 404s. That is
   * deliberate -- the record is the person's and must stay readable for an
   * agent that is not running -- but the branch above it found a NEIGHBOURING
   * comment that claimed a behaviour the code did not have, and the only
   * difference between the two was that neither had a test.
   *
   * The borrowed-name test above covers a pane that EXISTS untied. This is the
   * other half: no pane by that name anywhere.
   */
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said()], async () => {
    // CONTROL: the fleet really is installed, so a 200 below is this route
    // answering rather than a fixture that never came up.
    assert.equal((await req('/api/agent/zeta/thread')).status, 200);

    const res = await req('/api/agent/nobodyhere/thread');
    assert.equal(res.status, 200, 'a name nothing runs is not an error, it is an empty conversation');
    const body = json(res);
    assert.deepEqual(body.messages, [], 'and nothing is in it');
    assert.equal(body.presence, 'off', 'with the composer told there is nobody to hand it to');
    assert.equal(body.asking, false);

    const sent = await post('/api/agent/nobodyhere/thread', { text: 'are you there' });
    assert.equal(sent.status, 404,
      'the WRITE refuses: there is no pane to type into, and a record of a send that never happened is a lie');
  });
});

test('a numbered answer records the WORDS and keeps what was typed beside them', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(), said()], async ({ calls }) => {
    const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes, and don’t ask again' });
    assert.equal(res.status, 200);
    assert.equal(json(res).recorded, true);
    // The DIGIT is what reached the pane: the prompt is waiting for it (#3419: pasted).
    const typed = calls.pastedMessages().join('\n');
    assert.match(typed, /(^|\s)1(\s|$)/, 'the agent’s prompt is answered with the number it asked for');

    const body = json(await req('/api/agent/zeta/thread'));
    const row = body.messages[body.messages.length - 1];
    // ⚠️ BOTH, or the record lies one way or the other: the words alone
    // misdescribe the mechanism, the digit alone is unrecognisable a week
    // later.
    assert.equal(row.text, 'Yes, and don’t ask again', 'the bubble shows what the person chose');
    assert.equal(row.wire, '1', 'and the record keeps what was actually sent');
  });
});

test('#4340: a menu button pressed through the real route leaves nothing owed, and a typed message does', async () => {
  reset();
  /* THROUGH THE ROUTE, not a hand-built row: review of #4365 forced the route's `wire` to null and every
     other #4340 test stayed green, because they all wrote the row themselves. */
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(), said()], async () => {
    const res = json(await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes, and don’t ask again' }));
    assert.equal(res.delivery.state, 'placed', 'CONTROL: the press reached the pane, so dmOwes would count it');
    const body = json(await req('/api/agent/zeta/thread'));
    assert.equal(body.messages[body.messages.length - 1].wire, '1', 'fixture: the route stored the digit');
    assert.equal(body.owes.state, 'clear', 'a button press was counted as a message the agent owes an answer to');
  });
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said(), said()], async () => {
    const res = json(await post('/api/agent/zeta/thread', { text: 'have a look at the lease' }));
    assert.equal(res.delivery.state, 'placed', 'CONTROL: the typed message reached the pane too');
    assert.equal(json(await req('/api/agent/zeta/thread')).owes.state, 'owes',
      'CONTROL: the same route with a typed message owes, so the clear above is the button, not the fixture');
  });
});

test('an ordinary message carries no wire text, because the two are the same thing', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said(), said()], async () => {
    await post('/api/agent/zeta/thread', { text: 'have a look at the lease' });
    const body = json(await req('/api/agent/zeta/thread'));
    assert.equal(body.messages[0].text, 'have a look at the lease');
    assert.equal(body.messages[0].wire, null);
  });
});

test('a message we could not send is still written down, with the verdict on it', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'idle' }),
    [{ ran: true, spawnFailed: false, status: 1, out: '', err: 'no such pane' }],
    async () => {
      const body = json(await post('/api/agent/zeta/thread', { text: 'did this land' }));
      assert.notEqual(body.delivery.state, 'placed');
      assert.equal(body.recorded, true, 'a thread that remembers only the successes rewrites its own history');
      const back = json(await req('/api/agent/zeta/thread'));
      assert.equal(back.messages[0].delivery.state, body.delivery.state);
    });
});

test('a message we would never send is refused before anything is typed', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said()], async ({ calls }) => {
    const res = await post('/api/agent/zeta/thread', { text: '   ' });
    assert.equal(res.status, 400);
    assert.equal(calls.sends().length, 0, 'nothing reached a pane');
  });
});

test('a roster we could not read closes this route rather than serving a private thread', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said(), said()], async () => {
    await post('/api/agent/zeta/thread', { text: 'just between us' });
    let blind = null;
    try {
      blind = fleet.blind();
      const res = await req('/api/agent/zeta/thread');
      // ⚠️ FAILS CLOSED, and this is the arm that decided the route's shape.
      // `borrowedName` cannot rule out a stranger's pane holding this name
      // when it cannot look at all, and what is behind this route is the
      // person's private conversation with one agent. The sibling
      // commitments route made the same call for the same reason.
      //
      // ⚠️ This is also why the payload's `presence: 'unsure'` arm has no
      // test: the roster read that would produce it fails this gate first.
      // It is recorded in the route rather than removed.
      assert.equal(res.status, 404, 'a thread must not be served off a roster we could not read');
      /* ⚠️ AND THE REASON, which is the half the SCREEN reads. Both causes of
         this 404 used to arrive at the page as one boolean, so a tmux hiccup
         on an ordinary tied agent drew the sentence written for a name that
         will refuse forever -- permanent-sounding, with no cause anywhere on
         the panel. 'unreadable' is what makes the page keep its time phrase. */
      assert.equal(json(res).because, 'unreadable');
    } finally {
      if (blind) blind.restore();
    }
  });
});

test('the thread is bounded, and the page is told how many it is not showing', async () => {
  reset();
  // ⚠️ THE BOUND EXISTS because this route rides a 5s poll: at the engine's
  // own ceiling a full thread is a multi-megabyte parse-and-stringify every
  // tick. `olderCount` is what stops the visible list implying it is
  // everything.
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [], async () => {
    const many = Array.from({ length: 205 }, (_, i) => ({
      at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      text: 'message ' + (i + 1),
      delivery: { state: 'placed' },
    }));
    // Written through the ENGINE, so the fixture cannot hold a shape the
    // producer does not make: the first row is appendMessage's, and the rest
    // copy it with only the text and time changed (#6059: 205 appends here
    // were the gap before this test's ECONNRESET on CI, PR #6079).
    const seeded = appendMany(chat, chat.DIRECT, 'zeta', many);
    assert.equal(seeded.via, 'one write', 'fixture: the fast seed fell back to 205 appends');
    const body = json(await req('/api/agent/zeta/thread'));
    assert.equal(body.messages.length, 200, 'the tail is bounded');
    assert.equal(body.olderCount, 5, 'and the payload says how many it is not showing');
    assert.equal(body.messages[0].text, 'message 6', 'the LATEST 200, not the first');
    assert.equal(body.messages[199].text, 'message 205');
  });
});

test('an agent whose name cannot be filed under is a third fact, not an unreadable store', async () => {
  reset();
  // ⚠️ A capitalised name is exactly what the adoption path produces and
  // exactly what Josh asked for, so this is a STANDING condition rather than
  // an edge case: sending works, nothing is kept, and the two facts have to
  // arrive apart or the screen says both "we cannot read what you sent" (there
  // is no file) and "this is not saying you have sent nothing" (nothing is
  // kept, here or ever).
  await withAgent(fleet.agent('Zeta', { state: 'idle' }), [said(), said()], async () => {
    const body = json(await req('/api/agent/Zeta/thread'));
    assert.equal(body.historyUnfilable, true);
    assert.ok(body.historyBecause, 'and it says why, in the engine’s own words');
    assert.deepEqual(body.messages, [], 'an empty list is the honest shape: there is no file');
    // The standing fact behind it: the send itself still goes through.
    const sent = json(await post('/api/agent/Zeta/thread', { text: 'this arrives and is not kept' }));
    assert.equal(sent.delivery.state, 'placed');
    assert.equal(sent.recorded, false, 'delivered and not kept, reported separately');
    assert.ok(sent.recordedBecause);
  });
});

test('a question we cannot find on the screen is SAID, not rendered as no question', async () => {
  reset();
  // "We read its screen and the question is not in the capture" is not "we
  // could not read its screen at all". They were one string once, so a failed
  // capture rendered as a claim about what IS on a screen nobody read.
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said('nothing on this screen matches a question marker\n')],
    async () => {
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.equal(body.question, null);
      assert.match(body.questionBecause, /cannot find the question on its screen/);
    });
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [], async () => {
    // The capture itself fails: a pane we could not read at all.
    const blind = fleet.unreadable();
    let body;
    try {
      // ⚠️ THE CONTROL for this arm: with the roster unreadable the route
      // closes at borrowedName, so this asserts the CLOSED door rather than
      // pretending to reach the sentence. The sentence's other arm is what
      // the first half of this test holds.
      const res = await req('/api/agent/zeta/thread');
      body = res;
    } finally {
      blind.restore();
    }
    assert.equal(body.status, 404, 'a roster we could not read closes the route');
  });
});

test('the raw window is NOT served from this route, so engineering mode has nothing to gate here', async () => {
  reset();
  // ⚠️ THE PLAN ASKED FOR AN ENG-MODE GATE ON THIS PAYLOAD and the payload no
  // longer carries a window to gate: the agent page already has
  // /api/agent/:name/window, behind that switch, with its own box. A second
  // copy here was an unread surface on a 5-second poll. This pins the absence
  // so it cannot come back by habit.
  const restoreEng = withEngMode(true);
  try {
    await withAgent(fleet.agent('zeta', { state: 'idle' }), [said('a screen nobody asked this route for')],
      async () => {
        const res = await req('/api/agent/zeta/thread');
        // ⚠️ THE CONTROL FIRST. Three `!('x' in body)` clauses are satisfied by
        // `{error: …}` — so this test passed against a 404 or a 500, i.e.
        // against a route broken in any way at all. Absence means nothing
        // until something is present.
        assert.equal(res.status, 200);
        const body = json(res);
        assert.ok('presence' in body && 'messages' in body, 'the payload really is the thread payload');
        assert.ok(!('viewport' in body), 'the thread route is serving a raw window again');
        assert.ok(!('agentsUnreadable' in body), 'presence already carries this fact');
        assert.ok(!('agent' in body), 'the page names the agent from the card it already holds');
      });
  } finally {
    restoreEng();
  }
});

test('#5051: a button press that lands on the safeguards model-switch menu is refused; a typed answer is not', async () => {
  reset();
  /* The menu's rows as captured on Angel's pane (2026-10-02 ~11:07). Option 1 switches models and saves that in the
     agent's Claude settings, so a stale button's "1" must never reach it. */
  const SG = ' ☐ Model switch\n\n│ Opus 5.5\'s safeguards flagged this session. Switch to Opus 4.8 and keep going?\n\n'
    + '❯ 1. Switch automatically\n     Continue on Opus 4.8 now, and switch without asking from now on\n'
    + '  2. Stay on Opus 5.5\n     Stop here without switching, and ask me each time a message is flagged\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(SG), said(), said()], async ({ calls }) => {
    const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes' });
    assert.equal(res.status, 409, 'a stale button press reached the safeguards menu: ' + res.body);
    assert.match(json(res).error, /changed on its screen/);
    assert.equal(calls.sends().length, 0, 'and nothing was typed into the pane');
  });
  reset();
  // The control: the person typing their own answer (no button) is not refused.
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(SG), said(), said()], async () => {
    const res = await post('/api/agent/zeta/thread', { text: '2' });
    assert.notEqual(res.status, 409, 'a typed answer to the safeguards menu was refused: ' + res.body);
  });
});

test('a button the visible screen contradicts is refused, and nothing is typed', async () => {
  reset();
  // ⚠️ `chose` is the one half of the pair the server does not derive: the
  // digit is what it types, the words are what the client hands it. A record
  // whose whole job is not to lie about the mechanism must not carry words the
  // visible screen contradicts.
  const menu = 'Do you want to proceed?\n❯ 1. 14 days\n  2. 30 days\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(menu), said(), said()], async ({ calls }) => {
    // ⚠️ REFUSED, NOT STRIPPED. An earlier version dropped the words and sent
    // the digit anyway, which treated losing the label as the whole problem
    // when the label was the evidence that the DIGIT was stale too: a button's
    // number only means anything against the menu it was drawn from.
    const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'something nobody was offered' });
    assert.equal(res.status, 409);
    assert.match(json(res).error, /changed on its screen/);
    assert.equal(calls.sends().length, 0, 'and nothing was typed into the pane');
    const body = json(await req('/api/agent/zeta/thread'));
    assert.deepEqual(body.messages, [], 'nothing recorded either');
  });
  reset();
  // The control: the SAME send with the label the screen really shows is kept.
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(menu), said(), said()], async () => {
    await post('/api/agent/zeta/thread', { text: '1', chose: '14 days' });
    const body = json(await req('/api/agent/zeta/thread'));
    const row = body.messages[body.messages.length - 1];
    assert.equal(row.text, '14 days', 'the option’s own words, as the person read them');
    assert.equal(row.wire, '1');
  });
});

test('a pane that has already moved on is not asked to prove what the person read', async () => {
  reset();
  // ⚠️ THE ASYMMETRY IS DELIBERATE. A prompt closes the moment it is answered,
  // so by the next send the menu is gone -- and demanding proof from a screen
  // that has moved on would strip the words in the ORDINARY case to defend
  // against one the single-origin write guard already covers.
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said('working on it now, no menu here\n'), said(), said()], async () => {
      await post('/api/agent/zeta/thread', { text: '1', chose: '14 days' });
      const body = json(await req('/api/agent/zeta/thread'));
      const row = body.messages[body.messages.length - 1];
      assert.equal(row.text, '14 days', 'the words the person read are kept');
      assert.equal(row.wire, '1', 'and the record still says what was typed');
    });
});

test('a button whose digit the visible menu does not offer is refused, not sent', async () => {
  reset();
  // ⚠️ THE CASE THE FIRST GUARD MISSED. With a menu on screen and a `text`
  // that is not one of its numbers, there was no row to compare against, so an
  // unverified label was kept -- which is precisely "words the visible screen
  // contradicts", the thing the guard exists for.
  const menu = 'Do you want to proceed?\n❯ 1. 14 days\n  2. 30 days\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }), [said(menu), said(), said()], async ({ calls }) => {
    const res = await post('/api/agent/zeta/thread', { text: '7', chose: '14 days' });
    assert.equal(res.status, 409, 'a digit the visible menu does not offer is a stale button');
    assert.equal(calls.sends().length, 0);
  });
});

test('a menu that redrew into a DIFFERENT question with the SAME labels is refused (at this Yes/No prompt, as a moved screen; the live-menu identity check is server.question-menu-5406.test.js\'s)', async () => {
  reset();
  /**
   * ⚠️ THE CASE THE LABEL CHECK CANNOT SEE, and it is this product's most
   * common menu. Claude's edit-permission prompt draws "❯ 1. Yes / 2. No" for
   * EVERY file, so verifying the words for the pressed digit verifies nothing
   * about which question they answered. A pane that redrew between the paint
   * and the POST passed every existing guard, and `1` approved a file the
   * person never chose.
   *
   * #3419 removed the page's old answer box; #5406 slice C draws choice buttons in the question's bubble again, and
   * they send `chose` and `asked` (from `chat.questionAbove`, served by the GET). A press that names its question is
   * answered by key or refused; at this Yes/No prompt (not the single-select menu) it is refused.
   */
  const bPrompt = 'Edit file src/b.js?\n❯ 1. Yes\n  2. No\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said(bPrompt), said(), said()], async ({ calls }) => {
      const chatEngine = require('./engine/chat');
      const asked = chatEngine.questionAbove(chatEngine.questionIn('Edit file src/a.js?\n❯ 1. Yes\n  2. No').text);
      const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes', asked });
      assert.equal(res.status, 409, 'the screen is asking about a different file now');
      assert.match(String(json(res).error), /moved between drawing that button/, 'a different question was not refused as a moved screen');
      assert.equal(calls.sends().length, 0, 'and nothing was typed into the pane');
    });
});

test('a press that names its question (asked) at a permission-style prompt is refused as not a button question, nothing typed (a words-only press there is #5754\'s delivery floor; the identity check is server.question-menu-5406.test.js\'s)', async () => {
  reset();
  /* Once the control for the test above (a matching press must go through). Since #5406 slice C a press at a
     PERMISSION-style prompt is refused (pasted, its Enter would take the highlighted Yes; measured on #5754), so this
     now pins that refusal and nothing typed. The control that a matching press goes out as the key lives in
     server.question-menu-5406.test.js. */
  const aPrompt = 'Edit file src/a.js?\n❯ 1. Yes\n  2. No\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said(aPrompt), said(), said()], async ({ calls }) => {
      const chatEngine = require('./engine/chat');
      const asked = chatEngine.questionAbove(chatEngine.questionIn(aPrompt).text);
      const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes', asked });
      assert.match(String(json(res).error), /cannot be answered with a button/, 'a press at a permission prompt was not refused as one');
      assert.equal(calls.sends().length, 0, 'a press was typed into a permission prompt');
    });
});

test('a pane that ACCUMULATED a new question above the same menu is refused (at this Yes/No prompt, as a moved screen; equality on the live menu is server.question-menu-5406.test.js\'s)', async () => {
  reset();
  /**
   * ⚠️ THE CASE CONTAINMENT LET THROUGH, and neither existing test covered it.
   * The two tests beside this one use "src/a.js" and "src/b.js", which contain
   * neither other, so a containment guard passes them both and looks correct.
   * A pane ACCUMULATES: the answered question's prose stays on screen above the
   * new one, so the new identity legitimately CONTAINS the old. Measured
   * through the producers: asked "Do you want to proceed?", screen now reads
   * "rm -rf /Users/josh/build" above the same Yes/No menu, and containment
   * called that the same question.
   *
   * #5406 slice C: this Yes/No screen is not Claude's single-select question menu; a press is refused as a moved
   * screen when its question differs (by equality), as a non-button question when it is the same. Equality versus
   * containment on the live menu: server.question-menu-5406.test.js (the accumulated-question test).
   */
  const chatEngine = require('./engine/chat');
  const painted = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\n\n> ';
  const accumulated = 'rm -rf /Users/josh/build\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n';
  const asked = chatEngine.questionAbove(chatEngine.questionIn(painted).text);
  assert.ok(asked, 'CONTROL: the painted screen has an identity');
  const nowIdent = chatEngine.questionAbove(chatEngine.questionIn(accumulated).text);
  assert.ok(nowIdent && nowIdent.includes(asked),
    'CONTROL: the new identity really does CONTAIN the old one, which is what containment got wrong');
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said(accumulated), said(), said()], async ({ calls }) => {
      const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes', asked });
      assert.equal(res.status, 409, 'answering the older question would type 1 at the newer one');
      assert.match(String(json(res).error), /moved between drawing that button/, 'the older question was not refused as a moved screen');
      assert.equal(calls.sends().length, 0, 'and nothing reached the pane');
    });
});

test('the cursor moving inside a SHORT prompt keeps the same identity (questionAbove), because the window clamps (the server-level clamp is server.question-menu-5406.test.js review 21)', async () => {
  reset();
  /**
   * ⚠️ THE FALSE REFUSAL THE FIRST VERSION OF THIS GUARD SHIPPED WITH, and a
   * guard that refuses correct sends is worse than the hole it closes.
   *
   * `questionIn` anchors on the LAST needs-you marker and `❯ 1. Yes` is itself
   * one, so the anchor is the option line while the cursor sits on 1 and the
   * prose line above it once the person arrows to 2. The run-up window shifts
   * with the anchor, so `above` changes while the question, the options and
   * the labels do not. Equality refused that send and told the person their
   * screen was asking something else. Since then the identity keys on the
   * lines ABOVE the run (questionAbove), so the cursor does not move it; this
   * pins that, and that the press here is refused for being a non-menu screen,
   * not as a moved one.
   */
  /* ⚠️ THE IDENTITY IS DERIVED, NOT TYPED. A hand-written `asked` pins what the
     test's author believed the page sends, which is how this test kept passing
     against an identity rule that had changed underneath it. `chat.questionAbove`
     is the same function the page's copy is pinned against, so the test now
     sends what a real client would. */
  const chatEngine = require('./engine/chat');
  const painted = 'I will run the test suite now.\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n';
  const moved = 'I will run the test suite now.\nDo you want to proceed?\n  1. Yes\n❯ 2. No\n';
  const asked = chatEngine.questionAbove(chatEngine.questionIn(painted).text);
  assert.ok(asked, 'CONTROL: the painted screen has an identity to send');
  await withAgent(fleet.agent('zeta', { state: 'needs_you' }),
    [said(moved), said(), said()], async ({ calls }) => {
      const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes', asked });
      /* ⚠️ AND THE COST IS NARROWER THAN IT LOOKS, which this fixture measures.
         The identity is every meaningful line above the menu, and the window
         gains lines at the top when the cursor leaves the marked option -- but
         `questionIn` slices from `max(0, at - 6)`, so a prompt with SIX OR
         FEWER lines above the menu clamps to zero at both cursor positions and
         the identity does not move at all. That is the ordinary permission
         prompt. The false refusal needs a capture DEEPER than the run-up
         window, and `engine/chat.test.js` holds that case. */
      /* #5406 slice C / #5754: a press at this permission prompt is refused before any identity check, so the clamp is
         read off the identity itself. */
      assert.equal(chatEngine.questionAbove(chatEngine.questionIn(moved).text), asked, 'a short prompt clamps to the same window at either cursor position');
      assert.match(String(json(res).error), /cannot be answered with a button/, 'the cursor moving was read as a moved screen');
      assert.equal(calls.sends().length, 0, 'a press was typed into a permission prompt');
    });
});

test('words on a button are not kept when nothing is being asked', async () => {
  reset();
  // ⚠️ `chose` is a claim that these words were on a button. If the board does
  // not say this agent is asking anything, there was no button -- and because
  // a non-question screen parses to no menu, the contradiction check below it
  // would be SKIPPED, so an unverified label went straight into the record.
  await withAgent(fleet.agent('zeta', { state: 'idle' }), [said(), said()], async () => {
    const res = await post('/api/agent/zeta/thread', { text: 'ok', chose: 'Approve the wire transfer' });
    assert.equal(res.status, 200, 'the message still sends: only the words are refused');
    const body = json(await req('/api/agent/zeta/thread'));
    const row = body.messages[body.messages.length - 1];
    assert.equal(row.text, 'ok', 'the record keeps what was actually sent');
    assert.equal(row.wire, null, 'and claims no mechanism that did not happen');
  });
});

test('the removal frame does not assert what its own reasons deny (#130)', () => {
  /**
   * 🛑 THE DEFECT, IN ONE RENDERED SENTENCE:
   *
   *   "Splinter is off this project AND STILL ON YOUR COMPUTER. We could not
   *    update its INSTRUCTIONS, because we could not find an agent with exactly
   *    this name ON THIS COMPUTER."
   *
   * The frame asserts the agent is on the computer; the reason explains that we
   * could not find it there. Three of the nine reasons contradict that clause,
   * and four more carry the word "instructions" themselves, so the noun arrived
   * twice in one sentence.
   *
   * 🔑 THE RULE §11 ALREADY APPLIED ELSEWHERE: a frame must not name the noun
   * its reasons carry, and must not assert facts a reason can deny.
   */
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const at = script.indexOf("if (body.told && body.told.state === 'could_not')");
  assert.ok(at > -1, 'the could-not arm moved; this test is aimed at nothing');
  /* The arm's own text only: the SUCCESS arm below it legitimately keeps the
     clause, because it carries no reason that could contradict it. */
  const arm = script.slice(at, script.indexOf('} else {', at));
  const said = arm.replace(/\/\*[\s\S]*?\*\//g, '');   // its comment quotes the old sentence

  assert.ok(!/still on your computer/.test(said),
    'the could-not frame still claims the agent is on this computer, which three of its reasons deny');
  assert.ok(!/its instructions/.test(said),
    'the frame still names the noun four of its reasons carry, so it arrives twice in one sentence');

  /* Presence before absence: the arm must still SAY the two things it is for --
     that the agent came off the project, and that what it was told may be
     stale. An arm that said nothing would pass both assertions above. */
  assert.match(said, /is off this project/);
  assert.match(said, /may still be named in what they were told/);

  /* ⚠️ And the success arm is deliberately untouched. It has no reason clause,
     so nothing can contradict it, and the reassurance is the whole point of
     that sentence: removing an agent from a project does not remove the agent. */
  const rest = script.slice(script.indexOf('} else {', at));
  assert.match(rest.slice(0, 400), /still on your computer/,
    'the success sentence lost its reassurance, which nothing there contradicts');
});

test('the room serves a plain-text tail for `kosmos room`, and says so when it cannot read (#314)', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    // Empty room: a sentence, not a blank body.
    let res = await req(`/api/project/${project.id}/room?as=text`);
    assert.equal(res.status, 200);
    assert.match(res.type, /text\/plain/);
    assert.match(res.body, /Nothing has been said in this room yet\./);
    // A posted row comes back as one line: time, who, arrow, text.
    const posted = await post(`/api/project/${project.id}/room`, { text: 'trial length is 14 days' });
    assert.equal(posted.status, 200, posted.body);
    res = await req(`/api/project/${project.id}/room?as=text`);
    // #2255 (agent-delivery): the row now carries the post id in brackets before
    // the sender, so an agent reading `kosmos room` can name which post to react
    // to (`kosmos react <project> <id> <emoji>`).
    assert.match(res.body, /\d\d:\d\d  \[m\d+\] operator -> zeta: trial length is 14 days/);
    // The JSON shape is untouched by the text arm.
    const asJson = await req(`/api/project/${project.id}/room`);
    const jrows = JSON.parse(asJson.body);
    assert.equal(jrows.ok, true);
    // The bracketed id in the text arm is the SAME id the JSON carries, or an
    // agent would copy a token the react route cannot resolve.
    const lastPost = jrows.rows.filter((r) => r.kind === 'post').slice(-1)[0];
    assert.ok(lastPost && lastPost.id, 'the post did not land with an id');
    assert.ok(res.body.includes('[' + lastPost.id + '] operator -> zeta: trial length is 14 days'),
      'the text arm did not surface the post id an agent reacts against');
  });
});

test('#3745: a room post can reply to another post in the same room, and only that', async (t) => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const first = await post(`/api/project/${project.id}/room`, { text: 'trial length is 14 days' });
    assert.equal(first.status, 200, first.body);
    const before = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post');
    const firstId = before.slice(-1)[0].id;
    const reply = await post(`/api/project/${project.id}/room`, { text: 'make it 30', reply_to: firstId });
    assert.equal(reply.status, 200, reply.body);
    assert.notEqual(JSON.parse(reply.body).delivery.state, 'could_not', reply.body);
    const rows = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post');
    const last = rows.slice(-1)[0];
    assert.equal(last.replyTo, firstId, 'the room read does not say what the reply answers');
    assert.equal(rows[0].replyTo, undefined, 'CONTROL: an ordinary post carries no replyTo');
    const text = (await req(`/api/project/${project.id}/room?as=text`)).body;
    assert.ok(text.includes('[' + last.id + '] operator (answering [' + firstId + ']) -> '), 'kosmos room does not show the thread');
    // A malformed id is refused as a request, an id from nowhere is refused without posting.
    const bad = await post(`/api/project/${project.id}/room`, { text: 'x', reply_to: 'not-an-id' });
    assert.equal(bad.status, 400);
    const gone = await post(`/api/project/${project.id}/room`, { text: 'orphan', reply_to: 'm999999' });
    assert.equal(JSON.parse(gone.body).delivery.state, 'could_not');
    const after = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post');
    assert.equal(after.length, rows.length, 'a reply to nothing was posted');
    // A post in ANOTHER room is refused the same way: never posted pointing across rooms.
    const dir2 = folder('other-room');
    const other = JSON.parse((await post('/api/projects', { name: 'Other room', folder: dir2, agents: ['zeta'], description: 'A briefed test project.', done: 'The test says so.' })).body).project;
    assert.equal((await post(`/api/project/${other.id}/room`, { text: 'over here' })).status, 200);
    const otherId = JSON.parse((await req(`/api/project/${other.id}/room`)).body).rows.filter((r) => r.kind === 'post').slice(-1)[0].id;
    const across = await post(`/api/project/${project.id}/room`, { text: 'across rooms', reply_to: otherId });
    assert.equal(JSON.parse(across.body).delivery.state, 'could_not', across.body);
    const final = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post');
    assert.equal(final.length, rows.length, 'a reply to another room\'s post was posted');
    // An unreadable record fails CLOSED: 200 with could_not, never a 500 and never a blind post.
    const messages = require('./engine/messages');
    const aside = messages.LOG + '.aside-3745';
    fs.renameSync(messages.LOG, aside);
    fs.mkdirSync(messages.LOG);
    messages.resetForTests();
    let blind;
    try { blind = await post(`/api/project/${project.id}/room`, { text: 'while unreadable', reply_to: firstId }); }
    finally {
      fs.rmSync(messages.LOG, { recursive: true, force: true }); fs.renameSync(aside, messages.LOG); messages.resetForTests();
      require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: resetForTests drops its Windows runner; nothing off Windows
    }
    assert.equal(blind.status, 200, blind.body);
    assert.equal(JSON.parse(blind.body).delivery.state, 'could_not', blind.body);
    assert.match(JSON.parse(blind.body).delivery.because, /could not check/);
    const still = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post');
    assert.equal(still.length, rows.length, 'a reply was posted while the record could not be read');
  });
});

test('#3570: `kosmos room` shows a post\'s reactions under it, and drops the line when they are taken back', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'draft is up for review' });
    assert.equal(posted.status, 200, posted.body);
    const jrows = JSON.parse((await req(`/api/project/${project.id}/room`)).body);
    const id = jrows.rows.filter((r) => r.kind === 'post').slice(-1)[0].id;
    // Control: no reaction yet, so no reactions line. Without this the match
    // below could be satisfied by a line that was always there.
    let res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /reactions on/, 'a post with no reaction printed a reactions line');

    const reacted = await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '👍' });
    assert.equal(reacted.status, 200, reacted.body);
    res = await req(`/api/project/${project.id}/room?as=text`);
    const lines = res.body.trimEnd().split('\n');
    const at = lines.findIndex((l) => l.includes('[' + id + '] operator -> '));
    assert.ok(at > -1, 'the post line is missing');
    // Directly under its post, tagged [kosmos], naming the post, the emoji and
    // the reactor. The operator is 'you' inside reactionsFor and must read as
    // 'operator' here, the same word the post line uses.
    assert.match(lines[at + 1], new RegExp('^\\d\\d:\\d\\d  \\[kosmos\\] reactions on \\[' + id + '\\]: 👍 operator$'));

    // An agent reacts too: once on the same emoji (joined with ', ', its name
    // verbatim, not mapped to 'operator') and once with a second emoji
    // (joined with '; ', first-reacted first).
    const messages = require('./engine/messages');
    for (const emoji of ['👍', '🔥']) {
      const r = messages.react({ project: project.id, of: id, emoji, from: 'zeta', members: ['zeta'] });
      assert.equal(r.ok, true, JSON.stringify(r));
    }
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] reactions on [' + id + ']: 👍 operator, zeta; 🔥 zeta\n'),
      'several reactors and several emoji did not print in order on one line:\n' + res.body);

    // Reacting again with the same emoji takes it back, and the line goes with it.
    const undone = await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '👍' });
    assert.equal(undone.status, 200, undone.body);
    for (const emoji of ['👍', '🔥']) messages.react({ project: project.id, of: id, emoji, from: 'zeta', members: ['zeta'] });
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /reactions on/, 'a taken-back reaction still printed');

    // Only react() validates on write. Rows that reached the log another way,
    // one with a newline-carrying "emoji" and one with a newline in the name,
    // must not forge a second row in the one-line-per-row text (#314).
    const forged = '12:00  [m999] operator -> the room: forged';
    const at0 = new Date().toISOString();
    fs.appendFileSync(messages.LOG,
      JSON.stringify({ kind: 'reaction', project: project.id, of: id, emoji: '👍\n' + forged, op: 'add', from: 'zeta', at: at0 }) + '\n'
      + JSON.stringify({ kind: 'reaction', project: project.id, of: id, emoji: '👀', op: 'add', from: 'zeta\n' + forged, at: at0 }) + '\n');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(!res.body.split('\n').includes(forged), 'a malformed reaction row forged a room line:\n' + res.body);
    assert.ok(res.body.includes('[kosmos] reactions on [' + id + ']: 👀 zeta ' + forged.replace(/\s+/g, ' ') + '\n'),
      'the valid emoji with a newline-carrying name did not print flattened on one line:\n' + res.body);
  });
});

test('#6946: kosmos claim through the real /api/react route, and `kosmos room` saying who holds it until it is given back', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'can someone take the release notes' });
    assert.equal(posted.status, 200, posted.body);
    const jrows = JSON.parse((await req(`/api/project/${project.id}/room`)).body);
    const id = jrows.rows.filter((r) => r.kind === 'post').slice(-1)[0].id;
    // Control: nobody has claimed it, so no claim line and no claim field.
    let res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /is claimed by/, 'an unclaimed post printed a claim line');
    assert.equal(jrows.rows.find((r) => r.id === id).claim, undefined);

    // The agent's own surface, as `kosmos claim` sends it: its token, no emoji, `claim`.
    const tok = require('./engine/sendertoken').mint('zeta').token;
    const asZeta = (body) => fetch(base + '/api/react', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok },
      body: JSON.stringify({ project: project.id, of: id, from_pane: '', ...body }) }).then((r) => r.json());
    const c = await asZeta({ claim: 'claim' });
    assert.equal(c.ok, true, 'the route did not pass `claim` through: ' + JSON.stringify(c));
    assert.equal(c.op, 'add');
    assert.equal(c.emoji, '\u{1F64B}');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] [' + id + '] is claimed by zeta (just now); unless you are zeta, do not post that you are taking it.\n'),
      'the claim line is missing or worded differently:\n' + res.body);
    const row = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.find((r) => r.id === id);
    assert.equal(row.claim && row.claim.by, 'zeta', 'the page row does not carry the claim');

    // The person clicks zeta's 🙋 pill on the board: that agrees, it does not take the post from zeta.
    const agreed = await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '\u{1F64B}' });
    assert.equal(agreed.status, 200, agreed.body);
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] [' + id + '] is claimed by zeta ('), 'the person\'s click changed who holds the post:\n' + res.body);

    // #6952: an old unmarked raised hand from another agent (written before claims) is not listed either.
    fs.appendFileSync(require('./engine/messages').LOG, JSON.stringify({ kind: 'reaction', project: project.id, of: id, emoji: '\u{1F64B}', op: 'add', from: 'olda', at: '2026-10-21T00:00:00.000Z' }) + '\n');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /reactions on \[[^\]]+\]:[^\n]*olda/u, 'an old unmarked raised hand is on the reactions line:\n' + res.body);
    // #6952: no 🙋 on the reactions line; the claim line says who holds it. Control: an ordinary reaction still shows.
    // The person's 🙋 (their click above) stays: it says "yes, you do it". zeta's 🙋 is the claim, said on the claim
    // line, so it is not listed here.
    assert.ok(res.body.includes('[kosmos] reactions on [' + id + ']: \u{1F64B} operator\n'), 'the person\'s raised hand is not on the line:\n' + res.body);
    assert.doesNotMatch(res.body, /reactions on \[[^\]]+\]:[^\n]*\u{1F64B}[^\n;]*zeta/u, 'an agent\'s raised hand is on the reactions line:\n' + res.body);
    assert.equal((await asZeta({ emoji: '\u{1F44D}' })).op, 'add');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] reactions on [' + id + ']: \u{1F64B} operator; \u{1F44D} zeta\n'), 'CONTROL: an ordinary reaction is not on the line:\n' + res.body);

    // Round 4: the room's own member filter. zeta removed from the project: the line goes (control: it was there above).
    const remove = require('./engine/remove');
    fs.mkdirSync(path.dirname(remove.REMOVED_FILE), { recursive: true });
    fs.writeFileSync(remove.REMOVED_FILE, JSON.stringify([{ name: 'zeta', stopped: true }]));
    try {
      res = await req(`/api/project/${project.id}/room?as=text`);
      assert.doesNotMatch(res.body, /is claimed by/, 'kosmos room still says a removed agent holds the post:\n' + res.body);
      // #6952: and the reactions line does not list the departed holder's raised hand either.
      assert.doesNotMatch(res.body, /reactions on \[[^\]]+\]:[^\n]*\u{1F64B}[^\n;]*zeta/u, 'a departed holder\'s raised hand is on the reactions line:\n' + res.body);
      assert.equal(JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.find((r) => r.id === id).claim, undefined);
    } finally {
      fs.rmSync(remove.REMOVED_FILE, { force: true });
    }
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('is claimed by zeta'), 'CONTROL: zeta back on the project does not hold the post again');

    // zeta gives it back: the line goes, and a second release is a no-op.
    assert.equal((await asZeta({ claim: 'release' })).op, 'remove');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /is claimed by/, 'a given-back claim still printed');
    // #6957: with no claim live, the person's lone raised hand is left out too (it would read as theirs).
    assert.doesNotMatch(res.body, /reactions on \[[^\]]+\]:[^\n]*\u{1F64B} operator/u, 'the person\'s lone raised hand is on the line with no claim:\n' + res.body);
    // #6957 review 1: zeta claims again; the person's raised hand agreed with the EARLIER claim, so it is not shown beside this one.
    assert.equal((await asZeta({ claim: 'claim' })).op, 'add');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('is claimed by zeta'), res.body);
    assert.doesNotMatch(res.body, /reactions on \[[^\]]+\]:[^\n]*\u{1F64B} operator/u, 'the person\'s old raised hand attached to a newer claim:\n' + res.body);
    // #6974: the person takes the old hand off and raises it again: their LATEST 🙋 is the one read, so it agrees with this claim
    // (the one-pass map in the room read keeps the last row per post; one keeping the first would read the earlier hand).
    assert.equal(json(await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '\u{1F64B}' })).op, 'remove');
    assert.equal(json(await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '\u{1F64B}' })).op, 'add');
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.match(res.body, /reactions on \[[^\]]+\]:[^\n]*\u{1F64B} operator/u, 'the person\'s new raised hand is not shown beside the claim it agrees with:\n' + res.body);
    assert.equal((await asZeta({ claim: 'release' })).op, 'remove');
    assert.equal((await asZeta({ claim: 'release' })).op, 'none');
  });
});

test('#6949: the person frees a quiet agent\'s claim through the real route; the agents\' room read says so and the page\'s does not', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'can someone take the release notes' });
    assert.equal(posted.status, 200, posted.body);
    const id = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post').slice(-1)[0].id;
    const tok = require('./engine/sendertoken').mint('zeta').token;
    const asZeta = (body) => fetch(base + '/api/react', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok },
      body: JSON.stringify({ project: project.id, of: id, from_pane: '', ...body }) }).then((r) => r.json());
    assert.equal((await asZeta({ claim: 'claim' })).op, 'add');

    // The person's 🙋 click answers with the claim too, so the page's one-row repaint keeps the pill labelled.
    const agreed = json(await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '\u{1F64B}' }));
    assert.equal(agreed.claim && agreed.claim.by, 'zeta', 'the react route\'s answer has no claim: ' + JSON.stringify(agreed));
    assert.equal(json(await post(`/api/project/${project.id}/room/${id}/react`, { emoji: '\u{1F64B}' })).op, 'remove');

    // A page that drew someone else as the holder is refused (409, naming zeta), and nothing is freed.
    const stale = await post(`/api/project/${project.id}/room/${id}/free-claim`, { by: 'ann' });
    assert.equal(stale.status, 409, stale.body);
    assert.equal(JSON.parse(stale.body).claimedBy, 'zeta');
    assert.equal(JSON.parse(stale.body).claim && JSON.parse(stale.body).claim.by, 'zeta', 'the 409 does not carry the post as it is now');
    assert.equal(JSON.parse(stale.body).reactions.length, 1);
    let res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] [' + id + '] is claimed by zeta ('), 'a refused free still freed the post:\n' + res.body);
    assert.doesNotMatch(res.body, /The person freed the claim/, 'a refused free wrote the note');

    const freed = await post(`/api/project/${project.id}/room/${id}/free-claim`, { by: 'zeta' });
    assert.equal(freed.status, 200, freed.body);
    const out = JSON.parse(freed.body);
    assert.equal(out.op, 'freed');
    assert.equal(out.freed, 'zeta');
    assert.deepEqual(out.reactions, [], 'the answer still lists zeta\'s 🙋');
    assert.equal(out.claim, undefined, 'the answer still carries a claim');

    // The agents' view: the claim line is gone and the note names the post and zeta. The page's view leaves the note out.
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.doesNotMatch(res.body, /is claimed by/, 'the freed claim still printed');
    assert.ok(res.body.includes('The person freed the claim zeta held on [' + id + '], so another agent can claim it now.'),
      'the agents\' room read does not say the claim was freed:\n' + res.body);
    const page = JSON.parse((await req(`/api/project/${project.id}/room`)).body);
    assert.equal(page.rows.find((r) => r.id === id).claim, undefined);
    assert.ok(!page.rows.some((r) => r.kind === 'note' && /freed the claim/.test(String(r.text || ''))), 'the person\'s room shows the agents-only note');

    // Freeing again is a no-op, and the post can be claimed again.
    assert.equal(json(await post(`/api/project/${project.id}/room/${id}/free-claim`, { by: 'zeta' })).op, 'none');
    assert.equal((await asZeta({ claim: 'claim' })).op, 'add', 'the freed post could not be claimed again');

    // An agent token cannot use the person's route.
    const asAgent = await fetch(base + `/api/project/${project.id}/room/${id}/free-claim`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok }, body: JSON.stringify({ by: 'zeta' }) });
    assert.equal(asAgent.status, 403, 'an agent token was not refused by the person\'s route');
    // The route's own refusal, not the board-token gate's (which answers 403 too on a board that enforces it).
    assert.match((await asAgent.json()).because || '', /^only the person can free a claim/, 'the 403 is not the route\'s own refusal');

    // The route's other answers: no such project (404), no holder named (400), a body that is not JSON (400).
    assert.equal((await post(`/api/project/no-such-project/room/${id}/free-claim`, { by: 'zeta' })).status, 404);
    const noBy = await post(`/api/project/${project.id}/room/${id}/free-claim`, {});
    assert.equal(noBy.status, 400, noBy.body);
    assert.equal(JSON.parse(noBy.body).because, 'we could not tell whose claim to free');
    const garbled = await fetch(base + `/api/project/${project.id}/room/${id}/free-claim`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: '{not json' });
    assert.equal(garbled.status, 400);
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] [' + id + '] is claimed by zeta ('), 'a refused request freed the claim:\n' + res.body);
    res = await req(`/api/project/${project.id}/room?as=text`);
    assert.ok(res.body.includes('[kosmos] [' + id + '] is claimed by zeta ('), 'the agent-token call freed the claim:\n' + res.body);
  });
});

test('#2702: the room rejects an UNKNOWN project id (404) but still serves a real empty project (200)', async () => {
  /* Before this, `room` rendered ANY id as an empty room, so a typo or a
     hyphenated-name guess was indistinguishable from silence -- while `post`
     and `react` rejected the same id. The check is EXISTENCE, not post-count,
     so BOTH arms below are load-bearing: a fix that 404s every empty room would
     pass the unknown-id arm and fail the real-empty arm. */
  reset();
  // A UNIQUE agent name so `project.id` is a fresh, genuinely-empty room: reset()
  // clears the chats dir but not the message store, so reusing a name another
  // test posted to (e.g. 'zeta') would carry that post into the empty-room arm.
  await withThread(fleet.agent('room2702empty', { state: 'idle' }), [], async ({ project }) => {
    // Unknown id, as=text (the CLI arm): 404 with the sibling sentence in a
    // text/plain body (bash has no JSON parser; the 404 lets cmd_room exit 1).
    const unknownText = await req('/api/project/no-such-project-2702/room?as=text');
    assert.equal(unknownText.status, 404, 'an unknown project id was not rejected (as=text)');
    assert.match(unknownText.type, /text\/plain/);
    assert.match(unknownText.body, /there is no project by that name/);
    assert.doesNotMatch(unknownText.body, /Nothing has been said/,
      'an unknown project still read as an empty room');
    // Unknown id, JSON arm: 404 with the same error, matching the sibling routes.
    const unknownJson = await req('/api/project/no-such-project-2702/room');
    assert.equal(unknownJson.status, 404, 'an unknown project id was not rejected (JSON)');
    assert.match(JSON.parse(unknownJson.body).error, /there is no project by that name/);

    // A REAL project with zero posts is NOT a 404 -- it is a normal empty room.
    // This is the control that keeps the existence check from collapsing into a
    // has-any-posts check.
    const realEmpty = await req(`/api/project/${project.id}/room?as=text`);
    assert.equal(realEmpty.status, 200, 'a real but empty project was wrongly rejected');
    assert.match(realEmpty.body, /Nothing has been said in this room yet\./);
    const realEmptyJson = await req(`/api/project/${project.id}/room`);
    assert.equal(realEmptyJson.status, 200, 'a real but empty project was wrongly rejected (JSON)');
    assert.equal(JSON.parse(realEmptyJson.body).ok, true);
  });
});

test('#2702: the room FAILS OPEN when the projects store is unreadable (a read fault must not 404 a real room)', async () => {
  /* The existence check is the load-bearing safety property of this fix: a
     transient projects-store read fault must NOT become a false "no project by
     that name". readAll() throws UNREADABLE on a permission error (only ENOENT
     returns []), so the route's catch fires and it falls through to the
     best-effort room read (200) instead of a 404. Simulated with chmod 000, the
     repo's own pattern for an unreadable store. */
  reset();
  await withThread(fleet.agent('room2702open', { state: 'idle' }), [], async ({ project }) => {
    const storeFile = path.join(require('./engine/store').ROOT, 'projects.json');
    fs.chmodSync(storeFile, 0o000);
    try {
      const res = await req(`/api/project/${project.id}/room?as=text`);
      assert.notEqual(res.status, 404, 'a transient unreadable projects store turned into a false 404');
      assert.equal(res.status, 200, 'the room did not fall through to the best-effort read on an unreadable store');
    } finally {
      // Restore BEFORE withThread's finally runs, so its cleanup can read the store.
      fs.chmodSync(storeFile, 0o644);
    }
  });
});

test('#2239: a multi-paragraph post stays ONE line per row in the text view, though the store keeps its breaks', async () => {
  /* The store now persists paragraph breaks (storeText) so the HTML room can
     render them; the `kosmos room` text arm's contract is still one line per
     row (#314), or a continuation line reads as a separate, unattributed row.
     Assert both halves from the SERVER: the JSON keeps the newline (the render
     surface needs it), the text arm flattens it. */
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`,
      { text: 'Heading\n\nA first paragraph.\n\nA second paragraph.' });
    assert.equal(posted.status, 200, posted.body);
    // JSON keeps the paragraph breaks for the HTML renderer.
    const asJson = await req(`/api/project/${project.id}/room`);
    const rows = JSON.parse(asJson.body).rows.filter((r) => r.kind === 'post');
    assert.ok(rows.length >= 1, 'the post did not land');
    assert.match(rows[rows.length - 1].text, /Heading\n\nA first paragraph\.\n\nA second paragraph\./,
      'the store dropped the paragraph breaks the HTML room needs');
    // The text arm flattens: one row line, no bare continuation line.
    const text = (await req(`/api/project/${project.id}/room?as=text`)).body;
    assert.match(text, /\d\d:\d\d  \[m\d+\] operator -> zeta: Heading A first paragraph\. A second paragraph\./,
      'the text row is not one flattened line');
    assert.ok(!/\n\s*A (first|second) paragraph/.test(text),
      'a paragraph spilled onto its own gutterless line in the text view');
    // A break adjacent to an indented continuation must not leave a double
    // space in the flattened row (\s+ collapse, not \n+).
    const posted2 = await post(`/api/project/${project.id}/room`,
      { text: 'alpha\n  bravo charlie is a long enough line to survive' });
    assert.equal(posted2.status, 200, posted2.body);
    const text2 = (await req(`/api/project/${project.id}/room?as=text`)).body;
    assert.match(text2, /operator -> zeta: alpha bravo charlie/, 'the row did not flatten cleanly');
    assert.ok(!/alpha {2,}bravo/.test(text2), 'the flatten left a double space where a break met indentation');
  });
});

test('#2255: the operator toggles an emoji reaction on a room post, and the room GET carries it', async () => {
  const THUMB = '\u{1F44D}';
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'a post worth reacting to' });
    assert.equal(posted.status, 200, posted.body);
    // The post id, read from the room GET (the only place the row's id surfaces).
    const rows0 = json(await req(`/api/project/${project.id}/room`)).rows.filter((r) => r.kind === 'post');
    const postId = rows0[rows0.length - 1].id;
    assert.ok(postId, 'the post did not land with an id');
    assert.equal(rows0[rows0.length - 1].reactions, undefined, 'a fresh post carries no reactions field');

    // ADD: the operator reacts. The response carries the fresh pill.
    const add = await post(`/api/project/${project.id}/room/${encodeURIComponent(postId)}/react`, { emoji: THUMB });
    assert.equal(add.status, 200, add.body);
    const addBody = json(add);
    assert.equal(addBody.op, 'add');
    assert.deepEqual(addBody.reactions, [{ emoji: THUMB, count: 1, who: ['you'], mine: true }]);
    // And the room GET now carries it on the post.
    const rows1 = json(await req(`/api/project/${project.id}/room`)).rows.filter((r) => r.kind === 'post');
    assert.deepEqual(rows1[rows1.length - 1].reactions, [{ emoji: THUMB, count: 1, who: ['you'], mine: true }],
      'the room GET did not carry the reaction');

    // TOGGLE: reacting again with the same emoji removes it.
    const off = await post(`/api/project/${project.id}/room/${encodeURIComponent(postId)}/react`, { emoji: THUMB });
    assert.equal(off.status, 200, off.body);
    assert.equal(json(off).op, 'remove');
    assert.deepEqual(json(off).reactions, [], 'toggling off left a pill');
    const rows2 = json(await req(`/api/project/${project.id}/room`)).rows.filter((r) => r.kind === 'post');
    assert.equal(rows2[rows2.length - 1].reactions, undefined, 'a post with no live reactions carries no field again');

    // REFUSALS: a non-emoji, and a post that does not exist.
    assert.equal((await post(`/api/project/${project.id}/room/${encodeURIComponent(postId)}/react`, { emoji: 'x' })).status, 400,
      'an ASCII "emoji" is refused');
    assert.equal((await post(`/api/project/${project.id}/room/nope/react`, { emoji: THUMB })).status, 400,
      'a reaction to a nonexistent post is refused');
  });
});

test('#2255: the agent react route refuses a bad project and an unresolvable sender (never mints operator authority)', async () => {
  const THUMB = '\u{1F44D}';
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'react to me' });
    assert.equal(posted.status, 200, posted.body);
    const rows = json(await req(`/api/project/${project.id}/room`)).rows.filter((r) => r.kind === 'post');
    const postId = rows[rows.length - 1].id;

    // Bad project -> ok:false, nothing stored.
    const badProj = json(await post('/api/react', { project: 'no-such-project', of: postId, emoji: THUMB, from_pane: '%3' }));
    assert.equal(badProj.ok, false, 'a react into an unknown project is refused');

    // No/unresolvable pane -> ok:false. The sender is read from from_pane and can
    // never be forged in the body, so a missing pane cannot react as anybody.
    const noPane = json(await post('/api/react', { project: project.id, of: postId, emoji: THUMB }));
    assert.equal(noPane.ok, false, 'a react with no resolvable sender is refused');
    const spoof = json(await post('/api/react', { project: project.id, of: postId, emoji: THUMB, from: 'zeta', operator: true, from_pane: '%9999' }));
    assert.equal(spoof.ok, false, 'a body-supplied identity/operator flag cannot mint a reactor');

    // And nothing landed: the post carries no reactions.
    const after = json(await req(`/api/project/${project.id}/room`)).rows.filter((r) => r.kind === 'post');
    assert.equal(after[after.length - 1].reactions, undefined, 'a refused agent react wrote no reaction');
  });
});

test('#1895: the room text view renders a broadcast as "the room" in the operator zone, through the SERVER not a copy', async () => {
  /* ⚠️ WHY THIS EXISTS ALONGSIDE room-clock-1895.test.js. That suite proved
     roomClock in isolation and REPLICATED server.js's line composition into a
     local postLine(), with a docstring vouching that the assertions run "against
     the EXACT expressions server.js composes". Measured, that was false: reverting
     server.js to the slice(11,16) version left all seven green (Splinter2's own
     perturbation). Copying an expression is not executing it. This test appends a
     `to:[]` post to the record and reads the real `?as=text` endpoint, so a revert
     of EITHER shipped fix -- the `&& m.to.length` room fallback or the roomClock
     wiring -- reds it. */
  reset();
  const fsx = require('node:fs');
  const store = require('./engine/store');
  const messages = require('./engine/messages');
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    try {
      // UTC+9, so the reported instant's operator-zone time (04:50) can never
      // coincide with the raw UTC slice (19:50) the old code cut out of the string.
      store.writeSettings({ timezone: 'Asia/Tokyo' });
      const at = '2026-09-02T19:50:17.326Z';
      // #7185: a row stamped before its project's createdAt belongs to an earlier project of that name, so the project
      // is dated before this fixed instant.
      const projectsEngine = require('./engine/projects');
      projectsEngine.writeAll(projectsEngine.readAll().map((q) => (q.id === project.id ? { ...q, createdAt: '2026-09-01T00:00:00.000Z' } : q)));
      // The exact shape from the report: an EMPTY recipient array. Array.isArray([])
      // is true, so the "the room" fallback was unreachable until the length guard.
      fsx.appendFileSync(messages.LOG, JSON.stringify({
        kind: 'post', id: 'room-1895-broadcast', from: 'splinter2', to: [], operator: false,
        text: 'to the whole room', at, project: project.id, outcomes: {},
      }) + '\n');
      const body = (await req(`/api/project/${project.id}/room?as=text`)).body;
      const line = body.split('\n').find((l) => l.includes('to the whole room'));
      assert.ok(line, 'the appended broadcast did not render at all');
      // The empty-array fix: names the room, not "-> :". Reverting `&& m.to.length` reds this.
      // #2255: the row now carries the post id in brackets before the sender.
      assert.match(line, /^\d\d:\d\d {2}\[room-1895-broadcast\] splinter2 -> the room: to the whole room$/,
        'a to:[] broadcast must render "-> the room:", not the "splinter2 -> :" bug');
      // The zone wiring: rendered through roomClock in the operator's zone (04:50),
      // not the raw UTC slice (19:50). Reverting the roomClock wiring reds these.
      const shown = line.slice(0, 5);
      assert.equal(shown, '04:50', 'the room line is not in the operator zone (Asia/Tokyo)');
      assert.equal(shown, messages.roomClock(at, 'Asia/Tokyo'));
      assert.notEqual(shown, String(at).slice(11, 16), 'the room line is still the raw UTC slice');
    } finally {
      /* The record and settings are shared across tests here; leave them as found,
         the same discipline the #563 test below applies to the log. A settings
         timezone or a stray broadcast left behind would silently reach a later
         room-text test. */
      try { store.writeSettings({ timezone: null }); } catch { /* fine */ }
      try { fsx.rmSync(messages.LOG, { force: true }); } catch { /* fine */ }
    }
  });
});

test('kosmos#7246 slice 2 (round 5): the room text view names the members a post woke, not the ones it left quiet', async () => {
  reset();
  const fsx = require('node:fs');
  const messages = require('./engine/messages');
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    try {
      const projectsEngine = require('./engine/projects');
      projectsEngine.writeAll(projectsEngine.readAll().map((q) => (q.id === project.id ? { ...q, createdAt: '2026-09-01T00:00:00.000Z' } : q)));
      const at = '2026-09-02T19:50:17.326Z';
      const row = (id, text, outcomes) => fsx.appendFileSync(messages.LOG, JSON.stringify({
        kind: 'post', id, from: 'splinter2', to: ['mara', 'april'], operator: false, text, at, project: project.id, outcomes }) + '\n');
      row('m7246a', 'one asked', { mara: 'placed', april: 'quiet' });
      row('m7246b', 'an fyi', { mara: 'quiet', april: 'quiet' });
      row('m7246c', 'from before', {});
      row('m7246d', 'one failed', { mara: 'placed', april: 'could_not' });   // round 7
      const lines = (await req(`/api/project/${project.id}/room?as=text`)).body.split('\n');
      assert.match(lines.find((l) => l.includes('one asked')) || '', /splinter2 -> mara: one asked$/);
      assert.match(lines.find((l) => l.includes('an fyi')) || '', /splinter2 -> the room: an fyi$/, 'a post that woke no one named its quiet members');
      assert.match(lines.find((l) => l.includes('one failed')) || '', /splinter2 -> mara: one failed$/, 'a member it could not reach was listed');
      assert.match(lines.find((l) => l.includes('from before')) || '', /splinter2 -> mara, april: from before$/, 'CONTROL: a row with no quiet outcome names everyone it went to');
    } finally {
      try { fsx.rmSync(messages.LOG, { force: true }); } catch { /* fine */ }
    }
  });
});

test('#563: the text view carries the unanswered line the page shows, from the same computation, under the post it is about', async () => {
  reset();
  const messages = require('./engine/messages');
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    messages.setUnansweredAfterForTests(1);
    try {
      const posted = await post(`/api/project/${project.id}/room`, { text: '@zeta where is the draft?' });
      assert.equal(posted.status, 200, posted.body);
      await new Promise((r) => setTimeout(r, 20));
      const asJson = JSON.parse((await req(`/api/project/${project.id}/room`)).body);
      const ids = Object.keys(asJson.unanswered || {});
      assert.equal(ids.length, 1, 'the JSON arm does not carry the silence this test relies on; the fixture is wrong, not the text arm');
      assert.deepEqual(asJson.unanswered[ids[0]], ['zeta']);
      const text = (await req(`/api/project/${project.id}/room?as=text`)).body;
      const lines = text.trim().split('\n');
      const at = lines.findIndex((l) => /operator -> zeta: @zeta where is the draft\?$/.test(l));
      assert.ok(at > -1, 'the post line is missing: ' + text);
      assert.match(lines[at + 1] || '', /^\d\d:\d\d  \[kosmos\] zeta has not answered here yet\.$/,
        'the text view omits the silence the page shows, or puts it somewhere other than under its post: ' + text);
      /* Negative control: before the constant, not silence yet, and the text
         view must not invent it either. Same computation, same absence. */
      messages.setUnansweredAfterForTests(60 * 60 * 1000);
      const fresh = (await req(`/api/project/${project.id}/room?as=text`)).body;
      assert.doesNotMatch(fresh, /has not answered here yet/, 'the text view claims silence the record does not');
      const freshJson = JSON.parse((await req(`/api/project/${project.id}/room`)).body);
      assert.deepEqual(freshJson.unanswered, {}, 'the JSON arm disagrees with the text arm about the same record');
    } finally {
      messages.setUnansweredAfterForTests(null);
      /* The record is shared across tests here; leave it as found. */
      try { require('node:fs').rmSync(messages.LOG, { force: true }); } catch { /* fine */ }
    }
  });
});
test('the room serves a blocked agent\'s refusal as its own row, and the text tail says it too (#315)', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const messagesEngine = require('./engine/messages');
    const fsx = require('node:fs');
    fsx.mkdirSync(path.dirname(messagesEngine.LOG), { recursive: true });
    fsx.appendFileSync(messagesEngine.LOG, JSON.stringify({
      kind: 'refused', from: 'zeta', to: project.id, project: project.id,
      because: 'the room was going back and forth without landing, so Kosmos was holding it for the person',
      at: new Date().toISOString(),
    }) + '\n');
    const res = await req(`/api/project/${project.id}/room`);
    const rows = JSON.parse(res.body).rows;
    const refused = rows.filter((m) => m.kind === 'refused');
    assert.equal(refused.length, 1, 'the refusal did not reach the room payload');
    assert.equal(refused[0].from, 'zeta');
    assert.match(refused[0].because, /holding it for the person/);
    // Project-stamped only: a direct-message refusal whose target merely
    // shares the slug space must not leak in.
    fsx.appendFileSync(messagesEngine.LOG, JSON.stringify({
      kind: 'refused', from: 'zeta', to: project.id,
      because: 'a direct refusal, no project stamp', at: new Date().toISOString(),
    }) + '\n');
    const again = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((m) => m.kind === 'refused');
    assert.equal(again.length, 1, 'an unstamped refusal leaked into the room');
    const text = await req(`/api/project/${project.id}/room?as=text`);
    assert.match(text.body, /zeta tried to post here and Kosmos stopped it/);
  });
});

test('#9521: POST a task with pieces makes them all, says their numbers, and one ask is counted as that many against the runaway breaker', async () => {
  const projectId = projects.create({ name: 'Pieces route' }).id;
  const add = async (body) => {
    const res = await fetch(base + '/api/project/' + projectId + '/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const said = await res.text();
    return { status: res.status, body: JSON.parse(said), text: said };
  };
  const one = await add({ sentence: 'Plain' });
  assert.equal(one.status, 200, one.text);
  assert.equal('pieces' in one.body, false, 'a plain add grew a pieces field');
  const many = await add({ sentence: 'House', pieces: ['Frame', '', 'Roof', 'Doors'] });
  assert.equal(many.status, 200, many.text);
  assert.deepEqual(many.body.pieces.length, 3);
  const n = many.body.task.number;
  assert.deepEqual(many.body.pieces, [n + 1, n + 2, n + 3]);
  const bad = await add({ sentence: 'Bad', pieces: ['ok', 5] });
  assert.equal(bad.status, 400, bad.text);
  const list = projects.readAll().find((p) => p.id === projectId).tasks;
  assert.equal(list.filter((x) => x.sentence === 'Bad' || x.sentence === 'ok').length, 0, 'a refused list left a task behind');
  assert.equal(list.filter((x) => x.parent === n).length, 3);
  // The breaker: everything an unvouched process made is counted, so start from what is on the books, across projects.
  const onBooks = projects.readAll().flatMap((p) => p.tasks || []).filter((x) => x.addedVia === 'process' && Date.parse(x.createdAt) > Date.now() - 3600000).length;
  setAgentRunawayLimitForTests(onBooks + 3);
  let tooMany; let fits;
  try {
    tooMany = await add({ sentence: 'Loop', pieces: ['a', 'b', 'c'] });
    fits = await add({ sentence: 'Fits', pieces: ['a', 'b'] });
  } finally { setAgentRunawayLimitForTests(); }
  assert.equal(tooMany.status, 429, 'four tasks in one ask went past a limit of three: ' + tooMany.text);
  assert.equal(typeof tooMany.body.retry_after_secs, 'number');
  assert.match(tooMany.body.error, /^That would make 4 tasks at once/);
  assert.doesNotMatch(tooMany.body.error, /agents have made \d+ tasks/, 'unmade pieces were said as made: ' + tooMany.body.error);
  assert.equal(fits.status, 200, 'three tasks were refused at a limit of three: ' + fits.text);
  assert.equal(projects.readAll().find((p) => p.id === projectId).tasks.filter((x) => x.sentence === 'Loop').length, 0);
});

test('a project records who asked for it, and a process runaway is paused while the screen never is (#327)', async () => {
  reset();
  const projectsEngine = require('./engine/projects');
  // A create with a browser-shaped request (origin header) records screen.
  const fromScreen = json(await post('/api/projects', { name: 'By The Person' })).project;
  assert.equal(fromScreen.made && fromScreen.made.via, 'screen');
  // A create with neither browser header records process; a pane that
  // resolves through the roster names the agent.
  const bare = async (name) => {
    const res = await fetch(base + '/api/projects', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    return { status: res.status, body: await res.text() };
  };
  const r1 = await bare('By A Process');
  assert.equal(r1.status, 200, r1.body);
  const made1 = JSON.parse(r1.body).project.made;
  assert.equal(made1.via, 'process');
  assert.equal(made1.by, null);
  /* #3959: no working limit. Thirty more process-made projects in the hour all land
     (the old valve refused the thirteenth); with r1 that is 31 on the books. */
  for (let i = 0; i < 30; i += 1) {
    const r = await bare('Loop ' + i);
    assert.equal(r.status, 200, 'agent-made project #' + (i + 2) + ' in the hour was refused: ' + r.body);
  }
  /* The runaway breaker still trips through this route: 500 in production (pinned in its
     own test), lowered to 33 here, so two more land and the third is refused. The screen
     still works after it. */
  setAgentRunawayLimitForTests(33);
  let refused;
  try {
    assert.equal((await bare('Just Under A')).status, 200);
    assert.equal((await bare('Just Under B')).status, 200);
    refused = await bare('One Too Many');
  } finally { setAgentRunawayLimitForTests(); }
  assert.equal(refused.status, 429, refused.body);
  const why = JSON.parse(refused.body).error;
  assert.equal(typeof JSON.parse(refused.body).retry_after_secs, 'number', 'the 429 carries no retry_after_secs');
  assert.match(why, /pausing agent-made projects/);
  assert.match(why, /limit of 33 an hour/, 'the refusal does not name the limit');
  assert.match(why, /shared by all agents/, 'the refusal does not say the limit is shared');
  assert.match(why, /again in about \d+ minutes?/, 'the refusal does not say when it resets');
  assert.match(why, /from the screen/, 'the refusal does not say the person still can');
  const stillScreen = await post('/api/projects', { name: 'Person Again' });
  assert.equal(stillScreen.status, 200, 'the valve reached the person, the one participant it exists to protect');
  // The record survives in the store, not only the response.
  const stored = projectsEngine.readAll().find((p) => p.name === 'By A Process');
  assert.equal(stored.made.via, 'process');
});

test('the first agent brings its own home, once, and never regrows a removed one (#166)', async () => {
  reset();
  const projectsEngine = require('./engine/projects');
  const fsx = require('node:fs');
  try { fsx.rmSync(path.join(require('./engine/store').ROOT, 'seeded-project.json'), { force: true }); } catch { /* fresh */ }
  assert.equal(projectsEngine.readAll().length, 0, 'control: the sandbox starts with projects');
  const made = await post('/api/agents', { name: 'first-ever', role: 'pm' });
  assert.equal(made.status, 200, made.body);
  const out = json(made);
  assert.equal(out.outcome, 'created', out.because);
  const all = projectsEngine.readAll();
  assert.equal(all.length, 1, 'the first agent arrived to a blank projects page');
  const home = all[0];
  assert.equal(home.name, 'Getting started');
  assert.deepEqual(home.agents, ['first-ever']);
  /* kosmos#1005: the removability fact moved OFF the description, because the
     description is now behind a closed disclosure and a new person would never
     see it. It was always duplicated in the room note, so this pin follows the
     fact rather than being deleted -- asserting it in its new home is what
     stops the fact vanishing from BOTH places in one careless edit. */
  assert.doesNotMatch(home.description, /remove it whenever you like/i,
    'the removability sentence is back on the description, where the disclosure hides it from a new person');
  assert.match(home.description, /Post below and everyone on it answers here/,
    'the seed description lost the part that explains what the room is for');
  assert.equal(home.made && home.made.via, 'kosmos', 'the seed does not say Kosmos made it');
  const row = (out.projects || []).find((p) => p.seeded);
  assert.ok(row && row.added && row.told && row.told.state === 'not_tried',
    'the seed does not ride the not-tried -> re-fire path the creation screen already drives');
  /* #167: the seed's content, under its own rule. One note from KOSMOS in
     the room (the product's voice, never an agent's), three genuinely-undone
     tasks, members already real (the first agent), documents empty. */
  const room = json(await req('/api/project/' + home.id + '/room')).rows;
  const notes = room.filter((m) => m.kind === 'note');
  assert.equal(notes.length, 1, 'the room does not carry the Kosmos note');
  assert.match(notes[0].text, /only here to show you around/);
  assert.ok(!room.some((m) => m.kind === 'post'), 'the seed fabricated an agent-attributed message, the one thing the rule forbids');
  const seededTasks = projectsEngine.readAll()[0].tasks || [];
  assert.equal(seededTasks.length, 3, 'the three undone tasks are missing');
  assert.ok(seededTasks.every((t) => !t.closedAt), 'a seeded task claims to be done');
  assert.ok(!seededTasks.some((t) => /add an agent/i.test(t.sentence)), 'a task tells them to do what birth already did');
  const tail = (await req('/api/project/' + home.id + '/room?as=text')).body;
  assert.match(tail, /\[kosmos\] This is where you talk to everyone/);
  /* The fabrication guard is structural: a note by any other author fails the
     record's shape and never comes back out. */
  const fsx2 = require('node:fs');
  fsx2.appendFileSync(require('./engine/messages').LOG, JSON.stringify({ kind: 'note', from: 'mara', to: home.id, project: home.id, text: 'not my words', at: new Date().toISOString() }) + '\n');
  const rows2 = json(await req('/api/project/' + home.id + '/room')).rows;
  assert.ok(!rows2.some((m) => m.kind === 'note' && /not my words/.test(m.text || '')), 'an agent-authored note survived the shape guard');

  await post('/api/agents', { name: 'second-ever', role: 'pm' });
  assert.equal(projectsEngine.readAll().length, 1, 'a second agent grew a second seed');
  projectsEngine.remove(home.id);
  const again = await post('/api/agents', { name: 'third-ever', role: 'pm' });
  assert.equal(json(again).outcome, 'created');
  assert.equal(projectsEngine.readAll().filter((p) => p.name === 'Getting started').length, 0,
    'the removed seed came back');
});

test('#732: the first agent is not born stale: its home exists before it does and rides into the creation, so the block is composed at birth', async () => {
  reset();
  const fsx = require('node:fs');
  const projectsEngine = require('./engine/projects');
  try { fsx.rmSync(path.join(require('./engine/store').ROOT, 'seeded-project.json'), { force: true }); } catch { /* fresh */ }
  assert.equal(projectsEngine.readAll().length, 0, 'control: the sandbox starts with projects');
  const res = await post('/api/agents', { name: 'born-fresh', role: 'pm' });
  assert.equal(res.status, 200, res.body);
  const made = json(res);
  assert.equal(made.outcome, 'created', made.because);
  const home = projectsEngine.readAll().find((p) => p.name === 'Getting started');
  assert.ok(home, 'no home project was seeded');
  assert.ok((home.agents || []).includes(made.name), 'the first agent is not a member of its home');
  /* `seeded: true` is set over the SAME list that was handed to createAgent
     as `projects`, so its presence proves the home's id rode into the
     creation, where #323's path composes the block before the first write.
     (The sandbox's creation writes no file, so the bytes are pinned by the
     #323 tests, not here.) */
  const seeded = (made.projects || []).find((p) => p.seeded === true);
  assert.ok(seeded && seeded.id === home.id, 'the home was not in the list handed to the creation: ' + JSON.stringify(made.projects));
  /* And the order in the source, so a refactor cannot move the seed back
     below the creation: the seed runs before createAgent, and the creation
     is handed the list the seed pushed into. */
  /* #2279: the seed shape moved into projects.homeForFirstAgent (one shared
     definition for the create route, the connect route, and first-run
     completion). The ordering property this test pins is unchanged -- the seed
     runs BEFORE createAgent so its id rides into the creation -- so the source
     marker is now the helper call site rather than the inlined `name:` literal. */
  const src = fsx.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const route = src.indexOf("pathname === '/api/agents' && req.method === 'POST'");
  const seedAt = src.indexOf('projects.homeForFirstAgent(', route);
  const callAt = src.indexOf('const result = create.createAgent({', route);
  assert.ok(seedAt > -1 && callAt > -1 && seedAt < callAt, 'the home is seeded after the agent is created, so its block reaches the file after the session started');
  assert.ok(src.slice(callAt, callAt + 1600).includes('projects: projectsToJoin,'), 'the creation is not handed the list the seed pushed into');
});

test('#2279: first-run completion seeds the welcome home even with no agent created through Kosmos', async () => {
  reset();
  const fsx = require('node:fs');
  const projectsEngine = require('./engine/projects');
  const root = require('./engine/store').ROOT;
  try { fsx.rmSync(path.join(root, 'seeded-project.json'), { force: true }); } catch { /* fresh */ }
  try { fsx.rmSync(path.join(root, 'first-run.json'), { force: true }); } catch { /* fresh */ }
  // Isolate the messages LOG for THIS test. The welcome id is deterministic
  // ('gettingstarted'), and reset() clears projects.json but NOT the LOG, so a
  // sibling seed test's note to the same id would otherwise satisfy a presence
  // check even if this run's first-run seed wrote nothing -- a vacuous pass. A
  // clean LOG here makes the exact note count below actually able to fail.
  try { fsx.writeFileSync(require('./engine/messages').LOG, ''); } catch { /* fresh */ }
  assert.equal(projectsEngine.readAll().length, 0, 'control: the sandbox starts with no projects');
  // The case the agent-path seeds could never reach: a fresh install whose
  // agents are already on the board (adopted), so nothing is created through
  // Kosmos. Completing first-run is the whole interaction.
  const done = await post('/api/first-run/complete', {});
  assert.equal(done.status, 200, done.body);
  assert.equal(json(done).done, true, 'first-run did not report done');
  const all = projectsEngine.readAll();
  assert.equal(all.length, 1, 'first-run completion did not seed the welcome home');
  const home = all[0];
  assert.equal(home.name, 'Getting started');
  assert.equal(home.made && home.made.via, 'kosmos');
  assert.deepEqual(home.agents, [], 'the welcome home is seeded empty -- no agent exists yet at first-run');
  // Exactly one welcoming room note, from first-run -- the first thing a new
  // person reads. Exact (not presence) now that the LOG is clean for this test.
  const room = json(await req('/api/project/' + home.id + '/room')).rows;
  const notes = room.filter((m) => m.kind === 'note');
  assert.equal(notes.length, 1, 'first-run did not add exactly one welcome room note');
  assert.match(notes[0].text, /only here to show you around/);
  // Composes with the agent path via the shared once-ever flag: an agent
  // created afterwards ADOPTS this home rather than growing a second, and lands
  // in it so the first agent still has somewhere to work.
  const madeBody = json(await post('/api/agents', { name: 'after-firstrun', role: 'pm' }));
  assert.equal(madeBody.outcome, 'created', JSON.stringify(madeBody));
  const after = projectsEngine.readAll();
  assert.equal(after.filter((p) => p.name === 'Getting started').length, 1, 'a second welcome home grew');
  assert.ok((after.find((p) => p.id === home.id).agents || []).includes('after-firstrun'),
    'the first agent did not land in the welcome home first-run had already seeded');
  // The response must NOT claim `seeded` on an ADOPT: this request joined a home
  // first-run already made, it did not make one. `seeded:true` is the native
  // client's "we made you a home" signal and must fire only on a real creation.
  const homeRow = (madeBody.projects || []).find((p) => p.id === home.id);
  assert.ok(homeRow && homeRow.added, 'the adopted home is not reported as added');
  assert.notEqual(homeRow.seeded, true, 'the response claimed seeded on an adopt, not a creation');
});

test('#2279: first-run completion does not seed a second welcome home over one the agent path already made', async () => {
  reset();
  const fsx = require('node:fs');
  const projectsEngine = require('./engine/projects');
  const root = require('./engine/store').ROOT;
  try { fsx.rmSync(path.join(root, 'seeded-project.json'), { force: true }); } catch { /* fresh */ }
  try { fsx.rmSync(path.join(root, 'first-run.json'), { force: true }); } catch { /* fresh */ }
  // The other order: an agent is made through Kosmos first (seeding + flagging
  // the home), THEN first-run completes. The shared flag must stop a second.
  await post('/api/agents', { name: 'made-first', role: 'pm' });
  assert.equal(projectsEngine.readAll().length, 1, 'the agent path did not seed the home');
  const done = await post('/api/first-run/complete', {});
  assert.equal(done.status, 200, done.body);
  assert.equal(projectsEngine.readAll().filter((p) => p.name === 'Getting started').length, 1,
    'first-run completion grew a second welcome home over one the agent path already seeded');
});

test('#732: a Kosmos-made edit that was told on the screen is `told`, not `stale`; a person\'s edit and an older tell are untouched', () => {
  const projectsEngine = require('./engine/projects');
  const editedAt = new Date(Date.now() - 5000).toISOString();
  const stale = { state: 'stale', editedAt, startedAt: new Date(Date.now() - 60000).toISOString(), wroteBy: { who: 'kosmos', because: 'Kosmos put it on Midnight Inventory' } };
  assert.equal(projectsEngine.toldOverride(stale, 'no-such-agent').state, 'stale', 'with no told record the verdict changed');
  assert.equal(projectsEngine.toldOverride({ ...stale, wroteBy: { who: 'person', because: null } }, 'x').state, 'stale', 'a person\'s edit was overridden');
  const p = projectsEngine.create({ name: 'Midnight Inventory', agents: [], roster: [], description: 'x', made: { via: 'test' } });
  const all = projectsEngine.readAll();
  for (const q of all) if (q.id === p.id) q.told = { 'told-agent': { state: projectsEngine.TOLD.TOLD, at: new Date().toISOString(), because: null } };
  projectsEngine.writeAll(all);
  const told = projectsEngine.toldOverride(stale, 'told-agent');
  assert.equal(told.state, 'told', JSON.stringify(told));
  assert.match(told.because, /told it on its screen/);
  assert.equal(projectsEngine.toldOverride({ ...stale, editedAt: new Date(Date.now() + 5000).toISOString() }, 'told-agent').state, 'stale', 'a tell OLDER than the edit counted as knowing');
  try { projectsEngine.remove(p.id); } catch { /* cleanup */ }
});

/* #1629 point 3: Claude Code's trust dialog, OBSERVED 2026-09-01 (2.1.258). The
   same capture engine/status.test.js pins. */
const TRUST_DIALOG_SCREEN = [
  'Worked for 2m',
  ' Accessing workspace:',
  ' /Users/somebody/work/workers/zeta',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
  ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  ' Security guide',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  ' Enter to confirm · Esc to cancel',
  '',
].join('\n');

test('#1629: an agent stopped on the trust dialog is asking, its question is on the page, and it gets no buttons', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said(TRUST_DIALOG_SCREEN)],
    async () => {
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true, 'the board says it is asking');
      assert.ok(body.question, 'the panel must not be empty under a card that says it is asking');
      assert.match(body.question.text, /Quick safety check/);
      assert.match(body.question.text, /❯ No, exit/, 'the highlighted answer is visible, which is the whole point');
      assert.equal(body.options, null, 'no buttons: a button types a digit and nobody has measured what this dialog does with one');
    });
});

test('#2456: a REPORTED needs_you with a LIVE trust dialog shows the dialog, never the reported words', async () => {
  reset();
  // The scraped-with-evidence seam: reconcileReport makes a live trust dialog LEAD
  // over a self-report (reported:false, engine/status.js), so the card is NOT
  // reported here and the reported-question fallback must stay excluded end to
  // end. Without this the composed gate in server.js could, in principle, let a
  // report masquerade as the question while a real blocking dialog is on screen.
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said(TRUST_DIALOG_SCREEN)],
    async () => {
      const rec = require('./engine/selfreport').record('zeta',
        { state: 'needs_you', because: 'stale reported words that must never win over a live dialog' });
      assert.equal(rec.recorded, true, 'the report was not kept: ' + JSON.stringify(rec));
      const body = json(await req('/api/agent/zeta/thread'));
      assert.equal(body.asking, true);
      assert.ok(body.question, 'the live trust dialog must be shown');
      assert.match(body.question.text, /Quick safety check/, 'the live dialog leads');
      assert.doesNotMatch(body.question.text, /stale reported words/, 'the report must not masquerade as the on-screen question');
      assert.ok(!body.question.reported, 'a screen-led question is not tagged reported');
      assert.ok(body.answerNote, 'the trust dialog still carries its answerNote (not one typed here)');
      // Control: the trust dialog leads, so reconcile marks the card NOT reported.
      const card = json(await req('/api/status')).agents.find((a) => a.sessionName === 'zeta');
      assert.equal(card.stateReported, false, 'control: the trust dialog leads, so the card is screen-led, not reported');
    });
});

test('#1629: the roster card carries the trust question as evidence, with a reason that names the default', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }), [], async () => {
    const board = json(await req('/api/status'));
    const mine = (board.agents || []).find((a) => a.sessionName === 'zeta');
    assert.ok(mine, 'the agent is on the board');
    assert.equal(mine.state, 'needs_you');
    assert.match(String(mine.stateEvidence || ''), /^Quick safety check:/, 'the page shows this under "screen said"');
    assert.match(String(mine.because || ''), /default answer exits/);
  });
});

test('#1629: typing at an agent stopped on the trust dialog is REFUSED, and nothing reaches the pane', async () => {
  reset();
  // Enter on that dialog picks "No, exit" and ends the session. The page now
  // invites an answer (needs_you draws a composer), so the route must refuse
  // what the page invites. Both screen-moved guards are inert here by
  // construction: unnumbered options parse to no menu and no question-above.
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said(TRUST_DIALOG_SCREEN), said(TRUST_DIALOG_SCREEN), said(), said()],
    async ({ calls }) => {
      const typed = await post('/api/agent/zeta/thread', { text: 'yes' });
      assert.equal(typed.status, 409, typed.body);
      assert.match(json(typed).error, /trust its folder/);
      assert.match(json(typed).error, /No, exit/, 'the refusal says what Enter would have done');
      assert.equal(calls.sends().length, 0, 'nothing was typed into the pane');
      // A stale button press is refused the same way, before the digit is typed.
      const pressed = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes' });
      assert.equal(pressed.status, 409, pressed.body);
      assert.equal(calls.sends().length, 0, 'and still nothing typed');
      const body = json(await req('/api/agent/zeta/thread'));
      assert.deepEqual(body.messages, [], 'nothing recorded either');
    });
});

test('#1629: control, an ordinary question is still answerable through the same route', async () => {
  reset();
  const menu = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: menu }), [said(menu), said(menu), said(), said()], async ({ calls }) => {
    const res = await post('/api/agent/zeta/thread', { text: '1', chose: 'Yes' });
    assert.notEqual(res.status, 409, res.body);
    assert.ok(calls.sends().length > 0, 'the answer was typed');
  });
});

test('#1629: the project thread refuses to type at an agent on the trust dialog too; it has no button guards to lean on', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said(TRUST_DIALOG_SCREEN), said(), said()],
    async ({ project, calls }) => {
      const typed = await post(`/api/project/${project.id}/thread/zeta`, { text: 'yes, go ahead' });
      assert.equal(typed.status, 409, typed.body);
      assert.match(json(typed).error, /No, exit/);
      assert.equal(calls.sends().length, 0, 'nothing was typed into the pane');
    });
});

test('#2005: a mis-cased send to an ours agent on the trust dialog is STILL held (7975 via ourCardByName)', async () => {
  reset();
  // Before #2005 a mis-cased name 404'd at presence and never reached the trust hold.
  // Now presence case-folds, so the hold (ourCardByName, case-folding like the
  // agent-thread route at 5731/5946) must catch a mis-cased send too, not let it through.
  await withThread(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said(TRUST_DIALOG_SCREEN), said(), said()],
    async ({ project, calls }) => {
      const typed = await post(`/api/project/${project.id}/thread/Zeta`, { text: 'yes, go ahead' });
      assert.equal(typed.status, 409, typed.body);
      assert.match(json(typed).error, /No, exit/);
      assert.equal(calls.sends().length, 0, 'nothing typed into the pane under a mis-cased trust-held send');
    });
});

test('#1629: when the fresh capture fails, the route does not hold, and deliver still refuses from the snapshot', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [{ ran: true, spawnFailed: false, status: 1, out: '', err: "can't find pane" }, said(), said()],
    async ({ calls }) => {
      const typed = await post('/api/agent/zeta/thread', { text: 'yes' });
      assert.equal(typed.status, 200, typed.body);
      const body = json(typed);
      assert.equal(body.delivery.state, 'could_not', 'the floor under every caller caught it');
      assert.match(body.delivery.because, /No, exit/);
      assert.equal(calls.sends().length, 0, 'nothing typed');
    });
});

test('#1629: snapshot says trust dialog but the fresh screen has moved on: deliver still refuses, benignly, and types nothing', async () => {
  reset();
  // The route's fresh read passes (an ordinary idle screen), the snapshot the
  // request holds still carries the dialog, and the floor refuses on it. The
  // cost is one refused send the person retries a moment later; the other
  // direction (typing at a dialog) is the one that ends a session.
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }),
    [said('Worked for 1m\n> \n'), said(), said()],
    async ({ calls }) => {
      const typed = await post('/api/agent/zeta/thread', { text: 'yes' });
      assert.equal(typed.status, 200, typed.body);
      assert.equal(json(typed).delivery.state, 'could_not');
      assert.equal(calls.sends().length, 0);
    });
});

test('#1629: control, the project thread still types at an agent asking an ordinary question', async () => {
  reset();
  const menu = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\n';
  await withThread(fleet.agent('zeta', { state: 'needs_you', screen: menu }), [said(menu), said(), said()], async ({ project, calls }) => {
    const res = await post(`/api/project/${project.id}/thread/zeta`, { text: 'yes, go ahead' });
    assert.notEqual(res.status, 409, res.body);
    assert.ok(calls.sends().length > 0, 'the answer was typed');
  });
});

test('#1629: the thread page is told up front that this answer belongs in the terminal, and only for the trust dialog', async () => {
  reset();
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }), [said(TRUST_DIALOG_SCREEN)], async () => {
    const body = json(await req('/api/agent/zeta/thread'));
    assert.equal(body.asking, true);
    assert.match(String(body.answerNote || ''), /No, exit/, 'the route says what Enter would do, before anybody types');
    assert.match(String(body.answerNote || ''), /trust its folder/);
  });
  const menu = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\n';
  await withAgent(fleet.agent('zeta', { state: 'needs_you', screen: menu }), [said(menu)], async () => {
    const body = json(await req('/api/agent/zeta/thread'));
    assert.equal(body.asking, true);
    assert.equal(body.answerNote, null, 'an ordinary question carries no note');
  });
  await withThread(fleet.agent('zeta', { state: 'needs_you', screen: TRUST_DIALOG_SCREEN }), [said(TRUST_DIALOG_SCREEN)], async ({ project }) => {
    const body = json(await req(`/api/project/${project.id}/thread/zeta`));
    assert.match(String(body.answerNote || ''), /No, exit/, 'the project thread says it too');
  });
});

// ---------------------------------------------------------------------------
// Sub-projects: the parent field over the wire (#1994)
//
// The engine's rules are unit-tested in engine/projects.subprojects-1994.test.js;
// these arms prove the ROUTE wiring the engine tests cannot see: PUT forwards
// `parent` into edit (and a cycle surfaces as a 400 refusal, not a 500), and
// DELETE returns the new 409 through the route rather than a misleading 404.
// ---------------------------------------------------------------------------

async function put(p, body) {
  return req(p, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body || {}),
  });
}

test('#1994: PUT parent groups a child, and the response resolves the parent name', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-parent') })).project;
  const child = json(await post('/api/projects', { name: 'Child', folder: folder('sp-child') })).project;
  const res = await put(`/api/project/${child.id}`, { parent: parent.id });
  assert.equal(res.status, 200);
  const got = json(res).project;
  assert.equal(got.parent, parent.id);
  assert.equal(got.parentName, 'Parent', 'describe resolves the name through the route');
});

test('#1994: PUT null un-groups a child over the wire', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-p2') })).project;
  const child = json(await post('/api/projects', { name: 'Child', folder: folder('sp-c2') })).project;
  await put(`/api/project/${child.id}`, { parent: parent.id });
  const res = await put(`/api/project/${child.id}`, { parent: null });
  assert.equal(res.status, 200);
  assert.equal(json(res).project.parent, null);
});

test('#1994: a cycle over the wire is a 400 (a refusal), not a 500', async () => {
  reset();
  const a = json(await post('/api/projects', { name: 'Ay', folder: folder('sp-a') })).project;
  const b = json(await post('/api/projects', { name: 'Bee', folder: folder('sp-b') })).project;
  await put(`/api/project/${b.id}`, { parent: a.id }); // B under A
  const res = await put(`/api/project/${a.id}`, { parent: b.id }); // would close a loop
  assert.equal(res.status, 400, 'a refused request is the caller’s to fix, not a server error');
  assert.match(json(res).error, /underneath one of its own sub-projects/);
});

test('#1994: DELETE a parent with sub-projects is a 409 through the route, and the project survives', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-dp') })).project;
  const child = json(await post('/api/projects', { name: 'Kid', folder: folder('sp-dk') })).project;
  await put(`/api/project/${child.id}`, { parent: parent.id });
  const res = await req(`/api/project/${parent.id}`, { method: 'DELETE', headers: { origin: base } });
  assert.equal(res.status, 409, 'the project exists, so it is a conflict, not a 404');
  assert.match(json(res).error, /sub-projects/);
  const still = json(await req('/api/projects')).projects.some((p) => p.id === parent.id);
  assert.ok(still, 'the refused delete did not remove it');
});

test('#1994: after un-grouping the child, the parent deletes cleanly (200)', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-dp2') })).project;
  const child = json(await post('/api/projects', { name: 'Kid', folder: folder('sp-dk2') })).project;
  await put(`/api/project/${child.id}`, { parent: parent.id });
  await put(`/api/project/${child.id}`, { parent: null });
  const res = await req(`/api/project/${parent.id}`, { method: 'DELETE', headers: { origin: base } });
  assert.equal(res.status, 200);
});

// Sub-projects at CREATION (#2458): a parent chosen on the create page, so a
// subproject is made directly rather than created top-level then re-parented in
// settings. The route forwards body.parent into projects.create, which runs the
// SAME cleanParent as the edit path (#1994). These prove the create-route wiring.

test('#2458: POST with a parent creates a sub-project directly, and the response resolves the parent name', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-cp') })).project;
  const res = await post('/api/projects', { name: 'Born Under', folder: folder('sp-cc'), parent: parent.id });
  assert.equal(res.status, 200);
  const made = json(res).project;
  assert.equal(made.parent, parent.id, 'the subproject is grouped at creation, not left top-level');
  assert.equal(made.parentName, 'Parent', 'describe resolves the parent name through the create route');
});

test('#2458: POST with an unknown parent is a 400 refusal (not a 500), and leaves no project behind', async () => {
  reset();
  const before = json(await req('/api/projects')).projects.length;
  const res = await post('/api/projects', { name: 'Orphan', folder: folder('sp-orphan'), parent: 'no-such-parent-id' });
  assert.equal(res.status, 400, 'a bad parent is the caller’s to fix, not a server error');
  assert.match(json(res).error, /no project to group this one under/);
  const after = json(await req('/api/projects')).projects.length;
  assert.equal(after, before, 'the refused create wrote no project row (validated before the write)');
});

test('#2458: POST creates a sub-project WITH agents in one step (create-page can add both)', async () => {
  reset();
  const parent = json(await post('/api/projects', { name: 'Parent', folder: folder('sp-pa') })).project;
  const res = await post('/api/projects', { name: 'Staffed Child', folder: folder('sp-sc'), parent: parent.id, agents: ['april', 'april', ' leo '] });
  assert.equal(res.status, 200);
  const made = json(res).project;
  assert.equal(made.parent, parent.id, 'grouped at creation');
  // The route describes each member as a rich agent object; assert on the
  // sessionName, which is the raw membership the create carried through.
  assert.deepEqual(made.agents.map((a) => a.sessionName), ['april', 'leo'], 'agents added at creation, de-duped and trimmed, in one step');
});

test('#2458: POST with a blank parent is top-level, unchanged from before', async () => {
  reset();
  const res = await post('/api/projects', { name: 'Top Level', folder: folder('sp-top'), parent: '' });
  assert.equal(res.status, 200);
  assert.equal(json(res).project.parent, null, 'a blank parent means ungrouped, exactly as omitting it does');
});

// #2707: a brief-less project staffed with agents posts ONE shared "brief pending" room
// note so the agents coordinate (one asks, the rest hold) instead of each buzzing the
// operator with the same "what is the goal?" question.
test('#2707: a brief-less project staffed with agents gets the shared brief-pending room note', async () => {
  reset();
  const dir = folder('pending-staffed');   // no BRIEF.md and no description -> pending
  const made = json(await post('/api/projects', { name: 'Pending staffed', folder: dir, agents: ['agent-a', 'agent-b'] })).project;
  const room = await req(`/api/project/${made.id}/room?as=text`);
  assert.equal(room.status, 200, room.body);
  assert.match(room.body, /One question to the operator, not seven\./, 'the shared brief-pending note is not in the room');
  assert.match(room.body, /BRIEF\.md/, 'the note does not point agents at the shared brief');
});

// Kano's state 7: the note is written for the agents. The room's JSON view is the person's,
// so it leaves the note out (and the page shows its own empty state); `kosmos room` keeps it.
test('the brief-pending note reaches the agents (text) but not the person\'s view (JSON)', async () => {
  reset();
  const messages = require('./engine/messages');
  const made = json(await post('/api/projects', { name: 'Pending for agents', folder: folder('pending-audience'), agents: ['agent-a'] })).project;
  assert.match((await req(`/api/project/${made.id}/room?as=text`)).body, /not seven/i, 'the agents lost the note');
  const rows = JSON.parse((await req(`/api/project/${made.id}/room`)).body).rows;
  assert.ok(!rows.some((r) => r.kind === 'note' && /not seven/i.test(r.text || '')), 'the person\'s view still carries the agents\' note');
  // A note written before notes carried an audience (same text, untagged) is left out too,
  // and an ordinary Kosmos note still shows: the filter is not hiding every note.
  // The create route writes the note TAGGED: the exact-text match below covers only older rows.
  const raw = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id);
  assert.equal(raw.length, 1, 'the create route did not write exactly one note');
  assert.equal(raw[0].audience, messages.NOTE_AUDIENCE_AGENTS, 'the note was written without its agents audience');
  const old = json(await post('/api/projects', { name: 'Older room', folder: folder('older-room'), description: 'A briefed test project.' })).project;
  // A tagged note in other words is left out by its tag alone, and still reaches the agents.
  messages.roomNote(old.id, 'For the agents only: wait for the goal.', { audience: messages.NOTE_AUDIENCE_AGENTS });
  messages.roomNote(old.id, projects.BRIEF_PENDING_NOTES_BEFORE_AUDIENCE[0]);   // untagged: the pre-change shape
  messages.roomNote(old.id, 'Kosmos here: an ordinary note.');
  assert.match((await req(`/api/project/${old.id}/room?as=text`)).body, /not seven/i, 'an older note no longer reaches the agents');
  const oldRows = JSON.parse((await req(`/api/project/${old.id}/room`)).body).rows;
  assert.ok(!oldRows.some((r) => r.kind === 'note' && /not seven/i.test(r.text || '')), 'an older, untagged note still reaches the person');
  assert.ok(oldRows.some((r) => r.kind === 'note' && r.text === 'Kosmos here: an ordinary note.'), 'CONTROL: an ordinary note vanished from the person\'s view');
  assert.ok(!oldRows.some((r) => r.kind === 'note' && /wait for the goal/.test(r.text || '')), 'a tagged note in other words still reaches the person');
  assert.match((await req(`/api/project/${old.id}/room?as=text`)).body, /wait for the goal/, 'a tagged note no longer reaches the agents');
});

test('the pre-audience brief note text is frozen: it is what #2707 wrote, whatever BRIEF_PENDING_NOTE says now', () => {
  // sha256 of the note as main wrote it before notes carried an audience. Editing the frozen
  // entry would bring the old instruction back into every room written before the change.
  const crypto = require('node:crypto');
  assert.equal(crypto.createHash('sha256').update(projects.BRIEF_PENDING_NOTES_BEFORE_AUDIENCE[0]).digest('hex'),
    'fafb5509f0206067d957cbdbec2f5c3c6bc0a0fcfb19fc24dd4b00cf31397f27');
  assert.ok(Object.isFrozen(projects.BRIEF_PENDING_NOTES_BEFORE_AUDIENCE));
});

test('#2707 CONTROL: a project created WITH a description (goal already set) gets NO brief-pending note', async () => {
  reset();
  const dir = folder('described-staffed');
  const made = json(await post('/api/projects', { name: 'Described', folder: dir, agents: ['agent-c'], description: 'Ship the thing by Friday.' })).project;
  const room = await req(`/api/project/${made.id}/room?as=text`);
  // Its stub Goal was seeded from the description, so it is not pending: no note is needed.
  assert.doesNotMatch(room.body, /not seven/i, 'a described project should need no brief-pending note');
});

test('#2707 CONTROL: a brief-less project with NO agents gets NO note (nobody to coordinate)', async () => {
  reset();
  const dir = folder('pending-empty');
  const made = json(await post('/api/projects', { name: 'Pending empty', folder: dir })).project;
  const room = await req(`/api/project/${made.id}/room?as=text`);
  assert.doesNotMatch(room.body, /not seven/i, 'a project with no agents needs no coordination note');
});

/* #4642: a served post row says who it really addressed (the `mentioned` recorded at send time), so
   the page paints blue from what happened, not from today's wider rule. [] when nobody was addressed,
   so the page can tell "nobody" from a hand-built row without the field. */
test('#4642: a room post row carries its recorded `mentioned`, [] when it addressed nobody', async () => {
  const projectsEngine = require('./engine/projects');
  const fsx = require('node:fs');
  const p = projectsEngine.create({ name: 'Mention Record 4642', agents: [], roster: [], description: 'x', made: { via: 'test' } });
  try {
    const at = new Date().toISOString();
    const row = (id, extra) => JSON.stringify({ kind: 'post', id, project: p.id, from: 'you', operator: true, to: ['kano'], text: '@Kano look', at, outcomes: {}, ...extra }) + '\n';
    fsx.appendFileSync(require('./engine/messages').LOG, row('m-4642-a', { mentioned: ['kano'] }) + row('m-4642-b', {}));
    const posts = json(await req('/api/project/' + p.id + '/room')).rows.filter((m) => m.kind === 'post');
    assert.deepEqual(posts.map((m) => [m.id, m.mentioned]), [['m-4642-a', ['kano']], ['m-4642-b', []]]);
  } finally { try { projectsEngine.remove(p.id); } catch { /* cleanup */ } }
});

/* #6925: a post that went through a held room as its agent's one summary (#6920 stores closing: true) is served with
   closing: true, so the page can label it; an ordinary post carries no such field. */
test('#6925: a room post row carries closing: true when it was the one summary, and no closing field otherwise', async () => {
  const projectsEngine = require('./engine/projects');
  const fsx = require('node:fs');
  const p = projectsEngine.create({ name: 'Closing Record 6925', agents: [], roster: [], description: 'x', made: { via: 'test' } });
  try {
    const at = new Date().toISOString();
    const row = (id, extra) => JSON.stringify({ kind: 'post', id, project: p.id, from: 'kano', to: ['you'], text: 'where we landed', at, outcomes: {}, ...extra }) + '\n';
    fsx.appendFileSync(require('./engine/messages').LOG, row('m-6925-a', { closing: true }) + row('m-6925-b', {}));
    const posts = json(await req('/api/project/' + p.id + '/room')).rows.filter((m) => m.kind === 'post');
    assert.deepEqual(posts.map((m) => [m.id, m.closing]), [['m-6925-a', true], ['m-6925-b', undefined]]);
    // The text view agents read says the same, on the summary's line only.
    const text = (await req('/api/project/' + p.id + '/room?as=text')).body;
    const lineOf = (id) => text.split('\n').find((l) => l.includes('[' + id + ']')) || '';
    assert.match(lineOf('m-6925-a'), /\(its one summary while the room was held\)/, 'the text view does not mark the summary: ' + text);
    assert.doesNotMatch(lineOf('m-6925-b'), /one summary/, 'the text view marked an ordinary post');
  } finally { try { projectsEngine.remove(p.id); } catch { /* cleanup */ } }
});

// ---------------------------------------------------------------------------
// #4583: what done looks like, asked at creation
// ---------------------------------------------------------------------------

test('#4583: a project with a goal but no done, staffed, gets ONE agents-only done note (not the brief note)', async () => {
  reset();
  const messages = require('./engine/messages');
  const made = json(await post('/api/projects', { name: 'Goal no done', folder: folder('goal-nodone'), agents: ['agent-a'], description: 'Renew the lease.' })).project;
  assert.equal(made.doneSet, false, 'the read must say done is not set');
  const notes = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id);
  assert.equal(notes.length, 1, 'expected exactly one note');
  assert.equal(notes[0].text, projects.DONE_PENDING_NOTE);
  assert.equal(notes[0].audience, messages.NOTE_AUDIENCE_AGENTS);
});

test('#4583 CONTROL: done given at creation means no note at all, and the brief carries it', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('goal-done');
  const made = json(await post('/api/projects', { name: 'Goal and done', folder: dir, agents: ['agent-a'], description: 'Renew the lease.', done: 'The lease is signed.' })).project;
  assert.equal(made.doneSet, true);
  assert.equal(messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).length, 0, 'a project with its done set was told to ask');
  assert.match(fs.readFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), 'utf8'), /## Done looks like\n\nThe lease is signed\./);
});

test('#4583 round 5: a done typed for a folder whose brief has its own Done section is quoted to the team, once', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('own-done-heading');
  const mine = '# Mine\n\n## Goal\n\nRenew the lease.\n\n### Done when\n\ntests pass\n';
  fs.writeFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), mine);
  const made = json(await post('/api/projects', { name: 'Own done', folder: dir, agents: ['agent-a'], done: 'Ship "v1"' })).project;
  assert.equal(fs.readFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), 'utf8'), mine, 'the person\'s brief was changed');
  const notes = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id);
  assert.deepEqual(notes.map((n) => n.text), [projects.doneNotWrittenNote('Ship "v1"')]);
  assert.match(notes[0].text, /"Ship 'v1'"/, 'the typed words are quoted, with their quotes made single');
  assert.equal(notes[0].audience, messages.NOTE_AUDIENCE_AGENTS);
});

test('#4583 round 7: a done typed for a brief whose ## Done section is already filled is quoted to the team', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('filled-done');
  const mine = '# Mine\n\n## Goal\n\nG.\n\n## Done when\n\nShip v1\n';
  fs.writeFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), mine);
  const made = json(await post('/api/projects', { name: 'Filled', folder: dir, agents: ['agent-a'], done: '500 signups' })).project;
  assert.equal(fs.readFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), 'utf8'), mine);
  const texts = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).map((n) => n.text);
  assert.deepEqual(texts, [projects.doneNotWrittenNote('500 signups')]);
});

test('#4583 round 7 CONTROL: the same done typed again, already in the brief, posts nothing', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('same-done');
  fs.writeFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), '# Mine\n\n## Goal\n\nG.\n\n## Done when\n\nShip v1\n');
  const made = json(await post('/api/projects', { name: 'Same', folder: dir, agents: ['agent-a'], done: 'Ship v1' })).project;
  assert.equal(messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).length, 0);
});

test('#4583 round 6 CONTROL: no BRIEF.md the stub could write means no "already has a Done section" note', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('unwritable-brief');
  fs.mkdirSync(path.join(dir, projects.BRIEF_STUB_FILENAME));   // a directory where the brief would go: nothing is written
  const made = json(await post('/api/projects', { name: 'No brief', folder: dir, agents: ['agent-a'], done: 'Ship v1' })).project;
  const texts = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).map((n) => n.text);
  assert.ok(!texts.includes(projects.doneNotWrittenNote('Ship v1')), 'the note gave a false reason: ' + JSON.stringify(texts));
  // Round 8: the typed done is still quoted, with the true reason, once.
  assert.equal(texts.filter((t) => t === projects.doneNotWrittenNote('Ship v1', false)).length, 1, JSON.stringify(texts));
});

test('#4583 round 8: goal missing and the typed done unwritable: the brief note asks for the goal only', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('readonly-nogoal');
  const file = path.join(dir, projects.BRIEF_STUB_FILENAME);
  fs.writeFileSync(file, projects.briefStubContent({ name: 'Ro' }));
  fs.chmodSync(file, 0o444);
  try {
    const made = json(await post('/api/projects', { name: 'No goal ro', folder: dir, agents: ['agent-a'], done: 'Signed' })).project;
    const texts = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).map((n) => n.text);
    assert.deepEqual(texts, [projects.BRIEF_PENDING_NOTE, projects.doneNotWrittenNote('Signed', false)]);
  } finally { fs.chmodSync(file, 0o644); }
});

test('#4583 round 8: a Goal line with the same words does not vouch for a done that was never written', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('goal-collision');
  const mine = '# Mine\n\n## Goal\n\nShip\n\n## Done when\n\nbig thing\n';
  fs.writeFileSync(path.join(dir, projects.BRIEF_STUB_FILENAME), mine);
  const made = json(await post('/api/projects', { name: 'Collide', folder: dir, agents: ['agent-a'], done: 'Ship' })).project;
  const texts = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).map((n) => n.text);
  assert.deepEqual(texts, [projects.doneNotWrittenNote('Ship')]);
});

test('#4583 round 8: a brief Kosmos cannot write to gets the typed done quoted, and nobody is told to ask for it', async () => {
  reset();
  const messages = require('./engine/messages');
  const dir = folder('readonly-brief');
  const file = path.join(dir, projects.BRIEF_STUB_FILENAME);
  fs.writeFileSync(file, projects.briefStubContent({ name: 'Ro', description: 'Renew the lease.' }));
  fs.chmodSync(file, 0o444);
  try {
    const made = json(await post('/api/projects', { name: 'Read only', folder: dir, agents: ['agent-a'], done: 'Signed' })).project;
    const texts = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id).map((n) => n.text);
    assert.deepEqual(texts, [projects.doneNotWrittenNote('Signed', false)], 'expected only the quoted done, no ask');
  } finally { fs.chmodSync(file, 0o644); }
});

test('#4583: a done over 1000 characters is refused with the done box named, and nothing is created', async () => {
  reset();
  const res = await post('/api/projects', { name: 'Too long', folder: folder('too-long'), done: 'x'.repeat(1001) });
  assert.equal(res.status, 400);
  assert.match(json(res).error, /done looks like/);
  assert.equal(json(await req('/api/projects')).projects.filter((p) => p.name === 'Too long').length, 0);
});

test('#5951: two project managers on a project are not warned about, on create or when the second joins', async () => {
  reset();
  const store = require('./engine/store');
  store.writeProfile('pm-x', { role: 'Project Manager' });
  store.writeProfile('pm-y', { role: 'Project Manager' });
  store.writeProfile('dev-z', { role: 'Developer' });
  try {
    const both = json(await post('/api/projects', { name: 'Two PMs', folder: folder('two-pms'), agents: ['pm-x', 'pm-y'] }));
    assert.equal(both.project.agents.length, 2, 'CONTROL: the create answer is the two-manager project');
    assert.equal(both.coordinators, undefined, 'create with two project managers still warns');
    const one = json(await post('/api/projects', { name: 'One PM', folder: folder('one-pm'), agents: ['pm-x'] }));
    const joined = json(await post(`/api/project/${one.project.id}/agent/pm-y`));
    assert.equal(joined.project.agents.length, 2, 'CONTROL: the second manager did join');
    assert.equal(joined.coordinators, undefined, 'a second project manager joining still warns');
    const dev = json(await post(`/api/project/${one.project.id}/agent/dev-z`));
    assert.equal(dev.coordinators, undefined);
    assert.equal(dev.project.agents.length, 3);
  } finally {
    for (const n of ['pm-x', 'pm-y', 'dev-z']) store.writeProfile(n, { role: null });
  }
});

test('#4583 round 3: a done typed with no goal: the note asks only for the goal, never for the done already given', async () => {
  reset();
  const messages = require('./engine/messages');
  const made = json(await post('/api/projects', { name: 'Done no goal', folder: folder('done-nogoal'), agents: ['agent-a'], done: 'The lease is signed.' })).project;
  const notes = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, projects.BRIEF_PENDING_NOTE);
  assert.doesNotMatch(notes[0].text, /done looks like/i, 'the agents were told to ask for a done the person gave');
});

test('#4583 round 3 CONTROL: neither goal nor done: one note asks for both', async () => {
  reset();
  const messages = require('./engine/messages');
  const made = json(await post('/api/projects', { name: 'Nothing given', folder: folder('nothing-given'), agents: ['agent-a'] })).project;
  const notes = messages.record().rows.filter((r) => r && r.kind === 'note' && r.project === made.id);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, projects.BRIEF_AND_DONE_PENDING_NOTE);
});

test('kosmos#8721: kosmos claim --status through the real /api/react route says who holds a post and writes nothing', async () => {
  reset();
  await withThread(fleet.agent('zeta', { state: 'idle' }), [], async ({ project }) => {
    const posted = await post(`/api/project/${project.id}/room`, { text: 'can someone take the release notes' });
    assert.equal(posted.status, 200, posted.body);
    const id = JSON.parse((await req(`/api/project/${project.id}/room`)).body).rows.filter((r) => r.kind === 'post').slice(-1)[0].id;
    const tok = require('./engine/sendertoken').mint('zeta').token;
    const asZeta = (body) => fetch(base + '/api/react', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok },
      body: JSON.stringify({ project: project.id, of: id, from_pane: '', ...body }) }).then((r) => r.json());
    const LOG = require('./engine/messages').LOG;
    const logNow = () => fs.readFileSync(LOG, 'utf8');
    const roomNow = async () => (await req(`/api/project/${project.id}/room?as=text`)).body;

    let before = logNow(); let room = await roomNow();
    const free = await asZeta({ claim: 'status' });
    assert.deepEqual(free, { ok: true, op: 'status', of: id, mine: false });
    assert.equal(logNow(), before, 'a status check wrote to the message log');
    assert.equal(await roomNow(), room, 'a status check changed the room');

    assert.equal((await asZeta({ claim: 'claim' })).op, 'add', 'CONTROL: a claim through the same route does write');
    assert.notEqual(logNow(), before);
    before = logNow(); room = await roomNow();
    const held = await asZeta({ claim: 'status' });
    assert.equal(held.op, 'status');
    assert.equal(held.mine, true);
    assert.equal(held.claimedBy, 'zeta');
    assert.equal(logNow(), before, 'a status check of a held post wrote to the message log');
    assert.equal(await roomNow(), room, 'a status check of a held post changed the room');
  });
});
