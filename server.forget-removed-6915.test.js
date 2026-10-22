'use strict';
require('./test-support/tmpscope');

/**
 * #6915: DELETE /api/removed/<name> forgets a removed agent that nothing is left to restore (its job and its worker
 * folder gone, as the promote's spawn gate leaves its throwaway agents), and refuses one whose Restore could still
 * work. CONTROL throughout: another removed agent's row is never touched.
 *
 * The board runs DRY_RUN, where forget() returns before writing unless a command runner is set, so one is set here:
 * the route's write is what this file proves.
 */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-forgetremoved-6915-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server } = require('./server');
const removal = require('./engine/remove');
const create = require('./engine/create');
const store = require('./engine/store');

const LIST = path.join(store.ROOT, 'removed.json');
let base;

test.before(async () => {
  assert.ok(store.ROOT.startsWith(SANDBOX), `the removed list must be the sandbox's, not ${store.ROOT}`);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  removal.setRunner(() => ({ status: 0, stdout: '', stderr: '' }));
});
test.after(() => { removal.setRunner(null); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function removedList(names, extra = {}) {
  fs.mkdirSync(path.dirname(LIST), { recursive: true });
  fs.writeFileSync(LIST, JSON.stringify(names.map((name) => ({ name, removedAt: new Date().toISOString(), ...(extra[name] || {}) }))));
}
// On Windows the route answers 'unchecked' for every removed agent (it cannot tell a task that is gone from one it
// could not query), so the cases below are the Mac and Linux behaviour, and Windows gets its own case at the end.
const UNIX = { skip: process.platform === 'win32' && 'Windows answers unchecked; see the last case' };
const listed = () => JSON.parse(fs.readFileSync(LIST, 'utf8')).map((r) => r.name).sort();
const forget = (name) => fetch(`${base}/api/removed/${encodeURIComponent(name)}`, { method: 'DELETE' })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

test('a removed agent with nothing left to restore is forgotten, and only it', UNIX, async () => {
  removedList(['gone6915', 'keep6915']);
  const r = await forget('gone6915');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(listed(), ['keep6915'], 'only the named row goes');
  const again = await forget('gone6915');
  assert.equal(again.status, 404, 'forgetting it twice: it is no longer in the list');
});

test('a removed agent whose worker folder is still here is refused, and stays listed', UNIX, async () => {
  removedList(['folder6915', 'keep6915'], { folder6915: { shownAs: 'Folder Person' } });
  fs.mkdirSync(create.workerDir('folder6915'), { recursive: true });
  const r = await forget('folder6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /^Folder Person still has its files on this computer/, 'said by the name the removed list shows');
  assert.doesNotMatch(r.body.error, /a way to start/, 'no job is left, so it does not say there is one');
  assert.deepEqual(listed(), ['folder6915', 'keep6915']);
});

// The start job is a plist only on a Mac (jobOps follows the platform), so the job cases run there.
const MAC = { skip: process.platform !== 'darwin' && 'the start job checked here is a Mac plist' };

test('a removed agent whose start job is still here is refused, and stays listed', MAC, async () => {
  // The record as remove() writes it for an agent with a job: its label and plist, which restore() reads too.
  const plist = create.plistPath('job6915');
  removedList(['job6915', 'keep6915'], { job6915: { label: create.serviceLabel('job6915'), plist } });
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, '<plist/>');
  const r = await forget('job6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /still has a way to start on this computer/, 'only the job is left, so it says that and not files');
  assert.deepEqual(listed(), ['job6915', 'keep6915']);
});

test('a name that is not in the removed list is a 404 and changes nothing', UNIX, async () => {
  removedList(['keep6915']);
  const r = await forget('never6915');
  assert.equal(r.status, 404, JSON.stringify(r.body));
  assert.deepEqual(listed(), ['keep6915']);
});

test('CONTROL: the same record with its plist gone is forgotten (the job check reads the plist, as restore does)', MAC, async () => {
  const plist = create.plistPath('nojob6915');
  removedList(['nojob6915', 'keep6915'], { nojob6915: { label: create.serviceLabel('nojob6915'), plist } });
  const r = await forget('nojob6915');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(listed(), ['keep6915']);
});

test('it answers with the name it acted on, cleaned', UNIX, async () => {
  removedList(['trim6915']);
  const r = await forget('trim6915 ');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'trim6915');
});

test('a dry-run board with no command runner says it did not forget, and writes nothing', UNIX, async () => {
  removedList(['dry6915']);
  removal.setRunner(null);
  try {
    const r = await forget('dry6915');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.forgotten, false);
    assert.equal(r.body.dryRun, true);
    assert.deepEqual(listed(), ['dry6915']);
  } finally {
    removal.setRunner(() => ({ status: 0, stdout: '', stderr: '' }));
  }
});

test('a name that is not readable as a path segment is a 400', async () => {
  const r = await fetch(`${base}/api/removed/%ZZ`, { method: 'DELETE' });
  assert.equal(r.status, 400);
});

test('the route is the person\'s: no agent-token route list names it', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  // Each declaration read through to the end of its statement (a list can span lines).
  const lists = [];
  for (const m of src.matchAll(/^const (AGENT_TOKEN_ROUTES|AGENT_TOKEN_ROUTE_PATTERNS|REMOTE_AGENT_ROUTES|LOOPBACK_AGENT_ROUTES)\b/gm)) {
    const end = src.indexOf(';\n', m.index);
    lists.push(src.slice(m.index, end === -1 ? undefined : end));
  }
  assert.equal(lists.length, 4, 'CONTROL: all four route lists were found');
  assert.ok(lists.some((l) => l.includes('POST /api/msg')), 'CONTROL: a body was read, not only a first line (POST /api/msg sits in one)');
  for (const l of lists) assert.ok(!/\/api\/removed/.test(l), `an agent-token list names the removed list: ${l.slice(0, 120)}`);
});

test('a card cleared with its session left running is refused: forgetting it would put a running agent back', UNIX, async () => {
  removedList(['running6915', 'keep6915'], { running6915: { label: null, stopped: false, leftRunningByChoice: true } });
  const r = await forget('running6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /may still be running/);
  assert.deepEqual(listed(), ['keep6915', 'running6915']);
});

test('a job whose account folder is gone is refused with the way out restore gives', MAC, async () => {
  const plist = create.plistPath('acct6915');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, create.plistFor('acct6915', '/usr/bin/true', '/usr/bin/true', null, path.join(SANDBOX, 'gone-account'), 'claude'));
  removedList(['acct6915'], { acct6915: { label: create.serviceLabel('acct6915'), plist } });
  const r = await forget('acct6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /account folder it ran on is gone\. Add that account back under the same name, then restore it/);
  assert.deepEqual(listed(), ['acct6915']);
});

test('a name the engine cannot act on is a 400, not a server fault', UNIX, async () => {
  // A leading dash reads as a flag to launchctl and tmux (unsafeToActOn); '..' never reaches here, fetch resolves it.
  const r = await forget('-x6915');
  assert.equal(r.status, 400, JSON.stringify(r.body));
});

test('on Windows every removed agent is answered unchecked and left in the list', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  removedList(['win6915']);
  const r = await forget('win6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.deepEqual(listed(), ['win6915']);
});

test('a partial removal (we did not stop it) is refused like one left running', UNIX, async () => {
  removedList(['partial6915', 'keep6915'], { partial6915: { label: null, stopped: false } });
  const r = await forget('partial6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.deepEqual(listed(), ['keep6915', 'partial6915']);
});

test('a job on disk under the name keeps the row even when the record names none', MAC, async () => {
  const plist = create.plistPath('disk6915');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, '<plist/>');
  removedList(['disk6915'], { disk6915: { label: null } });
  const r = await forget('disk6915');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /a way to start/);
  assert.deepEqual(listed(), ['disk6915']);
});
