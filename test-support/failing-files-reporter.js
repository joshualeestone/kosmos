'use strict';
// kosmos#9703: a node --test reporter that writes which test FILES failed, as JSON, for the cut's rerun guard
// (tools/lib/cut-rerun-guard.sh). The guard used to read node's spec reporter TEXT ("test at <file>", "ℹ fail N");
// this reads node's reporter EVENTS, the documented interface, so a change in node's wording cannot move it.
//
// One JSON object, written only when the event stream ends (a killed run leaves no report, and the guard aborts):
//   {"complete": true, "fails": N, "files": [absolute paths, unique, sorted], "unattributed": K}
// N counts every test:fail event except a failing todo test, which node does not count as a failure (measured on
// node 26: its test:fail carries `todo`, and the run's "ℹ fail" tally leaves it out). A failing group counts too, as
// node counts it. K counts failures that name no file: the guard cannot rerun those, so it aborts on any.
module.exports = async function* failingFilesReporter(source) {
  const files = new Set();
  let fails = 0;
  let unattributed = 0;
  for await (const event of source) {
    if (event.type !== 'test:fail') continue;
    const data = event.data || {};
    if (data.todo !== undefined && data.todo !== false) continue;
    fails += 1;
    if (typeof data.file === 'string' && data.file !== '') files.add(data.file);
    else unattributed += 1;
  }
  yield JSON.stringify({ complete: true, fails, files: [...files].sort(), unattributed }) + '\n';
};
