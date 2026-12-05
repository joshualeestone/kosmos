'use strict';
/**
 * kosmos#9465: run, on a Windows runner, every test file the Windows job does NOT select (tools/windows-tests.js; a file
 * it excludes with a card, HOST_BRANCH_EXCLUDED, is left out here too), one at a time, one shard of them. .github/workflows/windows-rest.yml runs it nightly on main; it is never a PR's check.
 * It takes no arguments. WINDOWS_TESTS_SHARD=k/n is the shard; WINDOWS_REST_OUT is the JSON file it writes.
 *
 * A red file is run once more at the end of the shard: red twice is red, red once is flaky (logged, and in the JSON,
 * not a red). A file not reached within START_BUDGET_MS is red ("not run"), and then nothing is tried again, so the
 * shard ends with a verdict before the job's own limit. A file whose every test skips is green here and only logged:
 * these files say nothing about Windows, so no one list says which may. A file that exits before it registers a test
 * reads as one passing test (node's own summary); this cannot tell.
 * Off Windows it refuses, as windows-tests.js does (kosmos#9411).
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const wt = require('./windows-tests.js');

const PER_TEST_MS = 60000;
const PER_FILE_MS = 240000;
const START_BUDGET_MS = 40 * 60 * 1000;

/* From tools/run-tests.sh: every dead address it sets, its other settings that mean something here, and the guards it
   loads into every process. Left out: the stand-in gh and vercel (shell scripts, which Windows cannot run; the hosted
   runner's own gh holds no token, and tool-guard.js names a file that calls it), the pre-push lock path (a POSIX path),
   and what only matters on a computer somebody uses: the per-run temp folder, the unsets and the time scale. */
const ISOLATION = {
  KOSMOS_NO_LEGACY_MIGRATION: '1',
  AGENT_WORKFORCE_CREATED_URL: 'http://127.0.0.1:9/api/created',
  AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback',
  AGENT_WORKFORCE_COMMUNITY_URL: 'http://127.0.0.1:9/',
  KOSMOS_UPDATE_PAUSE_URL: 'http://127.0.0.1:9/v1/meta',
  KOSMOS_CATALOGUE_BASE: 'http://127.0.0.1:9/',
  QUEUED_HEAVY_ANNOUNCE: '0',
  AGENT_WORKFORCE_PERSON_LOCALE: 'en',
  AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS: '1',   // relay#928: the tests' sandboxed boards run without the token
  KOSMOS_SLOW_REQUEST_MS: '86400000',
};
const GUARDS = ['launch-guard.js', 'tool-guard.js', 'fresh-connections.js'];

/* Repo-relative, with forward slashes, sorted: engine/ and the root, the two places tools/run-tests.sh runs. */
function restFiles(root) {
  const ls = (d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.test.js'));
  const all = [...ls('.'), ...ls('engine').map((f) => 'engine/' + f)];
  const taken = new Set([...wt.selectTree(root).map((f) => f.split('\\').join('/')), ...Object.keys(wt.HOST_BRANCH_EXCLUDED)]);
  return all.filter((f) => !taken.has(f)).sort();
}

/* { ok, why, failing } for one finished run (spawnSync's answer). */
function read(run, file) {
  const out = `${run.stdout || ''}\n${run.stderr || ''}`.replace(/\r/g, '');
  if (run.status === null) return { ok: false, why: (run.error && run.error.code) || run.signal || 'killed', failing: wt.failingTests(out, file) };
  if (run.status !== 0) return { ok: false, why: 'exit ' + run.status, failing: wt.failingTests(out, file) };
  const n = (k) => { const m = out.match(new RegExp('^ℹ ' + k + ' (\\d+)$', 'm')); return m ? Number(m[1]) : 0; };
  if (!n('tests')) return { ok: false, why: 'no test summary', failing: [] };
  return { ok: true, allSkip: n('skipped') === n('tests') };
}

/* Runs `files` with runOne(file) -> { ok, why, failing, allSkip }; a red one again after the rest. overBudget() true:
   nothing more is started. */
function runAll(files, runOne, overBudget = () => false) {
  const red = []; const flaky = []; const allSkip = []; const first = []; let ran = 0;
  const asRed = (file, r) => red.push({ file, why: r.why, failing: r.failing || [] });
  for (const f of files) {
    if (overBudget()) { asRed(f, { why: 'not run' }); continue; }
    const r = runOne(f, 1);
    ran += 1;
    if (!r.ok) first.push([f, r]); else if (r.allSkip) allSkip.push(f);
  }
  for (const [f, r] of first) {
    if (overBudget()) { asRed(f, { ...r, why: r.why + ', not tried again' }); continue; }
    const again = runOne(f, 2);
    if (again.ok) flaky.push(f); else asRed(f, again);
  }
  return { red, flaky, allSkip, ran };
}

/* windows-tests.js's refusal (kosmos#9411), for this tool. */
function refusal(argv, env, platform) {
  const usage = 'usage: node tools/windows-rest.js (no arguments). It is the nightly Windows run (.github/workflows/windows-rest.yml).';
  const stop = wt.refusal(argv, env, platform);
  return stop && { code: stop.code, text: 'windows-rest: nothing was run. ' + (argv.length ? 'It takes no arguments. '
    : 'It runs some 1,600 test files and takes no turn in this computer\'s test queue, so it refuses on ' + platform + '. ') + usage };
}

function main() {
  const stop = refusal(process.argv.slice(2), process.env, process.platform);
  if (stop) { console.log(stop.text); return stop.code; }
  const root = path.join(__dirname, '..');
  const shard = wt.parseShard(process.env.WINDOWS_TESTS_SHARD);
  if (shard && shard.error) { console.log('windows-rest: ' + shard.error + '; refusing to run'); return 1; }
  const all = restFiles(root);
  const files = wt.shardFiles(all, shard);
  if (files.length === 0) { console.log('windows-rest: no files; refusing to report green'); return 1; }
  console.log(`windows-rest: ${files.length} of ${all.length} unselected files, shard ${shard ? `${shard.k}/${shard.n}` : 'all'}, node ${process.version}`);
  const env = { ...wt.childEnv(), ...ISOLATION };
  const guards = GUARDS.flatMap((g) => ['--require', path.join(root, 'test-support', g)]);
  const began = Date.now();
  const { red, flaky, allSkip, ran } = runAll(files, (file, attempt) => {
    const t0 = Date.now();
    const run = cp.spawnSync(process.execPath, ['--test', ...guards, `--test-timeout=${PER_TEST_MS}`, file], {
      cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: PER_FILE_MS, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const r = read(run, file);
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${Math.round((Date.now() - t0) / 1000)}s ${file}${r.ok ? '' : ` (${r.why})`}${attempt === 2 ? ' second try' : ''}`);
    if (!r.ok) {
      for (const n of r.failing) console.log('    ✖ ' + n);
      // As windows-tests.js: stdout alone when it has the failing-tests section, so a file's stderr stays out of it.
      const section = /^\s*✖ failing tests:\s*$/m.test(String(run.stdout || '').replace(/\r/g, ''));
      for (const l of wt.failureDetail(section ? run.stdout : `${run.stdout || ''}\n${run.stderr || ''}`)) console.log('    ' + l);
    }
    return r;
  }, () => Date.now() - began > START_BUDGET_MS);
  for (const f of allSkip) console.log(`ALL SKIP ${f}`);
  for (const f of flaky) console.log(`FLAKY ${f}: red, then green on its second try`);
  for (const r of red) console.log(`RED ${r.file}: ${r.why}`);
  if (process.env.WINDOWS_REST_OUT) {
    fs.writeFileSync(process.env.WINDOWS_REST_OUT, JSON.stringify({ shard: shard ? shard.k : 1, shards: shard ? shard.n : 1, files: files.length, ran, red, flaky }));
  }
  console.log(`windows-rest: ${files.length - red.length} passed (${flaky.length} on the second try), ${red.length} red`);
  return red.length ? 1 : 0;
}

module.exports = { restFiles, read, runAll, refusal, ISOLATION, GUARDS };

if (require.main === module) process.exitCode = main();
