'use strict';
// kosmos#9703: a node --test reporter that writes which test FILES failed, as JSON, for the cut's rerun guard
// (tools/lib/cut-rerun-guard.sh). The guard used to read node's spec reporter TEXT ("test at <file>", "ℹ fail N");
// this reads node's reporter EVENTS, the documented interface, so a change in node's wording cannot move it.
//
// One JSON object, written when the event stream ends:
//   {"complete": B, "fails": N, "files": [absolute paths, unique, sorted], "unattributed": K, "summary": S}
// N counts every test:fail event except a failing todo test, which node does not count as a failure. K counts
// failures that name no file: the guard cannot rerun those, so it aborts on any. S is the run's own root
// test:summary counts ({failed, cancelled}), and B is true only once that summary arrived, so a run cut off
// before node finished reads as incomplete. The guard (tools/lib/failures-report-read.js) aborts unless
// N == failed + cancelled: node emits a test:fail for each cancelled test too, so a failure node counted
// without an event to name its file cannot be waved through as contention.
module.exports = async function* failingFilesReporter(source) {
  const files = new Set();
  let fails = 0;
  let unattributed = 0;
  let summary = null;
  for await (const event of source) {
    const data = event.data || {};
    if (event.type === 'test:summary' && data.file === undefined && data.counts) {
      summary = { failed: data.counts.failed, cancelled: data.counts.cancelled };   // the run's root summary
      continue;
    }
    if (event.type !== 'test:fail') continue;
    if (data.todo !== undefined && data.todo !== false) continue;
    fails += 1;
    if (typeof data.file === 'string' && data.file !== '') files.add(data.file);
    else unattributed += 1;
  }
  yield JSON.stringify({ complete: summary !== null, fails, files: [...files].sort(), unattributed, summary }) + '\n';
};
