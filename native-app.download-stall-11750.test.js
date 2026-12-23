'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11750: WebKit sometimes gives a download its place and then never says it finished or failed (measured 12-22:
 * the second of three refused saves in the download selftest, 6 runs of 48), so the person saw nothing at all. The app
 * now watches each download it gives a place in Downloads: one still holding it after downloadStallSeconds with no byte written, no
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

test('#11750: the Downloads place is watched, and a place the person picked is not', () => {
  const decide = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  const handed = decide.match(/completionHandler\((there|dest)\)/g) || [];
  assert.deepEqual(handed.sort(), ['completionHandler(dest)', 'completionHandler(there)'], 'CONTROL: the two places handed to WebKit');
  assert.match(decide, /completionHandler\(dest\)\n[^\n]*tellPageDownload\(download, "saving", name: dest\.lastPathComponent\)\n\s+watchForStall\(download, dest: dest\)/,
    'the Downloads place is handed to WebKit unwatched');
  assert.equal((decide.match(/watchForStall\(/g) || []).length, 1, 'a place the person picked is watched too (a new file beside it is not theirs by their choice)');
});

test('#11750: the watch acts only on a download still at that place, with nothing written, in a refused folder, and fails it the usual way', () => {
  const watch = body('private func watchForStall(_ download: WKDownload, dest: URL)');
  assert.match(watch, /asyncAfter\(deadline: \.now\(\) \+ AppDelegate\.downloadStallSeconds\)/);
  assert.match(watch, /let key = ObjectIdentifier\(download\)\n/);
  assert.match(watch, /guard let self, let download, self\.downloadsInFlight\[key\] == dest else \{ return \}/, 'a finished, failed or replaced download is acted on');
  assert.ok(!/downloadsInFlight\.removeValue/.test(watch), 'the watch drops an entry by its address, which a later download can share');
  assert.match(watch, /DispatchQueue\.global\(qos: \.utility\)\.async \{ \[weak self, weak download\] in/, 'the folder check holds the download strongly');
  assert.match(watch, /if let f = check\.leftOver \{ logLine\("[^"\n]*\\\(\(f as NSString\)\.lastPathComponent\)"\) \}/, 'a leftover check file is logged by more than its name');
  // The folder check runs off the main queue (macOS may be asking the person about the folder), then comes back.
  const off = watch.indexOf('DispatchQueue.global(qos: .utility).async {');
  const probeAt = watch.indexOf('let check = AppDelegate.folderWriteRefusal(dir)');
  const back = watch.indexOf('DispatchQueue.main.async {');
  const decide = watch.indexOf('self.failIfStalled(download, dest: dest, refusal: check.refusal)');
  assert.ok(off > 0 && probeAt > off && back > probeAt && decide > back, 'the folder check is not off the main queue, or its answer is not taken back to it');
  const probe = body('static func folderWriteRefusal(_ dir: URL) -> (refusal: Int32?, leftOver: String?)');
  assert.match(probe, /open\(probe, O_WRONLY \| O_CREAT \| O_EXCL, 0o600\)/, 'the folder is checked some other way than an open');
  assert.match(probe, /close\(fd\)\n\s+return \(nil, unlink\(probe\) == 0 \? nil : probe\)/, 'the probe file is not removed, or a leftover is not reported');
  assert.match(watch, /if let f = check\.leftOver \{ logLine\(/, 'a leftover check file is not said in the log');
  // Back on the main queue, everything is read again before acting.
  const fail = body('private func failIfStalled(_ download: WKDownload, dest: URL, refusal: Int32?)');
  assert.match(fail, /guard self\.downloadsInFlight\[ObjectIdentifier\(download\)\] == dest else \{ return \}/, 'a download that finished or failed during the check is acted on');
  assert.match(fail, /downloadLooksStalled\(bytes: download\.progress\.completedUnitCount, fileThere: fileThere, folderRefusal: refusal\) else \{ return \}/,
    'a download that has written something, or whose folder can be written, is acted on');
  // Failed first, through the delegate's own path (another place offered for a refused folder), then marked and cancelled.
  const failAt = fail.indexOf('self.download(download, didFailWithError: stalledDownloadError(folderErrno: refusal), resumeData: nil)');
  const markAt = fail.indexOf('self.downloadsStalled.setObject(dest as NSURL, forKey: download)');
  const cancelAt = fail.indexOf('download.cancel {');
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
  assert.match(first, /^\s+if downloadsStalled\.object\(forKey: download\) != nil \{ downloadsStalled\.removeObject\(forKey: download\); downloadsTold\.remove\(download\); return \}$/,
    'the stalled check is not the first thing the failure path does');
});

test('#11750: a stalled download that finishes after all is put back in flight, so it is still marked and bounced', () => {
  const fin = body('func downloadDidFinish(_ download: WKDownload)');
  const back = fin.indexOf('downloadsInFlight[ObjectIdentifier(download)] = place as URL');
  const guardAt = fin.indexOf('guard let dest = downloadsInFlight.removeValue(forKey: ObjectIdentifier(download)) else { return }');
  assert.ok(back > 0 && guardAt > back, 'a stalled download that finishes returns before the mark');
  assert.match(SRC, /private let downloadsStalled = NSMapTable<WKDownload, NSURL>\.weakToStrongObjects\(\)/, 'the stalled table holds its downloads strongly');
});
