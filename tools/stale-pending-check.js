#!/usr/bin/env node
'use strict';

/* kosmos#10902: name a check that GitHub left "pending" after its job finished.
 *
 * On 12-11 the merge pool held PR #10884 for about 3 hours. `gh pr checks` read one job as pending,
 * so the pool waited, which is right: it must never merge past a pending check. But GitHub's own
 * record of that job contradicted itself: job 150404917042 said status "in_progress" with conclusion
 * "success" and a completed_at, and its run 48898751856 said "completed". The status never moved,
 * so the check read pending forever, and nothing told anyone. A person noticed by hand, and an
 * empty commit got a fresh run.
 *
 * This is REPORT ONLY. It reads, and it says which pending checks are stale. It never treats one as
 * passed, never re-runs anything and never merges. A job that is only queued (no runner yet) is a
 * real wait and is left alone.
 *
 * A pending check is STALE when GitHub says its job finished anyway: the job is "completed", or has a
 * conclusion or a completed_at, or its run is "completed". It has been stale since the job's
 * completed_at, else the run's updated_at, and it is named once that is --min-minutes old.
 * (updated_at is when the run last changed, so a later event on the run only delays the report.)
 * A stale job with no time at all is named at once.
 *
 *   tools/stale-pending-check.sh <pr> [--repo owner/name] [--min-minutes N]
 *
 * stdout: one line per stale check: STALE<TAB><check name><TAB><job link><TAB><minutes stale, or "unknown">
 * Exit 0: no stale check. Pending ones, if any, are real waits, younger than --min-minutes, or not
 *         GitHub Actions jobs (an outside check, which this cannot judge; each is named on stderr).
 *         Exit 0 is never permission to merge: checks may still be pending, and only the pool's own
 *         pending test decides that.
 * Exit 3: at least one stale check, each named on stdout.
 * Exit 2: could not read: a gh call failed or answered something unreadable. Never read as clean.
 * Exit 64: usage.
 * Any other exit (node missing or crashed) also means it could not tell: only 0 is "no stale check".
 * One invocation spends at most about 2 minutes on gh in all; a read past that is a failed read.
 * Cost: one gh call for the checks, one per pending Actions job, and one per run of a job with no
 * completed_at (each run read once), so a pool that calls this often spends API rate on it.
 * A stale finding wins over a read failure for another check (it is actionable); the failure is still
 * said on stderr.
 */

const { spawnSync } = require('node:child_process');

const EXIT = { NONE: 0, READ: 2, STALE: 3, USAGE: 64 };
const JOB_LINK = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/job\/(\d+)(?:[/?#]|$)/;
const CALL_MS = 60000;
const BUDGET_MS = 120000;

/** Control characters are taken out, so a check name or link cannot break or forge an output line. */
function oneLine(text) {
  return String(text).replace(/[\u0000-\u001f\u007f]/g, ' ');
}

/** Is a pending check's job finished in GitHub's own record? Returns { stale, since } (since: ms or null). */
function classify(job, run) {
  if (!job) return { stale: false, since: null };
  const runDone = !!run && run.status === 'completed';
  const finished = job.status === 'completed' || job.conclusion != null || job.completed_at != null || runDone;
  if (!finished) return { stale: false, since: null };
  const at = Date.parse(job.completed_at || '') || Date.parse((run && run.updated_at) || '');
  return { stale: true, since: Number.isFinite(at) ? at : null };
}

function parseJson(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

/**
 * Check one PR. run(args) runs gh with args and returns { status, stdout }; now is ms.
 * Returns { code, stale: [{ name, link, minutes }], errors: [string] }.
 */
function check({ pr, repo, minMinutes, now, run }) {
  const errors = [];
  // gh pr checks may exit 8 while checks are pending and still print the JSON, so its exit code is not
  // the answer; a call the runner cut off (status -1: a timeout, the budget, no gh) is a failed read.
  const checksRes = run(['pr', 'checks', String(pr), '--repo', repo, '--json', 'name,bucket,link']);
  const checks = checksRes.status === -1 ? undefined : parseJson(checksRes.stdout);
  if (!Array.isArray(checks)) return { code: EXIT.READ, stale: [], errors: ['could not read the checks of #' + pr], notes: [] };
  const stale = [];
  const notes = [];
  const runs = new Map();   // run id -> parsed run, so checks that share a run read it once
  for (const c of checks) {
    if (!c || c.bucket !== 'pending') continue;
    const m = JOB_LINK.exec(String(c.link || ''));
    // Not a link to an Actions job (an outside check, or a link of another shape): nothing here to compare.
    // Said on stderr, so exit 0 is never read as every pending check having been judged.
    if (!m) { notes.push('pending check not judged (no job link): ' + oneLine(c.name)); continue; }
    // A job in another repository cannot be read under --repo: not judged, rather than a failed read every pass.
    if (m[1].toLowerCase() !== repo.toLowerCase()) { notes.push('pending check not judged (a job in another repository): ' + oneLine(c.name)); continue; }
    const jobRes = run(['api', `repos/${repo}/actions/jobs/${m[3]}`]);
    const job = jobRes.status === 0 ? parseJson(jobRes.stdout) : undefined;
    if (!job || typeof job !== 'object' || typeof job.status !== 'string') { errors.push('could not read job ' + m[3] + ' (' + oneLine(c.name) + ')'); continue; }
    let runObj = null;
    // The run is read whenever the job carries no completed_at: it may be the only sign the job finished,
    // and otherwise the only time to measure from.
    if (job.completed_at == null) {
      if (!runs.has(m[2])) {
        const runRes = run(['api', `repos/${repo}/actions/runs/${m[2]}`]);
        runs.set(m[2], runRes.status === 0 ? parseJson(runRes.stdout) : undefined);
      }
      runObj = runs.get(m[2]);
      if (!runObj || typeof runObj !== 'object' || typeof runObj.status !== 'string') { errors.push('could not read run ' + m[2] + ' (' + oneLine(c.name) + ')'); continue; }
    }
    const v = classify(job, runObj);
    if (!v.stale) continue;
    // A stale job with no time to measure from is named at once: it is stale, and waiting for a
    // clock that will never start is the silence this exists to end.
    const minutes = v.since == null ? null : Math.max(0, Math.floor((now - v.since) / 60000));
    if (minutes != null && minutes < minMinutes) continue;
    stale.push({ name: oneLine(c.name), link: oneLine(c.link), minutes });
  }
  const code = stale.length ? EXIT.STALE : errors.length ? EXIT.READ : EXIT.NONE;
  return { code, stale, errors, notes };
}

/**
 * The gh runner. A hung gh (network, an auth prompt) must not hang the pool that calls this: each call
 * has a timeout, the whole invocation a budget, and a read cut off by either is a failed read.
 */
function makeRunner(spawn, clock, startedAt) {
  return (args) => {
    const left = BUDGET_MS - (clock() - startedAt);
    if (left <= 0) return { status: -1, stdout: '' };
    const r = spawn('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: Math.min(CALL_MS, left) });
    // A spawn error, or a gh killed by a signal (status null), is a cut-off call.
    return { status: r.error || r.status == null ? -1 : r.status, stdout: r.stdout || '' };
  };
}

function main(argv) {
  let pr = null; let repo = 'joshualeestone/kosmos'; let minMinutes = 15;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') repo = argv[++i];
    else if (a === '--min-minutes') minMinutes = /^\d+$/.test(String(argv[++i])) ? Number(argv[i]) : NaN;
    else if (/^\d+$/.test(a) && pr == null) pr = a;
    else { pr = null; break; }
  }
  if (pr == null || !/^[\w.-]+\/[\w.-]+$/.test(String(repo)) || /(^|\/)\.+(\/|$)/.test(String(repo)) || !Number.isFinite(minMinutes)) {
    process.stderr.write('usage: tools/stale-pending-check.sh <pr> [--repo owner/name] [--min-minutes N]\n');
    return EXIT.USAGE;
  }
  const startedAt = Date.now();
  const run = makeRunner(spawnSync, Date.now, startedAt);
  const res = check({ pr, repo, minMinutes, now: startedAt, run });
  for (const s of res.stale) process.stdout.write(`STALE\t${s.name}\t${s.link}\t${s.minutes == null ? 'unknown' : s.minutes}\n`);
  for (const e of res.errors.concat(res.notes)) process.stderr.write(e + '\n');
  return res.code;
}

module.exports = { classify, check, main, makeRunner, EXIT, CALL_MS, BUDGET_MS };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write('could not tell: ' + (err && err.message) + '\n');
    process.exitCode = EXIT.READ;
  }
}
