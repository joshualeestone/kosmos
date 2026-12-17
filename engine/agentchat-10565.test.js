'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * kosmos#10565: a Kosmos job for an agent that had its own chat bot keeps that bot, and one that had none runs no bot
 * at all. Decided at every launch from the agent's own chat folder (~/.claude/channels/discord-<name> holding a .env),
 * never from the launchd job, so no writer of the job can drop it. The supervisor's own lines are run here, taken from
 * its text, and the pane's environment is read from a real pane on a private tmux server, one whose own environment
 * already names another bot's folder (the leak the pane must not inherit).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'chat10565-'));
const DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_DATA = DATA;
const chat = require('./agentchat');
const perm = require('./agentpermission');

const realTmux = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((t) => { try { fs.accessSync(t, fs.constants.X_OK); return true; } catch { return false; } });
const SKIP = require('../test-support/skip-on-win32').skipOnWin32('it runs the supervisor\'s bash lines and a real tmux, which Windows does not have')
  || (!realTmux && 'no tmux in /opt/homebrew/bin, /usr/local/bin or /usr/bin');

const SUP = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
const grab = (name) => (SUP.match(new RegExp(`\\n${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`)) || [''])[0];
const FNS = grab('pane_path_of_env') + grab('tmux_new_session') + grab('_phys_dir') + (SUP.match(/\n_path_left_out\(\) \{[^\n]*\}\n/) || [''])[0] + grab('abs_path_only') + grab('held_dir');   // kosmos#10781: the block asks held_dir where the held copy lives
// The supervisor's block, from PERM_ARGS=() to the end of its if/elif/fi.
const BLOCK = (SUP.match(/\n    PERM_ARGS=\(\)\n    CHAT_ARGS=\(\)\n[\s\S]*?\n(?=    if \[ -n "\$MODEL" \]; then\n)/) || [''])[0];
// The supervisor's own helper the block calls to drop a launch secret.
const REMOVE_SECRET = (SUP.match(/\n  remove_launch_secret\(\) \{\n[\s\S]*?\n  \}\n/) || [''])[0];

const SOCK = path.join(SB, 't.sock');
const CLEAN = { PATH: '/usr/bin:/bin', HOME: SB };
const priv = (args, env) => spawnSync(realTmux, ['-S', SOCK, '-f', '/dev/null', ...args], { encoding: 'utf8', timeout: 10000, env: env || CLEAN });
const { killServerAt } = require('../test-support/tmux-kill');
const TMUX = path.join(SB, 'tmux');
assert.ok(SOCK.length < 100, `the socket path is too long for a Unix socket: ${SOCK}`);
fs.writeFileSync(TMUX, `#!/bin/sh\nunset TMUX TMUX_PANE\nexec ${realTmux} -S '${SOCK}' -f /dev/null "$@"\n`, { mode: 0o755 });
// The server is started with ANOTHER bot's folder in its own environment, as a server first started by a launcher was.
const LEAK = '/leak/.claude/channels/discord-otherbot';
test.before(() => { if (!SKIP) priv(['new-session', '-d', '-s', 'hold', '/bin/sleep', '600'], { ...CLEAN, DISCORD_STATE_DIR: LEAK, DISCORD_BOT_TOKEN: 'leaked-token' }); });
test.after(() => {
  if (realTmux) { try { killServerAt(realTmux, SOCK, { env: CLEAN, stdio: 'ignore', timeout: 10000 }); } catch (e) { if (/refusing/.test(e.message)) throw e; } }
  fs.rmSync(SB, { recursive: true, force: true });
});

function homeWith(name, envFile) {
  const home = fs.mkdtempSync(path.join(SB, 'home-'));
  if (name) {
    const d = path.join(home, '.claude', 'channels', 'discord-' + name);
    fs.mkdirSync(d, { recursive: true });
    if (envFile) fs.writeFileSync(path.join(d, '.env'), 'DISCORD_BOT_TOKEN=x\n');
  }
  return home;
}

// The supervisor's own claude launch line (the one with --model; the one without differs only by the model, and the
// first test checks its CHAT_ARGS by text), run as written with launch_pane making a real pane on
// the private server, and CLAUDE a stand-in that writes its DISCORD_STATE_DIR (or UNSET) and its argv, one per line.
const LAUNCH = (SUP.match(/\n\s+(launch_pane \$\{COMPAT_PREFIX[^\n]*"\$CLAUDE" \$\{MCP_ARGS[^\n]*--model "\$MODEL" \|\| exit 1)\n/) || [, ''])[1];
const FAKE = path.join(SB, 'fake-claude');
fs.writeFileSync(FAKE, '#!/bin/sh\nout="$KOSMOS_TEST_OUT"\n{ printf "%s\\n" "${DISCORD_STATE_DIR-UNSET}" "${DISCORD_BOT_TOKEN-UNSET}"; for a in "$@"; do printf "%s\\n" "$a"; done; } > "$out.tmp" && mv "$out.tmp" "$out"\n', { mode: 0o755 });

// Runs the supervisor's block for <session> under <home> (node: the node it runs the shim with), then its launch line.
// Returns { state, argv, settings, chatArgs }.
let n = 0;
function launch(session, home, node, eng, compat) {
  const name = `c${++n}`;
  const out = path.join(SB, `${name}.out`);
  const script = `set -u\n${FNS}\nTMUX_BIN=${JSON.stringify(TMUX)}\nPANE_ENV=(-e ${JSON.stringify('KOSMOS_TEST_OUT=' + out)})\nSESSION=${JSON.stringify(session)}\n`
    + `say() { printf '%s\\n' "$*" >> ${JSON.stringify(out + '.said')}; }\n${REMOVE_SECRET}\n_eng=${JSON.stringify(eng || __dirname)}\nNODE_BIN=${JSON.stringify(node || process.execPath)}\nCOMPAT_PREFIX=(${compat || ''})\nMCP_ARGS=()\nCLAUDE=${JSON.stringify(FAKE)}\nMODEL=m-1\nSECRET_ENV=(DISCORD_BOT_TOKEN=door-token OTHER_KEY=k)\n`
    + `launch_pane() { printf '%s\\n' "\${SECRET_ENV[@]%%=*}" > ${JSON.stringify(out + '.secrets')}; tmux_new_session -d -s ${name} \${PANE_ENV[@]+"\${PANE_ENV[@]}"} "$@"; }\n${BLOCK}\n${LAUNCH}\n`;
  execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: home, AGENT_WORKFORCE_DATA: DATA } });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    if (fs.existsSync(out)) {
      const lines = fs.readFileSync(out, 'utf8').split('\n').slice(0, -1);
      const argv = lines.slice(2);
      const i = argv.indexOf('--settings'); const c = argv.indexOf('--channels');
      const secrets = fs.readFileSync(out + '.secrets', 'utf8').split('\n').filter(Boolean);
      let said = ''; try { said = fs.readFileSync(out + '.said', 'utf8'); } catch { said = ''; }
      return { state: lines[0], token: lines[1], argv, secrets, said, settings: i >= 0 ? argv[i + 1] : '', chatArgs: c >= 0 ? argv.slice(c, c + 2).join(' ') : '' };
    }
    spawnSync('/bin/sleep', ['0.1']);
  }
  assert.fail(`the pane ${name} never wrote what it got`);
}
const plugins = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).enabledPlugins || {};
const hasHook = (file) => JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')).hooks || {}).includes(perm.MARKER);

test('the supervisor still carries the block this file runs', () => {
  assert.ok(!/\$\(held_dir\)/.test(BLOCK) || /\nheld_dir\(\) \{/.test(FNS), 'the block calls held_dir but this file did not copy it (kosmos#10781)');
  assert.ok(BLOCK.includes('agent-chat-config.js') && BLOCK.includes('DISCORD_STATE_DIR='), 'the chat block is gone from the supervisor');
  assert.ok(BLOCK.includes('agent-permission-config.js') && REMOVE_SECRET, 'the permission fallback or remove_launch_secret is gone');
  assert.ok(LAUNCH, 'the claude launch line with --model is not where this test expects it');
  const launches = SUP.split('\n').filter((l) => /launch_pane .*"\$CLAUDE" \$\{MCP_ARGS/.test(l));
  assert.equal(launches.length, 2, 'the two claude launch lines are not where this test expects them');
  for (const l of launches) assert.ok(l.indexOf('CHAT_ARGS') > 0 && l.indexOf('CHAT_ARGS') < l.indexOf('--dangerously-skip-permissions'), l);
});

test('CONTROL: the private server\'s own environment names another bot\'s folder, so a pane could inherit it', { skip: SKIP }, () => {
  assert.equal(priv(['show-environment', '-g', 'DISCORD_STATE_DIR']).stdout.trim(), 'DISCORD_STATE_DIR=' + LEAK);
});

test('an agent with its own chat folder: that folder in its pane, --channels, and the plugin turned on', { skip: SKIP }, () => {
  const home = homeWith('leo', true);
  const r = launch('leo', home);
  assert.equal(r.state, path.join(home, '.claude', 'channels', 'discord-leo'));
  assert.equal(r.chatArgs, '--channels ' + chat.CHANNELS);
  assert.equal(r.settings, chat.agentSettingsPath('leo'));
  assert.equal(plugins(r.settings)[chat.PLUGIN], true, 'the plugin is not turned on whatever the account says');
  assert.ok(hasHook(r.settings), 'the agent\'s file dropped the permission hook');
  // Both before the autonomy flag, in the command the pane really ran.
  assert.ok(r.argv.indexOf('--channels') < r.argv.indexOf('--dangerously-skip-permissions') && r.argv.indexOf('--settings') >= 0, r.argv.join(' '));
  assert.deepEqual(r.argv.slice(-3), ['--dangerously-skip-permissions', '--model', 'm-1']);
  // The Discord door's token is not handed to it (it would win over the folder's own .env); other launch secrets are.
  assert.deepEqual(r.secrets, ['OTHER_KEY']);
  // Nor the token in the tmux server's own environment: removed, not emptied, so the folder's .env is read.
  assert.equal(r.token, 'UNSET', 'the server\'s token reached an agent with its own bot');
});

test('an agent with no chat folder: the plugin off, no --channels, and Kosmos\'s empty folder in its pane (not the server\'s)', { skip: SKIP }, () => {
  const r = launch('echo', homeWith(null));
  assert.equal(r.state, chat.noBotDir(), 'the pane did not get Kosmos\'s empty chat folder');
  assert.ok(!fs.existsSync(path.join(r.state, '.env')), 'Kosmos\'s empty chat folder holds a token');
  assert.equal(r.chatArgs, '');
  assert.equal(r.settings, chat.agentSettingsPath('echo'));
  assert.equal(plugins(r.settings)[chat.PLUGIN], false);
  assert.ok(hasHook(r.settings), 'the plugin-off file dropped the permission hook');
  assert.deepEqual(r.secrets, ['DISCORD_BOT_TOKEN', 'OTHER_KEY'], 'CONTROL: an agent with no bot of its own lost the door token');
  assert.equal(r.token, 'leaked-token', 'CONTROL: the private server holds no token, so the removal above proves nothing');
});

test('a chat folder with no .env (no bot token) counts as none, and another agent\'s folder is never used', { skip: SKIP }, () => {
  const r = launch('april', homeWith('april', false));
  assert.equal(r.chatArgs, '');
  assert.equal(plugins(r.settings)[chat.PLUGIN], false);
  const other = launch('april', homeWith('leo', true));
  assert.equal(other.state, chat.noBotDir());
  assert.equal(plugins(other.settings)[chat.PLUGIN], false);
});

test('the same answer on every launch, from the folder alone: a second launch, and a bot added or removed between', { skip: SKIP }, () => {
  const home = homeWith(null);
  assert.equal(plugins(launch('mona', home).settings)[chat.PLUGIN], false);
  const d = path.join(home, '.claude', 'channels', 'discord-mona');
  fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '.env'), 'x\n');
  const on = launch('mona', home);
  assert.equal(on.state, d);
  assert.equal(on.chatArgs, '--channels ' + chat.CHANNELS);
  fs.rmSync(path.join(d, '.env'));
  assert.equal(launch('mona', home).chatArgs, '');
});

test('a name that is not a plain agent name gets no folder and no file of its own', () => {
  assert.equal(chat.ownStateDir('../leo', SB), null);
  const r = chat.launchFor({ session: '../x', home: SB, node: process.execPath });
  assert.equal(r.fallback, 'name', 'a name that is not plain did not say so for the log');
  assert.equal(r.settings, perm.settingsPath());
  assert.equal(r.channels, false);
});

test('the shim cannot run (its node fails): no --settings and no --channels, and still no folder reaches the pane', { skip: SKIP }, () => {
  const r = launch('leo', homeWith('leo', true), '/usr/bin/false');
  assert.equal(r.settings, '');
  assert.equal(r.chatArgs, '');
  assert.equal(r.state, '/var/empty', 'the server\'s folder (or an empty value) reached the pane');
  assert.match(r.said, /leo: its chat settings could not be worked out/, 'the failed shim was not logged');
});

// On Windows the hook is the exec form, which takes any node path (agentpermission.hookEntry), so this arm cannot occur there.
test('with no permission hook to copy (a node path the hook cannot be run from), the agent\'s file holds the plugin key alone', { skip: process.platform === 'win32' && 'on Windows every node path rides in the exec-form hook, so there is always one to copy' }, () => {
  const file = path.join(SB, 'nohook.settings.json');
  const r = chat.launchFor({ session: 'echo', home: homeWith(null), node: '/no$such/node', file });
  assert.equal(perm.settingsText({ node: '/no$such/node' }), null, 'fixture: this node path still yields a hook; the arm under test never runs');
  assert.equal(r.settings, file);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { enabledPlugins: { [chat.PLUGIN]: false } });
});

test('the chat shim fails but the permission shim runs: the launch still gets the permission file, and no --channels', { skip: SKIP }, () => {
  const eng = fs.mkdtempSync(path.join(SB, 'eng-'));
  fs.writeFileSync(path.join(eng, 'agent-chat-config.js'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(eng, 'agent-permission-config.js'), `require(${JSON.stringify(path.join(__dirname, 'agent-permission-config.js'))});\n`);
  const r = launch('leo', homeWith('leo', true), process.execPath, eng);
  assert.equal(r.settings, perm.settingsPath(), 'the permission hook was lost when the chat shim gave nothing');
  assert.equal(r.chatArgs, '');
  assert.equal(r.state, '/var/empty');
});

test('no Discord setting rides in the launch job: the supervisor forwards none from its own environment', () => {
  const fwd = (SUP.match(/\n  for _var in ([^;]+); do\n/) || [])[1];
  assert.ok(fwd && fwd.includes('CLAUDE_CONFIG_DIR'), 'the forwarded-variable list moved; this guard reads nothing');
  assert.ok(!/DISCORD/.test(fwd), 'a Discord variable is forwarded from the job, so a plist writer decides the chat bot again');
});

test('an agent with its own bot on a vendor account: the -u joins the vendor arm\'s own removals', { skip: SKIP }, () => {
  const r = launch('leo', homeWith('leo', true), process.execPath, undefined, '/usr/bin/env -u ANTHROPIC_BASE_URL');
  assert.equal(r.token, 'UNSET', 'the server\'s token reached an agent with its own bot on a vendor account');
  assert.equal(r.chatArgs, '--channels plugin:' + chat.PLUGIN);
  assert.equal(r.said, '', 'a launch that worked logged a fallback');
});

test('a chat folder left looser by an earlier engine is tightened to 0700 at the next launch', { skip: process.platform === 'win32' }, () => {
  fs.mkdirSync(chat.noBotDir(), { recursive: true });
  fs.chmodSync(path.dirname(chat.noBotDir()), 0o755);
  fs.chmodSync(chat.noBotDir(), 0o755);
  chat.launchFor({ session: 'loose', home: homeWith(null) });
  assert.equal(fs.statSync(path.dirname(chat.noBotDir())).mode & 0o777, 0o700, 'the agent-chat folder stayed open');
  assert.equal(fs.statSync(chat.noBotDir()).mode & 0o777, 0o700, 'the no-chat-bot folder stayed open');
});

test('an agent with its own bot whose settings file is already current: the agent-chat folder is still tightened', { skip: process.platform === 'win32' }, () => {
  const home = homeWith('tight', true);
  chat.launchFor({ session: 'tight', home });
  fs.chmodSync(path.dirname(chat.noBotDir()), 0o755);
  const r = chat.launchFor({ session: 'tight', home });
  assert.ok(r.channels, 'CONTROL: the own-bot arm was not taken');
  assert.equal(fs.statSync(path.dirname(chat.noBotDir())).mode & 0o777, 0o700, 'the agent-chat folder stayed open on the own-bot arm');
});

test('its own settings file cannot be written: the shared file stands in, and the shim says so for the log', () => {
  // A folder under a plain file cannot be made on any system (/dev/null is an ordinary folder name on Windows).
  const plain = path.join(SB, 'a-plain-file');
  fs.writeFileSync(plain, 'x');
  const r = chat.launchFor({ session: 'leo', home: homeWith('leo', true), file: path.join(plain, 'cannot', 'leo.settings.json') });
  assert.equal(r.settings, perm.settingsPath());
  assert.equal(r.fallback, 'write');
  const ok = chat.launchFor({ session: 'leo', home: homeWith('leo', true), file: path.join(SB, 'ok.settings.json') });
  assert.equal(ok.fallback, undefined, 'CONTROL: a file that was written reported a fallback');
});

for (const [why, said] of [['write', /could not be written/], ['name', /name is not plain/]]) {
  test(`the shim reports fallback=${why}: the supervisor logs it, with the shared permission file`, { skip: SKIP }, () => {
    const eng = fs.mkdtempSync(path.join(SB, 'eng-'));
    fs.writeFileSync(path.join(eng, 'agent-chat-config.js'), `process.stdout.write(${JSON.stringify(`settings=${perm.ensureSettings()}\nstate=${chat.noBotDir()}\nfallback=${why}\n`)});\n`);
    const r = launch('leo', homeWith(null), process.execPath, eng);
    assert.match(r.said, said);
    assert.match(r.said, /left as its account sets it/);
    assert.equal(r.settings, perm.settingsPath());
  });
}

test('two causes in one launch (its file gone at launch, and fallback=write): the log keeps both', { skip: SKIP }, () => {
  const eng = fs.mkdtempSync(path.join(SB, 'eng-'));
  const gone = path.join(SB, 'gone-at-launch.settings.json');
  fs.writeFileSync(path.join(eng, 'agent-chat-config.js'), `process.stdout.write(${JSON.stringify(`settings=${gone}\nstate=${chat.noBotDir()}\nfallback=write\n`)});\n`);
  const r = launch('leo', homeWith(null), process.execPath, eng);
  assert.match(r.said, /file was gone at launch/, 'the first cause was dropped from the log');
  assert.match(r.said, /could not be written/, 'the second cause was dropped from the log');
});

test('an engine with no chat shim: the permission file, and still /var/empty in the pane, never the server\'s folder', { skip: SKIP }, () => {
  const eng = fs.mkdtempSync(path.join(SB, 'eng-'));
  fs.writeFileSync(path.join(eng, 'agent-permission-config.js'), `require(${JSON.stringify(path.join(__dirname, 'agent-permission-config.js'))});\n`);
  const r = launch('leo', homeWith('leo', true), process.execPath, eng);
  assert.equal(r.settings, perm.settingsPath());
  assert.equal(r.state, '/var/empty', 'the server\'s folder reached a pane launched by an engine with no chat shim');
  assert.equal(r.chatArgs, '');
});
