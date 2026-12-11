'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10086 item 3: release.sh step 1h prints when each Claude sign-in on the cut machine ends.
 * Splinter's conditions (12-07 21:37), each with a test here:
 *   2. it never refuses or stalls the cut: the reader's exit 2 and 3 are swallowed, and a hang is stopped at the bound;
 *   3. it runs only in a real cut, never under CI, GITHUB_ACTIONS, a node --test run or a sandbox HOME, where it
 *      prints only why (no label, no date): both arms, through the step's own lines lifted out of release.sh;
 *   1 (the pin naming exactly tools/release.sh) is tools.signin-dates-9977.test.js's privacy test. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SKIP = process.platform === 'win32' && 'the cut is a bash script that runs on a Mac; Windows never cuts';
const LIB = path.join(__dirname, 'tools', 'lib', 'cut-signin-ends.sh');
const RELEASE = path.join(__dirname, 'tools', 'release.sh');
const REAL_HOME = os.userInfo().homedir;
const LABEL = 'fake-account-label-10086';

// A child env with none of the "not a real cut" markers, HOME set to this account's own home.
const BASH = fs.existsSync('/bin/bash') ? '/bin/bash' : 'bash';   // macOS: 3.2, as a cut runs (review 3)

// The real-cut arms need this account's home from the account database (dscl, getent). A container running as a uid
// with no passwd entry has none: the gate then rightly skips, so those arms cannot run there (review 4).
const DB_HOME = SKIP ? '' : spawnSync(BASH, ['-c', `. "${LIB}"; cut_signin_real_home`], { encoding: 'utf8' }).stdout.trim();
const SKIP_REAL = SKIP || (!DB_HOME && 'this account has no home in the account database, so no run here is a real cut');

function realEnv(extra) {
  const env = { ...process.env, HOME: REAL_HOME, ...extra };
  for (const k of ['CI', 'GITHUB_ACTIONS', 'NODE_TEST_CONTEXT', 'KOSMOS_TEST_RUN']) if (!(extra && k in extra)) delete env[k];
  return env;
}

function stubReader(dir, body) {
  const f = path.join(dir, 'reader.sh');
  fs.writeFileSync(f, '#!/bin/sh\n' + body + '\n');
  fs.chmodSync(f, 0o755);
  return f;
}

function runLib(script, env) {
  return spawnSync(BASH, ['-c', `set -euo pipefail; . "${LIB}"; ${script}`], { encoding: 'utf8', env: env || realEnv(), timeout: 30000 });
}

for (const [rc, says] of [[0, 'no Claude sign-in here ends within two days'], [3, 'ends within two days or has ended'], [2, 'could not be read'], [7, 'the reader exited 7']]) {
  test(`condition 2: a reader exiting ${rc} prints its lines and the meaning, and the step returns 0`, { skip: SKIP }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
    const reader = stubReader(dir, `echo "${LABEL}  ends 2026-12-09"; exit ${rc}`);
    const r = runLib(`cut_signin_dates 10 "${reader}"; echo "AFTER rc=$?"`);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^  ${LABEL}  ends 2026-12-09$`, 'm'), 'the reader\'s lines, indented');
    assert.ok(r.stdout.includes(says), r.stdout);
    assert.match(r.stdout, /Informational only: the cut goes on\.\nAFTER rc=0\n$/, r.stdout);
  });
}

test('condition 2: a hanging reader is stopped at the bound, the step returns 0, and the reader is gone', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const pidFile = path.join(dir, 'pid');
  const reader = stubReader(dir, `echo $$ > "${pidFile}"; echo "${LABEL} partial"; exec sleep 300`);
  const t0 = Date.now();
  const r = runLib(`cut_signin_dates 1 "${reader}"; echo "AFTER rc=$?"`);
  const took = Date.now() - t0;
  // Look at the reader first and kill it if it outlived the bound, so a red run leaves no sleep behind (review 7).
  const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  if (alive) process.kill(pid, 'SIGKILL');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(took < 10000, `returned in ${took} ms, not at the bound`);
  assert.ok(r.stdout.includes('not read within 1s, so the reader was stopped'), r.stdout);
  assert.match(r.stdout, /AFTER rc=0\n$/);
  assert.strictEqual(alive, false, `the reader (pid ${pid}) still runs after the bound`);
});

test('condition 2 (review 1): at the bound, what the reader started dies with it (its own process group)', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const kidFile = path.join(dir, 'kid');
  // The reader starts a child that would outlive it (a stand-in for `security` waiting on a dialog), then hangs.
  const reader = stubReader(dir, `sleep 300 & echo $! > "${kidFile}"; exec sleep 300`);
  const r = runLib(`cut_signin_dates 1 "${reader}"; echo "AFTER rc=$?"`);
  assert.match(r.stdout, /AFTER rc=0\n$/, r.stdout + r.stderr);
  const kid = Number(fs.readFileSync(kidFile, 'utf8').trim());
  let alive = true;
  for (let i = 0; i < 20 && alive; i++) {
    try { process.kill(kid, 0); spawnSync('sleep', ['0.1']); } catch { alive = false; }
  }
  if (alive) { try { process.kill(kid, 'SIGKILL'); } catch { /* gone */ } }
  assert.strictEqual(alive, false, `the reader's child (pid ${kid}) outlived the bound`);
});

test('condition 2: a bad bound falls back to the default instead of failing', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  // The reader takes 2 s: with the fallback (90) it finishes and its exit is reported; without it the bound would
  // read as broken and the reader be stopped (review 3: the old arm passed with the fallback removed).
  const reader = stubReader(dir, 'sleep 2; echo DONE-ROW; exit 0');
  const r = runLib(`cut_signin_dates x1 "${reader}"; echo "AFTER rc=$?"`);
  assert.match(r.stdout, /AFTER rc=0\n$/, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('DONE-ROW') && r.stdout.includes('no Claude sign-in here ends within two days'), r.stdout);
  assert.ok(!r.stdout.includes('so the reader was stopped'), r.stdout);
});

for (const [name, extra, why] of [
  ['CI', { CI: 'true' }, 'CI is set'],
  ['GITHUB_ACTIONS', { GITHUB_ACTIONS: 'true' }, 'GITHUB_ACTIONS is set'],
  ['a node --test run', { NODE_TEST_CONTEXT: 'child-v8' }, 'node --test run'],
  ['a sandbox HOME', { HOME: '/nonexistent/sandbox-home' }, 'HOME is not this account\'s own home'],
  ['a run-tests.sh run (shell tests carry no NODE_TEST_CONTEXT)', { KOSMOS_TEST_RUN: '/tmp/kt1' }, 'run-tests.sh run'],
]) {
  test(`condition 3: under ${name} the gate names why and returns 0 (skip)`, { skip: SKIP }, () => {
    const r = runLib('cut_signin_dates_skip_reason && echo SKIP || echo RUN', realEnv(extra));
    assert.ok(r.stdout.includes(why), r.stdout);
    assert.match(r.stdout, /SKIP\n$/);
  });
}

test('condition 3, control: in a real cut the gate is silent and says run', { skip: SKIP_REAL }, () => {
  const r = runLib('cut_signin_dates_skip_reason && echo SKIP || echo RUN');
  assert.strictEqual(r.stdout, 'RUN\n', r.stdout + r.stderr);
});

/* The step itself, lifted out of release.sh (from its step line to step 2's), so this tests what the cut runs, with
   REPO a temp folder whose reader is a stub printing a fake label. */
function runStep(env, { noLib = false, brokenLib = false } = {}) {
  const src = fs.readFileSync(RELEASE, 'utf8');
  const start = src.indexOf('step "== 1h.');
  const end = src.indexOf('step "== 2.', start);
  assert.ok(start > 0 && end > start, 'release.sh has step 1h before step 2');
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-repo-'));
  fs.mkdirSync(path.join(repo, 'tools', 'lib'), { recursive: true });
  if (brokenLib) fs.writeFileSync(path.join(repo, 'tools', 'lib', 'cut-signin-ends.sh'), brokenLib);
  else if (!noLib) fs.copyFileSync(LIB, path.join(repo, 'tools', 'lib', 'cut-signin-ends.sh'));
  fs.writeFileSync(path.join(repo, 'tools', 'signin-dates.js'), `console.log(${JSON.stringify(LABEL + '  ends 2026-12-09')}); console.log('AWH=' + (process.env.AGENT_WORKFORCE_HOME === undefined ? 'unset' : process.env.AGENT_WORKFORCE_HOME)); console.log('ARGS=' + process.argv.slice(2).join(' ')); process.exit(3);\n`);
  const script = `set -euo pipefail; REPO=${JSON.stringify(repo)}; step() { echo "$1"; }\n${src.slice(start, end)}\necho STEP-DONE`;
  return spawnSync(BASH, ['-c', script], { encoding: 'utf8', env, timeout: 30000 });
}

test('condition 3, release.sh step 1h in a real cut: prints the dates and goes on', { skip: SKIP_REAL }, () => {
  const r = runStep(realEnv());
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(LABEL), r.stdout);
  assert.ok(r.stdout.includes('Informational only: the cut goes on.'), r.stdout);
  // The reader is asked to warn two days ahead (the promote can come more than a day later; review 6).
  assert.ok(r.stdout.includes('ARGS=--warn-days 2\n'), r.stdout);
  // and the step's bound is the 90 s the docs state.
  assert.match(fs.readFileSync(RELEASE, 'utf8'), /\n\s+cut_signin_dates 90 sh -c /);
  assert.match(r.stdout, /STEP-DONE\n$/);
});

test('review 1: step 1h reads the accounts of the real home, not the cut\'s own AGENT_WORKFORCE_HOME', { skip: SKIP_REAL }, () => {
  // release.sh points AGENT_WORKFORCE_HOME at an empty cut-only home before step 1; the reader must not inherit it.
  const r = runStep(realEnv({ AGENT_WORKFORCE_HOME: '/nonexistent/cut-only-home' }));
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('AWH=unset'), r.stdout);
});

test('review 1: release.sh names the reader exactly once, inside step 1h', { skip: SKIP }, () => {
  const src = fs.readFileSync(RELEASE, 'utf8');
  const step = src.slice(src.indexOf('step "== 1h.'), src.indexOf('step "== 2.'));
  const code = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.strictEqual((code(src).match(/signin-?dates/gi) || []).length, 1, 'one line of code names it');
  assert.strictEqual((code(step).match(/signin-?dates/gi) || []).length, 1, 'and that line is in step 1h');
});

for (const [name, extra] of [['CI', { CI: 'true' }], ['GITHUB_ACTIONS', { GITHUB_ACTIONS: 'true' }], ['a node --test run', { NODE_TEST_CONTEXT: 'child-v8' }], ['a sandbox HOME', { HOME: '/nonexistent/sandbox-home' }], ['a run-tests.sh run', { KOSMOS_TEST_RUN: '/tmp/kt1' }]]) {
  test(`condition 3, release.sh step 1h under ${name}: no label and no date reach the log, and it goes on`, { skip: SKIP }, () => {
    const r = runStep(realEnv(extra));
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes(LABEL) && !r.stderr.includes(LABEL), r.stdout);
    assert.ok(!/2026-12-09/.test(r.stdout + r.stderr), r.stdout);
    assert.match(r.stdout, /sign-in dates: not read here \(.+\)\. They are read only in a real cut/);
    assert.match(r.stdout, /STEP-DONE\n$/);
  });
}

test('condition 4: step 1h writes nowhere but stdout (no file, card, room or manifest write in its lines)', { skip: SKIP }, () => {
  const src = fs.readFileSync(RELEASE, 'utf8');
  const step = src.slice(src.indexOf('step "== 1h.'), src.indexOf('step "== 2.'));
  const code = step.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  // A tripwire on step 1h's own lines only: a redirect anywhere but /dev/null (or 2>&1) would be a second place the
  // lines go. The lib's one write is its own mode-600 temp file, removed after the read (a ^C can leave it).
  assert.ok(!/>>?\s*(?!\/dev\/null|&)\S|\btee\b|gh |kosmos (post|msg)|manifest/.test(code), code);
  assert.ok(!/\|\|\s*(exit|return)|\bexit\b/.test(code), 'step 1h has no exit: it can never refuse the cut');
});

for (const [name, opt] of [['missing', { noLib: true }], ['broken (a parse error)', { brokenLib: 'cut_signin_dates() {\n' }], ['failing when sourced', { brokenLib: 'false\n' }], ['reading an unset variable', { brokenLib: 'x=$UNSET_VAR_10086\n' }]]) test(`review 2 and 3: a ${name} lib cannot end the cut (bash 3.2 ends a script on a failed . even inside an if); step 1h says so and goes on`, { skip: SKIP }, () => {
  const r = runStep(realEnv(), opt);
  assert.strictEqual(r.status, 0, r.stderr);
  // bash 3.2 (a Mac) ends the subshell at the failed `.`; bash 4 and 5 go on to the missing skip check and skip there.
  // Either is closed and goes on (review 4: Linux runners have bash 5).
  assert.match(r.stdout, /not read (\(step 1h could not finish, rc \d+\)\. Informational only: the cut goes on\.|here \(the check could not say this is a real cut\))/, r.stdout);
  assert.ok(!r.stdout.includes(LABEL), r.stdout);
  assert.match(r.stdout, /STEP-DONE\n$/);
});

test('review 2: a killed reader leaves no "Terminated" line on the cut\'s stderr', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const reader = stubReader(dir, 'exec sleep 300');
  const r = runLib(`cut_signin_dates 1 "${reader}"`);
  assert.ok(!/Terminated|Killed/.test(r.stderr), r.stderr);
  assert.ok(r.stdout.includes('so the reader was stopped'), r.stdout);
});

// Review 3: the privacy check must fail CLOSED. A lib whose skip check is missing or crashes must not open the read.
for (const [name, body] of [
  ['the skip check is missing', ''],
  ['the skip check crashes', 'cut_signin_dates_skip_reason() { return 9; }\n'],
  ['the skip check answers 1 but prints something', 'cut_signin_dates_skip_reason() { echo odd; return 1; }\n'],
]) for (const [envName, extra] of [['a real cut', undefined], ['CI', { CI: 'true' }], ['GITHUB_ACTIONS', { GITHUB_ACTIONS: 'true' }]]) {
  test(`review 3: when ${name}, nothing is read (${envName})`, { skip: SKIP }, () => {
    const lib = fs.readFileSync(LIB, 'utf8').replace(/^cut_signin_dates_skip_reason\(\) \{[\s\S]*?\n\}\n/m, '') + body;
    assert.ok(!/^cut_signin_dates_skip_reason\(\) \{\n/m.test(lib) || body, 'the real skip check was removed for this arm');
    const r = runStep(realEnv(extra), { brokenLib: lib });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes(LABEL), r.stdout);
    assert.match(r.stdout, /sign-in dates: not read/, r.stdout);
    assert.match(r.stdout, /STEP-DONE\n$/);
  });
}

// Review 5: release.sh's own CI and test checks hold even against a lib whose skip check always says "real cut".
for (const [envName, extra] of [['CI', { CI: 'true' }], ['GITHUB_ACTIONS', { GITHUB_ACTIONS: 'true' }], ['a node --test run', { NODE_TEST_CONTEXT: 'child-v8' }], ['a run-tests.sh run', { KOSMOS_TEST_RUN: '/tmp/kt1' }]]) {
  test(`review 5: under ${envName}, release.sh skips before the lib even when the lib's check says real cut`, { skip: SKIP }, () => {
    const lib = fs.readFileSync(LIB, 'utf8').replace(/^cut_signin_dates_skip_reason\(\) \{[\s\S]*?\n\}\n/m, '') +
      'cut_signin_dates_skip_reason() { return 1; }\n';
    assert.ok(!lib.includes('GITHUB_ACTIONS is set'), 'the lib copy has no CI check of its own');
    const r = runStep(realEnv(extra), { brokenLib: lib });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes(LABEL), r.stdout);
    assert.match(r.stdout, /sign-in dates: not read here \(/, r.stdout);
  });
}

const NO_PERL = spawnSync(BASH, ['-c', 'command -v perl'], { encoding: 'utf8' }).status !== 0;
test('review 5: a directory lookup that hangs is stopped at 5 s and the home counts as unread', { skip: SKIP || (NO_PERL && 'no perl: the lookup is not run at all, which the next test covers') }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  for (const name of ['dscl', 'getent']) {
    fs.writeFileSync(path.join(dir, name), '#!/bin/sh\nexec sleep 300\n', { mode: 0o755 });
  }
  const t0 = Date.now();
  const r = runLib('cut_signin_dates_skip_reason; echo "AFTER rc=$?"', realEnv({ PATH: `${dir}:${process.env.PATH}` }));
  const took = Date.now() - t0;
  assert.ok(took < 15000, `took ${took} ms`);
  assert.match(r.stdout, /this account's home could not be read\nAFTER rc=0\n$/, r.stdout + r.stderr);
});

test('review 6: without perl the directory lookup is not run, and the home counts as unread (closed)', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  // PATH has the tools the lib uses and a dscl/getent that would print a home, but no perl.
  for (const name of ['dscl', 'getent']) fs.writeFileSync(path.join(dir, name), '#!/bin/sh\necho "NFSHomeDirectory: $HOME"; echo "u:x:1:1::$HOME:/bin/sh"\n', { mode: 0o755 });
  for (const name of ['id', 'uname', 'sed', 'awk']) {
    const p = spawnSync(BASH, ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
    fs.symlinkSync(p, path.join(dir, name));
  }
  const r = runLib('cut_signin_dates_skip_reason; echo "AFTER rc=$?"', realEnv({ PATH: dir }));
  assert.match(r.stdout, /this account's home could not be read\nAFTER rc=0\n$/, r.stdout + r.stderr);
});

test('review 6: a TERM to the cut during the read stops the reader and removes its temp file', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-tmp-'));
  const pidFile = path.join(dir, 'reader.pid');
  const reader = stubReader(dir, `echo $$ > "${pidFile}"; exec sleep 300`);
  // The step runs in a subshell in release.sh; a background subshell here stands in for it, and gets the TERM.
  const r = spawnSync(BASH, ['-c', `set -euo pipefail; . "${LIB}"; ( cut_signin_dates 60 "${reader}" ) & p=$!; for i in 1 2 3 4 5 6 7 8 9 10; do [ -s "${pidFile}" ] && break; sleep 0.2; done; kill -TERM "$p"; wait "$p" && echo "SUB rc=0" || echo "SUB rc=$?"`],
    { encoding: 'utf8', env: realEnv({ TMPDIR: tmp }), timeout: 30000 });
  // Look at the reader first, and kill it if it outlived the TERM, so a red run leaves no sleep behind.
  const rpid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  let alive = true;
  for (let i = 0; i < 20 && alive; i++) { try { process.kill(rpid, 0); spawnSync('sleep', ['0.1']); } catch { alive = false; } }
  if (alive) process.kill(rpid, 'SIGKILL');
  assert.match(r.stdout, /SUB rc=143\n$/, r.stdout + r.stderr);   // TERM ends it 143 (review 7)
  assert.strictEqual(alive, false, 'the reader outlived the TERM');
  assert.deepStrictEqual(fs.readdirSync(tmp).filter((n) => n.startsWith('cut-signin.')), [], 'the temp file stayed');
});

for (const [sig, code] of [['TERM', 143], ['INT', 130]]) {
  test(`a ${sig} whose first kill already ended the reader still exits ${code} and removes the temp file`, { skip: SKIP || (NO_PERL && 'no perl: there is only one kill') || (sig === 'INT' && process.platform !== 'darwin' && 'needs set -m, with which bash 5.3.9 on Linux crashes on any signal here; the cut runs on a Mac') }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-tmp-'));
    const pidFile = path.join(dir, 'reader.pid');
    const started = path.join(dir, 'trap-started');
    const reader = stubReader(dir, `echo $$ > "${pidFile}"; exec sleep 300`);
    // The stand-in kill waits after the group kill until the reader is gone, so the second kill always finds nothing.
    // bash 3.2 now and then drops one INT under load (1 in 100, measured), so the signal is sent again, but only while the
    // trap has not started (its first act is a -TERM; the step's own checks are -0). Only INT needs set -m: without it a background subshell ignores INT.
    const script = `set -euo pipefail; . "${LIB}"
kill() { if [ "$1" = -TERM ]; then : > "${started}"; fi; builtin kill "$@" || return $?; case "$*" in "-TERM -- -"*) for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do builtin kill -0 "$pid" 2>/dev/null || { echo GONE; return 0; }; sleep 0.2; done;; esac; }
${sig === 'INT' ? 'set -m; ' : ''}( cut_signin_dates 30 "${reader}" ) & p=$!; set +m
for i in $(seq 1 50); do [ -s "${pidFile}" ] && break; sleep 0.2; done; sleep 0.5
for k in 1 2 3 4; do builtin kill -${sig} "$p" 2>/dev/null || break; for i in $(seq 1 20); do [ -e "${started}" ] && break 2; sleep 0.2; done; done
wait "$p" && echo "SUB rc=0" || echo "SUB rc=$?"`;
    const r = spawnSync(BASH, ['-c', script], { encoding: 'utf8', env: realEnv({ TMPDIR: tmp }), timeout: 60000 });
    if (!/^GONE$/m.test(r.stdout)) {   // red, and the reader may live on: stop it. After GONE its number may be another process's
      const rpid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : 0;
      if (rpid > 1) { try { process.kill(rpid, 'SIGKILL'); } catch { /* already gone */ } }
    }
    assert.doesNotMatch(r.stdout, /so the reader was stopped/, 'the time limit stopped the reader, not the signal');
    assert.match(r.stdout, /^GONE$/m, 'premise: the reader was gone before the second kill\n' + r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`SUB rc=${code}\\n$`), r.stdout + r.stderr);
    assert.deepStrictEqual(fs.readdirSync(tmp).filter((n) => n.startsWith('cut-signin.')), [], 'the temp file stayed');
  });
}

test('review 7: called outside a subshell, the step puts back the caller\'s own INT and TERM traps', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const reader = stubReader(dir, 'exit 0');
  const r = runLib(`trap 'exit 130' INT; trap 'exit 143' TERM; cut_signin_dates 5 "${reader}"; trap -p INT; trap -p TERM`);
  assert.match(r.stdout, /trap -- 'exit 130' SIGINT\ntrap -- 'exit 143' SIGTERM\n$/, r.stdout + r.stderr);
});

test('review 7: with no traps before, none are left after', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-'));
  const reader = stubReader(dir, 'exit 0');
  const r = runLib(`cut_signin_dates 5 "${reader}"; echo "INT=[$(trap -p INT)] TERM=[$(trap -p TERM)]"`);
  assert.match(r.stdout, /INT=\[\] TERM=\[\]\n$/, r.stdout + r.stderr);
});
