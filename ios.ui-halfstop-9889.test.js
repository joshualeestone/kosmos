'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9889 fix 4: on a pull request, an iPhone UI half (ui tests and uikit list, both halves) stops in its first step
   when another job of the same run attempt has already failed, so a run that is red anyway stops asking for a hosted Mac.
   It ends failed (so "Re-run failed jobs" runs it again), never on a push to main (ui-flaky-count.sh reads only main's
   runs), and runs as before when the jobs cannot be read. The step's own `run:` block is taken from ios.yml and run here
   with a stand-in gh that answers from a job list shaped like the Actions API's, through the step's own --jq filter. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const YML = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
const STEP = '- name: Stop if another job of this run has already failed (pull requests only)';

// The text of one top-level job, from its "  name:" line to the next job at the same indent (as ios.uibuild-8993 does).
function job(name) {
  const lines = YML.split('\n');
  const at = lines.findIndex((l) => l === `  ${name}:`);
  assert.ok(at >= 0, `premise: ios.yml has a job ${name}`);
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i += 1) if (/^ {2}[a-z][a-z0-9_-]*:\s*$/.test(lines[i])) { end = i; break; }
  return lines.slice(at, end).join('\n');
}

function earlyStep(name) {
  const block = job(name).split('\n');
  const at = block.findIndex((l) => l.trim() === STEP);
  assert.ok(at >= 0, `premise: the ${name} job has the early-stop step`);
  const runAt = block.findIndex((l, i) => i > at && /^ {8}run: \|$/.test(l));
  const body = [];
  for (let i = runAt + 1; i < block.length && /^( {10}|$)/.test(block[i]); i += 1) body.push(block[i].slice(10));
  return { head: block.slice(at, runAt).join('\n'), script: body.join('\n') };
}

const UI_JOBS = ['ui', 'uikit'];

test('kosmos#9889 fix 4: in both UI jobs the early stop is the FIRST step, pull requests only, with actions: read', () => {
  for (const name of UI_JOBS) {
    const j = job(name);
    const steps = j.split('\n').filter((l) => /^ {6}- (name|uses):/.test(l));
    assert.equal(steps[0].trim(), STEP, `${name}: the first step is ${steps[0]}`);
    const { head } = earlyStep(name);
    assert.match(head, /if: \$\{\{ github\.event_name == 'pull_request' \}\}/, `${name}: a push to main always runs both halves`);
    assert.match(head, /id: early\n/, `${name}: its id is what the upload step reads`);
    assert.match(head, /GH_TOKEN: \$\{\{ github\.token \}\}/);
    assert.match(j, /permissions:\n {6}contents: read\n {6}actions: read/, `${name}: the token can read this run's jobs`);
  }
  assert.equal(earlyStep('uikit').script, earlyStep('ui').script, 'both UI jobs stop the same way (the one run here)');
  // The step leaves out route by its display name, so a rename would make a route failure stop the halves.
  assert.match(job('route'), /^ {4}name: route$/m, 'route is still named route, as the early-stop filter names it');
});

test('kosmos#9889 fix 4: a stopped half uploads no result bundle (it ran no test), a failed half still does', () => {
  for (const name of UI_JOBS) {
    const block = job(name).split('\n');
    const up = block.findIndex((l) => l.includes('actions/upload-artifact@v4'));
    assert.ok(up >= 0, `premise: ${name} uploads its result bundle`);
    assert.equal(block[up + 1].trim(), "if: ${{ failure() && steps.early.outputs.stopped != 'true' }}", `${name}: ${block[up + 1]}`);
  }
});

test('kosmos#9889 fix 4: the checkout in both UI jobs keeps no token, so the pull request code never gets the actions: read one', () => {
  for (const name of UI_JOBS) {
    assert.match(job(name), /- uses: actions\/checkout@v4\n {8}with:\n {10}persist-credentials: false/, `${name}: checkout saves its token`);
  }
});

// GitHub runs a step with no `shell:` as `bash -e {0}`; this step sets none, so the test runs it the same way.
test('kosmos#9889 fix 4: the step itself, run, against job lists shaped like the Actions API', { skip: require('./test-support/skip-on-win32').skipOnWin32('it runs a step of the macOS iPhone UI jobs (bash, jq), which only ever run on a Mac') }, () => {
  const { script } = earlyStep('ui');
  assert.match(script, /attempts\/\$GITHUB_RUN_ATTEMPT"/, 'premise: the extracted block is the early-stop step');
  const dirs = [];
  const START = '2026-12-06T23:08:08Z';   // this attempt's run_started_at
  const AFTER = '2026-12-07T00:10:00Z';
  const BEFORE = '2026-12-06T20:07:29Z';  // a job this attempt did not re-run keeps its earlier time (run 47611554106 attempt 4)
  const list = (jobs) => JSON.stringify({ total_count: jobs.length,
    jobs: jobs.map(([name, status, conclusion, completed]) => ({ name, status, conclusion, completed_at: completed || null })) });
  // fail: 'attempt' or 'jobs' makes that call fail, as a 404 does; hang: that call never answers and, like the real gh
  // (a Go program), ignores SIGALRM; stubborn: it ignores SIGTERM as well, so only the KILL ends it.
  const run = (jobs, { started = START, fail = '', hang = '', stubborn = '' } = {}) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-halfstop-'));
    dirs.push(d);
    fs.writeFileSync(path.join(d, 'jobs.json'), jobs);
    fs.writeFileSync(path.join(d, 'attempt.json'), JSON.stringify({ run_attempt: 4, run_started_at: started }));
    // The stand-in gh: records each call's path, answers the attempt or its jobs through the step's own --jq filter.
    fs.writeFileSync(path.join(d, 'gh'), [
      '#!/bin/bash',
      'here="$(dirname "$0")"; p="$2"; printf "%s\\n" "$p" >> "$here/calls"',
      'case "$p" in */jobs\\?per_page=100) f=jobs ;; *) f=attempt ;; esac',
      `[ "$f" != "${fail}" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }`,
      `[ "$f" != "${hang}" ] || { trap '' ALRM; exec sleep 30; }`,
      `[ "$f" != "${stubborn}" ] || { trap '' ALRM TERM; exec sleep 30; }`,
      'filter=""; while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter="$2"; shift; done',
      'jq -r "$filter" "$here/$f.json"',
    ].join('\n'), { mode: 0o755 });
    const out = path.join(d, 'output');
    fs.writeFileSync(out, '');
    const t0 = Date.now();
    const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { ...process.env, PATH: `${d}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '4', GITHUB_OUTPUT: out, EARLY_STOP_TIMEOUT_S: '1' } });
    const calls = path.join(d, 'calls');
    return { r, ms: Date.now() - t0, output: fs.readFileSync(out, 'utf8'), calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '' };
  };
  const stops = (x, what) => { assert.equal(x.r.status, 1, `${what}: ends failed, so "Re-run failed jobs" runs it: ${x.r.stderr}`); assert.equal(x.output, 'stopped=true\n', what); };
  const runs = (x, what) => { assert.equal(x.r.status, 0, `${what}: ${x.r.stdout}${x.r.stderr}`); assert.equal(x.output, '', `${what}: nothing marks it stopped`); };
  try {
    const red = run(list([['route', 'completed', 'success', BEFORE], ['ui tests (sample board) 2/2', 'completed', 'failure', AFTER],
      ['uikit list (sample board) 1/2', 'in_progress', null], ['logic tests + simulator build', 'completed', 'failure', AFTER],
      ['ui tests (sample board) 1/2', 'queued', null]]));
    stops(red, 'two jobs failed in this attempt');
    assert.match(red.r.stdout, /::error::NOT TESTED: .*already failed in: ui tests \(sample board\) 2\/2;logic tests \+ simulator build\. Re-run failed jobs/);
    assert.equal(red.calls, 'repos/owner/repo/actions/runs/123/attempts/4\nrepos/owner/repo/actions/runs/123/attempts/4/jobs?per_page=100\n',
      'it asks about THIS run attempt');

    // The control for the filter: running and queued jobs (conclusion null), a cancelled, a skipped and green ones.
    const green = run(list([['route', 'completed', 'success', BEFORE], ['ui tests (sample board) 2/2', 'completed', 'cancelled', AFTER],
      ['uikit list (sample board) 1/2', 'in_progress', null], ['ui tests (sample board) 1/2', 'queued', null],
      ['NOT TESTED IN THIS RUN (this ios tree was tested green on its pull request)', 'completed', 'skipped', AFTER]]));
    runs(green, 'nothing failed');
    assert.match(green.r.stdout, /no job of this run attempt has failed: running/);

    // A half re-run alone: the other half's failure is carried into this attempt with its earlier time, and must not stop it.
    runs(run(list([['ui tests (sample board) 2/2', 'completed', 'failure', BEFORE], ['ui tests (sample board) 1/2', 'in_progress', null]])),
      'a failure carried over from an earlier attempt');
    // route failing is tolerated by design (build and the halves still run); it does not cost the run its UI results.
    runs(run(list([['route', 'completed', 'failure', AFTER], ['ui tests (sample board) 1/2', 'in_progress', null]])), 'route failed');

    for (const [what, opts] of [['the jobs cannot be read', { fail: 'jobs' }], ['the attempt cannot be read', { fail: 'attempt' }],
      ['the attempt does not answer', { hang: 'attempt' }], ['the job list does not answer', { hang: 'jobs' }],
      ['the job list does not answer and ignores TERM', { stubborn: 'jobs' }],
      ['the attempt has no start time', { started: '' }], ['the start time is not a timestamp', { started: '" or true or "' }]]) {
      const x = run(list([['ui tests (sample board) 2/2', 'completed', 'failure', AFTER]]), opts);
      runs(x, what);
      assert.match(x.r.stdout, /::warning::could not read this run attempt, so this half runs as usual/, what);
      // A hung call ends at the 1 s limit (plus the 2 s before KILL), not when the stand-in's 30 s sleep would.
      if (opts.hang || opts.stubborn) assert.ok(x.ms < 15000, `${what}: the step waited ${x.ms} ms, so the call has no limit`);
    }
  } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
});
