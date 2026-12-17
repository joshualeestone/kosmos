'use strict';
/**
 * kosmos#10228, slice 1 (and 2a, 2c): the keychain wall. A Codex or Grok agent (and since 2a a Gemini one, since 2c an Antigravity one with a home of its own) the person listed in agent-keychain-wall.json is
 * started behind a macOS sandbox that refuses the account's Keychains folder; every other agent's launch command is
 * exactly what it was. EXECUTES the shipped bin/agent-supervisor.sh with a recorder fake tmux and fake tools, as
 * supervisor.grokplugins-9897 and supervisor.codexhook-5812 do, so no real tool starts and no real keychain is read.
 *
 * The three arms Splinter's ruling on the card names:
 *   1. setting OFF: the built launch command is identical to the one built with no list at all (the command is
 *      compared, not behaviour);
 *   2. setting ON: a read of a file inside the walled folder, named by its path, returns nothing;
 *   3. control, same run: the same read outside the wall returns the file.
 * Arms 2 and 3 run the real /usr/bin/sandbox-exec with the shipped profile aimed at a folder of the test's own
 * (keychainwall.wordsFor), because a test must not read the real keychain of the computer it runs on.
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
const WALL = nodePath.join(__dirname, 'engine', 'keychainwall.js');
const SANDBOX = fs.realpathSync.native(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-sup-keychainwall-10228-')));
const DATA = nodePath.join(SANDBOX, 'data');
const MAC = process.platform === 'darwin';

const FAKE_TMUX = nodePath.join(SANDBOX, 'rec-tmux.sh');
fs.writeFileSync(FAKE_TMUX, [
  '#!/bin/bash',
  'case "$1" in',
  // One word per line, so a word with spaces in it (the profile) stays one word in the record.
  '  new-session) printf "%s\\n" "$@" >> "$REC"; exit 0 ;;',
  '  has-session) exit 1 ;;',
  '  *) exit 0 ;;',
  'esac',
].join('\n') + '\n', { mode: 0o755 });
const FAKE_GROK = nodePath.join(SANDBOX, 'grok.sh');
fs.writeFileSync(FAKE_GROK, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const FAKE_GEMINI = nodePath.join(SANDBOX, 'gemini.sh');
fs.writeFileSync(FAKE_GEMINI, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const FAKE_CODEX = nodePath.join(SANDBOX, 'codex.sh');
fs.writeFileSync(FAKE_CODEX, `#!/bin/sh\nif [ "$1" = --version ]; then echo "codex-cli ${require('./engine/runners').MANIFEST.openai.version}"; fi\nexit 0\n`, { mode: 0o755 });
const CODEX_HOME = nodePath.join(SANDBOX, '.codex-acct');
fs.mkdirSync(CODEX_HOME, { recursive: true });
fs.writeFileSync(nodePath.join(CODEX_HOME, 'auth.json'), '{"OPENAI_API_KEY":null,"tokens":{}}', { mode: 0o600 });
const WORK = nodePath.join(SANDBOX, 'work');
fs.mkdirSync(WORK, { recursive: true });

// The Gemini CLI's system settings file is pointed into the sandbox, so a machine-wide Gemini setting on the computer
// running the test cannot change what the engine decides (keychainwall.geminiSandboxOn reads it).
const ENV = { PATH: process.env.PATH, AGENT_WORKFORCE_GONE_RECHECK_SECS: '0', TMPDIR: process.env.TMPDIR || '', HOME: SANDBOX, AGENT_WORKFORCE_HOME: SANDBOX, AGENT_WORKFORCE_DATA: DATA, CODEX_HOME, GEMINI_CLI_SYSTEM_SETTINGS_PATH: nodePath.join(SANDBOX, 'gemini-system', 'settings.json') };

/* Where the engine itself says the list lives, asked under the same environment the supervisor runs in. */
const LIST = spawnSync(process.execPath, ['-e', 'process.stdout.write(require(process.argv[1]).wallFile())', WALL], { env: { ...process.env, ...ENV }, encoding: 'utf8' }).stdout;
function setList(value) {
  if (value === null) { fs.rmSync(LIST, { force: true }); return; }
  fs.mkdirSync(nodePath.dirname(LIST), { recursive: true });
  fs.writeFileSync(LIST, typeof value === 'string' ? value : JSON.stringify({ agents: value }));
}

const TOOL = { codex: FAKE_CODEX, grok: FAKE_GROK, gemini: FAKE_GEMINI };   // kosmos#10228 slice 2a: Gemini too
let n = 0;
function launch(name, runner, modelArg, extraEnv = {}) {
  const rec = nodePath.join(SANDBOX, `rec-${++n}.txt`);
  const bin = TOOL[runner];
  const model = modelArg !== undefined ? modelArg : { codex: 'gpt-5.2', grok: 'grok-4.6', gemini: 'gemini-2.5-pro' }[runner];
  const r = spawnSync('/bin/bash', [SUP, name, WORK, bin, tmuxWith(FAKE_TMUX, { REC: rec }), '', model, runner], { env: { ...ENV, ...extraEnv }, encoding: 'utf8', timeout: 30000 });
  // The launch-secrets file gets a fresh random name at every launch; it is the one word that differs run to run.
  const words = (fs.existsSync(rec) ? fs.readFileSync(rec, 'utf8').split('\n').filter(Boolean) : [])
    .map((w) => w.replace(/(\/launch-secrets\/agent-secrets\.)[A-Za-z0-9]+$/, '$1RANDOM'));
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), words };
}
const wallWords = (words) => words.filter((w) => w === '/usr/bin/sandbox-exec' || w.startsWith('KEYCHAINS=') || w.startsWith('(version 1)'));

/* On the Mac the engine tries the wall on a harmless program before using it, so the ON arms need a sandbox that
   can start in this run; inside another sandbox they are skipped with the reason shown. Off the Mac they run. */
function onArmSkip() { return SKIP_POSIX_SUPERVISOR || (MAC ? sandboxUsable() : false); }
function accountKeychains() { return fs.realpathSync.native(nodePath.join(os.userInfo().homedir, 'Library', 'Keychains')); }   // as the engine resolves it
/* kosmos#10228 slice 2c: the agents' own homes folder the wall refuses, as the engine resolves it (the store root
   resolved, then agent-homes). The sandbox arms below aim the profile at a folder of this test's own instead. */
function storeHomes() { return nodePath.join(fs.realpathSync.native(nodePath.dirname(LIST)), 'agent-homes'); }
const HOMES = nodePath.join(SANDBOX, 'agent-homes-arm');

test('the list lives in the store root the supervisor uses', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  assert.ok(LIST.startsWith(DATA + nodePath.sep) && LIST.endsWith('agent-keychain-wall.json'), LIST);
});

for (const runner of ['codex', 'grok', 'gemini']) {
  test(`${runner}, setting OFF: the launch command is the same with no list, an empty list, a list naming another agent, and a damaged list`, { skip: SKIP_POSIX_SUPERVISOR }, () => {
    const name = `wall-off-${runner}`;
    setList(null);
    const none = launch(name, runner);
    assert.ok(none.words.includes('new-session'), none.out);
    assert.deepEqual(wallWords(none.words), [], 'no list: nothing of the wall is in the launch');
    for (const [label, value] of [['an empty list', []], ['a list naming another agent', ['somebody-else', `${name}x`]], ['a list that is not JSON', '{"agents": ['], ['a list of the wrong shape', '{"agents":"' + name + '"}'], ['a list that holds something other than names', '{"agents":[{"name":"' + name + '"}]}']]) {
      setList(value);
      const r = launch(name, runner);
      assert.deepEqual(r.words, none.words, `${label}: word for word the launch built with no list`);
      // A list that is there and cannot be read was meant for somebody: the log says nobody is behind the wall.
      assert.equal(/list \(.*agent-keychain-wall\.json\) could not be read as a list of names/.test(r.out), /not JSON|wrong shape|other than names/.test(label), `${label}: ${r.out}`);
    }
    setList(null);
  });

  test(`${runner}, setting ON: the tool is started behind the wall, and nothing else in the launch changes`, { skip: onArmSkip() }, () => {
    const name = `wall-on-${runner}`;
    setList(null);
    const off = launch(name, runner);
    setList(['somebody-else', name]);
    const on = launch(name, runner);
    setList(null);
    if (!MAC) {
      assert.deepEqual(on.words, off.words, 'off the Mac a listed agent starts as before');
      assert.match(on.out, /keychain wall is built for the Mac only/, 'and its log says the wall is not there');
      return;
    }
    const at = on.words.indexOf('/usr/bin/sandbox-exec');
    assert.ok(at > 0, `the wall is in the launch: ${on.words.join(' | ')}`);
    const wall = on.words.slice(at, at + 7);
    const { PROFILE } = require('./engine/keychainwall');
    assert.deepEqual(wall.slice(0, 4), ['/usr/bin/sandbox-exec', '-p', PROFILE, '-D']);
    assert.equal(wall[4], 'AGENT_HOMES=' + storeHomes(), 'the agents\' own homes, under the store this agent\'s world uses');
    assert.equal(wall[5], '-D');
    assert.equal(wall[6], 'KEYCHAINS=' + accountKeychains(), 'the folder is the ACCOUNT\'s, not the sandbox HOME\'s');
    const without = on.words.slice(0, at).concat(on.words.slice(at + 7));
    assert.deepEqual(without, off.words, 'take the seven wall words out and the launch is today\'s, word for word');
    const tool = TOOL[runner];
    assert.ok(on.words.indexOf(tool) > at, 'the wall comes before the tool, so the tool runs inside it');
    assert.match(on.out, /keychain wall is on/, 'the agent\'s log says so');
    const geminiWord = /a key or sign-in the Gemini CLI keeps in the keychain cannot be read/;
    if (runner === 'gemini') assert.match(on.out, geminiWord, 'a Gemini agent\'s log says what it loses');
    else assert.doesNotMatch(on.out, geminiWord, 'and only a Gemini agent\'s');
  });
}

test('gemini with its own sandbox on: the wall is not used, the launch is today\'s, and the log says why', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const name = 'wall-gemini-sandboxed';
  setList(null);
  const off = launch(name, 'gemini', undefined, { GEMINI_SANDBOX: 'sandbox-exec' });
  setList([name]);
  const on = launch(name, 'gemini', undefined, { GEMINI_SANDBOX: 'sandbox-exec' });
  setList(null);
  assert.deepEqual(wallWords(on.words), [], 'no wall words');
  assert.deepEqual(on.words, off.words, 'the launch command is the one an unlisted agent gets');
  if (MAC) assert.match(on.out, /Gemini CLI's own sandbox is on \(GEMINI_SANDBOX=sandbox-exec\)/, 'the log names where it is on');
});

test('Codex with no model: the third Codex launch line carries the wall too', { skip: onArmSkip() }, () => {
  const name = 'wall-nomodel';
  setList(null);
  const off = launch(name, 'codex', '');
  setList([name]);
  const on = launch(name, 'codex', '');
  setList(null);
  assert.ok(off.words.includes('new-session') && !off.words.includes('-m'), `a launch with no model: ${off.words.join(' | ')}`);
  if (!MAC) { assert.deepEqual(on.words, off.words); return; }
  const at = on.words.indexOf('/usr/bin/sandbox-exec');
  assert.ok(at > 0, on.out);
  assert.deepEqual(on.words.slice(0, at).concat(on.words.slice(at + 7)), off.words);
});

test('the name is the roster\'s: a session ending in -discord is listed without that ending', { skip: onArmSkip() }, () => {
  setList(['wall-roster']);
  const on = launch('wall-roster-discord', 'grok');
  setList(['wall-roster-discord']);
  const notTheRosterName = launch('wall-roster-discord', 'grok');
  setList(['Wall-Roster']);
  const otherCase = launch('wall-roster-discord', 'grok');
  setList(null);
  assert.deepEqual(wallWords(notTheRosterName.words), [], 'the session\'s own name is not the roster name');
  assert.deepEqual(wallWords(otherCase.words), [], 'the match is exact, case included');
  assert.equal(wallWords(on.words).length, MAC ? 3 : 0, on.out);
});

test('the engine refuses every runner but Codex, Grok, the Gemini CLI and Antigravity, and says so for a listed agent', () => {
  const ask = () => JSON.parse(spawnSync(process.execPath, ['-e', 'const k=require(process.argv[1]); process.stdout.write(JSON.stringify(["claude","muse","antigravity"].map((x)=>k.launchPrefix("listed",x))))', WALL], { env: { ...process.env, ...ENV }, encoding: 'utf8' }).stdout);
  setList(null);
  const unlisted = ask();
  setList(['listed']);
  const listed = ask();
  setList(null);
  assert.deepEqual(unlisted, [0, 1, 2].map(() => ({ words: [], why: '' })), 'not listed: nothing, and nothing to say');
  assert.equal(listed.length, 3);
  for (const x of listed.slice(0, 2)) {
    assert.deepEqual(x.words, []);
    assert.match(x.why, /covers Codex, Grok, the Gemini CLI and Antigravity only/);
  }
  // A listed agy agent with no home of its own yet (slice 2 makes it before the supervisor asks) is not walled.
  assert.deepEqual(listed[2].words, []);
  assert.match(listed[2].why, MAC ? /only around an Antigravity agent with a home of its own, and this one has none yet/ : /Mac only/);
});

test('a listed agent whose wall cannot be built starts without it and says why', () => {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'unit-'));
  const code = `
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(dir)};
    const k = require(${JSON.stringify(WALL)});
    const fs = require('fs'), path = require('path');
    fs.mkdirSync(path.dirname(k.wallFile()), { recursive: true });
    fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a'] }));
    const out = {
      linux: k.launchPrefix('a', 'codex', { platform: 'linux' }),
      noTool: k.launchPrefix('a', 'codex', { platform: 'darwin', exists: () => false }),
      noFolder: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: () => { throw new Error('gone'); } }),
      built: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: (p) => '/real' + p, starts: () => '' }),
      builtNoHomes: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => '/real' + p, starts: () => '' }),
      nested: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: (p) => '/real' + p, starts: () => 'exit code 71' }),
      lineBreak: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: () => '/Users/a\\nb/Library/Keychains', starts: () => '' }),
      tried: (() => { const seen = []; k.launchPrefix('a', 'codex', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: () => '/k', starts: (w) => { seen.push(w); return ''; } }); return seen; })(),
      unlisted: k.launchPrefix('b', 'grok', { platform: 'darwin', exists: () => true, realpath: (p) => p }),
      geminiSandboxed: k.launchPrefix('a', 'gemini', { platform: 'darwin', exists: () => true, realpath: (p) => '/real' + p, starts: () => '', geminiSandbox: () => 'tools.sandbox in /h/.gemini/settings.json' }),
      geminiPlain: k.launchPrefix('a', 'gemini', { platform: 'darwin', exists: () => true, realpath: (p) => '/real' + p, starts: () => '', geminiSandbox: () => '' }),
      grokIgnoresIt: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: (p) => '/real' + p, starts: () => '', geminiSandbox: () => 'GEMINI_SANDBOX=true' }),
      noStore: k.launchPrefix('a', 'grok', { platform: 'darwin', exists: () => true, realpath: (p) => { if (p.endsWith('Keychains')) return '/k'; throw new Error('gone'); }, starts: () => '' }),
      agyReady: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => '/real' + p, starts: () => '' }),
      agyNoHome: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => { if (p.includes('agent-homes')) throw new Error('gone'); return '/real' + p; }, starts: () => '' }),
      agyElsewhere: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => p.includes('agent-homes') ? '/elsewhere/a' : '/real' + p, starts: () => '' }),
      agyInKeychains: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => p.endsWith('Keychains') ? '/x' : p.includes('agent-homes') ? path.join('/x/store', 'agent-homes', 'a') : '/x/store', starts: () => '' }),
      agyBadName: (() => { fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a', '../a'] })); const r = k.launchPrefix('../a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => '/real' + p, starts: () => '' }); fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a'] })); return r; })(),
      noHomesFolder: (() => { try { k.wordsFor('/k'); return 'no throw'; } catch (e) { return e.name; } })(),
      agyHoldsKeychains: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => p.endsWith('Keychains') ? path.join('/x/store', 'agent-homes', 'a', 'Library', 'Keychains') : p.includes('agent-homes') ? path.join('/x/store', 'agent-homes', 'a') : '/x/store', starts: () => '' }),
      agyInLogs: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => p.endsWith('Keychains') ? '/k' : p.includes('agent-homes') ? path.join('/private/var/db/powerlog/store', 'agent-homes', 'a') : '/private/var/db/powerlog/store', starts: () => '' }),
      agyNotStarting: k.launchPrefix('a', 'antigravity', { platform: 'darwin', exists: (p) => !p.endsWith('agent-homes'), realpath: (p) => '/real' + p, starts: () => 'exit code 71' }),
      storeRoot: require(path.join(path.dirname(${JSON.stringify(WALL)}), 'store.js')).ROOT,
      // A home on disk as "foo" and an agent listed as "FOO": with the real (native) realpath the names differ.
      agyOtherCase: (() => { fs.mkdirSync(path.join(k.ownHomeDir('foo'), 'Library'), { recursive: true }); fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['FOO'] })); const r = k.launchPrefix('FOO', 'antigravity', { platform: 'darwin', exists: () => true, realpath: (p) => p.endsWith('Keychains') ? '/k' : fs.realpathSync.native(p), starts: () => '' }); fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a'] })); return r; })(),
    };
    process.stdout.write(JSON.stringify(out));`;
  const out = JSON.parse(spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' }).stdout);
  assert.deepEqual(out.linux.words, []); assert.match(out.linux.why, /Mac only/);
  assert.deepEqual(out.noTool.words, []); assert.match(out.noTool.why, /sandbox-exec/);
  assert.deepEqual(out.noFolder.words, []); assert.match(out.noFolder.why, /could not find/);
  assert.equal(out.built.words.length, 7);
  // path.join is the platform's own, so the expectation is built the same way (this test runs on Windows too).
  assert.ok(out.built.words[6].startsWith('KEYCHAINS=/real') && out.built.words[6].endsWith(nodePath.join('Library', 'Keychains')), out.built.words[6]);
  assert.equal(out.builtNoHomes.words[4], 'AGENT_HOMES=' + nodePath.join('/real' + out.storeRoot, 'agent-homes'), 'the store root resolved, then agent-homes (not made yet)');
  assert.equal(out.built.words[4], 'AGENT_HOMES=' + nodePath.normalize('/real' + nodePath.join('/real' + out.storeRoot, 'agent-homes')), 'and agent-homes itself resolved when it is there');
  assert.deepEqual(out.noStore.words, [], 'no store folder to resolve: no wall'); assert.match(out.noStore.why, /could not find Kosmos's own folder/);
  assert.deepEqual(out.nested.words, [], 'a wall that does not start is not used'); assert.match(out.nested.why, /did not start here \(exit code 71;/);
  assert.deepEqual(out.lineBreak.words, [], 'a path with a line break would be cut short by the supervisor\'s reader'); assert.match(out.lineBreak.why, /line break/);
  assert.deepEqual(out.tried, [out.built.words.slice(0, 4).concat('AGENT_HOMES=' + nodePath.join('/k', 'agent-homes'), '-D', 'KEYCHAINS=/k')], 'the words that are tried are the words that are used');
  assert.deepEqual(out.unlisted, { words: [], why: '' });
  assert.deepEqual(out.geminiSandboxed.words, [], 'Gemini with its own sandbox on is not walled');
  assert.match(out.geminiSandboxed.why, /Gemini CLI's own sandbox is on \(tools\.sandbox in \/h\/\.gemini\/settings\.json\)/);
  assert.equal(out.geminiPlain.words.length, 7, 'Gemini with its sandbox off is walled');
  assert.equal(out.grokIgnoresIt.words.length, 7, 'the Gemini sandbox is asked about for Gemini only');
  // kosmos#10228 slice 2c: an agy agent with a home of its own is walled with that home given back, as the last rule.
  const { PROFILE, OWN_HOME_RULE } = require('./engine/keychainwall');
  const homes = nodePath.join('/real' + out.storeRoot, 'agent-homes');
  assert.deepEqual(out.agyReady.words.slice(0, 8), ['/usr/bin/sandbox-exec', '-p', PROFILE + OWN_HOME_RULE, '-D', 'OWN_HOME=' + nodePath.join(homes, 'a'), '-D', 'AGENT_HOMES=' + homes, '-D']);
  assert.ok(out.agyReady.words[8].startsWith('KEYCHAINS=/real'), out.agyReady.words[8]);
  assert.match(out.agyReady.why, /its own home \(.*\) and its keychain stay its own/);
  assert.deepEqual(out.agyNoHome.words, []); assert.match(out.agyNoHome.why, /has none yet/);
  assert.deepEqual(out.agyElsewhere.words, [], 'an own home that resolves elsewhere is not given back'); assert.match(out.agyElsewhere.why, /not where Kosmos keeps it/);
  assert.deepEqual(out.agyInKeychains.words, [], 'giving back a home inside the Keychains folder would reopen it'); assert.match(out.agyInKeychains.why, /sits inside, or holds, a folder the wall refuses/);
  assert.deepEqual(out.agyOtherCase.words, [], 'an agent whose name differs only in case from the home on disk is not given that home');
  // Only the Keychains folder and sandbox-exec are stand-ins; the store is real. On a case-insensitive disk (a Mac's
  // default, and Windows) FOO resolves to foo's folder, spelled foo; on a case-sensitive one it is not there at all.
  assert.match(out.agyOtherCase.why, /not where Kosmos keeps it|has none yet/);
  assert.deepEqual(out.agyBadName.words, [], 'a name that cannot be a folder gets no wall'); assert.match(out.agyBadName.why, /name cannot be a folder/);
  assert.equal(out.noHomesFolder, 'TypeError', 'wordsFor refuses to build a wall without the agents\' homes folder');
  assert.deepEqual(out.agyHoldsKeychains.words, [], 'nor a home that holds the Keychains folder'); assert.match(out.agyHoldsKeychains.why, /sits inside, or holds, a folder the wall refuses/);
  assert.deepEqual(out.agyInLogs.words, [], 'nor a home inside a log folder the wall refuses'); assert.match(out.agyInLogs.why, /a folder the wall refuses \(\/private\/var\/db\/powerlog\)/);
  assert.deepEqual(out.agyNotStarting.words, []); assert.match(out.agyNotStarting.why, /did not start here/);
  assert.ok(!PROFILE.includes(OWN_HOME_RULE), 'only an agy wall gives a home back');
});

test('where the Gemini CLI\'s own sandbox is on, by the tool\'s own rule', () => {
  const { geminiSandboxOn } = require('./engine/keychainwall');
  const sys = '/sys/settings.json', defaults = nodePath.join('/sys', 'system-defaults.json');
  const ask = (env, files) => geminiSandboxOn({ GEMINI_CLI_SYSTEM_SETTINGS_PATH: sys, ...env }, (f) => {
    if (Object.prototype.hasOwnProperty.call(files, f)) return files[f];
    throw Object.assign(new Error('no file'), { code: 'ENOENT' });
  });
  const userFile = (home = '/h') => nodePath.join(home, '.gemini', 'settings.json');
  const user = (v, home = '/h') => ({ [userFile(home)]: JSON.stringify({ tools: { sandbox: v } }) });
  assert.equal(ask({ HOME: '/h' }, {}), '', 'nothing set: off');
  assert.equal(ask({ GEMINI_SANDBOX: 'sandbox-exec' }, {}), 'GEMINI_SANDBOX=sandbox-exec');
  assert.equal(ask({ GEMINI_SANDBOX: ' True ' }, {}), 'GEMINI_SANDBOX=true');
  for (const off of ['0', 'false', 'FALSE']) assert.equal(ask({ GEMINI_SANDBOX: off, HOME: '/h' }, user(true)), '', `GEMINI_SANDBOX=${off} wins over the settings`);
  for (const on of [true, 'docker', '1', { enabled: true }]) assert.equal(ask({ HOME: '/h' }, user(on)), 'tools.sandbox in ' + userFile(), `on: ${JSON.stringify(on)}`);
  for (const off of [false, '0', 'false', '', 0, { enabled: false }, { command: 'docker' }]) assert.equal(ask({ HOME: '/h' }, user(off)), '', `off: ${JSON.stringify(off)}`);
  assert.equal(ask({ HOME: '/h', GEMINI_CLI_HOME: '/g' }, user(true, '/g')), 'tools.sandbox in ' + userFile('/g'), 'the home the tool uses is GEMINI_CLI_HOME when it is set');
  assert.equal(ask({ HOME: '/h', GEMINI_CLI_HOME: '/g' }, user(true, '/h')), '', 'and then $HOME\'s settings are not the tool\'s');
  assert.equal(ask({ HOME: '/h' }, { [sys]: JSON.stringify({ tools: { sandbox: false } }), ...user(true) }), '', 'the system file wins over the person\'s');
  assert.equal(ask({ HOME: '/h' }, { [defaults]: JSON.stringify({ tools: { sandbox: true } }) }), 'tools.sandbox in ' + defaults, 'the system defaults count when nothing else says');
  assert.equal(ask({ HOME: '/h' }, { [defaults]: JSON.stringify({ tools: { sandbox: true } }), ...user(false) }), '', 'and the person\'s file wins over them');
  const commented = { [userFile()]: '{\n  // the person\'s note\n  "url": "http://a//b", /* and another */\n  "tools": { "sandbox": true }\n}' };
  assert.equal(ask({ HOME: '/h' }, commented), 'tools.sandbox in ' + userFile(), 'comments in the settings file are read past, a // inside a value is kept');
  assert.equal(ask({ HOME: '/h' }, { [userFile()]: '{ not json' }), '', 'a file that cannot be read is passed over');
  // The tool merges the files before it reads tools.sandbox: two objects merge key by key, other values replace.
  const split = { [sys]: JSON.stringify({ tools: { sandbox: { networkAccess: false } } }), ...user({ enabled: true }) };
  assert.equal(ask({ HOME: '/h' }, split), 'tools.sandbox in ' + sys + ' and ' + userFile(), 'a system object without enabled keeps the person\'s enabled: on');
  assert.equal(ask({ HOME: '/h' }, { [sys]: JSON.stringify({ tools: { sandbox: { enabled: false } } }), ...user({ enabled: true }) }), '', 'a system enabled: false wins over the person\'s');
  assert.equal(ask({ HOME: '/h' }, { [sys]: JSON.stringify({ tools: { sandbox: true } }), ...user({ enabled: false }) }), 'tools.sandbox in ' + sys, 'a plain value replaces an object below it');
  assert.equal(ask({ HOME: '/h', SANDBOX: 'sandbox-exec' }, user(true)), '', 'SANDBOX set: the tool is already inside one and starts none');
  assert.equal(ask({ SANDBOX: '1', GEMINI_SANDBOX: 'sandbox-exec' }, {}), '', 'SANDBOX comes before GEMINI_SANDBOX');
});

// Windows refuses a line break in a folder's name, so the arm cannot be built there (the same skip as
// engine/delete-leftover.running-8640.test.js); the engine code it covers is the same on every platform.
test('a reason is one line, whatever the list\'s path holds', { skip: require('./test-support/skip-on-win32').skipOnWin32('it makes a folder whose name holds a line break, which Windows refuses') }, () => {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'line\nW break-'));
  const code = `
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(dir)};
    const k = require(${JSON.stringify(WALL)});
    const fs = require('fs'), path = require('path');
    fs.mkdirSync(path.dirname(k.wallFile()), { recursive: true });
    fs.writeFileSync(k.wallFile(), '{"agents": [');
    process.stdout.write(JSON.stringify({ file: k.wallFile(), r: k.launchPrefix('a', 'codex') }));`;
  const out = JSON.parse(spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' }).stdout);
  assert.ok(/\n/.test(out.file), 'the list\'s path does hold a line break in this arm');
  assert.deepEqual(out.r.words, []);
  assert.match(out.r.why, /could not be read as a list of names/);
  assert.equal(/[\r\n]/.test(out.r.why), false, out.r.why);
});

test('an engine that cannot answer leaves the launch as it was and says so once, without saying the agent was listed', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  // An install of its own: the shipped supervisor beside an engine-path that names an engine whose keychainwall.js
  // throws. Every other engine file is the real one.
  const inst = fs.mkdtempSync(nodePath.join(SANDBOX, 'inst-'));
  const eng = nodePath.join(inst, 'eng');
  fs.mkdirSync(nodePath.join(inst, 'bin'), { recursive: true });
  fs.mkdirSync(eng);
  for (const f of fs.readdirSync(nodePath.join(__dirname, 'engine'))) {
    if (f !== 'keychainwall.js') fs.symlinkSync(nodePath.join(__dirname, 'engine', f), nodePath.join(eng, f));
  }
  fs.writeFileSync(nodePath.join(eng, 'keychainwall.js'), 'throw new Error("boom\\nsecond line");\n');
  const sup = nodePath.join(inst, 'bin', 'agent-supervisor.sh');
  fs.copyFileSync(SUP, sup);
  fs.writeFileSync(nodePath.join(inst, 'bin', 'engine-path'), eng);
  const run = (rec) => {
    const r = spawnSync('/bin/bash', [sup, 'wall-broken', WORK, FAKE_GROK, tmuxWith(FAKE_TMUX, { REC: rec }), '', 'grok-4.6', 'grok'], { env: { ...ENV }, encoding: 'utf8', timeout: 30000 });
    return { out: (r.stdout || '') + (r.stderr || ''), words: fs.existsSync(rec) ? fs.readFileSync(rec, 'utf8').split('\n').filter(Boolean) : [] };
  };
  setList(['wall-broken']);
  const r = run(nodePath.join(inst, 'rec.txt'));
  setList(null);
  assert.ok(r.words.includes('new-session') && r.words.includes(FAKE_GROK), `the agent still starts: ${r.out}`);
  assert.deepEqual(wallWords(r.words), [], 'with no wall');
  const said = r.out.split('\n').filter((l) => /keychain wall/.test(l));
  assert.equal(said.length, 1, r.out);
  assert.match(said[0], /could not check whether this agent is behind the keychain wall \(boom\); it starts without it$/);
});

/* The engine's own realpath (no stand-in) gives a folder's name as the disk spells it, so on a Mac an agent listed as FOO
   is not handed foo's home inside the wall. Mac only: its disk is case-insensitive by default. */
test('on a Mac the engine\'s own path check tells an agent from another whose name differs only in letter case', { skip: MAC ? false : 'a Mac\'s case-insensitive disk is what this is about' }, () => {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'case-'));
  const code = `
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(dir)};
    const k = require(${JSON.stringify(WALL)});
    const fs = require('fs'), path = require('path');
    fs.mkdirSync(path.join(k.ownHomeDir('foo'), 'Library'), { recursive: true });
    fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['FOO', 'foo'] }));
    const upper = k.launchPrefix('FOO', 'antigravity', { starts: () => '' }), lower = k.launchPrefix('foo', 'antigravity', { starts: () => '' });
    // The agents' homes folder made in another letter case (a walled tool could make it before any agy agent): the
    // wall names it as the disk spells it.
    fs.renameSync(path.dirname(k.ownHomeDir('foo')), path.join(path.dirname(path.dirname(k.ownHomeDir('foo'))), 'Agent-Homes'));
    const codex = k.launchPrefix('foo', 'codex', { starts: () => '' });
    process.stdout.write(JSON.stringify({ upper, lower, codex }));`;
  const out = JSON.parse(spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' }).stdout);
  assert.equal(out.lower.words.length, 9, 'CONTROL: the agent the folder belongs to is walled with it given back: ' + out.lower.why);
  assert.deepEqual(out.upper.words, [], 'FOO is not handed foo\'s home');
  assert.match(out.upper.why, /not where Kosmos keeps it|has none yet/);
  const homesWord = out.codex.words.find((w) => w.startsWith('AGENT_HOMES=')) || '';
  assert.ok(homesWord.endsWith(nodePath.sep + 'Agent-Homes'), 'the wall names the agents\' homes folder as the disk spells it: ' + homesWord);
});

/* Arms 2 and 3. Skipped, with the reason shown, where a sandbox cannot be started at all: off the Mac, and inside
   another sandbox (a sandbox cannot be nested, which is also why the wall is off by default). */
function sandboxUsable() {
  if (!MAC || !fs.existsSync('/usr/bin/sandbox-exec')) return 'it needs macOS sandbox-exec';
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { encoding: 'utf8' });
  return r.status === 0 ? false : `this run is already inside a sandbox, and a sandbox cannot be nested (${(r.stderr || '').trim()})`;
}
test('behind the wall a file in the walled folder cannot be read by its path; outside the wall, in the same run, it can', { skip: sandboxUsable() }, () => {
  const { wordsFor } = require('./engine/keychainwall');
  const walled = fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-'));
  const secret = nodePath.join(walled, 'login.keychain-db');
  const beside = nodePath.join(SANDBOX, 'beside.txt');
  fs.writeFileSync(secret, 'thirteen-byte');
  fs.writeFileSync(beside, 'ordinary');
  const [exe, ...args] = wordsFor(walled, HOMES);
  const inside = spawnSync(exe, [...args, '/bin/cat', secret], { encoding: 'utf8' });
  assert.equal(inside.stdout.length, 0, 'ON: the read named by its path returns 0 bytes');
  assert.notEqual(inside.status, 0);
  const child = spawnSync(exe, [...args, '/bin/sh', '-c', `/bin/cat '${secret}'`], { encoding: 'utf8' });
  assert.equal(child.stdout.length, 0, 'and a command the walled process starts is walled too');
  const write = spawnSync(exe, [...args, '/bin/sh', '-c', `echo x >> '${secret}'`], { encoding: 'utf8' });
  assert.notEqual(write.status, 0, 'writes are refused as well');
  const ordinary = spawnSync(exe, [...args, '/bin/cat', beside], { encoding: 'utf8' });
  assert.equal(ordinary.stdout, 'ordinary', 'a file outside the walled folder reads as usual from inside the wall');
  const outside = spawnSync('/bin/cat', [secret], { encoding: 'utf8' });
  assert.equal(outside.stdout.length, 13, 'CONTROL, same run: outside the wall the same read returns its 13 bytes');
  assert.equal(fs.readFileSync(secret, 'utf8'), 'thirteen-byte', 'and the refused write changed nothing');
});

/* kosmos#10228 slice 2c, by behaviour: every walled agent is refused the agents' own homes; an agy agent's wall gives
   its own home back (read and write) and still refuses another agent's home and the Keychains folder. */
test('behind the wall the agents\' own homes cannot be read; an agy agent\'s own home can, and nothing else is given back', { skip: sandboxUsable() }, () => {
  const { wordsFor } = require('./engine/keychainwall');
  const keychains = fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-homes-'));
  const homes = fs.realpathSync(fs.mkdtempSync(nodePath.join(SANDBOX, 'agent homes-')));
  const mine = nodePath.join(homes, 'agyone');
  const theirs = nodePath.join(homes, 'agytwo');
  for (const h of [mine, theirs]) fs.mkdirSync(nodePath.join(h, 'Library', 'Keychains'), { recursive: true });
  fs.writeFileSync(nodePath.join(mine, 'Library', 'Keychains', 'f'), 'mine');
  fs.writeFileSync(nodePath.join(theirs, 'Library', 'Keychains', 'f'), 'theirs');
  fs.writeFileSync(nodePath.join(keychains, 'f'), 'person');
  const run = (words, cmd) => spawnSync(words[0], [...words.slice(1), '/bin/sh', '-c', cmd], { encoding: 'utf8' });
  const cat = (words, f) => run(words, `/bin/cat '${f}'`).stdout;
  const codex = wordsFor(keychains, homes);
  const agy = wordsFor(keychains, homes, mine);
  // CONTROL, same run: a sandbox that refuses nothing reads every one of them.
  const open = ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)'];
  assert.equal(cat(open, nodePath.join(theirs, 'Library', 'Keychains', 'f')), 'theirs', 'CONTROL: outside the wall another agent\'s home reads');
  assert.equal(cat(open, nodePath.join(keychains, 'f')), 'person', 'CONTROL: and the Keychains stand-in reads');
  assert.equal(cat(codex, nodePath.join(mine, 'Library', 'Keychains', 'f')), '', 'a walled Codex cannot read an agy agent\'s keychain folder');
  assert.equal(run(open, `/bin/ls '${homes}'`).status, 0, 'CONTROL: outside the wall the agents\' homes list');
  assert.notEqual(run(codex, `/bin/ls '${homes}'`).status, 0, 'nor list the agents\' homes');
  // The profile matches the path as the disk spells it: another case of the same path is refused too (a Mac's disk).
  const shout = homes.slice(0, homes.lastIndexOf(nodePath.sep) + 1) + nodePath.basename(homes).toUpperCase();
  if (fs.existsSync(shout)) {
    assert.equal(cat(open, nodePath.join(shout, 'agytwo', 'Library', 'Keychains', 'f')), 'theirs', 'CONTROL: the other spelling reads outside the wall');
    assert.equal(cat(codex, nodePath.join(shout, 'agytwo', 'Library', 'Keychains', 'f')), '', 'and is refused behind it');
    assert.equal(run(agy, `echo y > '${nodePath.join(shout, 'agyone', 'u')}' && /bin/cat '${nodePath.join(shout, 'agyone', 'u')}'`).stdout, 'y\n', 'and the agy agent\'s own home works by either spelling');
  }
  // A walled tool cannot hard-link another agent's keychain into a folder it may read.
  assert.notEqual(run(agy, `/bin/ln '${nodePath.join(theirs, 'Library', 'Keychains', 'f')}' '${nodePath.join(mine, 'l')}'`).status, 0, 'a walled agy agent cannot link another agent\'s keychain into its home');
  assert.equal(fs.existsSync(nodePath.join(mine, 'l')), false, 'the refused link left nothing');
  // What the header says is NOT stopped: a process outside the wall links it in, and the walled tool then reads it.
  fs.linkSync(nodePath.join(theirs, 'Library', 'Keychains', 'f'), nodePath.join(mine, 'outside-link'));
  assert.equal(cat(agy, nodePath.join(mine, 'outside-link')), 'theirs', 'a link made outside the wall is read inside it (the stated gap)');
  assert.equal(cat(agy, nodePath.join(mine, 'Library', 'Keychains', 'f')), 'mine', 'the agy agent reads its own home');
  assert.equal(run(agy, `echo x > '${nodePath.join(mine, 'Library', 'w')}' && /bin/cat '${nodePath.join(mine, 'Library', 'w')}'`).stdout, 'x\n', 'and writes there');
  assert.equal(cat(agy, nodePath.join(theirs, 'Library', 'Keychains', 'f')), '', 'it cannot read another agent\'s home');
  // A tool that goes to its home or resolves its path looks at agent-homes itself: allowed, listing still is not.
  assert.equal(run(agy, `cd '${mine}' && /bin/pwd -P`).stdout, mine + '\n', 'the agy agent can go to its own home and resolve its path');
  assert.equal(run(open, `/usr/bin/stat -f %N '${theirs}'`).stdout, theirs + '\n', 'CONTROL: outside the wall another agent\'s home can be looked at');
  assert.equal(run(agy, `/usr/bin/stat -f %N '${theirs}'`).stdout, '', 'but cannot look at another agent\'s home');
  const { OWN_HOME_RULE } = require('./engine/keychainwall');
  const META = '(allow file-read-metadata (literal (param "AGENT_HOMES")))';
  assert.ok(OWN_HOME_RULE.includes(META), 'the rule this control takes out is in the profile');
  assert.notEqual(run([...agy.slice(0, 2), agy[2].replace(META, ''), ...agy.slice(3)], `cd '${mine}' && /bin/pwd -P`).status, 0, 'CONTROL: without that rule the agent cannot even go to its own home');
  assert.notEqual(run(agy, `echo x > '${nodePath.join(theirs, 'w')}'`).status, 0, 'nor write there');
  assert.equal(cat(agy, nodePath.join(keychains, 'f')), '', 'and the Keychains folder is still refused to it');
  assert.equal(fs.existsSync(nodePath.join(theirs, 'w')), false, 'the refused write left nothing');
});

/* kosmos#10260. The folders are the system's own, so each check uses a real file in one of them, takes ONE byte and
   never shows it. Outside the wall it opens (the control: the log store only for an admin user, the power log for
   anyone). There is one test per folder: where no file under a folder can be opened outside the wall (the log
   store, for a user who is not an admin), THAT folder's test is skipped and says so, since a refusal inside would
   prove nothing; it never passes unchecked. A folder MISSING is a red in the folder-exists test, on purpose: that
   is what a name misspelled the same way in the rule and the list looks like. That test runs only on a Mac where
   sandbox-exec works (it also lists behind the wall); elsewhere only the every-runner pin runs.
   Reads and listing are checked by behaviour. Writes are not: outside the wall a write there is refused by the
   folder's own permissions, so no control could show the wall doing it. */
const LOG_SEARCH_CAP = 5000;
/* One non-empty file under `folder` that opens outside the wall, searched a few folders deep (the power log keeps its
   files under Library/, none at the top), or null. Links are neither followed nor returned; at most LOG_SEARCH_CAP
   entries are looked at, so a large tree with nothing openable costs a bounded walk. Of those, the
   file written to last comes first: macOS removes the oldest, and the log store's first name was the next to go
   (kosmos#11302). */
function openableFileUnder(folder) {
  const files = [];
  let left = LOG_SEARCH_CAP;
  const walk = (dir, depth) => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (--left < 0) return;
      const file = nodePath.join(dir, name);
      try {
        const st = fs.lstatSync(file);
        if (st.isDirectory()) { if (depth > 0) walk(file, depth - 1); } else if (st.isFile() && st.size > 0) files.push({ file, at: st.mtimeMs });
      } catch { /* gone since the listing, or not ours to see */ }
    }
  };
  walk(folder, 4);
  for (const { file } of files.sort((a, b) => b.at - a.at)) {
    try { fs.closeSync(fs.openSync(file, 'r')); return file; } catch { /* not this one */ }
  }
  return null;
}
test('#10260: the profile refuses the two log folders the card names (on every runner)', () => {
  const { LOG_FOLDERS, PROFILE } = require('./engine/keychainwall');
  assert.deepEqual(LOG_FOLDERS, ['/private/var/db/diagnostics', '/private/var/db/powerlog'], 'the two folders the card names');
  assert.ok(PROFILE.includes('(deny file-read* file-write* (subpath "/private/var/db/diagnostics") (subpath "/private/var/db/powerlog"))'),
    'the profile refuses reads and writes under both');
});
const LOG_SANDBOX_SKIP = sandboxUsable();
test('#10260: each log folder is a folder on this computer, and the folder above them still lists behind the wall', { skip: LOG_SANDBOX_SKIP }, () => {
  const { LOG_FOLDERS } = require('./engine/keychainwall');
  for (const folder of LOG_FOLDERS) {
    // A name misspelled the same way in the rule and in this list would pass the line above; a folder that is
    // not there on a Mac is that misspelling.
    assert.ok(fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory(), `${folder} is a folder on this computer`);
  }
  // And the wall is no wider than it says: the folder above the log store still lists.
  const { wordsFor } = require('./engine/keychainwall');
  const [exe, ...args] = wordsFor(fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-')), HOMES);
  const beside = spawnSync(exe, [...args, '/bin/ls', '/private/var/db'], { encoding: 'utf8' });
  assert.equal(beside.status, 0, 'ON: the folder above the log store still lists');
});
/* kosmos#11302: the file and the control's read of it. macOS can remove a log file between the search and the read, so a
   read that fails, or finds the file emptied, is tried once more on a fresh search. Null when there is no file to read. */
function controlRead(folder, find = openableFileUnder) {
  let got = null;
  for (let i = 0; i < 2; i++) {
    const file = find(folder);
    if (!file) return got;
    const run = spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/head', '-c', '1', file], { encoding: 'buffer' });
    got = { file, run };
    if (run.status === 0 && run.stdout.length === 1) return got;
  }
  return got;
}
test('#11302: a log file removed between the search and the read is looked for again', { skip: LOG_SANDBOX_SKIP }, () => {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'Logs-'));
  for (const [n, at] of [['0001', 1000], ['0002', 3000], ['0003', 2000]]) { // the newest is neither the first name nor the last
    fs.writeFileSync(nodePath.join(dir, n), 'x'); fs.utimesSync(nodePath.join(dir, n), at, at);
  }
  assert.equal(nodePath.basename(openableFileUnder(dir)), '0002', 'the newest, whatever its name');
  let searches = 0;
  const got = controlRead(dir, (d) => { const f = openableFileUnder(d); if (++searches === 1) fs.unlinkSync(f); return f; });
  assert.equal(got.run.status, 0, String(got.run.stderr));
  assert.equal(nodePath.basename(got.file), '0003');
  assert.equal(searches, 2);
  // Emptied between the two, as a database's side file can be: `head` succeeds on it and gives nothing.
  searches = 0;
  fs.writeFileSync(nodePath.join(dir, '0004'), 'x');
  const full = controlRead(dir, (d) => { const f = openableFileUnder(d); if (++searches === 1) fs.truncateSync(f); return f; });
  assert.equal(full.run.stdout.length, 1);
  assert.equal(nodePath.basename(full.file), '0003');
  // Gone both times: the failed read comes back, for the control to say so.
  assert.notEqual(controlRead(dir, () => nodePath.join(dir, 'never')).run.status, 0);
  assert.equal(controlRead(fs.mkdtempSync(nodePath.join(SANDBOX, 'NoLogs-'))), null);
});
for (const folder of require('./engine/keychainwall').LOG_FOLDERS) {
  const skip = LOG_SANDBOX_SKIP || (openableFileUnder(folder) ? false : `no file under ${folder} can be opened outside the wall here, so a refusal inside would prove nothing`);
  test(`#10260: behind the wall a file under ${folder} cannot be opened and the folder cannot be listed; outside the wall, in the same run, the file opens`, { skip }, () => {
    const { wordsFor } = require('./engine/keychainwall');
    const [exe, ...args] = wordsFor(fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-')), HOMES);
    // CONTROL first: the same read, in a sandbox that refuses nothing, takes its one byte.
    const found = controlRead(folder);
    assert.ok(found, `CONTROL: a file under ${folder} opened when this file loaded and none does now`);
    const { file, run: control } = found;
    assert.equal(control.status, 0, `CONTROL: outside the wall a file under ${folder} opens (${String(control.stderr).trim()})`);
    assert.equal(control.stdout.length, 1, 'CONTROL: and gives its one byte');
    const inside = spawnSync(exe, [...args, '/usr/bin/head', '-c', '1', file], { encoding: 'buffer' });
    assert.notEqual(inside.status, 0, `ON: the open under ${folder} is refused`);
    assert.equal(inside.stdout.length, 0, 'ON: and not one byte comes back');
    assert.match(String(inside.stderr), /Operation not permitted/);
    // The folder itself cannot be listed either (outside the wall this run read it: the search for the file above, at load).
    const list = spawnSync(exe, [...args, '/bin/ls', folder], { encoding: 'utf8' });
    assert.notEqual(list.status, 0, `ON: ${folder} is not listed`);
    assert.equal(list.stdout.length, 0);
    assert.match(String(list.stderr), /Operation not permitted/);
  });
}

/* Other processes' environments. The reader is Mona Lisa's (the raw sysctl call 1,49,pid through perl's syscall;
   202 is __sysctl on macOS). The target is NODE on purpose: for an Apple system program the call returns no
   environment even with no wall, so a control aimed at one reads as closed when it is not. The reader is tried both
   detached (its own process group, as a tmux pane has) and in its target's group, because the untargeted
   process-information rule is what holds the refusal in the same group (measured 2026-12-07; see the module). */
test('behind the wall another process\'s environment cannot be read by the raw call; outside the wall, in the same run, it can', { skip: sandboxUsable() }, async () => {
  const { spawn } = require('node:child_process');
  const { wordsFor } = require('./engine/keychainwall');
  const READER = 'my ($pid, $needle) = @ARGV; my $mib = pack("i3", 1, 49, $pid); my $buf = "\\0" x 65536; my $len = pack("Q", 65536);'
    + ' my $r = syscall(202, $mib, 3, $buf, $len, 0, 0); if ($r != 0) { print "DENIED $!\\n"; exit }'
    + ' my $n = unpack("Q", $len); print((index(substr($buf, 0, $n), $needle) >= 0) ? "FOUND\\n" : "READ\\n");';
  const MARK = 'KOSMOS_WALL_TEST_MARK=marker-7f3a';
  const target = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { env: { ...process.env, KOSMOS_WALL_TEST_MARK: 'marker-7f3a' }, stdio: 'ignore' });
  try {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const read = (prefix, needle, detached = true) => new Promise((resolve) => {
      const words = [...prefix, '/usr/bin/perl', '-e', READER, String(target.pid), needle];
      const c = spawn(words[0], words.slice(1), { detached, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      // A hung or missing reader fails an assertion with a word, never hangs the file or throws past it.
      // sandbox-exec becomes perl (same process id), so c.kill() stops the reader itself.
      const timer = setTimeout(() => { c.kill(); resolve('TIMED OUT ' + out.trim()); }, 15000);
      c.on('error', (e) => { clearTimeout(timer); resolve('NOT STARTED ' + e.code); });
      c.stdout.on('data', (d) => { out += d; });
      c.stderr.on('data', (d) => { out += d; });
      c.on('close', () => { clearTimeout(timer); resolve(out.trim()); });
    });
    const wall = wordsFor(fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-env-')), HOMES);
    assert.equal(await read([], MARK), 'FOUND', 'CONTROL, same run: outside the wall the call returns the marker variable');
    assert.equal(await read([], 'NO_SUCH_VARIABLE=zzz'), 'READ', 'CONTROL: the reader can say a variable is not there');
    assert.match(await read(wall, MARK), /^DENIED /, 'ON: behind the wall the call is refused');
    assert.match(await read(wall, MARK, false), /^DENIED /, 'ON: and refused to a reader in its target\'s own process group');
    const { PROFILE } = require('./engine/keychainwall');
    const SYS = '(deny sysctl-read (sysctl-name-prefix "kern.procargs2."))';
    const UNT = '(deny process-info*)(allow process-info-listpids)';
    assert.ok(PROFILE.includes(SYS) && PROFILE.includes(UNT), 'the profile no longer holds the rules these controls take out, so they would test nothing');
    const without = (rule) => [...wall.slice(0, 2), PROFILE.replace(rule, ''), ...wall.slice(3)];
    assert.equal(await read(without(SYS), MARK), 'FOUND', 'CONTROL: without the procargs2 rule the read succeeds, so the refusal is that rule\'s');
    assert.equal(await read(without(SYS), MARK, false), 'FOUND', 'CONTROL: and in the same group too');
    assert.equal(await read(without(UNT), MARK, false), 'FOUND', 'CONTROL: without the untargeted rule a same-group reader succeeds, so that rule holds the same-group refusal');
    assert.equal(await read(['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)'], MARK), 'FOUND', 'CONTROL: a sandbox without the two rules does not refuse it, so the refusal is the rules\'');
  } finally {
    target.kill();
  }
});

/* launchd answers any process with the arguments of every job it manages (Mona Lisa's review round 8, her probe's
   shape: agy-closed.test.sh). The probe asks for the job list and prints one word, never a job. It is the system
   Python calling the system library, so no compiler is needed. A Mac without the developer tools SKIPS the arm with
   its reason (the stub would open an install dialog on the person's screen); the check is a stand-in, so a Mac whose
   developer path is set but broken still fails the first control, red, never a quiet pass. */
test('behind the wall launchd refuses its job list; outside the wall, in the same run, it answers', { skip: sandboxUsable() }, (t) => {
  const { wordsFor, PROFILE } = require('./engine/keychainwall');
  const PROBE = [
    'import ctypes',
    'lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib")',
    'lib.launch_data_new_string.restype = ctypes.c_void_p; lib.launch_data_new_string.argtypes = [ctypes.c_char_p]',
    'lib.launch_msg.restype = ctypes.c_void_p; lib.launch_msg.argtypes = [ctypes.c_void_p]',
    'lib.launch_data_get_type.restype = ctypes.c_int; lib.launch_data_get_type.argtypes = [ctypes.c_void_p]',
    'lib.launch_data_dict_get_count.restype = ctypes.c_size_t; lib.launch_data_dict_get_count.argtypes = [ctypes.c_void_p]',
    'r = lib.launch_msg(lib.launch_data_new_string(b"GetJobs"))',
    'print("REFUSED" if (not r or lib.launch_data_get_type(r) != 1) else ("ANSWERED" if lib.launch_data_dict_get_count(r) > 0 else "EMPTY"))',
  ].join('\n');
  const ask = (prefix) => {
    const words = [...prefix, '/usr/bin/python3', '-c', PROBE];
    const r = spawnSync(words[0], words.slice(1), { encoding: 'utf8', detached: true, timeout: 30000 });
    return `${r.stdout}${r.stderr}`.trim();
  };
  // Without the developer tools /usr/bin/python3 is a stub that opens an install dialog on the person's screen.
  if (spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore' }).status !== 0) { t.skip('the system Python needs the developer tools, which are not installed'); return; }
  const folder = fs.mkdtempSync(nodePath.join(SANDBOX, 'Keychains-launchd-'));
  assert.equal(ask([]), 'ANSWERED', 'CONTROL, same run: outside the wall launchd lists its jobs to any process');
  assert.equal(ask(wordsFor(folder, HOMES)), 'REFUSED', 'ON: behind the wall launchd refuses');
  const FIRST = '(deny process-info*)(allow process-info-listpids)';
  assert.ok(PROFILE.includes(FIRST), 'the profile no longer holds the two rules this control takes out, so the control would test nothing');
  assert.equal(ask(['/usr/bin/sandbox-exec', '-p', PROFILE.replace(FIRST, ''), '-D', `AGENT_HOMES=${HOMES}`, '-D', `KEYCHAINS=${folder}`]), 'ANSWERED',
    'CONTROL: the same profile without its first process-information rule is answered, so the refusal is that rule\'s');
});

/* The ruling's step 4: one plain sentence in the place a person sets up a provider tool. Pinned from the shipped page. */
test('the Add a provider dialog says, once and plainly, that an agent runs as the person', () => {
  const page = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const start = page.indexOf('id="acct-add-modal"');
  const dialog = page.slice(start, page.indexOf('id="acct-provider-field"', start));
  assert.ok(start > 0 && dialog.length > 0 && dialog.length < 4000, 'the dialog\'s opening lines were found');
  const m = /<p class="rm-small" id="acct-runs-as-you">([^<]+)<\/p>/.exec(dialog);
  assert.ok(m, 'the sentence is in the dialog, above the provider picker');
  assert.equal(m[1], 'An agent runs as you on this computer: it can read the files and the saved passwords that you can.');
  assert.equal(page.split('id="acct-runs-as-you"').length - 1, 1, 'one such element on the page');
  assert.ok(dialog.indexOf('id="acct-add-in"') < dialog.indexOf('id="acct-runs-as-you"'), 'after the intro');
  // It leaves with the form on Success and returns on close; nothing else (Sign in again included) hides it.
  assert.equal(page.split("'acct-runs-as-you'").length - 1, 2, 'named by the Success hide list and the close restore list only');
});
