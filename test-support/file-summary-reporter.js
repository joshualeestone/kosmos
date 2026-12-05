'use strict';
// kosmos#10135: a node --test reporter that writes, per test FILE, how many of its tests passed, failed and were
// skipped, and how long the file took, as JSON. It is how the list of node test files that need a Mac
// (tools/node-macos-only.txt) is kept honest: a file that passes on Linux only by SKIPPING its Mac work is green there
// and tests nothing, and a red count cannot show that. Compare this report from a Linux run with one from a Mac.
//
// One JSON object, written when the event stream ends:
//   {"complete": B, "files": {"<absolute path>": {"passed": N, "failed": N, "skipped": N, "ms": N|null}}, "unattributed": K}
// A test counts once, by its own pass or fail event: skipped when node marks it so (a `skip` option or t.skip()),
// else passed or failed. describe() suites are not counted, only the tests in them, except a skipped describe, which
// counts as ONE skip however many tests it holds (node reports none of them). So `skipped` is a floor, not a total. `ms` is the file's own duration from its test:summary event (null if none arrived).
// K counts events that name no file. B is true only once the run's root summary arrived, so a run cut off before node
// finished reads as incomplete. It reads node's reporter EVENTS, as test-support/failing-files-reporter.js does.
module.exports = async function* fileSummaryReporter(source) {
  const files = new Map();
  let unattributed = 0;
  let complete = false;
  const rowOf = (file) => {
    if (!files.has(file)) files.set(file, { passed: 0, failed: 0, skipped: 0, ms: null });
    return files.get(file);
  };
  for await (const event of source) {
    const data = event.data || {};
    if (event.type === 'test:summary') {
      if (data.file === undefined) complete = true;   // the run's root summary
      else if (typeof data.file === 'string' && data.file !== '' && Number.isFinite(data.duration_ms)) rowOf(data.file).ms = Math.round(data.duration_ms);
      continue;
    }
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const skipped = data.skip !== undefined && data.skip !== false;
    // A describe(): its tests are counted, not it. A SKIPPED describe is the exception: node runs none of its tests
    // and reports none (measured on node 26), so the suite's own event is the only trace of them, counted as one skip.
    if (data.details && data.details.type === 'suite' && !skipped) continue;
    if (typeof data.file !== 'string' || data.file === '') { unattributed += 1; continue; }
    const row = rowOf(data.file);
    if (skipped) row.skipped += 1;
    else if (event.type === 'test:fail') { if (data.todo === undefined || data.todo === false) row.failed += 1; }
    else row.passed += 1;
  }
  const out = {};
  for (const f of [...files.keys()].sort()) out[f] = files.get(f);
  yield JSON.stringify({ complete, files: out, unattributed }) + '\n';
};
