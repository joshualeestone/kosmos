'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10589: a Windows Claude agent launches with the chat plugin decided for it, as the Mac pane does since
 * kosmos#10565 (bin/agent-supervisor.sh): its own settings file with the plugin OFF, and DISCORD_STATE_DIR on Kosmos's
 * empty chat folder. Before, it got only the shared permission file and no DISCORD_STATE_DIR, so a plugin the person's
 * account turns on ran on the account's default chat folder, which is another bot's.
 *
 * Driven through main() (the one production wiring) with only the spawn faked, so the real agentchat.launchFor writes
 * its real file into this sandbox. main() runs on any host (only its spawn is Windows-shaped).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// kosmos#12018: main() opens the agent's channel, \\.\pipe\kosmos-agent-<key>. On a Mac or Linux that name is a
// relative socket path, so the socket file appears in the cwd for as long as it listens. A cwd of this file's own keeps
// it out of the repo root, where win32boardwatch.test.js, run at the same time, reads any new backslash name as a leak.
// The same pattern as engine/win32anchor.test.js.
const ORIG_CWD_12018 = process.cwd();
const PIPE_CWD_12018 = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win32-pipecwd-'));
process.chdir(PIPE_CWD_12018);
test.after(() => {
  try { process.chdir(ORIG_CWD_12018); } catch { /* the process is ending anyway */ }
  try { fs.rmSync(PIPE_CWD_12018, { recursive: true, force: true }); } catch { /* best effort */ }
});
const { EventEmitter } = require('node:events');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'win32chat-10589-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = path.join(SANDBOX, 'settings.json');
// A folder inherited from whatever started the board: the launch must replace it, never pass it through.
process.env.DISCORD_STATE_DIR = path.join(SANDBOX, 'inherited-chat-folder');

const sup = require('./win32supervisor');
const launcher = require('./win32launch');
const agentchat = require('./agentchat');

test.after(() => {
  sup.setLiveReader(null);
  launcher.setSpawn(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

function workdir(name) {
  const d = path.join(SANDBOX, 'work', name);
  fs.mkdirSync(d, { recursive: true });
  return fs.realpathSync(d);
}
function fakeChild() {
  const c = new EventEmitter();
  c.stdin = { destroyed: false, write() {}, end() { this.destroyed = true; } };
  return c;
}
const envValue = (env, name) => { const k = Object.keys(env).find((x) => x.toUpperCase() === name); return k === undefined ? undefined : env[k]; };
const settingsArg = (argv) => (argv.includes('--settings') ? argv[argv.indexOf('--settings') + 1] : null);

/* main() for one agent, with only the spawn, the host watch and the process hooks faked. */
function start(name, runner, deps) {
  const spawned = [];
  launcher.setSpawn((bin, argv, opts) => { const c = fakeChild(); c.pid = 4300 + spawned.length; spawned.push({ argv, env: opts.env }); return c; });
  sup.setLiveReader(() => []);
  const handle = sup.main([name, workdir(name), '-', '-', runner], Object.assign({
    watchHost: () => ({ stop() {} }),
    exitLater: () => {},
    hostAlive: () => true,
    agentBrowserModule: { launchConfig: () => 'browser-config.json' },
    presence: () => ({ stop() {} }),
    onProcess: () => {},
  }, deps || {}));
  return { handle, spawned };
}

test('kosmos#10589 a Windows Claude agent launches with the chat plugin off and Kosmos\'s empty chat folder', () => {
  const { handle, spawned } = start('chatoff', 'claude');
  try {
    assert.equal(spawned.length, 1, 'main() started one agent');
    const file = settingsArg(spawned[0].argv);
    assert.equal(file, agentchat.agentSettingsPath('chatoff'), 'the agent\'s own settings file, not the shared permission file');
    const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(settings.enabledPlugins[agentchat.PLUGIN], false, 'the chat plugin is turned off for this agent');
    assert.ok(settings.hooks && settings.hooks.PermissionRequest, 'and the permission hook is still in it (#5406)');
    assert.equal(envValue(spawned[0].env, 'DISCORD_STATE_DIR'), agentchat.noBotDir(), 'the plugin is pointed at Kosmos\'s empty chat folder');
    assert.ok(!spawned[0].argv.includes('--channels'), 'no chat messages are delivered as turns on Windows');
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
});

test('kosmos#10589 the own-bot arm is never taken on Windows: a discord-<name> folder with a token changes nothing', () => {
  const own = path.join(process.env.AGENT_WORKFORCE_HOME, '.claude', 'channels', 'discord-chatown');
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, '.env'), 'DISCORD_BOT_TOKEN=x\n');
  /* The planted folder cannot be read while launchFor gets no home; it is here so a regression that passes the
     sandbox's home is caught by the folder as well. The likeliest regression is copying the Mac call (agent-chat-config.js passes os.homedir()), whose folder this
     sandbox cannot plant; so the options launchFor is given are read too: no home at all. */
  const real = agentchat.launchFor;
  const given = [];
  agentchat.launchFor = (o) => { given.push(o); return real(o); };
  let started;
  try { started = start('chatown', 'claude'); } finally { agentchat.launchFor = real; }
  const { handle, spawned } = started;
  try {
    assert.equal(given.length, 1, 'main() asked launchFor once');
    assert.ok(!('home' in given[0]), 'launchFor is given no home on Windows: ' + JSON.stringify(given[0]));
    const settings = JSON.parse(fs.readFileSync(settingsArg(spawned[0].argv), 'utf8'));
    assert.equal(settings.enabledPlugins[agentchat.PLUGIN], false);
    assert.equal(envValue(spawned[0].env, 'DISCORD_STATE_DIR'), agentchat.noBotDir());
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
});

test('kosmos#10589 control: agentChat null turns the step off, and only that does (shared file, folder untouched)', () => {
  const { handle, spawned } = start('chatseam', 'claude', { agentPermission: () => 'perm.json', agentChat: null });
  try {
    assert.equal(settingsArg(spawned[0].argv), 'perm.json');
    assert.equal(envValue(spawned[0].env, 'DISCORD_STATE_DIR'), process.env.DISCORD_STATE_DIR,
      'without a chat step nothing sets the folder (this is the gap the default closes)');
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
});

test('kosmos#10589 a seam that injects only agentPermission still gets the chat step', () => {
  const { handle, spawned } = start('chatperm', 'claude', { agentPermission: () => 'perm.json' });
  try {
    assert.equal(settingsArg(spawned[0].argv), agentchat.agentSettingsPath('chatperm'));
    assert.equal(envValue(spawned[0].env, 'DISCORD_STATE_DIR'), agentchat.noBotDir());
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
});

test('kosmos#10589 an injected agentChat is what the launch uses, settings and folder both', () => {
  const asked = [];
  const { handle, spawned } = start('chatinj', 'claude', {
    agentPermission: () => 'perm.json',
    agentChat: () => { asked.push(1); return { settings: 'chat.json', paneState: 'C:\\K\\no-chat-bot' }; },
  });
  try {
    assert.equal(asked.length, 1, 'asked once per launch');
    assert.equal(settingsArg(spawned[0].argv), 'chat.json', 'the chat file stands in for the permission file');
    assert.equal(envValue(spawned[0].env, 'DISCORD_STATE_DIR'), 'C:\\K\\no-chat-bot');
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
});

test('kosmos#10589 chatFor: Claude only, none without a step, and a step that fails still names Kosmos\'s folder', () => {
  const c = { settings: 's.json', paneState: 'p' };
  assert.deepEqual(launcher.chatFor({ runner: 'claude', agentChat: () => c }), c);
  assert.deepEqual(launcher.chatFor({ agentChat: () => c }), c, 'no runner is a Claude launch, as argvFor reads it');
  assert.equal(launcher.chatFor({ runner: 'codex', agentChat: () => c }), null, 'not for codex');
  /* A step that ran and failed still keeps the plugin off the default folder (round 2): the settings fall back to the
     permission file at the call site, and the folder is Kosmos's empty one. */
  assert.deepEqual(launcher.chatFor({ runner: 'claude', agentChat: () => { throw new Error('x'); } }), { settings: null, paneState: agentchat.noBotDir() });
  assert.deepEqual(launcher.chatFor({ runner: 'claude', agentChat: () => ({ settings: 's.json' }) }), { settings: 's.json', paneState: agentchat.noBotDir() });
  assert.deepEqual(launcher.chatFor({ runner: 'claude', agentChat: () => null }), { settings: null, paneState: agentchat.noBotDir() });
  assert.equal(launcher.chatFor({ runner: 'claude' }), null);
});

test('kosmos#10589 childEnv: the chat folder replaces an inherited one in any spelling, and is untouched without one', () => {
  const set = launcher.childEnv({ discord_state_dir: 'C:\\inherited' }, 'tok', null, null, 'claude', { chatStateDir: 'C:\\K\\no-chat-bot' });
  assert.deepEqual(Object.keys(set).filter((k) => k.toUpperCase() === 'DISCORD_STATE_DIR').map((k) => set[k]), ['C:\\K\\no-chat-bot'],
    'one key, the new value');
  const kept = launcher.childEnv({ DISCORD_STATE_DIR: 'C:\\inherited' }, 'tok', null, null, 'claude', {});
  assert.equal(kept.DISCORD_STATE_DIR, 'C:\\inherited', 'CONTROL: no chat folder given, nothing changed');
});

test('kosmos#10589 launch() (the detached start) passes the chat settings and folder too', () => {
  const calls = [];
  launcher.setSpawn((cmd, argv, opts) => { calls.push({ argv, env: opts.env }); return { pid: 4400, unref() {} }; });
  try {
    const r = launcher.launch({ name: 'chatdetached', runner: 'claude', cwd: workdir('chatdetached'), platform: 'win32',
      permissionSettings: 'perm.json', agentChat: () => ({ settings: 'chat.json', paneState: 'C:\\K\\no-chat-bot' }) });
    assert.equal(r.ok, true, r.because || '');
    assert.equal(calls.length, 1);
    assert.equal(settingsArg(calls[0].argv), 'chat.json');
    assert.equal(envValue(calls[0].env, 'DISCORD_STATE_DIR'), 'C:\\K\\no-chat-bot');
  } finally { launcher.setSpawn(null); }
});
