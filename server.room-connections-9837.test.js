'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9837: the server side of "what a project's members reach". memberPluginReach reads each member's plugin
   reach from the roster's cards (which carry no account: GET /api/status adds it to its own rows), and the overview
   route hands the list to engine/projectview.js. Driven with fleet's real cards and an injected fs, as
   web.pluginreach-5309.test.js drives attachPluginReach. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// Fully sandboxed before anything requires engine/status (all or none: server.js refuses to load half-sandboxed).
const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'roomconn-srv-9837-')));
const HOME = nodePath.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = nodePath.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { memberPluginReach, projectConnectionSources } = require('./server');
const fleet = require('./test-support/fleet');
const { _resetCache } = require('./engine/pluginreach');
const rc = require('./engine/roomconnections');

const enoent = (m) => Object.assign(new Error(m), { code: 'ENOENT' });
function fakeFs(files) {
  const has = (p) => Object.prototype.hasOwnProperty.call(files, p);
  return {
    readFileSync(p) { if (!has(p)) throw enoent('read ' + p); return files[p]; },
    statSync(p) { if (!has(p)) throw enoent('stat ' + p); return { mtimeMs: 1 }; },
    readdirSync(p) { if (!has(p)) throw enoent('readdir ' + p); return files[p]; },
  };
}
// The person's app has a plugin and a connector; the separate account has neither.
const FILES = {
  '/person/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'crm@acme': true } }),
  '/person/.claude.json': JSON.stringify({ mcpServers: { tickets: {} } }),
  '/agent-sep/settings.json': '{}', '/agent-sep/.claude.json': '{}',
};
const ACCOUNTS = {
  mira: { dir: '/person/.claude', isDefault: true },
  noor: { dir: '/agent-sep' },
  odo: { dir: '/g' },
};
const RUNNERS = { mira: 'claude', noor: 'claude', odo: 'gemini' };
const opts = (extra) => ({
  personHome: '/person', fs: fakeFs(FILES), workerDir: () => null,
  sessionDirs: (names) => new Map(names.map((n) => [n, ''])),
  accountOf: (name) => ACCOUNTS[name] || null,
  runnerOf: (c) => RUNNERS[c.sessionName] || null,
  ...(extra || {}),
});

test('kosmos#9837: each member\'s plugin reach is read from the roster\'s cards, by session name', () => {
  _resetCache();
  const board = fleet.install([fleet.agent('mira'), fleet.agent('noor'), fleet.agent('odo')], { strict: false });
  try {
    const cards = board.agents;
    assert.equal(cards.every((c) => c.isNamedOurs === true), true, 'CONTROL: the fixture cards are not tied to their agents');
    const by = memberPluginReach(cards, opts());
    assert.deepEqual(rc.pluginsWord(by.get('mira')), { plugins: 'yes' });
    assert.deepEqual(rc.pluginsWord(by.get('noor')), { plugins: 'no', why: 'account' });
    assert.deepEqual(rc.pluginsWord(by.get('odo')), { plugins: 'na' });
    // CONTROL: the raw answer for the separate account does carry what must not leave (so the list's filter matters).
    assert.deepEqual([...by.get('noor').missing].sort(), ['crm@acme', 'tickets']);
  } finally { board.restore(); }
});

test('kosmos#9837 review 1: a Claude member carries the names its own Claude folder loads; another runner carries none', () => {
  _resetCache();
  const files = { ...FILES, '/agent-sep/.claude.json': JSON.stringify({ mcpServers: { notion: {} } }) };
  const board = fleet.install([fleet.agent('mira'), fleet.agent('noor'), fleet.agent('odo')], { strict: false });
  try {
    const by = memberPluginReach(board.agents, opts({ fs: fakeFs(files) }));
    // The person's folder for the member their plugins reach; the account's own folder for the separate one.
    assert.deepEqual(rc.loadsOf(by.get('mira')), ['crm@acme', 'tickets']);
    assert.deepEqual(rc.loadsOf(by.get('noor')), ['notion']);
    assert.equal(rc.loadsOf(by.get('odo')), null, 'a Gemini member was given a Claude folder');
    // The card's check on the real read: exactly one member is named for "notion".
    const named = ['mira', 'noor', 'odo'].filter((n) => (rc.loadsOf(by.get(n)) || []).includes('notion'));
    assert.deepEqual(named, ['noor']);
    // CONTROL: with the connector gone from that folder, nobody is named for it.
    _resetCache();
    const none = memberPluginReach(board.agents, opts());
    assert.deepEqual(['mira', 'noor', 'odo'].filter((n) => (rc.loadsOf(none.get(n)) || []).includes('notion')), []);
    assert.deepEqual(rc.loadsOf(none.get('noor')), [], 'a readable folder with nothing in it is an empty list, not unknown');
  } finally { board.restore(); }
});

test('kosmos#9837 review 1: a folder that cannot be read gives no list (not known), never an empty one', () => {
  _resetCache();
  const broken = { ...FILES, '/agent-sep/.claude.json': '{ not json' };
  const board = fleet.install([fleet.agent('noor')], { strict: false });
  try {
    const by = memberPluginReach(board.agents, opts({ fs: fakeFs(broken) }));
    assert.equal(rc.loadsOf(by.get('noor')), null);
  } finally { board.restore(); }
});

test('kosmos#9837: a pane not tied to an agent by name is never judged, and a failed read is unknown, not a guess', () => {
  _resetCache();
  const board = fleet.install([fleet.agent('mira'), fleet.agent('noor')], { strict: false });
  try {
    const stranger = board.agents.map((c) => ({ ...c, isNamedOurs: false }));
    let asked = 0;
    const by = memberPluginReach(stranger, opts({ accountOf: () => { asked += 1; return ACCOUNTS.noor; } }));
    assert.equal(asked, 0, 'an account was read for a pane that is not ours');
    assert.equal(by.get('noor'), null);
    assert.deepEqual(rc.pluginsWord(by.get('noor')), { plugins: 'unknown' });
    const broken = memberPluginReach(board.agents, opts({ accountOf: () => { throw new Error('boom'); } }));
    assert.deepEqual(rc.pluginsWord(broken.get('noor')), { plugins: 'unknown' }, 'an account that cannot be read is not known');
    assert.equal(memberPluginReach(null, opts()).size, 0);
    assert.equal(memberPluginReach([null, {}, 7], opts()).size, 0);
  } finally { board.restore(); }
});

test('kosmos#9837 review 1: the route\'s sources are read with the board\'s own defaults, and only for the project\'s members', () => {
  _resetCache();
  const connfound = require('./engine/connfound');
  const board = fleet.install([fleet.agent('mira'), fleet.agent('noor'), fleet.agent('zed')], { strict: false });
  try {
    const rec = connfound.record({ service: 'Trello', action: 'read a board', outcome: 'works', by: 'noor', how: 'agent' });
    assert.equal(rec.ok, true, JSON.stringify(rec));
    const project = { id: 'shop', agents: board.agents.filter((c) => c.sessionName !== 'zed').map((c) => ({ ...c })) };
    // No opts: the real account and runner reads (this sandbox holds no job, so each member is "not known").
    const src = projectConnectionSources(project, board.agents);
    assert.ok(Array.isArray(src.held) && src.held.some((r) => r.name === 'GitHub'), 'the held list is the board\'s own');
    assert.equal(src.held.every((r) => r.held === true || r.held === false || r.held === null), true);
    assert.equal(src.held.some((r) => 'who' in r || 'login' in r), false, 'the held list carries who is signed in');
    assert.deepEqual(rc.foundBy('noor', src.found), ['Trello (outside Kosmos)']);
    assert.deepEqual(rc.pluginsWord(src.reachOf('noor')), { plugins: 'unknown' });
    assert.equal(src.reachOf('zed'), null, 'an agent that is not a member was read');
    // With the reads handed in, a member's answer comes through the same function the route calls.
    const withReads = projectConnectionSources(project, board.agents, opts());
    assert.deepEqual(rc.pluginsWord(withReads.reachOf('noor')), { plugins: 'no', why: 'account' });
  } finally { board.restore(); }
});

test('kosmos#9837 review 1: GET /api/project/:id/overview hands those sources to the overview', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /overviewOf\(found, roster, \{ connections: projectConnectionSources\(found, roster\) \}\)/);
  assert.equal((src.match(/projectview'\)\.overviewOf\(found, roster/g) || []).length, 1, 'a second overviewOf(found, roster ...) call could be the one the route uses');
});
