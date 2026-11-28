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

/* Runs <body> in bash with the library sourced; extra env goes in through the environment, never the script text. */
function lib(body, env = {}) {
  const libPath = WIN ? LIB.replace(/\\/g, '/') : LIB;
  return spawnSync('bash', ['-c', '. "$LEAK_LIB"\n' + body], { encoding: 'utf8', env: { ...process.env, LEAK_LIB: libPath, ...env }, timeout: 120000 });
}

/* The shapes measured on the runner: this shell (msys 484, Windows 1420); an orphan Git Bash started (msys parent 1)
   whose Windows parent is a live bash.exe; a live child of the shell, also under a bash.exe; a native grandchild whose
   parent is gone from the snapshot; a native child of the shell's own node; and a native process whose parent pid was
   reused by a newer process. */
const JOIN_IN = [
  'M 484 1 1420 bash tools/run-tests.sh',
  'M 497 1 4916 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js --orphan',
  'M 499 484 9180 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js --child',
  'W 1420 1616 6 100 "C:\\Git\\bin\\bash.exe" tools/run-tests.sh',
  'W 1648 1420 5 150 "C:\\Git\\bin\\bash.exe" tools/run-tests.sh',
  'W 4916 1648 5 200 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js --orphan',
  'W 7736 1420 5 205 "C:\\Git\\bin\\bash.exe" tools/run-tests.sh',
  'W 9180 7736 5 210 C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js --child',
  'W 8892 892 5 220 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484\\stub.js --grand',
  'W 7000 9180 3 300 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484\\server.js',
  'W 6000 1 1 500 C:\\other.exe',
  'W 7100 6000 3 400 C:\\node.exe C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kt484\\late.js',
].join('\n') + '\n';

function joinRows() {
  const r = spawnSync('bash', ['-c', '. "$LEAK_LIB"; leak_win_join 484'], { input: JOIN_IN, encoding: 'utf8', env: { ...process.env, LEAK_LIB: WIN ? LIB.replace(/\\/g, '/') : LIB } });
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
  assert.equal(rows['4916'], '10', 'an orphan Git Bash started (msys parent 1) is orphaned, though its bash.exe parent lives');
  assert.equal(rows['9180'], '01', 'a live child of the shell is its own and not orphaned, though its Windows parent is a bash.exe');
  assert.equal(rows['8892'], '10', 'a native process whose parent is gone from the snapshot is orphaned');
  assert.equal(rows['7000'], '01', 'a native child of the shell\'s own node is the shell\'s own');
  assert.equal(rows['7100'], '10', 'a parent pid held by a NEWER process is a reused pid: orphaned');
  assert.equal(rows['1420'], undefined, 'the shell itself is never listed');
});

test('#9278 CONTROL: with the orphan\'s msys parent alive, the same row is not orphaned', { skip: NO_BASH }, () => {
  const r = spawnSync('bash', ['-c', '. "$LEAK_LIB"; leak_win_join 484'], {
    input: JOIN_IN.replace('M 497 1 4916', 'M 497 484 4916'), encoding: 'utf8', env: { ...process.env, LEAK_LIB: WIN ? LIB.replace(/\\/g, '/') : LIB },
  });
  const row = r.stdout.split('\n').find((l) => l.startsWith('4916\t'));
  assert.equal(row.split('\t').slice(1, 3).join(''), '01', 'the /proc parent decides, so a live msys parent makes it the shell\'s own');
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
});

test('#9278 CONTROL: a sibling root, another folder and no root at all are not this root', { skip: NO_BASH }, () => {
  assert.ok(!names('C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt4841/stub.js'), 'kt4841 is not kt484');
  assert.ok(!names('C:\\node.exe C:/Users/RUNNER~1/AppData/Local/Temp/kt48/stub.js'), 'kt48 is not kt484');
  assert.ok(!names('C:\\node.exe C:\\elsewhere\\stub.js'), 'a command line with no root');
});

test('#9278: the root forms are lower case with no trailing slash, as given and as pwd -P reads them', { skip: NO_BASH }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winleak9278-'));
  const given = WIN ? spawnSync('cygpath', ['-u', dir], { encoding: 'utf8' }).stdout.trim() : dir;
  const r = lib('leak_win_root_forms "$R/"', { R: given });
  assert.equal(r.status, 0, r.stderr);
  const forms = r.stdout.split('\n').filter(Boolean);
  assert.ok(forms.includes(given.toLowerCase()), 'the root as given is a form: ' + r.stdout);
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

/* ---- Windows only: real processes left in a real root ---- */
const SKIP_OFF_WIN = !WIN && 'real Windows processes; off Windows the Mac checks are tools/test-test-leak-guard-4273.sh and tools.run-tests-stubsweep-8890';
const STUB = "require('node:http').createServer().listen(0); setInterval(() => {}, 1000);\n";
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
    'alive() { printf "%s\\n" "$SN" | grep -c -F -- "stub.js $1" || true; }',
    'SN="$(leak_win_snap)"; echo "before orphan=$(alive --orphan) grand=$(alive --grand) child=$(alive --child) sibling=$(alive --sibling)"',
    check,
    'SN="$(leak_win_snap)"; echo "after orphan=$(alive --orphan) grand=$(alive --grand) child=$(alive --child) sibling=$(alive --sibling)"',
    'leak_process_stop_root "$R" >/dev/null; leak_process_stop_root "$SIB" >/dev/null',
    'for w in $(leak_win_snap | grep -i -e "kt$$" | awk "{print \\$1}"); do taskkill //F //PID "$w" >/dev/null 2>&1; done',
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
  const body = [cut('rt_wd_snap_win'), cut('rt_stop_own_node_win'),
    // Counted from a snapshot taken first (a piped grep would count itself), and only rows whose PROGRAM is node: this
    // shell's own command line (and its forked bash.exe copies) holds both words too (measured: 3 rows, no node).
    'count() { SN="$(rt_wd_snap_win)"; printf "%s\\n" "$SN" | awk \'{ p = tolower($5); gsub(/"/, "", p) } p ~ /node(\\.exe)?$/ && index(tolower($0), "hang.test.js") { n++ } END { print n + 0 }\'; }',
    'node --test "$HANG" > "$NLOG" 2>&1 & N=$!',
    // Wait until node --test runs AND has started the file's own node (2 rows), so the stop has a tree to take.
    'for i in $(seq 1 60); do [ "$(count)" -ge 2 ] && break; sleep 0.5; done',
    // For the failure message: the counted rows themselves (pid, parent pid, start ticks), before and after the stop.
    'rows() { SN="$(rt_wd_snap_win)"; printf "%s\\n" "$SN" | awk -v w="$1" \'{ p = tolower($5); gsub(/"/, "", p) } p ~ /node(\\.exe)?$/ && index(tolower($0), "hang.test.js") { print w " pid " $1 " parent " $2 " ticks " $4 }\'; }',
    'echo "before=$(count)"; rows before',
    // For the failure message: this shell's direct children as Git Bash's /proc lists them (what the stop matches).
    'for d in /proc/[0-9]*; do pp=""; read -r pp < "$d/ppid" 2>/dev/null; [ "$pp" = "$$" ] && echo "kid ${d#/proc/}: $(tr "\\0" " " < "$d/cmdline" 2>/dev/null)"; done',
    'rt_stop_own_node_win 2>&1; sleep 1',
    'echo "after=$(count)"; rows after',
  ].join('\n');
  const nlog = path.join(dir, 'node.log');
  // NODE_TEST_CONTEXT dropped: inherited, the inner node --test refuses to run files ("run() is being called
  // recursively within a test file. skipping running files", measured on the runner) and exits at once.
  const env = { ...process.env, HANG: path.join(dir, 'hang.test.js').replace(/\\/g, '/'), NLOG: nlog.replace(/\\/g, '/') };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync('bash', ['-c', body], { encoding: 'utf8', env, timeout: 120000 });
  const said = fs.existsSync(nlog) ? fs.readFileSync(nlog, 'utf8').slice(0, 2000) : '(no node log)';
  assert.match(r.stdout, /before=[2-9]/, 'node --test and its file did not both start: ' + r.stdout + r.stderr + '\nnode said: ' + said);
  assert.match(r.stdout, /run-tests: stopped process \d+ this run was still running when it was ended: .* \(#9159\)/, r.stdout);
  assert.match(r.stdout, /after=0/, 'node --test or its file is still running: ' + r.stdout);
});
