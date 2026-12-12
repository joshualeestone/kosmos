'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits

/* kosmos#10902: tools/stale-pending-check.js names a check GitHub left "pending" after its job
 * finished, so a merge pool waiting on it is not silent. Report only: these tests also pin that it
 * never reports a merely queued job, and that a failed read is never "none".
 *
 *   node --test tools.stale-pending-check-10902.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const spc = require('./tools/stale-pending-check');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const SKIP_SHEBANG = skipOnWin32('it puts a #!/bin/sh gh on a colon-separated PATH, which Windows can neither run by its shebang line nor read; the merge pool that calls this runs on a Mac');

const REPO = 'joshualeestone/kosmos';
const LINK = `https://github.com/${REPO}/actions/runs/48898751856/job/150404917042`;
// The real records, read 2026-12-11 21:58 CST (PR #10884's head 70046f7657).
const REAL_JOB = { name: 'test', status: 'in_progress', conclusion: 'success', started_at: '2026-12-12T00:19:38Z', completed_at: '2026-12-12T00:19:40Z', run_id: 48898751856 };
const REAL_RUN = { name: 'test', status: 'completed', conclusion: 'success', updated_at: '2026-12-12T00:19:42Z' };
const DONE_AT = Date.parse(REAL_JOB.completed_at);
const MIN = 60000;

/** A fake gh: answers is a map from the joined args to { status, stdout } (an object stdout is JSON). */
function fakeGh(answers) {
  const calls = [];
  const run = (args) => {
    const key = args.join(' ');
    calls.push(key);
    const a = answers[key];
    if (!a) return { status: 1, stdout: '' };
    return { status: a.status == null ? 0 : a.status, stdout: typeof a.stdout === 'string' ? a.stdout : JSON.stringify(a.stdout) };
  };
  return { run, calls };
}
const checksKey = (pr) => `pr checks ${pr} --repo ${REPO} --json name,bucket,link`;
const jobKey = (id) => `api repos/${REPO}/actions/jobs/${id}`;
const runKey = (id) => `api repos/${REPO}/actions/runs/${id}`;

test('classify: the 12-11 job is stale from its completed_at; a queued or running job is not; a completed one is not', () => {
  assert.deepEqual(spc.classify(REAL_JOB, REAL_RUN), { stale: true, since: DONE_AT });
  assert.deepEqual(spc.classify({ status: 'queued', conclusion: null, completed_at: null }, { status: 'queued' }), { stale: false, since: null }, 'a queued job is a real wait');
  assert.deepEqual(spc.classify({ status: 'in_progress', conclusion: null, completed_at: null }, { status: 'in_progress' }), { stale: false, since: null }, 'a running job is a real wait');
  assert.deepEqual(spc.classify({ status: 'completed', conclusion: 'success', completed_at: REAL_JOB.completed_at }, REAL_RUN), { stale: false, since: null }, 'a completed job is not pending at all');
  // Each of the three signs alone makes it stale.
  assert.equal(spc.classify({ status: 'in_progress', conclusion: 'failure', completed_at: null }, null).stale, true, 'a conclusion alone');
  assert.equal(spc.classify({ status: 'in_progress', conclusion: null, completed_at: REAL_JOB.completed_at }, null).stale, true, 'a completed_at alone');
  assert.deepEqual(spc.classify({ status: 'queued', conclusion: null, completed_at: null }, REAL_RUN), { stale: true, since: Date.parse(REAL_RUN.updated_at) }, 'the run completed with the job never moved: stale from the run');
});

test('check: the 12-11 case is named after 15 minutes with its check name and job link, exit 3, and not before', () => {
  const answers = {
    [checksKey(10884)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }, { name: 'scope', bucket: 'pass', link: `https://github.com/${REPO}/actions/runs/1/job/2` }] },
    [jobKey('150404917042')]: { stdout: REAL_JOB },
  };
  const late = spc.check({ pr: '10884', repo: REPO, minMinutes: 15, now: DONE_AT + 15 * MIN, run: fakeGh(answers).run });
  assert.equal(late.code, spc.EXIT.STALE);
  assert.deepEqual(late.stale, [{ name: 'test', link: LINK, minutes: 15 }]);
  const early = spc.check({ pr: '10884', repo: REPO, minMinutes: 15, now: DONE_AT + 15 * MIN - 1, run: fakeGh(answers).run });
  assert.equal(early.code, spc.EXIT.NONE, 'named before 15 minutes stale');
  assert.deepEqual(early.stale, []);
});

test('check: a queued job (no runner yet) is left alone, exit 0, and a passed check is never fetched', () => {
  const link = `https://github.com/${REPO}/actions/runs/48914793971/job/150440034716`;
  const g = fakeGh({
    [checksKey(10898)]: { status: 8, stdout: [{ name: 'browser-checks-macos', bucket: 'pending', link }, { name: 'scope', bucket: 'pass', link: `https://github.com/${REPO}/actions/runs/5/job/6` }] },
    [jobKey('150440034716')]: { stdout: { status: 'queued', conclusion: null, completed_at: null } },
    [runKey('48914793971')]: { stdout: { status: 'in_progress', updated_at: '2026-12-12T01:47:37Z' } },
  });
  const r = spc.check({ pr: '10898', repo: REPO, minMinutes: 15, now: Date.parse('2026-12-12T05:00:00Z'), run: g.run });
  assert.equal(r.code, spc.EXIT.NONE);
  assert.deepEqual(r.stale, []);
  assert.ok(!g.calls.includes(jobKey('6')), 'a passed check was looked up');
});

test('check: a failed or unreadable read is exit 2, never 0', () => {
  const now = DONE_AT + 60 * MIN;
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({}).run }).code, spc.EXIT.READ, 'no checks answer read as clean');
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ [checksKey(1)]: { stdout: 'not json' } }).run }).code, spc.EXIT.READ, 'an unreadable checks answer read as clean');
  const pending = { [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] } };
  const noJob = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh(pending).run });
  assert.equal(noJob.code, spc.EXIT.READ, 'a job that could not be read read as clean');
  assert.match(noJob.errors[0], /150404917042/);
  const noRun = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, [jobKey('150404917042')]: { stdout: { status: 'queued', conclusion: null, completed_at: null } } }).run });
  assert.equal(noRun.code, spc.EXIT.READ, 'a run that could not be read read as clean');
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, [jobKey('150404917042')]: { status: 1, stdout: REAL_JOB } }).run }).code, spc.EXIT.READ, 'a failed gh api whose output still parsed read as an answer');
});

test('check: one stale check wins over another check that could not be read, and the failure is still said', () => {
  const other = `https://github.com/${REPO}/actions/runs/7/job/8`;
  const r = spc.check({
    pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT + 20 * MIN,
    run: fakeGh({
      [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }, { name: 'other', bucket: 'pending', link: other }] },
      [jobKey('150404917042')]: { stdout: REAL_JOB },
    }).run,
  });
  assert.equal(r.code, spc.EXIT.STALE);
  assert.equal(r.stale.length, 1);
  assert.deepEqual(r.errors, ['could not read job 8 (other)']);
});

test('check: a job that never moved while its run completed is named through check(), timed from the run', () => {
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
    [jobKey('150404917042')]: { stdout: { status: 'queued', conclusion: null, completed_at: null, started_at: null } },
    [runKey('48898751856')]: { stdout: REAL_RUN },
  });
  const ranAt = Date.parse(REAL_RUN.updated_at);
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: ranAt + 15 * MIN - 1, run: g.run }).code, spc.EXIT.NONE, 'named before 15 minutes after the run completed');
  const r = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: ranAt + 15 * MIN, run: g.run });
  assert.equal(r.code, spc.EXIT.STALE);
  assert.deepEqual(r.stale, [{ name: 'test', link: LINK, minutes: 15 }]);
});

test('check: a job with a conclusion but no completed_at still waits the 15 minutes (from its start), and the run is read', () => {
  const job = { status: 'in_progress', conclusion: 'success', completed_at: null, started_at: REAL_JOB.started_at };
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
    [jobKey('150404917042')]: { stdout: job },
    [runKey('48898751856')]: { stdout: { status: 'in_progress', updated_at: REAL_JOB.started_at } },
  });
  const startedAt = Date.parse(REAL_JOB.started_at);
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: startedAt + 60000, run: g.run }).code, spc.EXIT.NONE, 'a job finishing normally was named at once');
  assert.ok(g.calls.includes(runKey('48898751856')), 'the run was not read for a job with no completed_at');
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: startedAt + 15 * MIN, run: g.run }).code, spc.EXIT.STALE);
});

test('check: a stale job with no time anywhere is named at once, as minutes null', () => {
  const r = spc.check({
    pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT,
    run: fakeGh({
      [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
      [jobKey('150404917042')]: { stdout: { status: 'in_progress', conclusion: 'success', completed_at: null, started_at: null } },
      [runKey('48898751856')]: { stdout: { status: 'in_progress', updated_at: null } },
    }).run,
  });
  assert.equal(r.code, spc.EXIT.STALE);
  assert.deepEqual(r.stale, [{ name: 'test', link: LINK, minutes: null }]);
});

test('check: a pending check that is not an Actions job (an outside check) is not judged', () => {
  const r = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: fakeGh({ [checksKey(1)]: { status: 8, stdout: [{ name: 'vercel', bucket: 'pending', link: 'https://vercel.com/x' }] } }).run });
  assert.equal(r.code, spc.EXIT.NONE);
});

test('the .sh wrapper end to end: stdout names the check and link, exit 3; usage is 64; a dead gh is 2', { skip: SKIP_SHEBANG }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stalepend-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const checks = JSON.stringify([{ name: 'test', bucket: 'pending', link: LINK }]);
  fs.writeFileSync(path.join(bin, 'gh'), [
    '#!/bin/sh',
    `if [ "$1" = pr ]; then printf '%s' '${checks}'; exit 8; fi`,
    `if [ "$2" = "repos/${REPO}/actions/jobs/150404917042" ]; then printf '%s' '${JSON.stringify(REAL_JOB)}'; exit 0; fi`,
    'exit 1',
    '',
  ].join('\n'), { mode: 0o755 });
  const nodeDir = path.dirname(process.execPath);
  const script = path.join(__dirname, 'tools', 'stale-pending-check.sh');
  const go = (args, binDir) => spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${binDir}:${nodeDir}:/usr/bin:/bin` } });
  const r = go(['10884'], bin);
  assert.equal(r.status, 3, r.stderr);
  const [kind, name, link, minutes] = r.stdout.trim().split('\t');
  assert.deepEqual([kind, name, link], ['STALE', 'test', LINK]);
  assert.ok(Number(minutes) >= 15, 'minutes stale: ' + minutes);
  assert.equal(go([], bin).status, 64);
  assert.equal(go(['10884', '--min-minutes', 'x'], bin).status, 64);
  assert.equal(go(['10884', '--min-minutes', ''], bin).status, 64, 'an empty --min-minutes was read as 0');
  assert.equal(go(['10884', '--min-minutes', '0x10'], bin).status, 64, 'a hex --min-minutes was accepted');
  assert.equal(go(['10884', '--repo', '../..'], bin).status, 64, 'a repo of dots was accepted');
  assert.equal(go(['10884', '--min-minutes', '0'], bin).status, 3, 'a plain 0 was refused');
  const empty = path.join(dir, 'nogh');
  fs.mkdirSync(empty);
  assert.equal(go(['10884'], empty).status, 2, 'with no gh at all it read as clean');
});
