'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9278 step 3: the leftover-process checks and stops on Windows. Git Bash's ps cannot list Windows processes,
 * so tools/lib/test-leak-guard.sh (leak_process_check, #4273; leak_process_stop_root, #8890) and tools/run-tests.sh
 * (rt_stop_own_node, #9159) read them through one Windows snapshot joined with Git Bash's /proc there. The join, the
 * root matcher and the platform check are pure and run everywhere, on the shapes measured on GitHub's Windows runner
 * (run 46196896505). The arms that leave real processes behind and stop them run on Windows only, on the Windows CI job
 * (ALSO_ROOT in tools/windows-tests.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const LIB = path.join(__dirname, 'tools', 'lib', 'test-leak-guard.sh');
const RUNNER = path.join(__dirname, 'tools', 'run-tests.sh');
const SRC = fs.readFileSync(RUNNER, 'utf8');
const WIN = process.platform === 'win32';
const BASH = spawnSync('bash', ['--version']).status === 0;
const NO_BASH = !BASH && 'no bash';
const SKIP_OFF_WIN_EARLY = !WIN && 'a real Windows process';

/* Runs <body> in bash with the library sourced; extra env goes in through the environment, never the script text. */
function lib(body, env = {}) {
  const libPath = WIN ? LIB.replace(/\\/g, '/') : LIB;
  return spawnSync('bash', ['-c', '. "$LEAK_LIB"\n' + body], { encoding: 'utf8', env: { ...process.env, LEAK_LIB: libPath, ...env }, timeout: 120000 });
}

/* The shapes measured on the runner (runs 46196896505 and 46199286902). In /proc: this shell (msys 938, Windows 6376),
   its msys parent, and the Git Bash processes; in the snapshot, each Windows process. A Git Bash process that runs a
   program has a bash "stub" as its Windows parent, which is not in /proc; the stub's parent is what tells whether
   something still owns it. Shapes: an orphan from an exited subshell; a live child of this shell; a Git Bash process
   this run's own node started through bash (msys parent 1, its native parent alive); one whose native parent exited;
   a native process whose parent is gone; a native child of this run's node; a parent pid reused by a newer process;
   and, the case the stops must never touch, a Git Bash process ANOTHER live program started (an agent's shell running
   tail -f on a log in the root), with and without a stub. */
const JOIN_IN = [
  'M 937 1 8540',
  'M 938 937 6376',
  'M 944 1 6708',
  'M 945 938 8764',
  'M 946 938 9844',
  'M 948 1 2440',
  'M 949 1 1312',
  'M 950 1 5100',
  'M 951 1 5300',
  'W 6376 8540 9 100 "C:\\Git\\usr\\bin\\bash.exe" tools/run-tests.sh',
  'W 9188 9872 5 150 "C:\\Git\\usr\\bin\\bash.exe" tools/run-tests.sh',
  'W 6708 9188 5 160 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js --orphanA',
  'W 8892 6376 5 155 "C:\\Git\\usr\\bin\\bash.exe" tools/run-tests.sh',
  'W 8764 8892 5 170 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js --childA',
  'W 9896 6376 5 158 "C:\\Git\\usr\\bin\\bash.exe" tools/run-tests.sh',
  'W 9844 9896 5 165 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/keeper.js',
  'W 8076 9844 5 175 bash -c "exec node \\"C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js\\" --nativelive"',
  'W 2440 8076 5 180 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js --nativelive',
  'W 8952 9392 5 176 bash -c "exec node \\"C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js\\" --nativegone"',
  'W 1312 8952 5 181 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/stub.js --nativegone',
  'W 7777 892 5 190 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt938\\stub.js --grand',
  'W 7000 8764 3 300 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt938\\server.js',
  'W 6000 1 1 500 C:\\other.exe',
  'W 7100 6000 3 400 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt938\\late.js',
  'W 5000 4 50 50 "C:\\Program Files\\Claude\\claude.exe"',
  'W 5100 5000 4 60 bash -c "tail -f /tmp/kt938/log"',
  'W 5200 5000 4 61 bash -c "exec node /tmp/kt938/x.js"',
  'W 5300 5200 4 62 C:\\node.exe /tmp/kt938/x.js',
  // A process OLDER than its recorded parent 8764 (this run's child): that pid was reused, so it is not this run's.
  'W 4000 8764 3 120 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/old.js',
  // Another installation's live shell (never in this /proc), whose own parent has exited, and a process under it.
  'W 3000 2999 9 40 "C:\\msys64\\usr\\bin\\bash.exe" -l',
  'W 3001 3000 9 41 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt938/tailer.js',
].join('\n') + '\n';

function joinRows(input = JOIN_IN) {
  const r = spawnSync('bash', ['-c', '. "$LEAK_LIB"; leak_win_join 938'], { input, encoding: 'utf8', env: { ...process.env, LEAK_LIB: WIN ? LIB.replace(/\\/g, '/') : LIB } });
  assert.equal(r.status, 0, r.stderr);
  const rows = {};
  for (const l of r.stdout.split('\n').filter(Boolean)) {
    const [pid, orphan, mine] = l.split('\t');
    rows[pid] = orphan + mine;
  }
  return rows;
}

test('#9278: the join marks each measured shape orphaned and this run\'s own as Windows shows it', { skip: NO_BASH }, () => {
  const rows = joinRows();
  assert.equal(rows['6708'], '10', 'an orphan from an exited subshell: its stub\'s parent is gone');
  assert.equal(rows['8764'], '01', 'a live child of the shell is its own and not orphaned');
  assert.equal(rows['2440'], '01', 'a Git Bash process this run\'s node started through bash is this run\'s, though its msys parent is 1');
  assert.equal(rows['1312'], '10', 'a Git Bash process whose native parent exited is orphaned');
  assert.equal(rows['7777'], '10', 'a native process whose parent is gone from the snapshot is orphaned');
  assert.equal(rows['7000'], '01', 'a native child of the shell\'s own node is the shell\'s own');
  assert.equal(rows['7100'], '10', 'a parent pid held by a NEWER process is a reused pid: orphaned');
  assert.equal(rows['6376'], undefined, 'the shell itself is never listed');
});

test('#9278: a Git Bash process another live program started is neither orphaned nor this run\'s, stub or no stub', { skip: NO_BASH }, () => {
  const rows = joinRows();
  assert.equal(rows['5100'], '00', 'msys parent 1 under a live claude.exe: the stops must never touch it');
  assert.equal(rows['5300'], '00', 'the same through a stub');
  assert.equal(rows['3001'], '00', 'under another installation\'s live bash: that bash is an owner, not a stub, though it is not in /proc');
});

test('#9278: a process older than its recorded parent is not this run\'s, though that pid is this run\'s now', { skip: NO_BASH }, () => {
  assert.equal(joinRows()['4000'], '10', 'a reused parent pid must not make a foreign process this run\'s');
});

test('#9278 CONTROL: with the foreign program gone, the same two rows ARE orphans (so the arm above can fail)', { skip: NO_BASH }, () => {
  const rows = joinRows(JOIN_IN.split('\n').filter((l) => !l.startsWith('W 5000 ')).join('\n'));
  assert.equal(rows['5100'], '10');
  assert.equal(rows['5300'], '10');
});

test('#9278 CONTROL: with the orphan\'s msys parent alive, the same row is not orphaned', { skip: NO_BASH }, () => {
  const rows = joinRows(JOIN_IN.replace('M 944 1 6708', 'M 944 938 6708'));
  assert.equal(rows['6708'], '01', 'an msys process with a live msys parent is never an orphan');
});

const FORMS = ['/tmp/kt484', 'c:/users/runner~1/appdata/local/temp/kt484', 'c:\\users\\runner~1\\appdata\\local\\temp\\kt484', 'c:/users/runneradmin/appdata/local/temp/kt484'].join('\n');
function names(text) {
  return lib('leak_names_root_win "$T" "$F"', { T: text, F: FORMS }).status === 0;
}

test('#9278: the Windows root matcher takes each measured spelling, case-blind, with a backslash as a boundary', { skip: NO_BASH }, () => {
  assert.ok(names('C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js --orphan'), 'Git Bash\'s mixed form');
  assert.ok(names('C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484\\stub.js'), 'node\'s Windows form');
  assert.ok(names('node --dir=C:/Users/runneradmin/AppData/Local/Temp/kt484'), 'the long name, at the end after =');
  assert.ok(names('node "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484" x'), 'a quoted path');
  assert.ok(names('bash /tmp/kt484/x.sh'), 'the msys form');
  assert.ok(names('x\t/tmp/kt484/y'), 'after a tab');
  assert.ok(names('node --import file:///C:/Users/RUNNER~1/AppData/Local/Temp/kt484/x.mjs'), 'a drive form in a file:/// URL');
  assert.ok(names('node x.js NODE_PATH=a;C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484;b'), 'a drive form in a ; list');
  assert.ok(names('node ' + 'a'.repeat(40000) + ' C:/Users/RUNNER~1/AppData/Local/Temp/kt484/x.js'), 'a command line longer than one environment variable holds');
});

test('#9278 CONTROL: a sibling root, another folder and no root at all are not this root', { skip: NO_BASH }, () => {
  assert.ok(!names('C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt4841/stub.js'), 'kt4841 is not kt484');
  assert.ok(!names('C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt48/stub.js'), 'kt48 is not kt484');
  assert.ok(!names('C:\\node.exe C:\\elsewhere\\stub.js'), 'a command line with no root');
  assert.ok(!names('C:\\node.exe C:/agents/b/tmp/kt484/stub.js'), 'another TMPDIR\'s kt484 is not this /tmp/kt484');
  assert.ok(!names('x file:///agents/b/tmp/kt484/y'), 'a / before the msys form is still a longer path, not this root');
  assert.ok(!names('node D:/tmp/kt484/x.js'), 'a drive letter and : before /tmp/kt484 is another folder, not this root');
  assert.ok(!names('x C:/Users/RUNNER~1/AppData/Local/Temp/kt484backup/stub.js'), 'a longer name that starts with the root');
});

test('#9278: the library\'s Windows snapshot query is the watchdog\'s, character for character', () => {
  const q = (txt, fn) => { const i = txt.indexOf('\n' + fn + '() {'); const b = txt.slice(i, txt.indexOf('\n}\n', i)); const m = b.match(/powershell -NoProfile -NonInteractive -Command '([^']+)'/); assert.ok(m, fn + ' has no powershell query'); return m[1]; };
  assert.equal(q(fs.readFileSync(LIB, 'utf8'), 'leak_win_snap'), q(SRC, 'rt_wd_snap_win'), 'the two Windows snapshot queries differ');
});

test('#9278: both Windows snapshot queries flatten line breaks inside a command line', () => {
  for (const [txt, fn] of [[fs.readFileSync(LIB, 'utf8'), 'leak_win_snap'], [SRC, 'rt_wd_snap_win']]) {
    const i = txt.indexOf('\n' + fn + '() {'); const body = txt.slice(i, txt.indexOf('\n}\n', i));
    assert.ok(body.includes('($_.CommandLine -replace "[\\r\\n]+", " ")'), fn + ' does not flatten line breaks in the command line');
  }
});

test('#9278: on Windows a command line holding a line break is one row, and cannot pose as another', { skip: SKIP_OFF_WIN_EARLY }, () => {
  const r = lib([
    'node -e "$JS" >/dev/null 2>&1 & N=$!',
    'sleep 2; SN="$(leak_win_snap)"',
    'echo "posed=$(printf "%s\\n" "$SN" | grep -c "^987654321 " || true)"',
    'echo "one=$(printf "%s\\n" "$SN" | grep -c -F -- "winleak9278-nl-marker 987654321 1 1 1" || true)"',
    'W="$(cat /proc/$N/winpid 2>/dev/null)"; [ -n "$W" ] && taskkill //F //PID "$W" >/dev/null 2>&1; true',
  ].join('\n'), { JS: 'setInterval(() => {}, 1000) // winleak9278-nl-marker\n987654321 1 1 1 C:/x/kt1/y.js' });
  assert.match(r.stdout, /posed=0/, 'a line inside a command line became a row: ' + r.stdout + r.stderr);
  // At least one row (2 on the runner, run 46203249869; which process the second is was not measured), each carrying
  // the flattened text whole; what must never happen is the fake row above.
  assert.match(r.stdout, /one=[1-9]/, 'no row carries the command line with its line break flattened: ' + r.stdout + r.stderr);
});

test('#9278: an empty Windows snapshot says the check did not run, and does not fail the run', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-empty-'));
  const r = lib('leak_process_check_win "$R"; echo "rc=$?"; leak_process_stop_root_win "$R"; echo "rc=$?"', { R: dir, PATH: '/usr/bin:/bin' });
  assert.match(r.stdout, /rc=0\nrc=0/, r.stdout + r.stderr);
  assert.match(r.stderr, /snapshot came back empty, so the leftover-process check did not run/);
  assert.match(r.stderr, /snapshot came back empty, so this run's leftover processes were not stopped/);
});

test('#9278 CONTROL: with a snapshot that has rows, neither check says it did not run', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-full-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-ps-'));
  fs.writeFileSync(path.join(bin, 'powershell'), '#!/bin/sh\necho "1 0 9 9 C:\\\\idle.exe"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });   // the Mac has none; Git Bash ships coreutils'
  const r = lib('leak_process_check_win "$R"; echo "rc=$?"; leak_process_stop_root_win "$R"; echo "rc=$?"', { R: dir, PATH: bin + ':/usr/bin:/bin' });
  assert.match(r.stdout, /rc=0\nrc=0/, r.stdout + r.stderr);
  assert.doesNotMatch(r.stderr, /came back empty/, r.stderr);
});

/* A stand-in powershell that prints one orphan naming <root> on its first call, and on later calls that row again
   (KEEP=1) or nothing (the second snapshot coming back empty). With the Mac's lack of /proc it reads as a native
   process whose parent is gone. timeout is stood in too: the Mac has none. */
function fakeSnap(root, keep, taskkill) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-ps2-'));
  if (taskkill) fs.writeFileSync(path.join(bin, 'taskkill'), '#!/bin/sh\necho "$@" >> "' + path.join(bin, 'killed') + '"\nexit 0\n', { mode: 0o755 });
  const n = path.join(bin, 'n');
  fs.writeFileSync(path.join(bin, 'powershell'), '#!/bin/sh\nc=$(cat "' + n + '" 2>/dev/null || echo 0); echo $((c + 1)) > "' + n + '"\n'
    + 'if [ "$c" = 0 ] || [ "' + (keep ? 1 : 0) + '" = 1 ]; then printf \'%s\\n\' "4242 99999 9 9 C:\\\\node.exe ' + root + '/stub.js"; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
  return bin;
}

test('#9278 CONTROL: when the second snapshot still shows the orphan, the end-of-run stop stops it and names it', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-2nd-'));
  const bin = fakeSnap(dir, true, true);
  const r = lib('leak_process_stop_root_win "$R"; echo "rc=$?"', { R: dir, PATH: bin + ':/usr/bin:/bin' });
  assert.match(r.stdout, /^run-tests: stopped process 4242 this run left running: C:\\node\.exe \(#8890\)$/m, r.stdout + r.stderr);
  assert.match(r.stdout, /rc=0/);
  assert.equal(fs.readFileSync(path.join(bin, 'killed'), 'utf8').trim(), '//F //PID 4242', 'taskkill was not called once, on that pid');
  assert.doesNotMatch(r.stderr, /second look/, r.stderr);
});

test('#9278: a second snapshot that comes back empty is said, for the check and for the end-of-run stop', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-2nd-'));
  for (const [fn, said] of [['leak_process_check_win', /second look, so the leftover processes the first one saw were not judged/], ['leak_process_stop_root_win', /second look, so this run's leftover processes were not stopped/]]) {
    const r = lib(fn + ' "$R"; echo "rc=$?"', { R: dir, PATH: fakeSnap(dir, false) + ':/usr/bin:/bin' });
    assert.match(r.stdout, /rc=0/, fn + ': ' + r.stdout + r.stderr);
    assert.match(r.stderr, said, fn + ' did not say it: ' + r.stderr);
  }
});

test('#9278 CONTROL: when the second snapshot still shows the orphan, it is acted on and nothing is said about an empty look', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-2nd-'));
  const r = lib('leak_process_check_win "$R"; echo "rc=$?"', { R: dir, PATH: fakeSnap(dir, true) + ':/usr/bin:/bin' });
  assert.doesNotMatch(r.stderr, /second look/, r.stderr);
  assert.match(r.stdout, /^process 4242: C:\\node\.exe \(taskkill could not stop it: \d+\)$/m, 'the orphan was not judged on the second look: ' + r.stdout);
  assert.match(r.stdout, /rc=1/, 'a leftover process seen twice must fail the check');
});

test('#9278: a snapshot line whose first four fields are not numbers is no row (a command line holding a newline)', { skip: NO_BASH || WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-nl-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-ps3-'));
  fs.writeFileSync(path.join(bin, 'powershell'), '#!/bin/sh\nprintf \'%s\\n\' "4242 x 9 9 C:\\\\node.exe ' + dir + '/stub.js"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
  const r = lib('leak_process_check_win "$R"; echo "rc=$?"', { R: dir, PATH: bin + ':/usr/bin:/bin' });
  assert.match(r.stdout, /rc=0/, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /process 4242/, 'a malformed line was judged as a row');
});

test('#9278: the root forms are lower case with no trailing slash, as given and as pwd -P reads them', { skip: NO_BASH }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-'));
  const given = WIN ? spawnSync('cygpath', ['-u', dir], { encoding: 'utf8' }).stdout.trim() : dir;
  const r = lib('leak_win_root_forms "$R/"', { R: given });
  assert.equal(r.status, 0, r.stderr);
  const forms = r.stdout.split('\n').filter(Boolean);
  assert.ok(forms.includes(given.toLowerCase()), 'the root as given is a form: ' + r.stdout);
  const real = spawnSync('bash', ['-c', 'cd "$R" && pwd -P'], { encoding: 'utf8', env: { ...process.env, R: given } }).stdout.trim();
  assert.ok(real && forms.includes(real.toLowerCase()), 'the root as pwd -P reads it is a form: ' + real + ' in ' + r.stdout);
  for (const f of forms) {
    assert.equal(f, f.toLowerCase(), 'a form is not lower case: ' + f);
    assert.ok(!/[\\/]$/.test(f), 'a form ends with a separator: ' + f);
  }
  assert.equal(new Set(forms).size, forms.length, 'a form is listed twice');
  if (WIN) assert.ok(forms.some((f) => /^[a-z]:\\/.test(f)) && forms.some((f) => /^[a-z]:\//.test(f)), 'Windows forms missing: ' + r.stdout);
});

test('#9278: the platform check is true only under a Windows uname', { skip: NO_BASH || WIN }, () => {
  const stub = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-uname-'));
  fs.writeFileSync(path.join(stub, 'uname'), '#!/bin/sh\necho MINGW64_NT-10.0-20348\n', { mode: 0o755 });
  const on = lib('leak_on_windows && echo yes || echo no', { PATH: stub + ':' + process.env.PATH });
  assert.equal(on.stdout.trim(), 'yes', 'a Git Bash uname did not read as Windows');
  const off = lib('leak_on_windows && echo yes || echo no');
  assert.equal(off.stdout.trim(), 'no', 'this Mac or Linux read as Windows');
});

test('#9278: the program named in a report is the first word, or the first quoted run', { skip: NO_BASH }, () => {
  assert.equal(lib('leak_win_prog "$C"', { C: '"C:\\Program Files\\Git\\bash.exe" x.sh' }).stdout, 'C:\\Program Files\\Git\\bash.exe');
  assert.equal(lib('leak_win_prog "$C"', { C: 'C:\\node.exe a b' }).stdout, 'C:\\node.exe');
});

test('#9278: each Mac process function hands over to its Windows twin first, and only there', () => {
  const L = fs.readFileSync(LIB, 'utf8');
  for (const [fn, twin] of [['leak_process_check', 'leak_process_check_win'], ['leak_process_stop_root', 'leak_process_stop_root_win']]) {
    const body = L.slice(L.indexOf('\n' + fn + '() {'), L.indexOf('\n}\n', L.indexOf('\n' + fn + '() {')));
    const hand = body.indexOf('if leak_on_windows; then ' + twin + ' "$root"; return $?; fi');
    assert.ok(hand > 0, fn + ' does not hand over to ' + twin);
    assert.ok(hand < body.indexOf('ps -Awwo'), fn + ' reads ps before it hands over');
  }
  const own = SRC.slice(SRC.indexOf('\nrt_stop_own_node() {'), SRC.indexOf('\n}\n', SRC.indexOf('\nrt_stop_own_node() {')));
  const hand = own.indexOf('if [ "$_RT_WIN" = 1 ]; then rt_stop_own_node_win; return 0; fi');
  assert.ok(hand > own.indexOf('[ "${KOSMOS_RT_STOP_OWN_NODE:-1}" = 0 ] && return 0'), 'the Windows stop must come after the test seam');
  assert.ok(hand < own.indexOf('ps -A -ww'), 'rt_stop_own_node reads ps before it hands over');
});

/* kosmos#9349: the own-node stop's tree (rt_own_node_tree), pure, on crafted snapshot rows: runners 100 and 200 (in
   the snapshot) and runner 300 (not in it). */
const TREE_IN = [
  // The grandchild (102) is listed BEFORE its parent (101), as a snapshot may list it, so one pass is not enough.
  '102 101 9 1020 C:\\node.exe server.js',
  '100 1 9 1000 C:\\node.exe --test a.test.js',
  '101 100 9 1010 C:\\node.exe a.test.js',
  '103 100 9 900 C:\\node.exe older.js',
  // A reused pid one level down: older than its recorded parent 101, which is itself a runner's child.
  '109 101 9 1005 C:\\node.exe reused-grandchild.js',
  '104 300 9 1100 C:\\node.exe orphan-of-missing.js',
  // The bad fields hold digits too (1a2, 9x, 12ab), so only an ANCHORED number check refuses them.
  '1a2 100 9 1030 C:\\node.exe junk.js',
  '105 999 9 1040 C:\\node.exe unrelated.js',
  '106 100 9x 1012 C:\\node.exe bad-seconds-column.js',
  // An age in seconds below 0 (a clock that moved back) is still a number: this child IS taken.
  '108 100 -1 1030 C:\\node.exe negative-seconds.js',
  '107 100 9 1000 C:\\node.exe same-tick.js',
  '200 1 9 1050 C:\\node.exe --test b.test.js',
  '201 200 9 1060 C:\\node.exe b.test.js',
  // Runner 400's own ticks are not a number, so it has no start to check a child against: neither it nor its older
  // "child" (a reused pid) may be taken.
  '400 1 9 12ab C:\\node.exe --test c.test.js',
  '401 400 9 900 C:\\node.exe c.test.js',
].join('\n') + '\n';
function tree(input) {
  const i = SRC.indexOf('\nrt_own_node_tree() {');
  const fn = SRC.slice(i, SRC.indexOf('\n}\n', i) + 3);
  // The runners carry a leading space: that is the caller's own shape ($ok).
  const r = spawnSync('bash', ['-c', fn + '\nrt_own_node_tree " 100 200 300 400"'], { input, encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split('\n').filter(Boolean).map((l) => l.split('\t')).sort((x, y) => x[0].localeCompare(y[0]));
}

test('#9349: the own-node tree takes a runner\'s children and grandchildren, and nothing else', { skip: NO_BASH }, () => {
  const rows = tree(TREE_IN);
  assert.deepEqual(rows.map((r) => r[0]), ['101', '102', '107', '108', '201'], 'each runner\'s tree (201 is runner 200\'s), and nothing under a runner whose ticks are not a number (401); a child started at its runner\'s tick (107) is taken; not a reused pid (103 under a runner, 109 under its child), a missing runner\'s child (104), a row whose pid (1a2) or seconds column (106) is not a number (a negative one, 108, is taken), or an unrelated process');
  assert.deepEqual(rows.find((r) => r[0] === '101'), ['101', '1010', 'C:\\node.exe a.test.js'], 'each row is pid, start ticks and command line, which the caller\'s second look reads');
});

test('#9349: rt_stop_own_node_win builds its tree with rt_own_node_tree, from its snapshot and its kept runners', () => {
  const i = SRC.indexOf('\nrt_stop_own_node_win() {');
  const body = SRC.slice(i, SRC.indexOf('\n}\n', i));
  assert.ok(body.includes('tree="$(printf \'%s\\n\' "$snap" | rt_own_node_tree "$ok")"'), 'the stop no longer feeds its snapshot and kept runners to rt_own_node_tree');
  assert.ok(!body.includes('awk -v roots'), 'a second copy of the tree awk is back inside the stop');
});

test('#9349 CONTROL: the same row started AFTER the runner is its child', { skip: NO_BASH }, () => {
  assert.deepEqual(tree(TREE_IN.replace('103 100 9 900 ', '103 100 9 1015 ').replace('109 101 9 1005 ', '109 101 9 1015 ')).map((r) => r[0]), ['101', '102', '103', '107', '108', '109', '201']);
});

/* ---- Windows only: real processes left in a real root ---- */
const SKIP_OFF_WIN = !WIN && 'real Windows processes; off Windows the Mac checks are tools/test-test-leak-guard-4273.sh and tools.run-tests-stubsweep-8890';
// kosmos#10748: on loopback, so a Windows dev box running this with Kosmos's node.exe is never asked to let it use the network.
const STUB = "require('node:http').createServer().listen(0, '127.0.0.1'); setInterval(() => {}, 1000);\n";
const SPAWNER = "const { spawn } = require('node:child_process'); const c = spawn(process.execPath, [require('node:path').join(__dirname, 'stub.js'), '--grand'], { detached: true, stdio: 'ignore' }); c.unref(); setTimeout(() => process.exit(0), 500);\n";

/* A real root (TMPDIR/ktNNN, as run-tests.sh makes it), with an orphan Git Bash started, a native orphan node spawned,
   a live child of the shell, and an orphan in a SIBLING root (kt<same>1); then <check>. Prints the pids it made. */
function leftRoot(check) {
  return lib([
    'R="${TMPDIR:-/tmp}"; R="${R%/}/kt$$"; SIB="${R}1"; mkdir -p "$R" "$SIB"',
    'printf "%s" "$STUB" > "$R/stub.js"; printf "%s" "$STUB" > "$SIB/stub.js"; printf "%s" "$SPAWNER" > "$R/spawner.js"',
    '( node "$R/stub.js" --orphan >/dev/null 2>&1 & )',
    '( node "$SIB/stub.js" --sibling >/dev/null 2>&1 & )',
    'node "$R/spawner.js"',
    'node "$R/stub.js" --child >/dev/null 2>&1 & CH=$!',
    'sleep 2',
    // The snapshot is taken FIRST and filtered after: a `snapshot | grep` lists the grep, whose own command line holds the
    // text it looks for (measured on the runner: every count one too high).
    // Counted only where the row names THIS arm's root (by the matcher), so another run of this file on the same
    // computer is not counted.
    'FR="$(leak_win_root_forms "$R")"; FS="$(leak_win_root_forms "$SIB")"',
    'alive() { printf "%s\\n" "$SN" | grep -F -- "stub.js $1" | while read -r w _ _ _ c; do leak_names_root_win "$c" "$2" && echo x; done | grep -c x || true; }',
    'SN="$(leak_win_snap)"; echo "before orphan=$(alive --orphan "$FR") grand=$(alive --grand "$FR") child=$(alive --child "$FR") sibling=$(alive --sibling "$FS")"',
    check,
    'SN="$(leak_win_snap)"; echo "after orphan=$(alive --orphan "$FR") grand=$(alive --grand "$FR") child=$(alive --child "$FR") sibling=$(alive --sibling "$FS")"',
    'leak_process_stop_root "$R" >/dev/null; leak_process_stop_root "$SIB" >/dev/null',
    // Clean up by this arm's two roots exactly (the matcher), never by a substring other runs could share.
    'SN="$(leak_win_snap)"',
    'while read -r w _ _ _ c; do [ -n "$w" ] || continue; { leak_names_root_win "$c" "$FR" || leak_names_root_win "$c" "$FS"; } && taskkill //F //PID "$w" >/dev/null 2>&1; done <<< "$SN"',
  ].join('\n'), { STUB, SPAWNER });
}

test('#9278: on Windows an orphan that names the root is stopped by the leak check, and the run is red; a live child and a sibling root are not touched', { skip: SKIP_OFF_WIN }, () => {
  const r = leftRoot('leak_process_check "$R"; echo "rc=$?"');
  assert.match(r.stdout, /before orphan=1 grand=1 child=1 sibling=1/, 'the processes were not all started: ' + r.stdout + r.stderr);
  assert.match(r.stdout, /\nrc=1\n/, 'the check did not go red: ' + r.stdout);
  assert.equal((r.stdout.match(/^process \d+: /gm) || []).length, 2, 'the orphan and the native orphan should each be named once: ' + r.stdout);
  assert.match(r.stdout, /after orphan=0 grand=0 child=1 sibling=1/, 'wrong processes stopped: ' + r.stdout);
});

test('#9278: on Windows the end-of-run stop takes this run\'s own child too, and still not a sibling root', { skip: SKIP_OFF_WIN }, () => {
  const r = leftRoot('leak_process_stop_root "$R"; echo "rc=$?"');
  assert.match(r.stdout, /before orphan=1 grand=1 child=1 sibling=1/, 'the processes were not all started: ' + r.stdout + r.stderr);
  assert.match(r.stdout, /\nrc=0\n/, 'an exit-trap stop must return 0');
  assert.equal((r.stdout.match(/^run-tests: stopped process \d+ this run left running: .* \(#8890\)$/gm) || []).length, 3, r.stdout);
  assert.match(r.stdout, /after orphan=0 grand=0 child=0 sibling=1/, 'wrong processes stopped: ' + r.stdout);
});

test('#9278: on Windows rt_stop_own_node stops this shell\'s own node --test and the file it runs', { skip: SKIP_OFF_WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-own-'));
  fs.writeFileSync(path.join(dir, 'hang.test.js'), "require('node:test')('hangs', () => new Promise(() => setInterval(() => {}, 1000)));\n");
  const cut = (name) => { const i = SRC.indexOf('\n' + name + '() {'); return SRC.slice(i, SRC.indexOf('\n}\n', i) + 3); };
  const body = [cut('rt_wd_snap_win'), cut('rt_stop_own_node_win'), cut('rt_stop_own_node_win_said'), cut('rt_own_node_tree'), cut('rt_own_node_cmd'),
    // Counted from a snapshot taken first (a piped grep would count itself), and only rows whose PROGRAM is node: this
    // shell's own command line (and its forked bash.exe copies) holds both words too (measured: 3 rows, no node).
    'count() { SN="$(rt_wd_snap_win)"; printf "%s\\n" "$SN" | awk \'{ c = $0; sub(/^ *[0-9]+ +[0-9]+ +-?[0-9]+ +[0-9]+ ?/, "", c); if (c ~ /^"/) { p = substr(c, 2); sub(/".*/, "", p) } else { p = c; sub(/ .*/, "", p) }; p = tolower(p) } p ~ /node(\\.exe)?$/ && index(tolower($0), tolower(ENVIRON["OWNDIR"])) { n++ } END { print n + 0 }\'; }',
    'node --test "$HANG" > "$NLOG" 2>&1 & N=$!',
    // Wait until node --test runs AND has started the file's own node (2 rows), so the stop has a tree to take.
    'for i in $(seq 1 60); do [ "$(count)" -ge 2 ] && break; sleep 0.5; done',
    'echo "before=$(count)"',
    // For the failure message: this shell's direct children as Git Bash's /proc lists them (what the stop matches).
    'for d in /proc/[0-9]*; do pp=""; read -r pp < "$d/ppid" 2>/dev/null; [ "$pp" = "$$" ] && echo "kid ${d#/proc/}: $(tr "\\0" " " < "$d/cmdline" 2>/dev/null)"; done',
    'rt_stop_own_node_win 2>&1; sleep 1',
    'echo "after=$(count)"',
  ].join('\n');
  const nlog = path.join(dir, 'node.log');
  // NODE_TEST_CONTEXT dropped: inherited, the inner node --test refuses to run files ("run() is being called
  // recursively within a test file. skipping running files", measured on the runner) and exits at once.
  const env = { ...process.env, HANG: path.join(dir, 'hang.test.js').replace(/\\/g, '/'), NLOG: nlog.replace(/\\/g, '/') };
  delete env.NODE_TEST_CONTEXT;
  // Only this arm's own folder: node --test runs files at once, and another file's hang.test.js is not ours (measured).
  env.OWNDIR = path.basename(dir);
  const r = spawnSync('bash', ['-c', body], { encoding: 'utf8', env, timeout: 120000 });
  const said = fs.existsSync(nlog) ? fs.readFileSync(nlog, 'utf8').slice(0, 2000) : '(no node log)';
  assert.match(r.stdout, /before=[2-9]/, 'node --test and its file did not both start: ' + r.stdout + r.stderr + '\nnode said: ' + said);
  assert.match(r.stdout, /run-tests: stopped process \d+ this run was still running when it was ended: .* \(#9159\)/, r.stdout);
  assert.match(r.stdout, /after=0/, 'node --test or its file is still running: ' + r.stdout);
});
