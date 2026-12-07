'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#7535: Meta Muse names a file it changed only AFTER the write, so its record reaches the board after the file's
 * change. The whole path runs here: the front's edit reporter, the real bridge as a process, the real board, and the
 * project's documents list. Sandboxed as server.filewho-5812.test.js is.
 *   node --test server.musewriter-7535.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-musewriter-7535-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');
delete process.env.TMUX; delete process.env.TMUX_PANE;   // the runner's own pane is never this test's identity

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { start, server } = require('./server');
const bridge = require('./bin/agy-report-bridge.js');
const front = require('./engine/musefront');

let base; let port;
test.before(async () => { await start(0); port = server.address().port; base = `http://127.0.0.1:${port}`; });
test.after(async () => { server.closeAllConnections(); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const send = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const changedBy = async (project) => {
  const docs = await (await fetch(base + '/api/project/' + project + '/documents?limit=50')).json();
  return Object.fromEntries(docs.files.map((f) => [f.name, f.changedBy || null]));
};
const copies = () => {
  try { return fs.readFileSync(path.join(require('./engine/store').ROOT, 'undo', 'index.jsonl'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; }
};
function setUp(agent, display, project) {
  const agentDir = path.join(process.env.AGENT_WORKFORCE_WORKERS, agent);
  fs.mkdirSync(agentDir, { recursive: true });
  require('./engine/store').writeProfile(agent, { displayName: display });
  require('./engine/undo').resetForTests();
  const projects = require('./engine/projects');
  const folder = path.join(process.env.AGENT_WORKFORCE_PROJECTS, project);
  fs.mkdirSync(folder, { recursive: true });
  projects.writeAll([...projects.readAll(), { id: project, name: project, folder, agents: [agent], tasks: [] }]);
  require('./engine/filewriters').resetForTests();   // the project list is kept for ten seconds; this project is new
  return { agentDir: fs.realpathSync(agentDir), folder: fs.realpathSync(folder) };
}

test('#7535: a record sent after the write names the writer and keeps NO copy, with the undo switch on', async () => {
  assert.deepEqual((await send('PUT', '/api/undo-setting', { on: true })).body, { on: true, ok: true });
  const { agentDir, folder } = setUp('mia', 'Mia', 'mw-a');
  const after = path.join(folder, 'after.md');
  const before = path.join(folder, 'before.md');
  const old = path.join(folder, 'old.md');
  fs.writeFileSync(before, 'BEFORE');
  // CONTROL: the ordinary call, made before the write, keeps a copy here. So a missing copy below is the flag's doing.
  const n0 = copies();
  const kept = await send('POST', '/api/undo/keep', { path: before, cwd: agentDir, session: 's' });
  assert.equal(kept.body.kept, true, 'CONTROL: the before-the-write call kept nothing: ' + JSON.stringify(kept.body));
  assert.equal(copies(), n0 + 1);

  fs.writeFileSync(after, 'the new text, already on disk');
  fs.writeFileSync(old, 'changed a minute before anyone said so');
  const past = new Date(Date.now() - 60e3); fs.utimesSync(old, past, past);
  /* Review 1 (W3): the bridge may deliver seconds after the write (a new process, the board's proof, the send), so
     the record is dated by the file's own recent change. Four seconds is past writerOf's two and well inside the ten
     (review 2: six left too little room on a loaded machine). engine/filewriters-after-7535.test.js pins the bound. */
  const slow = path.join(folder, 'slow.md'); const stale = path.join(folder, 'stale.md');
  fs.writeFileSync(slow, 'reported four seconds late'); fs.writeFileSync(stale, 'changed fifteen seconds before the report');
  const six = new Date(Date.now() - 4e3); fs.utimesSync(slow, six, six);
  const fifteen = new Date(Date.now() - 15e3); fs.utimesSync(stale, fifteen, fifteen);
  // CONTROL for the dating: a file as old reported WITHOUT the flag is dated now, and names nobody.
  const plain = path.join(folder, 'plain.md'); fs.writeFileSync(plain, 'x'); fs.utimesSync(plain, six, six);
  await send('POST', '/api/undo/keep', { path: plain, cwd: agentDir, session: 's' });
  for (const f of [slow, stale]) await send('POST', '/api/undo/keep', { path: f, cwd: agentDir, session: 's', after: true });
  const r = await send('POST', '/api/undo/keep', { path: after, cwd: agentDir, session: 's', after: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { kept: false, because: 'the file was already changed' });
  await send('POST', '/api/undo/keep', { path: old, cwd: agentDir, session: 's', after: true });
  assert.equal(copies(), n0 + 2, 'a copy of the NEW text was kept as the way back (two are expected: before.md and the control plain.md)');
  // Only the literal true: a truthy string still keeps a copy (an older or foreign caller is not silently changed).
  const str = path.join(folder, 'str.md'); fs.writeFileSync(str, 'x');
  assert.equal((await send('POST', '/api/undo/keep', { path: str, cwd: agentDir, session: 's', after: 'true' })).body.kept, true);

  await new Promise((ok) => setTimeout(ok, 150));   // the record is written after the answer
  const by = await changedBy('mw-a');
  assert.equal(by['after.md'], 'Mia', 'a change just before its record was not attributed: ' + JSON.stringify(by));
  assert.equal(by['old.md'], null, 'a change a minute before its record was attributed');
  assert.equal(by['slow.md'], 'Mia', 'a report that arrived four seconds after the write named nobody');
  assert.equal(by['stale.md'], null, 'a change fifteen seconds before its report was attributed');
  assert.equal(by['plain.md'], null, 'CONTROL: without the flag a four-second-old change was attributed, so slow.md proves nothing');
  await send('PUT', '/api/undo-setting', { on: false });
});

test('#7535: the front\'s reporter, the real bridge and the board together name a Muse agent for the file it just changed', async () => {
  const { agentDir, folder } = setUp('mo', 'Mo', 'mw-b');
  const file = path.join(folder, 'list.txt');
  fs.writeFileSync(file, 'alpha\ndelta\ngamma\n');
  const closed = [];
  const spawnWatched = (bin, args, opts) => {
    const child = spawn(bin, args, opts);
    closed.push(new Promise((ok) => { child.on('close', ok); child.on('error', ok); }));
    return child;
  };
  // No agent token and no board token of the test machine's reaches the board: the folder names the agent, as for agy.
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_AGENT_TOKEN: '', KOSMOS_AGENT_TOKEN_ONLY: '', KOSMOS_MUSE_BRIDGE: path.join(__dirname, 'bin', 'agy-report-bridge.js') };
  const edited = front.makeEditReporter({ spawn: spawnWatched, env });
  assert.equal((await changedBy('mw-b'))['list.txt'], null, 'CONTROL: nobody is named before the report');
  // A project's folder is outside the agent's own, and Muse names such a file by its absolute path (measured: the
  // third captured turn, engine/muserun.edits-7535.test.js).
  edited(agentDir, 'c1921cc3-ff03-475b-85aa-000000000000', file);
  edited(agentDir, 's', 'not-in-a-project.txt');   // resolves inside the agent's own folder: sent too
  await Promise.all(closed);
  assert.equal(closed.length, 2);
  await new Promise((ok) => setTimeout(ok, 150));
  const by = await changedBy('mw-b');
  assert.equal(by['list.txt'], 'Mo', 'the Muse agent was not named: ' + JSON.stringify(by));
});

test('#7535 review 1: the bridge sends nothing for a file-changed event it cannot read', async () => {
  const http = require('node:http');
  const seen = [];
  const s = http.createServer((req, res) => { seen.push(req.method + ' ' + req.url); req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const run = (stdin) => new Promise((ok) => {
    const env = { ...process.env, KOSMOS_PORT: String(s.address().port), KOSMOS_AGENT_TOKEN: '', KOSMOS_AGENT_TOKEN_ONLY: '' };
    const c = spawn(process.execPath, [path.join(__dirname, 'bin', 'agy-report-bridge.js'), 'KosmosFileChanged'], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    c.on('close', ok); c.on('error', ok); c.stdin.end(stdin);
  });
  try {
    await run('not json'); await run('{}'); await run(JSON.stringify({ kosmosChanged: { path: 'relative.txt', cwd: '/w' } }));
    assert.deepEqual(seen, [], 'an unreadable event reached the board (as a keep or as a state report)');
    // CONTROL: a readable one from the same child does arrive, as a keep and nothing else. The path is absolute on
    // the system the test runs on: this is the real bridge in a child, so on Windows it takes a drive path and
    // refuses '/w/p/a.txt', and the control then sent nothing (the nightly Windows run, kosmos#9689).
    const base = path.join(os.tmpdir(), 'kosmos-7535-control');
    await run(JSON.stringify({ kosmosChanged: { path: path.join(base, 'p', 'a.txt'), cwd: base, session: 's' } }));
    assert.deepEqual(seen.filter((r) => !r.includes('proof')), ['POST /api/undo/keep']);
  } finally { s.closeAllConnections(); s.close(); }
});

test('#7535: the bridge sends only a readable, absolute path, marked as after the write', () => {
  const E = bridge.FILE_CHANGED_EVENT;
  assert.equal(E, 'KosmosFileChanged');
  const ok = { kosmosChanged: { path: '/w/p/a.txt', cwd: '/w', session: 's1' } };
  assert.deepEqual(bridge.changedRequestFor(E, ok, 'darwin'), { path: '/w/p/a.txt', cwd: '/w', session: 's1', after: true });
  assert.equal(bridge.changedRequestFor('Stop', ok, 'darwin'), null, 'another event carried a file');
  assert.equal(bridge.changedRequestFor('PreToolUse', ok, 'darwin'), null);
  assert.equal(bridge.keepRequestFor(E, ok, 'darwin'), null, 'the before-the-write request was made for it too');
  for (const bad of [null, 7, {}, { kosmosChanged: 3 }, { kosmosChanged: {} }, { kosmosChanged: { path: 'rel/a.txt', cwd: '/w' } },
    { kosmosChanged: { path: '/w/a\nb', cwd: '/w' } }, { kosmosChanged: { path: '/w/a', cwd: '/w\u0000' } }, { kosmosChanged: { path: 7 } }]) {
    assert.equal(bridge.changedRequestFor(E, bad, 'darwin'), null, JSON.stringify(bad));
  }
  assert.deepEqual(bridge.changedRequestFor(E, { kosmosChanged: { path: '/w/a', cwd: 5, session: 9 } }, 'darwin'), { path: '/w/a', cwd: '', session: '', after: true });
  // Windows: a drive path is taken; a UNC path, a rooted path with no drive and a POSIX path are not.
  assert.deepEqual(bridge.changedRequestFor(E, { kosmosChanged: { path: 'C:\\w\\a.txt', cwd: 'C:\\w', session: '' } }, 'win32'), { path: 'C:\\w\\a.txt', cwd: 'C:\\w', session: '', after: true });
  assert.equal(bridge.changedRequestFor(E, { kosmosChanged: { path: '\\\\host\\share\\a.txt', cwd: 'C:\\w' } }, 'win32'), null);
  assert.equal(bridge.changedRequestFor(E, { kosmosChanged: { path: 'C:\\w\\a.txt', cwd: '\\\\host\\share' } }, 'win32'), null);
  assert.equal(bridge.changedRequestFor(E, { kosmosChanged: { path: '\\w\\a.txt', cwd: 'C:\\w' } }, 'win32'), null);
});

test('#7535: the edit reporter resolves Muse\'s relative path in the workspace and never throws', () => {
  const { EventEmitter } = require('node:events');
  const spawned = [];
  const fake = (bin, args, opts) => {
    const child = new EventEmitter();
    spawned.push({ bin, args, env: opts.env, stdin: [] });
    child.stdin = Object.assign(new EventEmitter(), { end: (d) => spawned[spawned.length - 1].stdin.push(d) });
    child.unref = () => {};
    return child;
  };
  const edited = front.makeEditReporter({ spawn: fake, node: '/n/node', env: { KOSMOS_MUSE_BRIDGE: '/sup/bin/agy-report-bridge.js', TMUX_PANE: '%9' } });
  const ws = path.resolve(SANDBOX, 'ws');
  edited(ws, 'sid', 'list.txt');
  edited(ws, 'sid', path.join(ws, 'sub', 'made.txt'));
  edited(ws, 7, 'x.txt');
  edited(ws, 'sid', 'list.txt');   // review 2 (W3): the same file again IS sent; only the board can tell whose it is now
  assert.deepEqual(spawned.map((s) => [s.bin, ...s.args]), Array(4).fill(['/n/node', '/sup/bin/agy-report-bridge.js', 'KosmosFileChanged']));
  assert.deepEqual(spawned.map((s) => JSON.parse(s.stdin[0]).kosmosChanged), [
    { path: path.join(ws, 'list.txt'), cwd: ws, session: 'sid' },
    { path: path.join(ws, 'sub', 'made.txt'), cwd: ws, session: 'sid' },
    { path: path.join(ws, 'x.txt'), cwd: ws, session: '' },
    { path: path.join(ws, 'list.txt'), cwd: ws, session: 'sid' },
  ]);
  assert.equal(spawned[0].env.TMUX_PANE, '%9');
  // Nothing is run for no file, a non-string, or a workspace that is not absolute.
  const n = spawned.length;
  edited(ws, 'sid', ''); edited(ws, 'sid', null); edited('rel', 'sid', 'a.txt'); edited(undefined, 'sid', 'a.txt');
  assert.equal(spawned.length, n);
  assert.doesNotThrow(() => front.makeEditReporter({ spawn: () => { throw new Error('no'); } })(ws, 'sid', 'a.txt'));
  // Review 1 (W5), review 2: at most EDIT_LIVE_MAX bridges run at once; one that ends, fails, or hangs gives its place back.
  const kids = []; const timers = [];
  const fake2 = () => { const c = new EventEmitter(); c.stdin = Object.assign(new EventEmitter(), { end: () => {} }); c.unref = () => {}; c.killed = 0; c.kill = () => { c.killed += 1; }; kids.push(c); return c; };
  const e2 = front.makeEditReporter({ spawn: fake2, env: {}, setTimeout: (f, ms) => { timers.push({ f, ms }); return null; } });
  for (let i = 0; i < 20; i++) e2(ws, 's', 'f' + i + '.txt');
  assert.equal(kids.length, front.EDIT_LIVE_MAX, 'more bridges than the cap were started at once');
  assert.deepEqual(timers.map((t) => t.ms), Array(front.EDIT_LIVE_MAX).fill(front.EDIT_BRIDGE_MAX_MS));
  kids[0].emit('close'); kids[0].emit('close'); kids[1].emit('error', new Error('x'));   // a double close frees one place, not two
  for (let i = 20; i < 40; i++) e2(ws, 's', 'f' + i + '.txt');
  assert.equal(kids.length, front.EDIT_LIVE_MAX + 2, 'ended bridges did not free exactly their places');
  // A bridge that never ends: its timer stops it and frees its place, once; the timer of one already ended does nothing.
  timers[2].f(); timers[2].f(); timers[0].f();
  assert.deepEqual([kids[2].killed, kids[0].killed], [1, 0]);
  kids[2].emit('close');
  for (let i = 40; i < 60; i++) e2(ws, 's', 'f' + i + '.txt');
  assert.equal(kids.length, front.EDIT_LIVE_MAX + 3, 'a hung bridge kept its place, or gave back more than one');
});
