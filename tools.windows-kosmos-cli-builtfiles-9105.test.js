'use strict';
require('./test-support/tmpscope');
/**
 * kosmos#9105: the Windows `kosmos task built` sends every --file (each fingerprinted, with its name) and --check <name>,
 * as install/kosmos does. A scripted board, as tools.windows-kosmos-cli-570.test.js uses.
 *
 *   node --test tools.windows-kosmos-cli-builtfiles-9105.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };
async function run(argv, answer) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    driveInfo: () => ({ kind: 'local', share: null }),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    fetch: async (url, init) => {
      calls.push({ route: url.replace('http://127.0.0.1:1', ''), body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer ? answer() : { status: 200, body: {} };
      return { status: a.status || 200, text: async () => JSON.stringify(a.body) };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const sha = (s) => 'sha256:' + crypto.createHash('sha256').update(s).digest('hex');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtfiles-win-9105-'));
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const REPORT = path.join(DIR, 'report.md');
const DATA = path.join(DIR, 'data.csv');
fs.mkdirSync(path.join(DIR, 'other'));
fs.writeFileSync(REPORT, 'the report\n');
fs.writeFileSync(DATA, 'a,b\n');
fs.writeFileSync(path.join(DIR, 'other', 'report.md'), 'another\n');
const newer = () => ({ body: { task: { number: 4, builtFiles: [] }, changed: true } });
const older = () => ({ body: { task: { number: 4 }, changed: true } });

test('#9105 Windows: --file twice sends both with names, the first also the older way, and prints each', async () => {
  const r = await run(['task', 'built', 'proj/1', '4', 'both', '--file', REPORT, '--file', DATA], newer);
  assert.equal(r.code, 0, r.err);
  const b = r.calls[0].body;
  assert.deepEqual(b.files, [{ name: 'report.md', fingerprint: sha('the report\n'), file_path: REPORT }, { name: 'data.csv', fingerprint: sha('a,b\n'), file_path: DATA }]);
  assert.equal(b.fingerprint, sha('the report\n'));
  assert.equal(b.file_path, REPORT);
  assert.equal(b.note, 'both');
  assert.match(r.out, new RegExp('Fingerprint sent: ' + sha('the report\n') + ' for '));
  assert.match(r.out, new RegExp('Fingerprint sent: ' + sha('a,b\n') + ' for '));
  assert.doesNotMatch(r.out, /kept only the first/);
  const old = await run(['task', 'built', 'proj/1', '4', 'both', '--file', REPORT, '--file', DATA], older);
  assert.match(old.out, /This Kosmos kept only the first file, .*report\.md: it may be older/);
});

test('#9105 Windows: CONTROL: one --file says exactly what it said before, and also sends files', async () => {
  const r = await run(['task', 'built', 'proj/1', '4', 'merged', '--file', REPORT], older);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'Marked task 4 on proj/1 built, waiting to be released or checked. Closing it clears the mark.\nFingerprint sent: ' + sha('the report\n') + ' for ' + REPORT);
  assert.equal(r.calls[0].body.files.length, 1);
});

test('#11199 Windows: --no-file is sent, and refused with --file, --check or --clear', async () => {
  const r = await run(['task', 'built', 'proj/1', '4', '--no-file'], newer);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.no_file, true);
  assert.equal('files' in r.calls[0].body, false);
  assert.equal(r.calls[0].body.note, '');
  for (const extra of [['--file', REPORT], ['--check', 'data.csv'], ['--clear']]) {
    const bad = await run(['task', 'built', 'proj/1', '4', '--no-file', ...extra], newer);
    assert.equal(bad.code, 2, extra[0]);
    assert.match(bad.err, /--no-file/);
    assert.equal(bad.calls.length, 0, extra[0] + ' reached the board');
  }
  const plain = await run(['task', 'built', 'proj/1', '4', 'done'], newer);
  assert.equal('no_file' in plain.calls[0].body, false, 'CONTROL: a plain mark asked to take files off');
});

test('#11199 Windows: a drive written the Git Bash way is that drive; anything else is left as typed', () => {
  const none = { pathRules: path.win32, fs: { existsSync: () => false } };
  for (const [typed, read] of [['/c/Users/a/x y.md', 'C:/Users/a/x y.md'], ['/D/x.md', 'D:/x.md'], ['/cc/x.md', '/cc/x.md'], ['/c', '/c'], ['//c/x', '//c/x'],
    ['/c//host/x', '/c//host/x'], ['C:\\x.md', 'C:\\x.md'], ['c/x.md', 'c/x.md'], ['', '']]) assert.equal(cli.gitBashPath(none, typed), read, typed);
  assert.equal(cli.gitBashPath({ pathRules: path.win32, fs: { existsSync: () => true } }, '/c/x.md'), '/c/x.md', 'a file really at that place was renamed');
  assert.equal(cli.gitBashPath({ pathRules: path.posix, fs: none.fs }, '/c/x.md'), '/c/x.md', 'changed off Windows');
});

test('#9105 Windows: --check sends the names; refusals never reach the board', async () => {
  const r = await run(['task', 'built', 'proj/1', '4', 'read it', '--check', 'data.csv', '--check', 'report.md'], newer);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body.check, ['data.csv', 'report.md']);
  assert.equal('files' in r.calls[0].body, false);
  for (const [argv, said] of [
    [['--check'], /--check needs the name/],
    [['--check', 'a/b'], /without its folder/],
    [['--check', 'x', '--file', REPORT], /takes no --file/],
    [['--clear', '--check', 'x'], /takes no --check/],
    [['--file', REPORT, '--file', path.join(DIR, 'other', 'report.md')], /Two files named report\.md/],
  ]) {
    const x = await run(['task', 'built', 'proj/1', '4', ...argv], newer);
    assert.equal(x.code, 2, argv.join(' ') + ': ' + x.err);
    assert.match(x.err, said, argv.join(' '));
    assert.equal(x.calls.length, 0, argv.join(' ') + ' reached the board');
  }
});

test('#9105 review 1 Windows: --check to a board that does not know it is said; a newer board says nothing', async () => {
  const old = await run(['task', 'built', 'proj/1', '4', 'read', '--check', 'data.csv'], older);
  assert.match(old.out, /does not know --check, so it counted this as a check of the file it keeps/);
  const now = await run(['task', 'built', 'proj/1', '4', 'read', '--check', 'data.csv'], newer);
  assert.doesNotMatch(now.out, /does not know --check/);
});

test('#9105 review 3 Windows: a no-op --check says nothing of an older board; a trailing dot is not part of a name', async () => {
  const same = await run(['task', 'built', 'proj/1', '4', 'read', '--check', 'data.csv'], () => ({ body: { task: { number: 4 }, changed: false } }));
  assert.doesNotMatch(same.out, /does not know --check/);
  // A file whose own name ends in a dot and a space (this Mac keeps them; Windows drops them when it opens one).
  const dot = path.join(DIR, 'odd.csv. ');
  fs.writeFileSync(dot, 'odd\n');
  const r = await run(['task', 'built', 'proj/1', '4', 'x', '--file', REPORT, '--file', dot], newer);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.files[1].name, 'odd.csv', 'the trailing dot and space were kept in the name');
});

test('#9105 Windows: task list says 1 of N files only for a list written with this mark; a dots-only name among several is refused', async () => {
  const fp = 'sha256:' + 'a'.repeat(64);
  const files = [{ name: 'a.md', fingerprint: fp }, { name: 'b.md', fingerprint: fp }];
  const fresh = await run(['task', 'list', 'proj'], () => ({ body: { tasks: [{ number: 1, sentence: 'Two', builtAt: 'T1', builtFilesAt: 'T1', builtFingerprint: fp, builtFingerprintBy: 'mona', builtFiles: files }] } }));
  assert.match(fresh.out, /\(1 of 2 files: kosmos task show lists them\)/);
  const stale = await run(['task', 'list', 'proj'], () => ({ body: { tasks: [{ number: 1, sentence: 'Two', builtAt: 'T2', builtFilesAt: 'T1', builtFingerprint: fp, builtFingerprintBy: 'mona', builtFiles: files }] } }));
  assert.doesNotMatch(stale.out, /of 2 files/, 'a list an older board left behind was counted');
  const dots = path.join(DIR, '...');
  fs.writeFileSync(dots, 'dots\n');
  const r = await run(['task', 'built', 'proj/1', '4', 'x', '--file', REPORT, '--file', dots], newer);
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /only dots and spaces, among several files/);
  assert.equal(r.calls.length, 0);
});

test('#9105 review 5 Windows: a name typed in another case is the name the folder lists', async () => {
  const upper = path.join(DIR, 'REPORT.md');
  if (!fs.existsSync(upper)) return;   // a disk that tells case apart
  const r = await run(['task', 'built', 'proj/1', '4', 'x', '--file', upper, '--file', DATA], newer);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.files[0].name, 'report.md');
});
