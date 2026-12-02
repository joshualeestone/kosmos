// kosmos#9703: read the cut suite's failures report (test-support/failing-files-reporter.js) for the rerun guard,
// tools/lib/cut-rerun-guard.sh (kosmos_failures_report_read, which documents the output). Usage:
//   node failures-report-read.js <report.json> <repo>
// Prints `ok <fail count>` and the failing files relative to <repo>, or one `bad <reason>` line. Always exits 0.
'use strict';
const fs = require('fs');
const path = require('path');
const [report, repo] = process.argv.slice(2);
const bad = (why) => { process.stdout.write('bad ' + why + '\n'); process.exit(0); };
let raw;
try { raw = fs.readFileSync(report, 'utf8'); } catch (e) {
  bad('there is no failures report (' + report + '): the suite was killed before node finished, or a stage before node failed');
}
let r;
try { r = JSON.parse(raw); } catch (e) { bad('the failures report ' + report + ' is not JSON'); }
if (!r || r.complete !== true || !Number.isInteger(r.fails) || r.fails < 0 || !Array.isArray(r.files)
  || !Number.isInteger(r.unattributed) || r.unattributed < 0) {
  bad('the failures report ' + report + ' is incomplete or not in the reporter\'s shape');
}
const sum = r.summary;
if (!sum || !Number.isInteger(sum.failed) || !Number.isInteger(sum.cancelled) || r.fails !== sum.failed + sum.cancelled) {
  bad('the failures report counts ' + r.fails + ' failing test(s) but node\'s own summary counts ' +
    (sum ? sum.failed + ' failed and ' + sum.cancelled + ' cancelled (if every red reads this way, node may count differently on this version)' : 'nothing'));
}
if (r.unattributed > 0) bad(r.unattributed + ' failing test(s) name no file, so they cannot be re-run alone');
const roots = [repo];
try { roots.push(fs.realpathSync(repo)); } catch (e) { /* the raw path still serves */ }
const files = [];
for (const f of r.files) {
  if (typeof f !== 'string' || !path.isAbsolute(f) || /[\n\r]/.test(f)) bad('the failures report names a file that is not an absolute path');
  const forms = [f];
  try { forms.push(fs.realpathSync(f)); } catch (e) { /* a missing file is reported by the rerun as NOT FOUND */ }
  let rel = null;
  for (const root of roots) for (const form of forms) {
    const x = path.relative(root, form);
    if (rel === null && x !== '' && x !== '..' && !x.startsWith('..' + path.sep) && !path.isAbsolute(x)) rel = x;
  }
  if (rel === null || !/\.test\.js$/.test(rel)) bad('failing file ' + f + ' is not a .test.js file under ' + repo + ', so it cannot be re-run alone');
  if (!files.includes(rel)) files.push(rel);
}
if (r.fails > 0 && files.length === 0) bad('node reported ' + r.fails + ' failing test(s) but the report names no file');
process.stdout.write('ok ' + r.fails + '\n' + files.map((x) => x + '\n').join(''));
