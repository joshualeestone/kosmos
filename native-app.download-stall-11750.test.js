'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11750: WebKit sometimes gives a download its place and then never says it finished or failed (measured 12-22:
 * the second of three refused saves in the download selftest, 6 runs of 48), so the person saw nothing at all. The app
 * now watches each download it gives a place: one still holding it after downloadStallSeconds with no byte written, no
 * file there, and a folder this app cannot create a file in, is treated as failed through WebKit's own failure path,
 * then cancelled.
 *
 * The decision (downloadLooksStalled) and the failure it becomes (stalledDownloadError) are pure, with rows in
 * --kosmos-app-mode-selftest. This reads the wiring from source, which no selftest can force: WebKit's stall is not
 * something a test can make happen on purpose.
 *
 *   node --test native-app.download-stall-11750.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
function body(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n    }\n', at) + 6);
}

test('#11750: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
});

test('#11750: every place given to a download is watched, the person\'s chosen place and Downloads alike', () => {
  const decide = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  const handed = decide.match(/completionHandler\((there|dest)\)/g) || [];
  assert.deepEqual(handed.sort(), ['completionHandler(dest)', 'completionHandler(there)'], 'CONTROL: the two places handed to WebKit');
  for (const v of ['there', 'dest']) {
    assert.match(decide, new RegExp('completionHandler\\(' + v + '\\)\\n[^\\n]*tellPageDownload\\(download, "saving", name: ' + v
      + '\\.lastPathComponent\\)\\n\\s+watchForStall\\(download, dest: ' + v + '\\)'), 'the place ' + v + ' is handed to WebKit unwatched');
  }
});

test('#11750: the watch acts only on a download still at that place, with nothing written, and fails it the usual way', () => {
  const watch = body('private func watchForStall(_ download: WKDownload, dest: URL)');
  assert.match(watch, /asyncAfter\(deadline: \.now\(\) \+ AppDelegate\.downloadStallSeconds\)/);
  assert.match(watch, /self\.downloadsInFlight\[ObjectIdentifier\(download\)\] == dest else \{ return \}/, 'a finished, failed or replaced download is acted on');
  assert.match(watch, /downloadLooksStalled\(bytes: download\.progress\.completedUnitCount, fileThere: fileThere, folderRefusal: refusal\) else \{ return \}/,
    'a download that has written something, or whose folder can be written, is acted on');
  assert.match(watch, /let refusal = self\.folderWriteRefusal\(dest\.deletingLastPathComponent\(\)\)/, 'the folder is not tried by creating a file');
  const probe = body('private func folderWriteRefusal(_ dir: URL) -> Int32?');
  assert.match(probe, /open\(probe, O_WRONLY \| O_CREAT \| O_EXCL, 0o600\)/, 'the folder is checked some other way than an open');
  assert.match(probe, /close\(fd\); unlink\(probe\); return nil/, 'the probe file is left behind');
  // Failed first, through the delegate's own path (another place offered for a refused folder), then marked and cancelled.
  const failAt = watch.indexOf('self.download(download, didFailWithError: stalledDownloadError(folderErrno: refusal), resumeData: nil)');
  const markAt = watch.indexOf('self.downloadsStalled.add(download)');
  const cancelAt = watch.indexOf('download.cancel {');
  assert.ok(failAt > 0 && markAt > failAt && cancelAt > markAt, 'the order is: fail it the usual way, mark it, cancel it');
  assert.match(SRC, /static let downloadStallSeconds: TimeInterval = 10\n/);
});

test('#11750: the self-test\'s expected total counts the seven stall rows', () => {
  const rows = (SRC.match(/"#11750: /g) || []).length;   // each row's label; the log lines say "kosmos#11750
  assert.equal(rows, 7, 'the #11750 rows changed; the expected total must move with them');
  assert.match(SRC, /let expected = \d+   \/\/ kosmos#11750: \+7 /, 'the expected total does not say it counts the stall rows');
});

test('#11750: WebKit\'s own answer to that cancel is not said a second time', () => {
  const fail = body('@objc(download:didFailWithError:resumeData:)');
  const first = fail.split('\n').find((l) => /^\s+(let|if|guard|downloads|tell)/.test(l));
  assert.match(first, /^\s+if downloadsStalled\.contains\(download\) \{ downloadsStalled\.remove\(download\); downloadsTold\.remove\(download\); return \}$/,
    'the stalled check is not the first thing the failure path does');
});
