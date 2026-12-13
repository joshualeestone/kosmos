'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3734: `kosmos agent create "<name>" <role> ["<why>"]` asks for a one-member team (POST /api/team) with
 * the agent's launch token, and says what the board answered: made, or refused with its reason. `kosmos
 * agent roles` lists the role keys. Run against a stub board, in a sandboxed KOSMOS_HOME whose runtime is
 * the only node the CLI can find (an agent's PATH may have none).
 */
const test = require('node:test');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)
const run = promisify(execFile);

// A sandboxed KOSMOS_HOME with its own runtime/bin/node, and a PATH with no node on it: the CLI must find
// node through the engine's runtime, as it does on an installed Mac where an agent's PATH has none.
const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-agent-')));
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP_POSIX_SHELL) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));   // kosmos#8378: only the Mac CLI's tests use it, and a symlink needs a privilege on Windows
fs.mkdirSync(path.join(HOME, 'engine'));
fs.copyFileSync(path.join(__dirname, 'engine', 'clilists.js'), path.join(HOME, 'engine', 'clilists.js'));
fs.copyFileSync(path.join(__dirname, 'engine', 'localstamp.js'), path.join(HOME, 'engine', 'localstamp.js'));
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));

const CLI = path.join(__dirname, 'install', 'kosmos');

function withStub(answer, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/team')) {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        seen.push({ token: req.headers['x-kosmos-agent-token'], body: JSON.parse(body || '{}') });
        const [status, json] = answer();
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      });
      return;
    }
    if (req.method === 'POST' && req.url === '/api/projects') {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'there is no folder at that path' }));
    }
    if (req.method === 'GET' && (req.url === '/api/agents/list' || req.url === '/api/agents/list?look=1')) {   // look=1: the list, kosmos#9829
      res.writeHead(200, { 'content-type': 'application/json' });
      /* kosmos#9829: only a look (look=1) answers `recovered`, as the route does, so the list arm below also proves the
         Mac CLI asks with look=1 and prints what comes back. */
      const recovered = req.url.endsWith('?look=1') && stubWhole ? { recovered: [{ name: 'Ada', state: 'Idle' }] } : {};
      return res.end(JSON.stringify({ agents: [{ name: 'Ada', role: 'Writer', state: 'Idle' }, { name: 'Roo', role: null, state: 'Not running' }], ...(stubWhole ? {} : { partial: true }), ...recovered }));
    }
    if (req.method === 'GET' && req.url.startsWith('/api/roles')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ roles: [{ key: 'pm', label: 'Project Manager', group: 'Core' }, { key: 'writer', label: 'Writer', group: 'Words' }], models: [] }));
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

async function cli(port, args, token, home = HOME) {
  // The fake tmux pins the directory the CLI puts first on PATH (it prepends the chosen tmux's folder;
  // a system tmux from Homebrew would bring Homebrew's node with it).
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, KOSMOS_HOME: home, KOSMOS_PORT: String(port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh') };
  if (token) env.KOSMOS_AGENT_TOKEN = token;
  try {
    const { stdout, stderr } = await run(CLI, args, { env, timeout: scaleBudget(20000) });
    return { code: 0, out: stdout + stderr };
  } catch (e) { return { code: e.code, out: String(e.stdout || '') + String(e.stderr || '') }; }
}

/* kosmos#9829: the stub's list answer is whole (with `recovered`) only while a test sets this. */
let stubWhole = false;

test('#3734 agent create asks for a one-member team with the token, and names the agent the board made', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [200, { outcome: 'created', created: [{ name: 'pm', shownAs: 'PM one', id: 'a1' }], refused: [], creator: 'guidebot', purpose: 'x' }],
  async (port, seen) => {
    const r = await cli(port, ['agent', 'create', 'PM "one"', 'pm', 'they want a project manager'], 'abc123');
    assert.equal(r.code, 0, r.out);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].token, 'abc123', 'the launch token did not reach the board');
    assert.deepEqual(seen[0].body, { purpose: 'they want a project manager', members: [{ name: 'PM "one"', role: 'pm' }] },
      'the name, role or why was mangled on the way');
    assert.match(r.out, /Made "PM one"\. It's on your board now: http/);
  }));

test('#3734 with no node on PATH and no runtime, it says so instead of misreading a made agent', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [200, { outcome: 'created', created: [{ name: 'pm' }] }],
  async (port) => {
    const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-agent-bare-')));
    try {
      const r = await cli(port, ['agent', 'create', 'PM', 'pm'], 'abc123', bare);
      assert.notEqual(r.code, 0);
      assert.match(r.out, /could not find its own runtime/);
    } finally { fs.rmSync(bare, { recursive: true, force: true }); }
  }));

test('#3734 agent create says the board\'s reason when it refuses, and exits non-zero', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [403, { error: 'that token does not belong to any agent Kosmos started' }],
  async (port) => {
    const r = await cli(port, ['agent', 'create', 'PM', 'pm'], 'abc123');
    assert.notEqual(r.code, 0);
    assert.match(r.out, /Kosmos did not make that agent: that token does not belong to any agent/);
  }));

test('#3734 a member the board refused is said with its reason', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [400, { outcome: 'refused', created: [], refused: [{ name: 'PM', because: 'there is already an agent called PM' }], because: 'no member could be created' }],
  async (port) => {
    const r = await cli(port, ['agent', 'create', 'PM', 'pm'], 'abc123');
    assert.notEqual(r.code, 0);
    assert.match(r.out, /did not make that agent: there is already an agent called PM/);
  }));

for (const [reason, want] of [['two stops..', 'two stops.'], ['a space. ', 'a space.'], ['a question?', 'a question?'], ['..', 'it did not say why.']]) {
  test('#5127 the reason ' + JSON.stringify(reason) + ' ends the line once', { skip: SKIP_POSIX_SHELL }, () => withStub(
    () => [400, { outcome: 'refused', created: [], refused: [{ name: 'PM', because: reason }] }],
    async (port) => {
      const r = await cli(port, ['agent', 'create', 'PM', 'pm'], 'abc123');
      assert.notEqual(r.code, 0);
      assert.ok(r.out.includes('Kosmos did not make that agent: ' + want), r.out);
      assert.ok(r.out.split('\n').map((x) => x.trim()).includes('Kosmos did not make that agent: ' + want),
        'the line must be exactly the reason with one end (nothing after it, even after a space)');
    }));
}

test('#5127 a reason that ends a sentence is printed with one full stop, not two', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [400, { outcome: 'refused', created: [], refused: [{ name: 'PM', because: 'connect a Claude account in Settings, AI Models.' }] }],
  async (port) => {
    const r = await cli(port, ['agent', 'create', 'PM', 'pm'], 'abc123');
    assert.notEqual(r.code, 0);
    assert.match(r.out, /did not make that agent: connect a Claude account in Settings, AI Models\.(\n|$)/);
    assert.doesNotMatch(r.out, /\.\./, 'a doubled full stop');
  }));

test('#3734 agent roles lists the role keys, and a bad call is named before the board is asked', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [500, {}],
  async (port, seen) => {
    const r = await cli(port, ['agent', 'roles']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^\s*Core:$/m);
    assert.match(r.out, /^\s*pm {2}Project Manager$/m);
    assert.match(r.out, /^\s*writer {2}Writer$/m);
    const one = await cli(port, ['agent', 'roles', 'WRIT']);
    assert.equal(one.code, 0, one.out);
    assert.match(one.out, /writer {2}Writer/);
    assert.doesNotMatch(one.out, /Project Manager/, 'a word narrows the list');
    const none = await cli(port, ['agent', 'roles', 'zebra']);
    assert.equal(none.code, 1, none.out);
    assert.match(none.out, /No role matches "zebra"/);
    const two = await cli(port, ['agent', 'roles', 'a', 'b']);
    assert.equal(two.code, 2, two.out);
    const bad = await cli(port, ['agent', 'create', 'only-a-name']);
    assert.equal(bad.code, 2);
    assert.match(bad.out, /Usage: kosmos agent create/);
    assert.equal(seen.length, 0, 'a malformed call reached the board');
  }));

test('#7748 kosmos agent list names each agent, its role, and whether it runs', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [500, {}],
  async (port) => {
    const r = await cli(port, ['agent', 'list']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^\s*Ada {2}Writer {2}Idle$/m);
    assert.match(r.out, /^\s*Roo {2}no role recorded {2}Not running$/m);
    assert.match(r.out, /may be incomplete/);
    // kosmos#9829: a whole answer to a look carries `recovered`, as the route does (review 7: never beside partial).
    stubWhole = true;
    let whole;
    try { whole = await cli(port, ['agent', 'list']); } finally { stubWhole = false; }
    assert.match(whole.out, /^\s*No longer Can't tell since your last look: Ada \(Idle\)$/m, 'the Mac list asked with look=1 and printed the answer: ' + whole.out);
    assert.doesNotMatch(r.out, /since your last look/, 'CONTROL: the partial answer carried none');
    const extra = await cli(port, ['agent', 'list', 'x']);
    assert.equal(extra.code, 2, extra.out);
    const opt = await cli(port, ['agent', 'roles', '--x']);
    assert.equal(opt.code, 2, opt.out);
    assert.doesNotMatch(opt.out, /put -- before it/);
  }));

test('#7748 project create names the command that makes a missing folder, quoted', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [500, {}],
  async (port) => {
    const r = await cli(port, ['project', 'create', 'P', '/tmp/a b']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /there is no folder at that path/);
    assert.match(r.out, /mkdir -p \/tmp\/a\\ b/);
  }));

test('#3734 kosmos agent --help and -h show the agent usage, not the top-level banner', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [500, {}],
  async (port, seen) => {
    for (const flag of ['--help', '-h']) {
      const r = await cli(port, ['agent', flag]);
      assert.equal(r.code, 0, flag + ' did not exit 0');
      assert.match(r.out, /Usage: kosmos agent <list\|check\|create\|roles\|teams\|role-draft\|instructions-add\|move\|restart\|model\|remove\|delete-leftovers>/, flag + ' showed: ' + r.out);   // kosmos#11022 added teams; #4474 added role-draft, #5293 instructions-add, #7362 remove, kosmos#8048 move, kosmos#8547 delete-leftovers, kosmos#8666 model
      assert.match(r.out, /--new-role "<label>" --from <file>/, flag + ' did not show the new-role form');
      assert.doesNotMatch(r.out, /kosmos start \| stop/, flag + ' fell through to the top-level banner');
    }
    assert.equal(seen.length, 0, 'asking for help reached the board');
  }));

test('#3734 agent create with no launch token refuses before sending anything', { skip: SKIP_POSIX_SHELL }, () => withStub(
  () => [200, { outcome: 'created', created: [{ name: 'pm' }] }],
  async (port, seen) => {
    const r = await cli(port, ['agent', 'create', 'PM', 'pm']);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /no launch token; make the agent from New agent/);
    assert.equal(seen.length, 0, 'a create with no launch token reached the board');
  }));
