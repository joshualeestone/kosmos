'use strict';
/*
 * kosmos#9495: `kosmos feedback show` printed whatever report the day held, so an agent told to leave today alone when a
 * report exists was silenced by another agent's. It now prints the asking agent's own report and says whose it is on its
 * first line; --all prints every agent's. The real Mac CLI and the real Windows CLI, with two real agent tokens, on one
 * throwaway data folder.
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fbshow-9495-'));
process.env.AGENT_WORKFORCE_DATA = DATA;
delete process.env.KOSMOS_WORLD;
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fb = require('./engine/feedback');
const sendertoken = require('./engine/sendertoken');
const { nudgeText } = require('./engine/feedbacknudge');

const WIN_CLI = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');
const DAY = '2026-11-01';
const token = (name) => { const m = sendertoken.mint(name); assert.ok(m && m.token, 'CONTROL: a token for ' + name + ': ' + JSON.stringify(m)); return m.token; };

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fbshow-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  return home;
}
function cliRun(file, args, tok, extra) {
  const env = { ...process.env, KOSMOS_PORT: '9', AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback', TMUX: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: tok, ...extra };
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { env, timeout: 60000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '): ' + stderr)); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}`, err: `${stderr}` });
    });
    child.stdin.end();
  });
}
const CLIS = [['Windows', (args, tok) => cliRun(process.execPath, [WIN_CLI, ...args], tok, {})]];
if (process.platform !== 'win32') {
  const home = makeHome();
  CLIS.unshift(['Mac', (args, tok) => cliRun('bash', [path.join(__dirname, 'install', 'kosmos'), ...args], tok, { KOSMOS_HOME: home })]);
}
function fresh() { fs.rmSync(fb.dir(), { recursive: true, force: true }); }

for (const [name, run] of CLIS) {
  test('kosmos#9495 (' + name + '): two agents on one board; the second is told it has none, writes its own, and each then sees only theirs', async () => {
    fresh();
    const mara = token('mara');
    const leo = token('leo');
    const today = fb.today();
    fb.write('mara found a bug', { from: 'mara' });
    const before = await run(['feedback', 'show'], leo);
    assert.equal(before.code, 0, before.err);
    assert.equal(before.err, '');
    assert.match(before.out, new RegExp('^No product-feedback report of yours for ' + today + ' yet\\.'));
    assert.doesNotMatch(before.out, /mara found a bug/, 'another agent\'s report was printed as the answer');
    const w = await run(['feedback', 'write', 'leo', 'found', 'another'], leo);
    assert.equal(w.code, 0, w.err);
    assert.equal((await run(['feedback', 'show'], leo)).out, 'Your product-feedback report for ' + today + ':\n\nleo found another\n');
    assert.equal((await run(['feedback', 'show'], mara)).out, 'Your product-feedback report for ' + today + ':\n\nmara found a bug\n', 'the second write replaced or hid the first');
  });

  test('kosmos#9495 (' + name + '): --all prints every agent\'s report, headed, before or after the date; other arguments are refused', async () => {
    fresh();
    const leo = token('leo');
    fb.write('mara words', { from: 'mara', date: DAY });
    const one = 'Every product-feedback report on this computer for ' + DAY + ':\n\n## From mara\n\nmara words\n';
    assert.equal((await run(['feedback', 'show', DAY, '--all'], leo)).out, one, 'a one-agent day still says whose report it is');
    assert.equal((await run(['feedback', 'show', '--all', DAY], leo)).out, one);
    const none = await run(['feedback', 'show', '--all', '2026-10-01'], leo);
    assert.deepEqual([none.code, none.out, none.err], [0, 'No product-feedback report for 2026-10-01 yet.\n', '']);
    for (const bad of [[DAY, DAY], ['--mine'], ['2026-13-45']]) {
      const r = await run(['feedback', 'show', ...bad], leo);
      assert.equal(r.code, 2, bad.join(' ') + ': ' + r.out);
      assert.equal(r.out, '');
      assert.match(r.err, /YYYY-MM-DD/);
    }
  });
}

test('kosmos#9495: showText, with the writer\'s name matched as daysOf matches it, a blank section not a report, and no writer getting the whole day', () => {
  fresh();
  fb.write('an unnamed report', { date: DAY });
  assert.match(fb.showText(DAY, 'mara', false), /^No product-feedback report of yours/, 'the unnamed section is nobody\'s own');
  fb.write('mara words', { from: 'mara', date: DAY });
  assert.equal(fb.showText(DAY, 'MARA', false), 'Your product-feedback report for ' + DAY + ':\n\nmara words\n');
  assert.equal(fb.showText(DAY, null, false), 'Every product-feedback report on this computer for ' + DAY + ':\n\n## From this computer\n\nan unnamed report\n\n## From mara\n\nmara words\n');
  fb.write('   ', { from: 'leo', date: DAY });
  assert.match(fb.showText(DAY, 'leo', false), /^No product-feedback report of yours/);
  assert.equal(fb.showText('2026-10-02', 'mara', false), 'No product-feedback report for 2026-10-02 yet.\n');
});

test('kosmos#9495: the line show prints is not part of the report: a rewrite made by editing it is saved without it', () => {
  fresh();
  fb.write('mara words', { from: 'mara', date: DAY });
  const shown = fb.showText(DAY, 'mara', false);
  for (const body of [shown, shown.replace(/\n/g, '\r\n'), fb.showText(DAY, 'mara', true)]) {
    fb.write(body + 'and one more', { from: 'mara', date: DAY });
    assert.equal(fb.sendBody(DAY).replace(/\r/g, ''), 'mara words\nand one more\n', JSON.stringify(body));
    assert.equal((fb.showText(DAY, 'mara', false).match(/Your product-feedback report/g) || []).length, 1);
  }
  fresh();
  fb.write('plain', { date: DAY });
  fb.write(fb.showText(DAY, null, false), { date: DAY });
  assert.equal(fb.sendBody(DAY), 'plain\n', 'a caller nobody can name');
  const own = 'I wrote: Your product-feedback report for 2026-11-01:\n\nhello';
  fb.write(own, { date: DAY });
  assert.equal(fb.sendBody(DAY), own + '\n', 'CONTROL: the words anywhere else are the report\'s own');
});

test('kosmos#9495: the daily ask says only your own report counts, and names --all for every agent\'s', () => {
  const t = nudgeText();
  assert.match(t, /If `kosmos feedback show` prints your own report for today, leave it/);
  assert.match(t, /none of yours, write one, even when another agent here already wrote theirs/);
  assert.match(t, /`kosmos feedback show <date> --all` shows every agent's/);
  assert.doesNotMatch(t, /prints a report for today/);
});
