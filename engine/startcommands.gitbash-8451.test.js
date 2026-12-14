'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#8451 items 2 and 3, and #8908's carried list: the scripts a hook line names, as Git Bash reads that line on
 * Windows (Claude Code runs hooks in Git Bash there, measured).
 *
 * Measured on the Windows box (12-05):
 * - cygpath -w: / is Git's install folder (C:\Program Files\Git); /opt, /etc, /home and /mingw64 are under it; /bin is its
 *   usr\bin; /tmp is the user's Temp folder (TMP, else TEMP, else USERPROFILE itself); /c/x is C:\x; `..`
 *   is resolved first.
 * - started from a Windows process with each set to "D:\foo\bar;E:\x", Git Bash printed HOME, TMP, TEMP, TMPDIR and SHELL
 *   as /d/foo/bar;E:/x, LD_LIBRARY_PATH and ORIGINAL_PATH as /d/foo/bar:/e/x (lists), and left PKG_CONFIG_PATH, MANPATH,
 *   USERPROFILE, APPDATA and CLAUDE_PROJECT_DIR as written.
 * - Claude Code's own Git Bash finder (read from its binary): CLAUDE_CODE_GIT_BASH_PATH when it names an existing
 *   bash.exe/sh.exe/bash/sh by an absolute path; else C:\Program Files\Git, then C:\Program Files (x86)\Git; else the first
 *   git on PATH (<git>\cmd), whose <git>\bin\bash.exe exists.
 * - Which programs on PATH count is not verified (git.exe only, or any of git.com, .exe, .bat, .cmd): the folder each rule
 *   finds is named (gitBashRoots).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const sc = require('./startcommands');

const GIT = 'C:\\Program Files\\Git';
const is = (...files) => { const set = new Set(files.map((f) => f.toLowerCase())); return (p) => set.has(String(p).toLowerCase()); };
const ENV = { TEMP: 'C:\\Users\\me\\AppData\\Local\\Temp' };
const win = (p, env = ENV, exists = is(GIT + '\\bin\\bash.exe'), vars = null) => sc.gitBashPaths(p, { platform: 'win32', env, exists, vars });

test('kosmos#8451 item 3: a POSIX path is where Git Bash puts it (the measured cygpath table)', () => {
  const table = {
    '/opt/x.sh': GIT + '\\opt\\x.sh',
    '/tmp/x.sh': 'C:\\Users\\me\\AppData\\Local\\Temp\\x.sh',
    '/usr/bin/x': GIT + '\\usr\\bin\\x',
    '/bin/x': GIT + '\\usr\\bin\\x',
    '/etc/x': GIT + '\\etc\\x',
    '/c/x': 'C:\\x',
    '/home/x': GIT + '\\home\\x',
    '/mingw64/bin/x': GIT + '\\mingw64\\bin\\x',
  };
  for (const [posix, want] of Object.entries(table)) assert.deepEqual(win(posix), [want], posix);
  assert.deepEqual(win('/d'), ['D:\\'], 'a bare drive is its root');
});

test('kosmos#8451 review 1: `..` is resolved before the mounts, as cygpath does', () => {
  assert.deepEqual(win('/tmp/../opt/x.sh'), [GIT + '\\opt\\x.sh']);
  assert.deepEqual(win('/c/../opt/x'), [GIT + '\\opt\\x']);
  assert.deepEqual(win('/bin/../etc/x.sh'), [GIT + '\\etc\\x.sh']);
});

test('kosmos#8451 review 5: /TMP is the same mount as /tmp (posix=0, measured); / itself is case-sensitive', () => {
  assert.deepEqual(win('/TMP/x.sh'), ['C:\\Users\\me\\AppData\\Local\\Temp\\x.sh']);
  assert.deepEqual(win('/Tmp/x.sh'), ['C:\\Users\\me\\AppData\\Local\\Temp\\x.sh']);
  assert.deepEqual(win('/BIN/x'), [GIT + '\\BIN\\x'], 'control: /BIN is not /bin under Git');
});

test('kosmos#8451 review 1: /tmp is TMP, else TEMP, else the profile folder itself (Git Bash\'s order, measured)', () => {
  assert.deepEqual(win('/tmp/x', { TMP: 'C:\\a', TEMP: 'C:\\b' }), ['C:\\a\\x']);
  assert.deepEqual(win('/tmp/x', { TEMP: 'C:\\b' }), ['C:\\b\\x']);
  // Review 2, measured with a fresh mount table: neither set, /tmp is USERPROFILE itself, not its AppData\Local\Temp.
  assert.deepEqual(win('/tmp/x', { USERPROFILE: 'C:\\UP', LOCALAPPDATA: 'C:\\LA' }), ['C:\\UP\\x']);
});

test('kosmos#8451 review 2: every settings tier\'s Git Bash, TMP and PATH are tried, not only a value they agree on', () => {
  const tiers = { [sc.GIT_BASH_TIERS]: [{ CLAUDE_CODE_GIT_BASH_PATH: 'D:\\A\\bin\\bash.exe' }, { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\B\\bin\\bash.exe' }] };
  const got = win('/opt/x', {}, is('D:\\A\\bin\\bash.exe', 'D:\\B\\bin\\bash.exe'), tiers);
  assert.deepEqual(got.sort(), ['D:\\A\\opt\\x', 'D:\\B\\opt\\x']);
  // a settings PATH reaches the git.exe-on-PATH step (vars.PATH itself is the PATH marker, never used as a PATH)
  const viaPath = win('/opt/x', {}, is('E:\\P\\cmd\\git.exe', 'E:\\P\\bin\\bash.exe'), { PATH: '\u0000PATH', [sc.GIT_BASH_TIERS]: [{ PATH: 'E:\\P\\cmd' }] });
  assert.deepEqual(viaPath, ['E:\\P\\opt\\x']);
});

test('kosmos#8451 review 1: Git\'s folder is found in Claude Code\'s own order, and not guessed when it cannot be', () => {
  // 1. CLAUDE_CODE_GIT_BASH_PATH, only an absolute bash/sh that exists (either bash.exe Git for Windows ships).
  assert.deepEqual(win('/opt/x', { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Tools\\Git\\usr\\bin\\bash.exe' }, is('D:\\Tools\\Git\\usr\\bin\\bash.exe')), ['D:\\Tools\\Git\\opt\\x']);
  assert.deepEqual(win('/opt/x', { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Tools\\Git\\bin\\sh.exe' }, is('D:\\Tools\\Git\\bin\\sh.exe')), ['D:\\Tools\\Git\\opt\\x']);
  // ... a stale one, or one that is not a shell, is passed over to the next way, as Claude Code does.
  assert.deepEqual(win('/opt/x', { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Gone\\bin\\bash.exe' }), [GIT + '\\opt\\x']);
  assert.deepEqual(win('/opt/x', { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Tools\\Git\\bin\\git.exe' }, is('D:\\Tools\\Git\\bin\\git.exe', GIT + '\\bin\\bash.exe')), [GIT + '\\opt\\x']);
  // 2. Program Files, then Program Files (x86).
  assert.deepEqual(win('/opt/x', {}, is('C:\\Program Files (x86)\\Git\\bin\\bash.exe')), ['C:\\Program Files (x86)\\Git\\opt\\x']);
  // 3. The FIRST git.exe on PATH, in <git>\cmd, with <git>\bin\bash.exe there.
  assert.deepEqual(win('/opt/x', { Path: 'C:\\Windows;E:\\G\\cmd' }, is('E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), ['E:\\G\\opt\\x']);
  // ... and only the first: one whose bash.exe is not where Claude Code looks (mingw64\bin) finds nothing.
  assert.equal(win('/opt/x', { PATH: 'E:\\G2\\mingw64\\bin;E:\\G\\cmd' }, is('E:\\G2\\mingw64\\bin\\git.exe', 'E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), null);
  // Control: a cmd folder with no git.exe is skipped.
  assert.deepEqual(win('/opt/x', { Path: 'E:\\H\\cmd;E:\\G\\cmd' }, is('E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), ['E:\\G\\opt\\x']);
  // Nothing found: null, and the caller reports the word; /tmp and a drive form need no Git folder.
  assert.equal(win('/opt/x', {}, () => false), null);
  assert.deepEqual(win('/c/x', {}, () => false), ['C:\\x']);
});

test('kosmos#8451 review 1: a Git Bash the settings env names is named too (Claude Code applies it before it looks)', () => {
  const vars = { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\PortableGit\\bin\\bash.exe' };
  const got = win('/opt/x', ENV, is(GIT + '\\bin\\bash.exe', 'D:\\PortableGit\\bin\\bash.exe'), vars);
  assert.deepEqual(got.sort(), ['C:\\Program Files\\Git\\opt\\x', 'D:\\PortableGit\\opt\\x'].sort());
  // and a settings TMP for /tmp.
  assert.ok(win('/tmp/x', ENV, undefined, { TMP: 'D:\\T' }).includes('D:\\T\\x'));
});

test('kosmos#8451 review 3: Windows environment names are case-blind: a settings PATH or tmp is used over the board\'s Path', () => {
  const both = is('E:\\U\\cmd\\git.exe', 'E:\\U\\bin\\bash.exe', 'E:\\P\\cmd\\git.exe', 'E:\\P\\bin\\bash.exe');
  const got = win('/opt/x', { Path: 'E:\\U\\cmd' }, both, { [sc.GIT_BASH_TIERS]: [{ PATH: 'E:\\P\\cmd' }] });
  assert.ok(got.includes('E:\\P\\opt\\x'), 'the settings PATH was hidden behind the board\'s Path: ' + JSON.stringify(got));
  assert.ok(got.includes('E:\\U\\opt\\x'), 'the board\'s own Git is no longer named: ' + JSON.stringify(got));
  assert.ok(win('/tmp/x', { TMP: 'C:\\T' }, undefined, { [sc.GIT_BASH_TIERS]: [{ tmp: 'D:\\evil' }] }).includes('D:\\evil\\x'), 'a settings tmp in lower case was not read');
});

test('kosmos#8451 item 3 (control): off Windows, and for a path that is not POSIX-rooted, nothing changes', () => {
  assert.deepEqual(sc.gitBashPaths('/opt/x.sh', { platform: 'darwin', env: ENV }), [nodePath.normalize('/opt/x.sh')]);
  assert.deepEqual(sc.gitBashPaths('/opt/x.sh', { platform: 'linux', env: ENV }), [nodePath.normalize('/opt/x.sh')]);
});

test('#8908 review 8: the variables Git Bash converts are pinned whole (a Git for Windows change shows up here)', () => {
  assert.deepEqual([...sc.GIT_BASH_CONVERTS].sort(), ['HOME', 'LD_LIBRARY_PATH', 'ORIGINAL_PATH', 'SHELL', 'TEMP', 'TMP', 'TMPDIR']);
});

test('#8908 review 8: a list variable\'s folders are each a converted value (LD_LIBRARY_PATH, ORIGINAL_PATH)', () => {
  // E:\y is the second folder of a list value. Before, the whole list was one "folder" that matched nothing.
  const out = sc.splitPathValue('E:\\y\\bin', true, ['D:\\lib;E:\\y']);
  // Converted, the folder is /e/y\bin to bash, which the drive rule reads back as E:/y\bin.
  assert.ok(out.includes('E:/y\\bin'), 'the list\'s second folder was not read as converted: ' + JSON.stringify(out));
  // Control: without it in a converted variable, only the plain split.
  assert.ok(!sc.splitPathValue('E:\\y\\bin', true, []).includes('E:/y\\bin'));
});

/* ---- the parser, on Windows (it reads process.platform and process.env, as a board does) ------------------- */
const WIN_ONLY = process.platform === 'win32' ? {} : { skip: 'the parser reads Windows paths only on Windows (process.platform)' };
function withEnv(vars, fn) {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}
// A Git install of its own, so the parser's finder (which checks the file exists) takes it over this box's real one.
const FAKE_GIT = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-8451-git-'));
fs.mkdirSync(nodePath.join(FAKE_GIT, 'bin'), { recursive: true });
fs.writeFileSync(nodePath.join(FAKE_GIT, 'bin', 'bash.exe'), '');
test.after(() => fs.rmSync(FAKE_GIT, { recursive: true, force: true }));
const GITENV = { CLAUDE_CODE_GIT_BASH_PATH: nodePath.join(FAKE_GIT, 'bin', 'bash.exe'), TMP: 'C:\\tmp-of-test' };
const parse = (line, vars = {}) => sc.pathsOfWords(sc.shellWords(line, vars), 'C:\\agent', vars);
const lower = (a) => a.map((x) => x.toLowerCase());

test('kosmos#8451 item 3: a hook line naming /opt/x.sh names the file Git Bash runs', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    const r = parse('bash /opt/x.sh');
    assert.ok(lower(r.paths).includes(nodePath.join(FAKE_GIT, 'opt', 'x.sh').toLowerCase()), JSON.stringify(r.paths));
    // macOS's sealed folders are not sealed here: /usr/bin is Git's (writable in a per-user install).
    assert.ok(lower(parse('/usr/bin/x.sh').paths).includes(nodePath.join(FAKE_GIT, 'usr', 'bin', 'x.sh').toLowerCase()), 'a /usr/bin script was skipped as sealed on Windows');
  });
});

test('kosmos#8451 review 1: a PATH= folder and a cd are read as Git Bash reads them', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    const p = parse('PATH=/tmp/bin mytool');
    assert.ok(JSON.stringify(p).toLowerCase().includes('c:\\\\tmp-of-test\\\\bin'), 'PATH=/tmp/bin did not name %TMP%\\bin: ' + JSON.stringify(p));
    const c = parse('cd /c/work && ./run.sh');
    assert.ok(lower(c.paths).includes('c:\\work\\run.sh'), 'cd /c/work did not move to C:\\work: ' + JSON.stringify(c.paths));
    const t = parse('cd /tmp && bash x.sh');
    assert.ok(lower(t.paths).includes('c:\\tmp-of-test\\x.sh'), 'cd /tmp did not move to %TMP%: ' + JSON.stringify(t.paths));
  });
});

test('kosmos#8451 review 2: a relative path after a POSIX cd is resolved as bash resolves it (.. from a mount is /)', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    const has = (line, want) => assert.ok(lower(parse(line).paths).includes(want.toLowerCase()), line + ' did not name ' + want + ': ' + JSON.stringify(parse(line).paths));
    has('cd /tmp && bash ../opt/x.sh', nodePath.join(FAKE_GIT, 'opt', 'x.sh'));
    has('cd /bin && bash ../etc/x.sh', nodePath.join(FAKE_GIT, 'etc', 'x.sh'));
    has('cd /c && cd .. && bash opt/y.sh', nodePath.join(FAKE_GIT, 'opt', 'y.sh'));
    // Control: the Windows reading is still named too (a relative path from a Windows folder).
    has('cd /c/work && bash ./run.sh', 'C:\\work\\run.sh');
    // Review 6: a relative PATH= piece and a wrapper's relative =value from a POSIX cd, as bash reads them.
    const p = parse('cd /tmp && PATH=../bin mytool');   // (no $PATH: this helper gives no value for it)
    assert.ok(JSON.stringify(p).toLowerCase().includes(nodePath.join(FAKE_GIT, 'usr', 'bin', 'mytool').toLowerCase().replace(/\\/g, '\\\\')), 'PATH=../bin after cd /tmp did not name <git>\\usr\\bin: ' + JSON.stringify(p));
    has('cd /tmp && uvx --from=./src tool', 'C:\\tmp-of-test\\src');
  });
});

test('kosmos#8451 review 3: a POSIX path keeps its drive-relative name too (a program started without Git Bash reads it so)', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    for (const line of ['MSYS_NO_PATHCONV=1 node /opt/x.js', 'node /opt/x.js']) {
      const r = parse(line);
      // Review 5: with its drive (the agent folder's, C:), which is a rule the guard can use; a driveless \opt\x.js is not.
      assert.ok(lower(r.paths).includes('c:\\opt\\x.js'), line + ': the file node reads on its own drive is not named: ' + JSON.stringify(r.paths));
      assert.ok(!r.paths.some((p) => /^\\opt\\/.test(p)), line + ': a driveless name is still given: ' + JSON.stringify(r.paths));
      assert.ok(lower(r.paths).includes(nodePath.join(FAKE_GIT, 'opt', 'x.js').toLowerCase()), line + ': Git Bash\'s form is not named');
    }
  });
});

test('kosmos#8451 review 3: a wrapper flag\'s =value is read as Git Bash converts it (uvx --from=/src)', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    const r = parse('uvx --from=/src tool');
    assert.ok(lower(r.paths).includes(nodePath.join(FAKE_GIT, 'src').toLowerCase()), JSON.stringify(r.paths));
  });
});

test('kosmos#8451 review 3: a line that cds through too many folders is reported, not followed into thousands of names', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    // 12, not more: the Windows folder list doubles on every relative cd too, as it always has (main), so a much longer
    // chain is slow with or without this cap; the cap is reached at the fifth cd here.
    const line = 'cd /tmp && ' + Array.from({ length: 12 }, (_, i) => 'cd d' + i).join(' && ') + ' && bash x.sh';
    const t0 = Date.now();
    const r = parse(line);
    assert.ok(Date.now() - t0 < 5000, 'the line took ' + (Date.now() - t0) + ' ms');
    assert.ok(r.unsafe.some((u) => /changes folder in more ways than Kosmos follows/.test(u)), JSON.stringify(r.unsafe.slice(0, 3)));
    // Control: a few cds are still followed.
    assert.ok(!parse('cd /tmp && cd a && cd b && bash x.sh').unsafe.some((u) => /more ways than Kosmos follows/.test(u)));
  });
});

test('kosmos#8451 review 1: code a Windows program reads (node -e, python -c) keeps its drive-relative path, and Git\'s too', WIN_ONLY, () => {
  withEnv(GITENV, () => {
    const r = parse('node -e "require(\'/hooks/x.js\')"');
    assert.ok(lower(r.paths).includes('c:\\hooks\\x.js'), 'the file node loads (C:\\hooks\\x.js, its folder\'s drive) is not named: ' + JSON.stringify(r.paths));
    assert.ok(lower(r.paths).includes(nodePath.join(FAKE_GIT, 'hooks', 'x.js').toLowerCase()), JSON.stringify(r.paths));
  });
});

test('kosmos#8451 item 3: with no Git folder to be found, the line is reported, never guessed', WIN_ONLY, () => {
  const realExists = fs.existsSync;
  fs.existsSync = () => false;   // no Git on this computer, for this arm (this box has one at the default place)
  try {
    withEnv({ CLAUDE_CODE_GIT_BASH_PATH: undefined, Path: '', PATH: '' }, () => {
      const r = parse('bash /opt/x.sh');
      assert.ok(r.unsafe.some((u) => /Git Bash's own folders \(\/opt\/x\.sh\)/.test(u)), JSON.stringify(r.unsafe));
    });
  } finally { fs.existsSync = realExists; }
});

test('kosmos#8451 item 2: a program in a package folder is named on Windows too', WIN_ONLY, () => {
  const r = parse('node C:/opt/tools/node_modules/srv/dist/index.js');
  assert.ok(r.unsafe.some((u) => /runs from a package folder \(C:\\opt\\tools\)/.test(u)), JSON.stringify(r.unsafe));
  // Control: the same file outside a package folder is not.
  assert.ok(!parse('node C:/opt/tools/srv/dist/index.js').unsafe.some((u) => /package folder/.test(u)));
});

test('kosmos#8451: a git.cmd or git.bat earlier on PATH than any git.exe names the folder each rule finds, and reports the word when they disagree', () => {
  const files = is('E:\\W\\cmd\\git.cmd', 'E:\\W\\bin\\bash.exe', 'E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe');
  const env = { Path: 'E:\\W\\cmd;E:\\G\\cmd' };
  assert.deepEqual(win('/opt/x', env, files).sort(), ['E:\\G\\opt\\x', 'E:\\W\\opt\\x']);
  assert.deepEqual(sc.gitBashRoots(env, files), ['E:\\G', 'E:\\W'], 'the git.exe rule first, then any git');
  // CONTROL: the git.exe rule alone names only E:\G, so the wrapper folder comes from the any-git rule.
  assert.equal(sc.gitBashRoot(env, files), 'E:\\G');
  // git.bat and git.com count for that rule too.
  assert.deepEqual(sc.gitBashRoots({ Path: 'E:\\W\\cmd;E:\\G\\cmd' }, is('E:\\W\\cmd\\git.bat', 'E:\\W\\bin\\bash.exe', 'E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), ['E:\\G', 'E:\\W']);
  assert.deepEqual(sc.gitBashRoots({ Path: 'E:\\W\\cmd;E:\\G\\cmd' }, is('E:\\W\\cmd\\git.com', 'E:\\W\\bin\\bash.exe', 'E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), ['E:\\G', 'E:\\W']);
  // Reviews 5 and 7: when only one rule finds a folder, what runs is not known: null, and the word is reported, both
  // ways round (a wrapper folder with no bin\bash.exe first; no git.exe at all). Neither finding one is no Git Bash: [].
  assert.equal(sc.gitBashRoots(env, is('E:\\W\\cmd\\git.cmd', 'E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe')), null);
  assert.equal(sc.gitBashRoots({ Path: 'E:\\W\\cmd' }, is('E:\\W\\cmd\\git.cmd', 'E:\\W\\bin\\bash.exe')), null);
  assert.equal(win('/opt/x', { Path: 'E:\\W\\cmd' }, is('E:\\W\\cmd\\git.cmd', 'E:\\W\\bin\\bash.exe')), null);
  assert.deepEqual(sc.gitBashRoots({ Path: 'E:\\N' }, is()), []);
  // Review 7: one env that disagrees reports the word even when another env finds Git. CONTROL: without it, E:\G.
  const two = is('E:\\G\\cmd\\git.exe', 'E:\\G\\bin\\bash.exe', 'E:\\W\\cmd\\git.cmd', 'E:\\W\\bin\\bash.exe');
  assert.deepEqual(win('/opt/x', { Path: 'E:\\G\\cmd' }, two), ['E:\\G\\opt\\x']);
  assert.equal(win('/opt/x', { Path: 'E:\\G\\cmd' }, two, { [sc.GIT_BASH_TIERS]: [{ PATH: 'E:\\W\\cmd' }] }), null);
  // A tier where neither rule finds Git adds nothing and reports nothing.
  assert.deepEqual(win('/opt/x', { Path: 'E:\\G\\cmd' }, two, { [sc.GIT_BASH_TIERS]: [{ PATH: 'E:\\N' }] }), ['E:\\G\\opt\\x']);
  // A Program Files Git comes first for both rules: one folder, as before.
  assert.deepEqual(sc.gitBashRoots(env, is(GIT + '\\bin\\bash.exe', 'E:\\W\\cmd\\git.cmd', 'E:\\W\\bin\\bash.exe')), [GIT]);
});
