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

test('classify: the 12-11 job is stale from its completed_at; a queued or running job is not; a completed one still pending is', () => {
  assert.deepEqual(spc.classify(REAL_JOB, REAL_RUN), { stale: true, since: DONE_AT });
  assert.deepEqual(spc.classify({ status: 'queued', conclusion: null, completed_at: null }, { status: 'queued' }), { stale: false, since: null }, 'a queued job is a real wait');
  assert.deepEqual(spc.classify({ status: 'in_progress', conclusion: null, completed_at: null }, { status: 'in_progress' }), { stale: false, since: null }, 'a running job is a real wait');
  assert.deepEqual(spc.classify({ status: 'completed', conclusion: 'success', completed_at: REAL_JOB.completed_at }, REAL_RUN), { stale: true, since: DONE_AT }, 'a check still pending on a job GitHub calls completed is the same stale shape');
  // Each of the three signs alone makes it stale.
  assert.equal(spc.classify({ status: 'in_progress', conclusion: 'failure', completed_at: null }, null).stale, true, 'a conclusion alone');
  assert.equal(spc.classify({ status: 'completed', conclusion: null, completed_at: null }, null).stale, true, 'a completed status alone');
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
  // A job that already shows a conclusion still needs its run for a clock: a failed run read is a failed read,
  // never "stale at once", which would false-alarm on a job that is only now finishing.
  const concluded = { [jobKey('150404917042')]: { stdout: { status: 'in_progress', conclusion: 'success', completed_at: null } } };
  const noClock = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, ...concluded }).run });
  assert.equal(noClock.code, spc.EXIT.READ, 'a concluded job whose run could not be read was named');
  assert.deepEqual(noClock.stale, []);
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, [jobKey('150404917042')]: { status: 1, stdout: REAL_JOB } }).run }).code, spc.EXIT.READ, 'a failed gh api whose output still parsed read as an answer');
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, [jobKey('150404917042')]: { stdout: {} } }).run }).code, spc.EXIT.READ, 'a job with no status read as an answer');
  const queuedJob = { [jobKey('150404917042')]: { stdout: { status: 'queued', conclusion: null, completed_at: null } } };
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now, run: fakeGh({ ...pending, ...queuedJob, [runKey('48898751856')]: { status: 1, stdout: REAL_RUN } }).run }).code, spc.EXIT.READ, 'a failed run read whose output still parsed read as an answer');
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
  const forged = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: fakeGh({ [checksKey(1)]: { status: 8, stdout: [{ name: 'a\nSTALE\tb', bucket: 'pending', link: other } ] } }).run });
  assert.doesNotMatch(forged.errors.join(''), /\n/, 'a check name broke an error line');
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

test('check: a job with a conclusion but no completed_at waits 15 minutes from the run\'s last change, not from its own start', () => {
  // It ran 40 minutes and is only now being finalised: its start must not make it read as 40 minutes stale.
  const changedAt = Date.parse(REAL_JOB.started_at) + 40 * MIN;
  const job = { status: 'in_progress', conclusion: 'success', completed_at: null, started_at: REAL_JOB.started_at };
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
    [jobKey('150404917042')]: { stdout: job },
    [runKey('48898751856')]: { stdout: { status: 'in_progress', updated_at: new Date(changedAt).toISOString() } },
  });
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: changedAt + MIN, run: g.run }).code, spc.EXIT.NONE, 'a job finishing normally was named at once');
  assert.ok(g.calls.includes(runKey('48898751856')), 'the run was not read for a job with no completed_at');
  const r = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: changedAt + 15 * MIN, run: g.run });
  assert.equal(r.code, spc.EXIT.STALE);
  assert.equal(r.stale[0].minutes, 15);
});

test('check: a check still pending on a job GitHub calls completed is named after 15 minutes from its completed_at', () => {
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
    [jobKey('150404917042')]: { stdout: { status: 'completed', conclusion: 'success', completed_at: REAL_JOB.completed_at } },
  });
  assert.equal(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT + 15 * MIN - 1, run: g.run }).code, spc.EXIT.NONE);
  assert.deepEqual(spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT + 15 * MIN, run: g.run }).stale, [{ name: 'test', link: LINK, minutes: 15 }]);
});

test('check: two pending checks in one run read the run once, and both are named', () => {
  const link2 = `https://github.com/${REPO}/actions/runs/48898751856/job/150404917043`;
  const queued = { status: 'queued', conclusion: null, completed_at: null };
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }, { name: 'test 2', bucket: 'pending', link: link2 }] },
    [jobKey('150404917042')]: { stdout: queued },
    [jobKey('150404917043')]: { stdout: queued },
    [runKey('48898751856')]: { stdout: REAL_RUN },
  });
  const r = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: Date.parse(REAL_RUN.updated_at) + 15 * MIN, run: g.run });
  assert.equal(r.stale.length, 2);
  assert.equal(g.calls.filter((k) => k === runKey('48898751856')).length, 1, 'the shared run was read more than once');
});

test('makeRunner: each gh call gets the smaller of its own timeout and what is left of the budget; past the budget no call runs', () => {
  let clock = 1000;
  const seen = [];
  const spawn = (cmd, args, opts) => { seen.push({ cmd, timeout: opts.timeout }); return { status: 0, stdout: '[]' }; };
  const run = spc.makeRunner(spawn, () => clock, 1000);
  assert.deepEqual(run(['pr']), { status: 0, stdout: '[]' });
  clock = 1000 + spc.BUDGET_MS - 5000;
  run(['api']);
  clock = 1000 + spc.BUDGET_MS;
  assert.deepEqual(run(['api']), { status: -1, stdout: '' }, 'a call past the budget ran');
  assert.deepEqual(seen, [{ cmd: 'gh', timeout: spc.CALL_MS }, { cmd: 'gh', timeout: 5000 }]);
  // A spawn error (a timeout, a missing gh) is a failed read, never status 0.
  const failed = spc.makeRunner(() => ({ error: new Error('ETIMEDOUT'), status: null, stdout: '[]' }), () => 0, 0)(['pr']);
  assert.equal(failed.status, -1);
  const killed = spc.makeRunner(() => ({ status: null, signal: 'SIGTERM', stdout: '[]' }), () => 0, 0)(['pr']);
  assert.equal(killed.status, -1, 'a gh killed by a signal read as a finished call');
  // And a checks read the runner cut off is a failed read, even when what it got so far parses.
  const cut = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: () => ({ status: -1, stdout: '[]' }) });
  assert.equal(cut.code, spc.EXIT.READ, 'a cut-off checks read read as clean');
});

test('check: --repo in another case still judges the job; a completed_at a little in the future is not hidden', () => {
  const g = fakeGh({
    [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
    [jobKey('150404917042')]: { stdout: REAL_JOB },
  });
  const mixed = 'JoshuaLeeStone/Kosmos';
  const run = (args) => g.run(args.map((a) => (a === mixed ? REPO : a.replace(mixed, REPO))));
  const r = spc.check({ pr: '1', repo: mixed, minMinutes: 15, now: DONE_AT + 15 * MIN, run });
  assert.equal(r.code, spc.EXIT.STALE, 'a mixed-case --repo hid a stale job: ' + JSON.stringify(r));
  const skew = spc.check({ pr: '1', repo: REPO, minMinutes: 0, now: DONE_AT - 30000, run: g.run });
  assert.equal(skew.code, spc.EXIT.STALE, 'a clock behind GitHub hid the job at --min-minutes 0');
  assert.equal(skew.stale[0].minutes, 0);
});

test('check: control characters in a check name or link cannot break the output line', () => {
  const r = spc.check({
    pr: '1', repo: REPO, minMinutes: 0, now: DONE_AT,
    run: fakeGh({
      [checksKey(1)]: { status: 8, stdout: [{ name: 'te\tst\nSTALE\tforged', bucket: 'pending', link: LINK + '?a\tb\nc' }] },
      [jobKey('150404917042')]: { stdout: REAL_JOB },
    }).run,
  });
  assert.equal(r.stale.length, 1);
  assert.doesNotMatch(r.stale[0].name + r.stale[0].link, /[\t\n]/);
});

test('check: a stale job with no time anywhere is named at once, as minutes null', () => {
  const r = spc.check({
    pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT,
    run: fakeGh({
      [checksKey(1)]: { status: 8, stdout: [{ name: 'test', bucket: 'pending', link: LINK }] },
      // A start time is not a finish time, so it is never the clock: 40 minutes since the start is not 40 minutes stale.
      [jobKey('150404917042')]: { stdout: { status: 'in_progress', conclusion: 'success', completed_at: null, started_at: new Date(DONE_AT - 40 * MIN).toISOString() } },
      [runKey('48898751856')]: { stdout: { status: 'in_progress', updated_at: null } },
    }).run,
  });
  assert.equal(r.code, spc.EXIT.STALE);
  assert.deepEqual(r.stale, [{ name: 'test', link: LINK, minutes: null }]);
});

test('check: a pending check that is not an Actions job (an outside check) is not judged', () => {
  const r = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: fakeGh({ [checksKey(1)]: { status: 8, stdout: [{ name: 'vercel', bucket: 'pending', link: 'https://vercel.com/x' }] } }).run });
  assert.equal(r.code, spc.EXIT.NONE);
  assert.deepEqual(r.notes, ['pending check not judged (no job link): vercel'], 'an unjudged pending check was skipped in silence');
  const other = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: fakeGh({ [checksKey(1)]: { status: 8, stdout: [{ name: 'x', bucket: 'pending', link: 'https://github.com/someone/else/actions/runs/1/job/2' }] } }).run });
  assert.equal(other.code, spc.EXIT.NONE, 'a job in another repository was read under --repo');
  assert.deepEqual(other.notes, ['pending check not judged (a job in another repository): x']);
  const offHost = spc.check({ pr: '1', repo: REPO, minMinutes: 15, now: DONE_AT, run: fakeGh({ [checksKey(1)]: { status: 8, stdout: [{ name: 'y', bucket: 'pending', link: `https://other.host/${REPO}/actions/runs/1/job/2` }] } }).run });
  assert.deepEqual(offHost.notes, ['pending check not judged (no job link): y'], 'a link on another host was read as a job');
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
  // No GitHub token, and for the no-gh arm a PATH holding only bash, dirname and node: on a Linux runner
  // the real gh is in /usr/bin, and this test must never call GitHub.
  const quiet = { ...process.env };
  delete quiet.GH_TOKEN; delete quiet.GITHUB_TOKEN; delete quiet.GH_ENTERPRISE_TOKEN;
  const go = (args, pathDirs) => spawnSync('/bin/bash', [script, ...args], { encoding: 'utf8', env: { ...quiet, PATH: pathDirs } });
  const which = (cmd) => spawnSync('/bin/sh', ['-c', 'command -v ' + cmd], { encoding: 'utf8' }).stdout.trim();
  const tools = path.join(dir, 'tools-only');
  fs.mkdirSync(tools);
  fs.symlinkSync(process.execPath, path.join(tools, 'node'));
  fs.symlinkSync(which('dirname'), path.join(tools, 'dirname'));
  fs.symlinkSync(which('bash'), path.join(tools, 'bash'));
  const withGh = `${bin}:${tools}`;
  const r = go(['10884'], withGh);
  assert.equal(r.status, 3, r.stderr);
  const [kind, name, link, minutes] = r.stdout.trim().split('\t');
  assert.deepEqual([kind, name, link], ['STALE', 'test', LINK]);
  assert.ok(Number(minutes) >= 15, 'minutes stale: ' + minutes);
  assert.equal(go([], withGh).status, 64);
  assert.equal(go(['10884', '--min-minutes', 'x'], withGh).status, 64);
  assert.equal(go(['10884', '--min-minutes', ''], withGh).status, 64, 'an empty --min-minutes was read as 0');
  assert.equal(go(['10884', '--min-minutes', '0x10'], withGh).status, 64, 'a hex --min-minutes was accepted');
  assert.equal(go(['10884', '--repo', '../..'], withGh).status, 64, 'a repo of dots was accepted');
  assert.equal(go(['10884', '--min-minutes', '0'], withGh).status, 3, 'a plain 0 was refused');
  assert.ok(!fs.existsSync(path.join(tools, 'gh')));
  assert.equal(go(['10884'], tools).status, 2, 'with no gh at all it read as clean');
  const noNode = path.join(dir, 'no-node');
  fs.mkdirSync(noNode);
  fs.symlinkSync(which('dirname'), path.join(noNode, 'dirname'));
  const nn = go(['10884'], `${bin}:${noNode}`);
  assert.equal(nn.status, 2, 'with no node it did not say could-not-tell: ' + nn.stderr);
  assert.match(nn.stderr, /node not found/);
});
