'use strict';
/**
 * #7206: a claude agent whose account home is a vendor account (~/.kosmos-deepseek-<label>, engine/anthropiccompat.js)
 * is launched against that vendor. This EXECUTES the shipped bin/agent-supervisor.sh with a recorder fake tmux (the
 * shape supervisor.qwen-endpoint-5977 uses) and asserts the launch line: the vendor's address and model, the key only
 * as a launch secret, no inherited ANTHROPIC_* value reaching the pane, a broken account stopping the launch, and a
 * Claude home untouched.
 *
 *   node --test supervisor.anthropiccompat-7206.test.js
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const SKIP_POSIX_SUPERVISOR = require('./test-support/skip-on-win32').skipOnWin32('it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux');   // kosmos#8378
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmuxWith } = require('./test-support/tmux-with');

const SUP = nodePath.join(__dirname, 'bin', 'agent-supervisor.sh');
const TMUX_REAL = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
const compat = require('./engine/anthropiccompat');
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-sup-compat-7206-'));
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const FAKE_TMUX = nodePath.join(SANDBOX, 'rec-tmux.sh');
fs.writeFileSync(FAKE_TMUX, [
  '#!/bin/bash',
  'case "$1" in',
  '  new-session)',
  '    before=""',
  '    for arg in "$@"; do',
  '      if [ "$before" = --pane-entry ]; then cp "$arg" "$REC.secrets"; break; fi',
  '      before="$arg"',
  '    done',
  '    printf "%s\\n" "$*" >> "$REC"; exit 0 ;;',
  '  has-session) exit 1 ;;',
  '  *) exit 0 ;;',
  'esac',
].join('\n') + '\n', { mode: 0o755 });

const KEY = 'sk-deepseek-secret-0123456789';
// The switch is a marker in the data folder: children get a data folder with it (ON) or without it (OFF).
const DATA_ON = nodePath.join(SANDBOX, 'data-on'); require('./test-support/compat-switch').setAt(DATA_ON, true);
const DATA_OFF = nodePath.join(SANDBOX, 'data-off'); fs.mkdirSync(DATA_OFF, { recursive: true });
let n = 0;
function home(files, prefix) {
  const dir = nodePath.join(SANDBOX, `${prefix || '.kosmos-deepseek-h'}${++n}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(nodePath.join(dir, name), body, { mode: 0o600 });
  return dir;
}
function run(configDir, model, extraEnv) {
  const rec = nodePath.join(SANDBOX, `rec-${++n}.txt`);
  // Slice 1b: the launch obeys the switch (a kill switch); these runs have it ON unless a test says otherwise.
  const env = { PATH: process.env.PATH, AGENT_WORKFORCE_GONE_RECHECK_SECS: '0', HOME: SANDBOX, AGENT_WORKFORCE_HOME: SANDBOX, CLAUDE_CONFIG_DIR: configDir, AGENT_WORKFORCE_DATA: DATA_ON, ...(extraEnv || {}) };
  const r = spawnSync('/bin/bash', [SUP, `agent-d${n}`, SANDBOX, '/usr/bin/true', tmuxWith(FAKE_TMUX, { REC: rec }), '', model || '', 'claude'],
    { env, encoding: 'utf8', timeout: 30000 });
  const argv = fs.existsSync(rec) ? fs.readFileSync(rec, 'utf8') : '';
  const secrets = fs.existsSync(`${rec}.secrets`) ? fs.readFileSync(`${rec}.secrets`, 'utf8') : '';
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), argv, secrets };
}
const ACCT = { vendor: 'deepseek', model: 'deepseek-chat', key: KEY };

test('a DeepSeek home launches claude against DeepSeek, with its model in place of the agent\'s Claude model', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), 'claude-sonnet-5');
  assert.match(r.argv, /new-session/, r.out);
  assert.match(r.argv, /-e ANTHROPIC_BASE_URL=https:\/\/api\.deepseek\.com\/anthropic/);
  assert.match(r.argv, /-e ANTHROPIC_MODEL=deepseek-chat/);
  assert.match(r.argv, /--model deepseek-chat/);
  assert.equal(/claude-sonnet-5/.test(r.argv), false, 'the agent\'s Claude model is not sent to DeepSeek');
  assert.match(r.argv, /\/usr\/bin\/env( -u [A-Z_]+)+ \/usr\/bin\/true/, 'claude does not run behind the env -u prefix');
});

test('the key reaches the pane only as a launch secret, never in the argv or the supervisor output', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }));
  assert.match(r.secrets, new RegExp('^ANTHROPIC_AUTH_TOKEN=' + KEY + '$', 'm'));
  assert.equal(r.argv.includes(KEY), false, 'the key is in the tmux argv');
  assert.equal(r.out.includes(KEY), false, 'the key is in the supervisor output');
});

/* What this can and cannot show: the fake tmux has no global environment, which is the real way an inherited value
   reaches a pane. So it pins the two mechanisms that defeat one there instead: every variable the account sets is a
   -e pair (a -e pair beats tmux's global value), and every other launch variable is removed with env -u. */
test('every launch variable is either a -e pair from the account or removed with env -u; a value in the supervisor\'s own env reaches nothing', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), '', {
    ANTHROPIC_BASE_URL: 'https://elsewhere.example', ANTHROPIC_API_KEY: 'sk-ant-inherited', ANTHROPIC_MODEL: 'claude-opus-5',
  });
  assert.match(r.argv, /new-session/, r.out);
  assert.equal(/elsewhere\.example|sk-ant-inherited|claude-opus-5/.test(r.argv + r.secrets), false, 'an inherited value reached the pane');
  const set = compat.launchEnv(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) })).env;
  for (const [k, val] of Object.entries(set)) {
    if (k === 'ANTHROPIC_AUTH_TOKEN') continue;   // the key: a launch secret, asserted above
    assert.ok(r.argv.includes(`-e ${k}=${val}`), `${k} is not set as a -e pair, so tmux's global value would win`);
  }
  // #9760: the AWS_* names are removed on a Bedrock launch only (its own test); a key vendor's pane keeps them.
  for (const v of compat.LAUNCH_VARS.filter((x) => !(x in set) && !x.startsWith('AWS_'))) assert.ok(r.argv.includes(`-u ${v} `), `${v} is not removed`);
});

test('an account that cannot be used stops the launch, saying why, and never starts claude against Anthropic', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  for (const bad of [JSON.stringify({ ...ACCT, key: '' }), JSON.stringify({ ...ACCT, model: 'claude-sonnet-5' }), '{not json']) {
    const r = run(home({ 'kosmos-vendor.json': bad }));
    assert.notEqual(r.code, 0);
    assert.equal(/new-session/.test(r.argv), false, 'something was launched: ' + r.argv);
    assert.match(r.out, /DeepSeek account cannot be used: .*the agent was not started/);
  }
  const missing = nodePath.join(SANDBOX, '.kosmos-deepseek-missing');
  fs.mkdirSync(missing, { recursive: true });
  const r = run(missing);
  assert.notEqual(r.code, 0);
  assert.equal(/new-session/.test(r.argv), false);
  assert.match(r.out, /it has no key set up; the agent was not started/);
});

test('review 2: when the key cannot be handed over privately, the launch is refused, never run without it', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const data = nodePath.join(SANDBOX, `data-blocked-${++n}`);
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(nodePath.join(data, 'launch-secrets'), 'a file where the secrets folder would go');
  require('./test-support/compat-switch').setAt(data, true);   // the switch ON here, so the handoff is what refuses
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), '', { AGENT_WORKFORCE_DATA: data });
  assert.notEqual(r.code, 0);
  assert.equal(/new-session/.test(r.argv), false, 'the agent was launched without its key: ' + r.argv);
  assert.match(r.out, /provider key could not be handed to the agent privately; the agent was not started/);
});

/* Review 4: the REAL leak path, end to end. A private tmux server (its own socket, killed after) carries stray values in
   its GLOBAL environment, the way a pane inherits them in life; the supervisor launches through it, and a stand-in
   "claude" writes out exactly the environment and arguments it was started with. */
test('real tmux: a value in tmux\'s global environment never reaches a DeepSeek pane; the vendor\'s settings and key do', { skip: !TMUX_REAL && 'no tmux on this computer' }, async () => {
  const sock = `kosmos-7206-${process.pid}-${++n}`;
  const wrap = nodePath.join(SANDBOX, `tmux-${sock}.sh`);
  fs.writeFileSync(wrap, `#!/bin/bash\nexec ${TMUX_REAL} -L ${sock} -f /dev/null "$@"\n`, { mode: 0o755 });
  const out = nodePath.join(SANDBOX, `seen-${sock}.txt`);
  const fake = nodePath.join(SANDBOX, `fake-claude-${sock}.sh`);
  fs.writeFileSync(fake, `#!/bin/bash\n{ printf 'ARGS %s\\n' "$*"; env; } > "${out}.part" && mv "${out}.part" "${out}"\nsleep 2\n`, { mode: 0o755 });
  const tm = (...a) => spawnSync(wrap, a, { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: SANDBOX } });   // no TMUX_TMPDIR: /tmp
  const session = `agent-t${++n}`;   // the agent's tmux session on the private server
  try {
    tm('new-session', '-d', '-s', 'keepalive', 'sleep 60');
    for (const [k, v] of [['ANTHROPIC_API_KEY', 'sk-ant-global-leak'], ['ANTHROPIC_BASE_URL', 'https://global.example'],
      ['ANTHROPIC_MODEL', 'claude-opus-5'], ['CLAUDE_CODE_USE_BEDROCK', '1'], ['ANTHROPIC_AUTH_TOKEN', 'tok-global-leak']]) {
      tm('set-environment', '-g', k, v);
    }
    const dir = home({ 'kosmos-vendor.json': JSON.stringify(ACCT) });
    const env = { PATH: process.env.PATH, HOME: SANDBOX, AGENT_WORKFORCE_HOME: SANDBOX, CLAUDE_CONFIG_DIR: dir, AGENT_WORKFORCE_DATA: DATA_ON };
    const r = spawnSync('/bin/bash', [SUP, session, SANDBOX, fake, wrap, '', 'claude-sonnet-5', 'claude'], { env, encoding: 'utf8', timeout: 30000 });
    for (let i = 0; i < 100 && !fs.existsSync(out); i += 1) await new Promise((res) => setTimeout(res, 100));
    assert.ok(fs.existsSync(out), 'the pane never ran: ' + (r.stdout || '') + (r.stderr || ''));
    const seen = fs.readFileSync(out, 'utf8');
    const has = (k) => new RegExp('^' + k + '=', 'm').test(seen);
    const val = (k) => ((seen.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1]);
    assert.equal(val('ANTHROPIC_BASE_URL'), 'https://api.deepseek.com/anthropic');
    assert.equal(val('ANTHROPIC_AUTH_TOKEN'), KEY, 'the account\'s key did not reach the pane (or the global one won)');
    assert.equal(val('ANTHROPIC_MODEL'), 'deepseek-chat');
    assert.equal(has('ANTHROPIC_API_KEY'), false, 'tmux\'s global ANTHROPIC_API_KEY reached the pane');
    assert.equal(has('CLAUDE_CODE_USE_BEDROCK'), false, 'tmux\'s global Bedrock switch reached the pane');
    assert.equal(/sk-ant-global-leak|global\.example|tok-global-leak|claude-opus-5|claude-sonnet-5/.test(seen), false, 'a global or Claude value reached the pane');
    assert.match(seen, /^ARGS .*--model deepseek-chat/m);
  } finally {
    // Its two sessions ended, this private server exits by itself (the repo never stops a tmux server outright, #6857).
    tm('kill-session', '-t', 'keepalive');
    tm('kill-session', '-t', session);
    // An exited server leaves its socket file; remove this test's own (its unique name), never anything else there.
    // tm() passes no TMUX_TMPDIR, so the server's socket is always under /tmp (review 5).
    try { fs.rmSync(nodePath.join('/tmp', `tmux-${process.getuid()}`, sock), { force: true }); } catch { /* best effort */ }
  }
});

test('1b review 2: with the switch OFF a DeepSeek agent is not started (a kill switch), and its key goes nowhere', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), '', { AGENT_WORKFORCE_DATA: DATA_OFF });
  assert.notEqual(r.code, 0);
  assert.equal(/new-session/.test(r.argv), false, 'a DeepSeek agent was started with the switch off');
  assert.match(r.out, /DeepSeek is not available in Kosmos yet, so this agent was not started on it/);
  assert.equal((r.argv + r.secrets + r.out).includes(KEY), false);
});

test('CONTROL: a Claude home launches exactly as before: its own model, no vendor address, no env prefix', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ '.claude.json': '{}' }, '.claude-h'), 'claude-sonnet-5');
  assert.match(r.argv, /new-session/, r.out);
  assert.match(r.argv, /--model claude-sonnet-5/);
  assert.equal(/ANTHROPIC_|\/usr\/bin\/env -u/.test(r.argv), false, 'a Claude home got vendor settings');
  assert.equal(/ANTHROPIC_/.test(r.secrets), false);
});

test('the supervisor\'s lists match the module: every vendor is recognised, every launch variable is set or removed', () => {
  const src = fs.readFileSync(SUP, 'utf8');
  const block = src.slice(src.indexOf('#7206: an account home named for a vendor'), src.indexOf('#2808 class-1 / #2129'));
  assert.ok(block.length > 200, 'the #7206 block moved; re-anchor this test');
  for (const id of Object.keys(compat.VENDORS)) {
    assert.ok(new RegExp(`\\.kosmos-${id}-\\?\\*[)|]`).test(block), `vendor ${id} has no case in the supervisor`);   // alone or in an alternation
  }
  // #9760: the supervisor declares EVERY launch variable and drops, per launch, the ones the account sets (a -e pair
  // beats tmux's global value; env -u removes the rest). The runtime half is the Bedrock and DeepSeek launches below.
  const declared = (block.match(/_cx_unset=\(([A-Z][^)]*)\)/) || [])[1];
  assert.deepEqual(String(declared).trim().split(/\s+/).sort(), compat.LAUNCH_VARS.slice().sort());
});

test('#7206 slice 3: a MiniMax home launches claude against MiniMax, only under its own switch', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const mmHome = () => home({ 'kosmos-vendor.json': JSON.stringify({ vendor: 'minimax', model: 'MiniMax-M3.1-Flash', key: KEY }) }, '.kosmos-minimax-h');
  const off = run(mmHome(), 'claude-sonnet-5');   // DATA_ON holds DeepSeek's switch only
  assert.equal(/new-session/.test(off.argv), false, 'a MiniMax agent started under DeepSeek\'s switch: ' + off.out);
  assert.equal(off.secrets.includes(KEY), false, 'its key went to a pane');
  const sw = require('./test-support/compat-switch');
  const mmOnly = nodePath.join(SANDBOX, 'data-minimax-only');
  sw.setVendorAt(mmOnly, 'minimax', true);
  try {
    const r = run(mmHome(), 'claude-sonnet-5', { AGENT_WORKFORCE_DATA: mmOnly });
    assert.match(r.argv, /new-session/, r.out);
    assert.match(r.argv, /-e ANTHROPIC_BASE_URL=https:\/\/api\.minimax\.io\/anthropic/);
    assert.match(r.argv, /--model MiniMax-M3\.1-Flash/);
    assert.equal(/claude-sonnet-5/.test(r.argv), false, 'the agent\'s Claude model is not sent to MiniMax');
    assert.equal(r.argv.includes(KEY), false, 'the key reached the argv');
    /* Review 2: the launch environment the board builds for a MiniMax home names MiniMax's address and its key, and
       every variable it sets reaches the pane as a -e pair (the DeepSeek test's rule, for this row). */
    const set = compat.launchEnv(mmHome()).env;
    assert.equal(set.ANTHROPIC_BASE_URL, 'https://api.minimax.io/anthropic');
    assert.equal(set.ANTHROPIC_AUTH_TOKEN, KEY);
    for (const [k, val] of Object.entries(set)) {
      if (k === 'ANTHROPIC_AUTH_TOKEN') continue;
      assert.ok(r.argv.includes(`-e ${k}=${val}`), `${k} is not set as a -e pair for a MiniMax home`);
    }
  } finally { sw.setVendorAt(mmOnly, 'minimax', false); }
});

test('#7206 slice 2a: a GLM home launches claude against Z.ai, through the same case, only under its own switch', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const glmHome = () => home({ 'kosmos-vendor.json': JSON.stringify({ vendor: 'glm', model: 'glm-5.3', key: KEY }) }, '.kosmos-glm-h');
  /* 2a review 1: DeepSeek's switch (on in DATA_ON) does not start a GLM agent. */
  const off = run(glmHome(), 'claude-sonnet-5');
  assert.equal(/new-session/.test(off.argv), false, 'a GLM agent started under DeepSeek\'s switch: ' + off.out);
  assert.equal(off.secrets.includes(KEY), false, 'its key went to a pane');
  /* Review 3: GLM's own switch is enough on its own, with DeepSeek's off (a data folder holding only GLM's marker). */
  const sw = require('./test-support/compat-switch');
  const glmOnly = nodePath.join(SANDBOX, 'data-glm-only');
  sw.setVendorAt(glmOnly, 'glm', true);
  try {
    /* 2b: the 2a page hold is gone, so GLM's own switch alone starts it. */
    const r = run(glmHome(), 'claude-sonnet-5', { AGENT_WORKFORCE_DATA: glmOnly });
    assert.match(r.argv, /new-session/, r.out);
    assert.match(r.argv, /-e ANTHROPIC_BASE_URL=https:\/\/api\.z\.ai\/api\/anthropic/);
    assert.match(r.argv, /--model glm-5\.3/);
    assert.equal(/claude-sonnet-5/.test(r.argv), false, 'the agent\'s Claude model is not sent to Z.ai');
    assert.equal(r.argv.includes(KEY), false, 'the key reached the argv');
    /* CONTROL: in that same folder DeepSeek's switch is off, so a DeepSeek agent does not start. */
    const ds = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), 'claude-sonnet-5', { AGENT_WORKFORCE_DATA: glmOnly });
    assert.equal(/new-session/.test(ds.argv), false, 'a DeepSeek agent started under GLM\'s switch: ' + ds.out);
  } finally { sw.setVendorAt(glmOnly, 'glm', false); }
});

test('#9793: a Kimi home launches claude against Moonshot, only under its own switch', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const kmHome = () => home({ 'kosmos-vendor.json': JSON.stringify({ vendor: 'kimi', model: 'kimi-k3', key: KEY }) }, '.kosmos-kimi-h');
  const off = run(kmHome(), 'claude-sonnet-5');   // DATA_ON holds DeepSeek's switch only
  assert.equal(/new-session/.test(off.argv), false, 'a Kimi agent started under DeepSeek\'s switch: ' + off.out);
  assert.equal(off.secrets.includes(KEY), false, 'its key went to a pane');
  const sw = require('./test-support/compat-switch');
  const kmOnly = nodePath.join(SANDBOX, 'data-kimi-only');
  sw.setVendorAt(kmOnly, 'kimi', true);
  try {
    const r = run(kmHome(), 'claude-sonnet-5', { AGENT_WORKFORCE_DATA: kmOnly });
    assert.match(r.argv, /new-session/, r.out);
    assert.match(r.argv, /-e ANTHROPIC_BASE_URL=https:\/\/api\.moonshot\.ai\/anthropic/);
    assert.match(r.argv, /--model kimi-k3(\s|$)/);
    assert.equal(/claude-sonnet-5/.test(r.argv), false, 'the agent\'s Claude model is not sent to Moonshot');
    assert.equal(r.argv.includes(KEY), false, 'the key reached the argv');
    const set = compat.launchEnv(kmHome()).env;
    assert.equal(set.ANTHROPIC_BASE_URL, 'https://api.moonshot.ai/anthropic');
    assert.equal(set.ANTHROPIC_AUTH_TOKEN, KEY);
    for (const [k, val] of Object.entries(set)) {
      if (k === 'ANTHROPIC_AUTH_TOKEN') continue;
      assert.ok(r.argv.includes(`-e ${k}=${val}`), `${k} is not set as a -e pair for a Kimi home`);
    }
  } finally { sw.setVendorAt(kmOnly, 'kimi', false); }
});

/* #9760 piece 1: an AWS Bedrock home. Its account holds a profile name and a region, no key, so nothing is a launch
   secret; Claude Code selects Bedrock itself. */
const BR = { vendor: 'bedrock', model: 'us.anthropic.claude-sonnet-5-5', profile: 'acme-dev', region: 'us-west-2' };
const brHome = () => home({ 'kosmos-vendor.json': JSON.stringify(BR) }, '.kosmos-bedrock-h');
function bedrockOn() {
  const dir = nodePath.join(SANDBOX, 'data-bedrock-only');
  require('./test-support/compat-switch').setVendorAt(dir, 'bedrock', true);
  return dir;
}

test('#9760: a Bedrock home starts nothing under another vendor\'s switch', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const off = run(brHome(), 'claude-sonnet-5');   // DATA_ON holds DeepSeek's switch only
  assert.equal(/new-session/.test(off.argv), false, 'a Bedrock agent started without its own switch: ' + off.out);
  assert.match(off.out, /AWS Bedrock is not available in Kosmos yet/);
});

test('#9760: a Bedrock home launches claude on Bedrock with the profile, and no address, token or inherited AWS identity', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(brHome(), 'claude-sonnet-5', { AGENT_WORKFORCE_DATA: bedrockOn() });
  assert.match(r.argv, /new-session/, r.out);
  for (const pair of ['CLAUDE_CODE_USE_BEDROCK=1', 'AWS_PROFILE=acme-dev', 'AWS_REGION=us-west-2', 'ANTHROPIC_MODEL=us.anthropic.claude-sonnet-5-5']) {
    assert.ok(r.argv.includes(`-e ${pair}`), `${pair} is not a -e pair: ${r.argv}`);
  }
  assert.match(r.argv, /--model us\.anthropic\.claude-sonnet-5-5/);
  assert.equal(/claude-sonnet-5( |$)/m.test(r.argv), false, 'the agent\'s own Claude model id went to Bedrock');
  // What the account sets is NOT removed again inside the pane (env -u runs after tmux's -e pairs).
  for (const v of ['CLAUDE_CODE_USE_BEDROCK', 'AWS_PROFILE', 'AWS_REGION', 'ANTHROPIC_MODEL']) {
    assert.equal(r.argv.includes(`-u ${v} `), false, `${v} is set and then removed by env -u`);
  }
  // Every other launch variable, AWS ones included, is removed with env -u: the only way an inherited one reaches a pane
  // is tmux's global environment, which env -u inside the pane defeats.
  const set = compat.launchEnv(brHome()).env;
  for (const v of compat.LAUNCH_VARS.filter((x) => !(x in set))) assert.ok(r.argv.includes(`-u ${v} `), `${v} is not removed`);
  assert.equal(r.argv.includes('-u AWS_CA_BUNDLE'), false, 'AWS_CA_BUNDLE is kept (a company TLS proxy)');
  // Removed is right (-u, asserted above); set is not: no -e pair and no launch secret names a token or an address.
  assert.equal(/-e ANTHROPIC_(AUTH_TOKEN|BASE_URL|API_KEY)=/.test(r.argv) || /ANTHROPIC_(AUTH_TOKEN|BASE_URL|API_KEY)=/.test(r.secrets), false, 'a Bedrock launch set a token or an address');
});

test('#9760 control: a DeepSeek launch removes the Bedrock switch but leaves the AWS settings its tools use, and keeps what it sets', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const r = run(home({ 'kosmos-vendor.json': JSON.stringify(ACCT) }), '');
  assert.match(r.argv, /new-session/, r.out);
  for (const v of ['CLAUDE_CODE_USE_BEDROCK', 'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_API_KEY']) assert.ok(r.argv.includes(`-u ${v} `), `${v} is not removed`);
  for (const v of ['AWS_PROFILE', 'AWS_ACCESS_KEY_ID', 'AWS_REGION']) assert.equal(r.argv.includes(`-u ${v} `), false, `${v} was removed from a key vendor's pane`);
  for (const v of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL']) assert.equal(r.argv.includes(`-u ${v} `), false, `${v} is set and then removed`);
});

test('#9760: a Bedrock account that holds a key, or names a bad profile or region, stops the launch', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  for (const bad of [{ ...BR, key: 'sk-x-0123456789abcdef' }, { ...BR, profile: 'a b' }, { ...BR, profile: '' }, { ...BR, region: 'eu-west-1' }]) {
    const r = run(home({ 'kosmos-vendor.json': JSON.stringify(bad) }, '.kosmos-bedrock-h'), '', { AGENT_WORKFORCE_DATA: bedrockOn() });
    assert.equal(/new-session/.test(r.argv), false, JSON.stringify(bad) + ' started: ' + r.out);
    assert.match(r.out, /AWS Bedrock account cannot be used/, r.out);
  }
});

test('#9760: a launch setting the supervisor does not pass on stops the launch rather than being dropped', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  // A node on PATH that answers launch-env as the real one does, plus one extra pair.
  const bin = fs.mkdtempSync(nodePath.join(SANDBOX, 'node-extra-'));
  const real = process.execPath;
  fs.writeFileSync(nodePath.join(bin, 'node'),
    `#!/bin/bash\nif [ "\${2:-}" = launch-env ]; then "${real}" "$@" || exit $?; printf 'KOSMOS_TEST_EXTRA=1\\0'; exit 0; fi\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const acct = home({ 'kosmos-vendor.json': JSON.stringify(ACCT) });
  const r = run(acct, '', { PATH: bin + ':' + process.env.PATH });
  assert.match(r.out, /a setting Kosmos does not pass on; the agent was not started/, r.out);
  assert.equal(/new-session/.test(r.argv), false, 'the agent was started');
  // CONTROL: the same account, the real node, starts.
  assert.match(run(acct, '').argv, /new-session/);
});

