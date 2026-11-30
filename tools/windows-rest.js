'use strict';
/**
 * kosmos#9465: run, on a Windows runner, every test file the Windows job does NOT select (tools/windows-tests.js), one
 * at a time, one shard of them. .github/workflows/windows-rest.yml runs it nightly on main; it is never a PR's check.
 * It takes no arguments. WINDOWS_TESTS_SHARD=k/n is the shard; WINDOWS_REST_OUT is the JSON file it writes.
 *
 * A red file is run once more at the end of the shard: red twice is red, red once is flaky (logged, and in the JSON,
 * not a red). A file that exits 0 without node's test summary is red too: nothing says its tests ran.
 * Off Windows it refuses, as windows-tests.js does (kosmos#9411).
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const wt = require('./windows-tests.js');

const PER_TEST_MS = 60000;
const PER_FILE_MS = 240000;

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
  if (!/^ℹ tests \d+$/m.test(out)) return { ok: false, why: 'no test summary', failing: [] };
  return { ok: true };
}

/* Runs `files` with runOne(file) -> { ok, why, failing }; a red one again after the rest. */
function runAll(files, runOne) {
  const red = []; const flaky = [];
  const first = files.filter((f) => !runOne(f, 1).ok);
  for (const f of first) {
    const again = runOne(f, 2);
    if (again.ok) flaky.push(f); else red.push({ file: f, why: again.why, failing: again.failing || [] });
  }
  return { red, flaky };
}

function main() {
  const stop = wt.refusal(process.argv.slice(2), process.env, process.platform);
  if (stop) { console.log('windows-rest: ' + stop.text); return stop.code; }
  const root = path.join(__dirname, '..');
  const shard = wt.parseShard(process.env.WINDOWS_TESTS_SHARD);
  if (shard && shard.error) { console.log('windows-rest: ' + shard.error + '; refusing to run'); return 1; }
  const all = restFiles(root);
  const files = wt.shardFiles(all, shard);
  if (files.length === 0) { console.log('windows-rest: no files; refusing to report green'); return 1; }
  console.log(`windows-rest: ${files.length} of ${all.length} unselected files, shard ${shard ? `${shard.k}/${shard.n}` : 'all'}, node ${process.version}`);
  const env = wt.childEnv();
  const { red, flaky } = runAll(files, (file, attempt) => {
    const t0 = Date.now();
    const run = cp.spawnSync(process.execPath, ['--test', `--test-timeout=${PER_TEST_MS}`, file], {
      cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: PER_FILE_MS, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const r = read(run, file);
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${Math.round((Date.now() - t0) / 1000)}s ${file}${r.ok ? '' : ` (${r.why})`}${attempt === 2 ? ' second try' : ''}`);
    if (!r.ok) {
      for (const n of r.failing) console.log('    ✖ ' + n);
      for (const l of wt.failureDetail(`${run.stdout || ''}\n${run.stderr || ''}`)) console.log('    ' + l);
    }
    return r;
  });
  for (const f of flaky) console.log(`FLAKY ${f}: red, then green on its second try`);
  for (const r of red) console.log(`RED ${r.file}: ${r.why}`);
  if (process.env.WINDOWS_REST_OUT) {
    fs.writeFileSync(process.env.WINDOWS_REST_OUT, JSON.stringify({ shard: shard ? shard.k : 1, shards: shard ? shard.n : 1, ran: files.length, red, flaky }));
  }
  console.log(`windows-rest: ${files.length - red.length} passed (${flaky.length} on the second try), ${red.length} red`);
  return red.length ? 1 : 0;
}

module.exports = { restFiles, read, runAll };

if (require.main === module) process.exitCode = main();
