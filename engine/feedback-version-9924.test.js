'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9924: a pulled feedback report recorded its date, install and time, and not the Kosmos version that sent it,
   so a report saying a fault is "still present" could not be told from an install that had not updated. The send now
   carries the version and platform, the pull writes them into the report's header, and triage shows them beside each
   item. A report from before has neither and reads "version not recorded", never a guess. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fbversion-9924-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const feedback = require('./feedback');
const feedbacksend = require('./feedbacksend');
const feedbackpull = require('./feedbackpull');
const triage = require('./feedback-triage');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

test('platformWord: one word per platform, cloud over linux, unknown for anything else', () => {
  assert.equal(feedback.platformWord('darwin', false), 'mac');
  assert.equal(feedback.platformWord('win32', false), 'windows');
  assert.equal(feedback.platformWord('linux', false), 'linux');
  assert.equal(feedback.platformWord('linux', true), 'cloud');
  assert.equal(feedback.platformWord('freebsd', false), 'unknown');
  assert.equal(feedback.appVersion(), require('../package.json').version);
});

test('the version is stamped when the report is written, and the send carries the stamp, not the running version', () => {
  feedback.write('the composer lost my draft', { date: '2026-12-02' });
  const raw = feedback.read('2026-12-02');
  assert.deepEqual(feedback.frontmatterVersion(raw), { version: require('../package.json').version, platform: feedback.platformWord() });
  assert.match(raw.split('\n---\n')[0], /\ngenerated_at: \S+$/, 'generated_at stays the last header line');
  // Written on an older version, sent after an update: the send says the older one.
  fs.writeFileSync(feedback.pathFor('2026-12-02'), raw.replace(/^version: .*$/m, 'version: 0.8.40'));
  assert.equal(feedbacksend.payload('2026-12-02').version, '0.8.40');
  // Written before #9924 (no lines at all): the send carries neither, never a guess.
  fs.writeFileSync(feedback.pathFor('2026-12-02'), raw.replace(/^(?:version|platform): .*\n/gm, ''));
  const p = feedbacksend.payload('2026-12-02');
  assert.ok(!('version' in p) && !('platform' in p), JSON.stringify(Object.keys(p)));
});

test('restampVersion: one step, before generated_at, or before the closing --- when there is none', () => {
  const v = require('../package.json').version;
  const p = feedback.platformWord();
  assert.equal(feedback.restampVersion('---\ndate: 2026-12-01\ninstall: i\ngenerated_at: T\n---\n'),
    '---\ndate: 2026-12-01\ninstall: i\nversion: ' + v + '\nplatform: ' + p + '\ngenerated_at: T\n---\n', 'a header from before #9924 gains the lines');
  assert.equal(feedback.restampVersion('---\ndate: 2026-12-01\nversion: 0.1.0\nplatform: linux\ngenerated_at: T\n---\n'),
    '---\ndate: 2026-12-01\nversion: ' + v + '\nplatform: ' + p + '\ngenerated_at: T\n---\n', 'old lines replaced, not doubled');
  assert.equal(feedback.restampVersion('---\ndate: 2026-12-01\n---\n'),
    '---\ndate: 2026-12-01\nversion: ' + v + '\nplatform: ' + p + '\n---\n', 'no generated_at: still stamped, inside the header');
});

test('a note on a report written before #9924 (no version lines) stamps them once', () => {
  feedback.write('the board froze on the tasks tab', { date: '2026-12-01' });
  const raw = feedback.read('2026-12-01');
  fs.writeFileSync(feedback.pathFor('2026-12-01'), raw.replace(/^(?:version|platform): .*\n/gm, ''));
  assert.deepEqual(feedback.frontmatterVersion(feedback.read('2026-12-01')), { version: null, platform: null }, 'the control: stamp-less');
  assert.equal(feedback.note(undefined, 'still froze after a restart', '2026-12-01').ok, true);
  const head = feedback.read('2026-12-01').split('\n---\n')[0];
  assert.equal((head.match(/^version: /gm) || []).length, 1, head);
  assert.match(head, /\nplatform: \w+\ngenerated_at: \S+$/);
});

test('a note added later restamps the version, once, before generated_at', () => {
  feedback.write('the task list did not refresh', { date: '2026-12-03' });
  const raw = feedback.read('2026-12-03');
  fs.writeFileSync(feedback.pathFor('2026-12-03'), raw.replace(/^version: .*$/m, 'version: 0.8.40'));
  const r = feedback.note(undefined, 'it did after a reload', '2026-12-03');
  assert.equal(r.ok, true, JSON.stringify(r));
  const head = feedback.read('2026-12-03').split('\n---\n')[0];
  assert.equal((head.match(/^version: /gm) || []).length, 1, head);
  assert.equal((head.match(/^platform: /gm) || []).length, 1, head);
  assert.match(head, new RegExp('\\nversion: ' + require('../package.json').version.replace(/\./g, '\\.') + '\\nplatform: \\w+\\ngenerated_at: \\S+$'));
});

test('the pull writes version and platform into the header, and leaves both out of a record from before', () => {
  const md = feedbackpull.toMarkdown({ install: 'inst', date: '2026-12-04', generated_at: '2026-12-04T10:00:00Z', version: '0.8.45', platform: 'mac', body: 'b' });
  const header = md.split('\n---\n')[0];
  assert.match(header, /\nversion: 0\.8\.45\n/);
  assert.match(header, /\nplatform: mac\n/);
  assert.match(header, /\ngenerated_at: 2026-12-04T10:00:00Z$/, 'generated_at stays the last header line');
  const old = feedbackpull.toMarkdown({ install: 'inst', date: '2026-12-01', generated_at: '2026-12-01T10:00:00Z', body: 'b' });
  assert.doesNotMatch(old, /version:|platform:/, 'a record from before #9924 gets no blank or guessed lines');
  const hostile = feedbackpull.toMarkdown({ install: 'i', date: '2026-12-04', generated_at: 'T', version: '0.8.45\n---\ninjected: x', platform: 'mac\nevil: y', body: 'b' });
  assert.equal(hostile.split('\n').filter((l) => l === '---').length, 2, 'a newline in a stored field cannot end the header early');
  assert.doesNotMatch(hostile, /^injected:|^evil:/m);
  assert.deepEqual(feedback.frontmatterVersion(hostile), { version: null, platform: null }, 'and neither malformed value is read back');
  assert.deepEqual(feedback.frontmatterVersion(md), { version: '0.8.45', platform: 'mac' });
  assert.deepEqual(feedback.frontmatterVersion(old), { version: null, platform: null });
});

test('frontmatterVersion reads only the header and only a well-formed value', () => {
  assert.deepEqual(feedback.frontmatterVersion('---\ndate: 2026-12-04\n---\nversion: 9.9.9\nplatform: mac\n'), { version: null, platform: null }, 'body lines are not the header');
  assert.deepEqual(feedback.frontmatterVersion('---\nversion: not a version\nplatform: toaster\n---\nb\n'), { version: null, platform: null });
  assert.deepEqual(feedback.frontmatterVersion('no header at all'), { version: null, platform: null });
});

test('triage shows the version each item was reported on, and "version not recorded" for an old report', () => {
  const dir = path.join(SANDBOX, 'pulled');
  fs.mkdirSync(dir, { recursive: true });
  const item = 'The task list never refreshes after I add a task, I have to reload the page every time.';
  fs.writeFileSync(path.join(dir, '2026-12-04__a.md'), feedbackpull.toMarkdown({ install: 'a', date: '2026-12-04', generated_at: '2026-12-04T10:00:00Z', version: '0.8.45', platform: 'mac', body: '- ' + item + '\n' }));
  fs.writeFileSync(path.join(dir, '2026-12-01__b.md'), feedbackpull.toMarkdown({ install: 'b', date: '2026-12-01', generated_at: '2026-12-01T10:00:00Z', body: '- ' + item + '\n' }));
  const r = feedback.reportsForTriage({ dir });
  assert.equal(r.ok, true);
  assert.deepEqual(r.reports.map((x) => [x.date, x.version, x.platform]).sort(), [['2026-12-01', null, null], ['2026-12-04', '0.8.45', 'mac']]);
  const result = triage.triage(r.reports);
  const all = result.candidates.concat(result.duplicatesOfOpenCards);
  assert.equal(all.length, 1, 'the same item from two reports is one cluster: ' + JSON.stringify(result));
  assert.deepEqual(all[0].versions, ['0.8.45 mac', 'version not recorded']);
  const digest = triage.renderDigest(result, {});
  assert.match(digest, /- last written on: 0\.8\.45 mac, version not recorded/);
});

test('versionLabel never guesses', () => {
  assert.equal(triage.versionLabel({ version: '0.8.46', platform: 'cloud' }), '0.8.46 cloud');
  assert.equal(triage.versionLabel({ version: '0.8.46', platform: null }), '0.8.46');
  assert.equal(triage.versionLabel({ platform: 'mac' }), 'version not recorded');
  assert.equal(triage.versionLabel(null), 'version not recorded');
  const res = triage.triage([
    { date: '2026-12-04', version: '0.8.10', platform: 'mac', body: '- The task list never refreshes after I add a task, I have to reload.\n' },
    { date: '2026-12-03', version: '0.8.9', platform: 'mac', body: '- The task list never refreshes after I add a task, I have to reload.\n' },
  ]);
  const all = res.candidates.concat(res.duplicatesOfOpenCards);
  assert.deepEqual(all[0].versions, ['0.8.9 mac', '0.8.10 mac'], 'numeric order');
});

test('below the bar: each line names its version, or "version not recorded"', () => {
  const res = triage.triage([
    { date: '2026-12-04', version: '0.8.46', platform: 'linux', body: '- ok\n' },
    { date: '2026-12-01', body: '- fine\n' },
  ]);
  assert.equal(res.noise.length, 2, JSON.stringify(res));
  const digest = triage.renderDigest(res, {});
  assert.match(digest, /^- ok \(2026-12-04, 0\.8\.46 linux\)$/m);
  assert.match(digest, /^- fine \(2026-12-01, version not recorded\)$/m);
});

test('freshSince (the daily #admin digest) keeps each pulled report\'s version', () => {
  const md = feedbackpull.toMarkdown({ install: 'i', date: '2026-12-04', generated_at: '2026-12-04T12:00:00Z', version: '0.8.46', platform: 'mac', body: '- x\n' });
  const at = Date.parse('2026-12-04T12:00:00Z') / 1000;
  const [r] = triage.freshSince([{ name: '2026-12-04__i.md', body: md }], at - 60, at + 60);
  assert.deepEqual([r.version, r.platform], ['0.8.46', 'mac']);
  assert.doesNotMatch(r.body, /version:|platform:/, 'the header is stripped from the body as before');
});

test('this computer\'s own reports (no pull) carry their stamped version into triage', () => {
  feedback.write('the composer lost my draft again', { date: '2026-12-02' });
  const r = feedback.reportsForTriage({ dir: feedback.dir() });
  assert.equal(r.ok, true, JSON.stringify(r));
  const mine = r.reports.find((x) => x.date === '2026-12-02');
  assert.ok(mine, 'the own report is read: ' + JSON.stringify(r.reports.map((x) => x.date)));
  assert.deepEqual([mine.version, mine.platform], [require('../package.json').version, feedback.platformWord()]);
});
