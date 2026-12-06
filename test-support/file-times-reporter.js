'use strict';
// kosmos#9889 PROBE (branch filetimes-9889, not for merge): per test FILE, the summed duration of its top-level
// tests and suites, from node's reporter events. Top-level tests in one file run one after another, so the sum is
// that file's test time (its process start is not in it). One JSON object when the stream ends:
//   {"files": {"<path>": {"ms": N, "tests": K, "fails": F}}, "complete": B}
module.exports = async function* fileTimesReporter(source) {
  const files = {};
  let complete = false;
  for await (const event of source) {
    const d = event.data || {};
    if (event.type === 'test:summary' && d.file === undefined) { complete = true; continue; }
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    if (d.nesting !== 0 || typeof d.file !== 'string') continue;
    const f = (files[d.file] = files[d.file] || { ms: 0, tests: 0, fails: 0 });
    f.ms += (d.details && d.details.duration_ms) || 0;
    f.tests += 1;
    if (event.type === 'test:fail') f.fails += 1;
  }
  yield JSON.stringify({ files, complete }) + '\n';
};
