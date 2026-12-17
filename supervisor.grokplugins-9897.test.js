'use strict';
/**
 * kosmos#9897: a Grok agent never gets the person's Claude Code plugins (Splinter's ruling, 2026-12-04). Grok's only
 * control is a list of names, so the launcher writes the names Claude Code knows into the agent's work folder before
 * EVERY launch. EXECUTES the shipped bin/agent-supervisor.sh with a recorder fake tmux and a fake grok, as
 * supervisor.grokhook-7976 does. The home, the work folder and the Grok home are three different folders here, as they
 * are for a real agent.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const SKIP_POSIX_SUPERVISOR = require('./test-support/skip-on-win32').skipOnWin32('it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmuxWith } = require('./test-support/tmux-with');

const SUP = nodePath.join(__dirname, 'bin', 'agent-supervisor.sh');
const SANDBOX = fs.realpathSync.native(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-sup-grokplugins-9897-')));

const FAKE_TMUX = nodePath.join(SANDBOX, 'rec-tmux.sh');
fs.writeFileSync(FAKE_TMUX, [
  '#!/bin/bash',
  'case "$1" in',
  '  new-session) printf "%s\\n" "$*" >> "$REC"; exit 0 ;;',
  '  has-session) exit 1 ;;',
  '  show-environment) [ -n "$FAKE_SERVER_CCD" ] && printf "CLAUDE_CONFIG_DIR=%s\\n" "$FAKE_SERVER_CCD"; exit 0 ;;',
  '  *) exit 0 ;;',
  'esac',
].join('\n') + '\n', { mode: 0o755 });
const FAKE_GROK = nodePath.join(SANDBOX, 'grok.sh');
fs.writeFileSync(FAKE_GROK, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

let n = 0;
/* A person's home with these plugins enabled for Claude Code, and an agent's work folder beside it. */
function person(enabled) {
  const home = nodePath.join(SANDBOX, `home-${++n}`);
  const work = nodePath.join(SANDBOX, `work-${n}`);
  fs.mkdirSync(nodePath.join(home, '.claude'), { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  setEnabled(home, enabled);
  return { home, work, config: nodePath.join(work, '.grok', 'config.toml') };
}
function setEnabled(home, enabled) {
  const map = {};
  for (const name of enabled) map[`${name}@claude-plugins-official`] = true;
  fs.writeFileSync(nodePath.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: map }));
}
function launch(p, { runner = 'grok', model = 'grok-4.6', sup = SUP, claudeConfigDir = null, serverConfigDir = null } = {}) {
  const rec = nodePath.join(SANDBOX, `rec-${++n}.txt`);
  const env = { PATH: process.env.PATH, AGENT_WORKFORCE_GONE_RECHECK_SECS: '0', TMPDIR: process.env.TMPDIR || '', HOME: p.home, AGENT_WORKFORCE_HOME: p.home, AGENT_WORKFORCE_DATA: nodePath.join(p.home, 'data') };
  if (claudeConfigDir) env.CLAUDE_CONFIG_DIR = claudeConfigDir;
  const r = spawnSync('/bin/bash', [sup, `agent-p${n}`, p.work, FAKE_GROK, tmuxWith(FAKE_TMUX, { REC: rec, FAKE_SERVER_CCD: serverConfigDir || undefined }), '', model, runner], { env, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), argv: fs.existsSync(rec) ? fs.readFileSync(rec, 'utf8') : '' };
}
/* Review 4: the launcher's call also reads the computer's managed Claude settings and any .claude settings above the
   temporary folder. Those belong to the machine the tests run on; what is found there is taken out before comparing. */
const AMBIENT = new Set(require('./engine/grokplugins').claudePlugins([], SANDBOX).names);
const disabledIn = (file) => {
  const m = /^disabled = \[(.*)\]$/m.exec(fs.readFileSync(file, 'utf8'));
  return m ? JSON.parse('[' + m[1] + ']').filter((x) => !AMBIENT.has(x)) : null;
};

test('a Grok launch names every plugin enabled for Claude as off, in the agent\'s work folder', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord', 'swift-lsp']);
  const r = launch(p);
  assert.match(r.argv, /new-session/, r.out);
  assert.deepEqual(disabledIn(p.config), ['discord', 'swift-lsp']);
  assert.equal(fs.existsSync(nodePath.join(p.home, '.grok', 'config.toml')), false, 'and nothing is written into the Grok home, which can be the person\'s own');
});

test('a plugin enabled AFTER the first launch is named at the next one (the list is written at every launch)', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  launch(p);
  assert.deepEqual(disabledIn(p.config), ['discord'], 'control: the first launch does not know the later plugin');
  setEnabled(p.home, ['discord', 'enabled-later']);
  const r = launch(p);
  assert.match(r.argv, /new-session/, r.out);
  assert.deepEqual(disabledIn(p.config), ['discord', 'enabled-later']);
});

test('the stated weakness, shown: with no launch in between, the list does not hold the later plugin', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  launch(p);
  setEnabled(p.home, ['discord', 'enabled-later']);
  assert.deepEqual(disabledIn(p.config), ['discord'], 'a list of names passes a name it does not hold, until the next launch rewrites it');
});

test('what the agent already has in that file is kept', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  fs.mkdirSync(nodePath.dirname(p.config), { recursive: true });
  fs.writeFileSync(p.config, 'model = "grok-4.6"\n\n[plugins]\ndisabled = ["own-choice"]\n');
  launch(p);
  const after = fs.readFileSync(p.config, 'utf8');
  // What was there is still there, byte for byte, up to the end of the last name; the new names follow it.
  assert.equal(after.startsWith('model = "grok-4.6"\n\n[plugins]\ndisabled = ["own-choice", '), true, after);
  assert.equal(after.endsWith(']\n'), true, after);
  assert.deepEqual(disabledIn(p.config), ['own-choice', 'discord']);
});

test('a second Claude folder named by CLAUDE_CONFIG_DIR is read too', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  const other = nodePath.join(SANDBOX, `claude-account-${++n}`);
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(nodePath.join(other, 'settings.json'), JSON.stringify({ enabledPlugins: { 'account-plugin@m': true } }));
  launch(p, { claudeConfigDir: other });
  assert.deepEqual(disabledIn(p.config), ['account-plugin', 'discord']);
});

test('a file it cannot edit never stops the launch, is left as it was, and the log says the plugins were not named', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  fs.mkdirSync(nodePath.dirname(p.config), { recursive: true });
  fs.writeFileSync(p.config, 'plugins.disabled = []\n');
  const r = launch(p);
  assert.match(r.argv, /new-session/, `the agent still started: ${r.out}`);
  assert.match(r.out, /kosmos#9897: the Claude plugins were not named as off for Grok: the file sets plugins as a dotted key/);
  assert.match(r.out, /the Claude plugins were NOT named as off for this Grok agent/);
  assert.equal(fs.readFileSync(p.config, 'utf8'), 'plugins.disabled = []\n');
});

test('CONTROL: another runner writes no Grok config into the work folder', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  const r = launch(p, { runner: 'gemini', model: 'gemini-2.5-flash' });
  assert.match(r.argv, /new-session/, r.out);
  assert.equal(fs.existsSync(p.config), false);
});

test('in the installed layout with no engine to be found, the launch goes on and says the plugins were not named', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const dir = nodePath.join(SANDBOX, `install-${++n}`, 'bin');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(SUP, nodePath.join(dir, 'agent-supervisor.sh'));
  const p = person(['discord']);
  const r = launch(p, { sup: nodePath.join(dir, 'agent-supervisor.sh') });
  assert.match(r.argv, /new-session/, r.out);
  assert.match(r.out, /the Claude plugins were NOT named as off for this Grok agent \(the engine or node was not found\)/);
  assert.equal(fs.existsSync(p.config), false);
});

/* Review 1 (blind): with no CLAUDE_CONFIG_DIR of its own the supervisor pins the tmux server's into the Grok pane
   (kosmos#3417), so that folder is the one Grok is told about, and its plugins have to be named as well. */
test('review 1: the Claude folder the pane is GIVEN from the tmux server is read too', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  const server = nodePath.join(SANDBOX, `claude-server-${++n}`);
  fs.mkdirSync(server, { recursive: true });
  fs.writeFileSync(nodePath.join(server, 'settings.json'), JSON.stringify({ enabledPlugins: { 'server-plugin@m': true } }));
  const r = launch(p, { serverConfigDir: server });
  assert.match(r.argv, new RegExp('CLAUDE_CONFIG_DIR=' + server.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'CONTROL: the pane was given that folder');
  assert.deepEqual(disabledIn(p.config), ['discord', 'server-plugin']);
});
test('review 1: a Claude settings file that cannot be read is said in the log, and the rest is still named', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const p = person(['discord']);
  fs.writeFileSync(nodePath.join(p.home, '.claude', 'settings.local.json'), '{ not json');
  const r = launch(p);
  assert.deepEqual(disabledIn(p.config), ['discord']);
  assert.match(r.out, /a Claude settings file could not be read, so plugins named only there are NOT off for Grok: .*settings\.local\.json/);
});

