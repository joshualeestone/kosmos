'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11957: a line an agent reads at most once a day (task built's --waiting line), decided by howhint.onceToday.
   It fails OPEN: where nothing can be recorded the line shows, as it did at every call before. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const hh = require('./howhint');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'howhint-daily-')));
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
let n = 0;
const fresh = () => { const d = path.join(SANDBOX, 'root-' + (++n)); fs.mkdirSync(d); return d; };
const envFor = (agent, root) => ({ KOSMOS_AGENT_SESSION: agent, KOSMOS_HOWHINT_ROOT: root });
const daily = (root) => { try { return fs.readdirSync(path.join(root, 'how-hints')).filter((f) => /-[0-9]{8}$/.test(f)).sort(); } catch { return null; } };
const NAME = 'task-built-waiting';
const DAY1 = new Date(2026, 11, 28, 10, 0, 0);
const DAY1_LATE = new Date(2026, 11, 28, 23, 59, 0);
const DAY2 = new Date(2026, 11, 29, 0, 1, 0);

test('#11957 once a day per agent: true, then false the same day; CONTROL: another agent, another name, the next day', () => {
  const root = fresh();
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1 }), true, 'the first call of the day was not shown');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1 }), false, 'shown twice the same day');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1_LATE }), false, 'shown again later the same day');
  assert.equal(hh.onceToday(NAME, { env: envFor('Mona-discord', root), now: DAY1 }), false, 'the supervisor spelling of the same agent counted as another');
  assert.equal(hh.onceToday(NAME, { env: envFor('pete', root), now: DAY1 }), true, 'CONTROL: another agent did not see it');
  assert.equal(hh.onceToday('other-line', { env: envFor('mona', root), now: DAY1 }), true, 'CONTROL: another line shared the mark');
  assert.equal(daily(root).length, 3, 'one mark per agent and line: ' + daily(root));
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY2 }), true, 'CONTROL: the next day did not show it again');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY2 }), false, 'shown twice on the next day');
  const left = daily(root).filter((f) => f.includes('-' + NAME + '-'));
  assert.deepEqual(left.map((f) => f.slice(-8)), ['20261229'], 'the older days of that line were not removed: ' + left);
  assert.equal(daily(root).filter((f) => f.endsWith('-other-line-20261228')).length, 1, 'removing old days of one line took another line\'s mark');
});

test('#11957 a token agent is keyed on the name its token was minted for, so a new launch token does not show it again', () => {
  const root = fresh();
  fs.mkdirSync(path.join(root, 'sendertokens'));
  fs.writeFileSync(path.join(root, 'sendertokens', 'mona.json'), JSON.stringify({ tokens: [{ token: 'aaaa1111', name: 'mona' }, { token: 'bbbb2222', name: 'mona' }] }));
  assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_TOKEN: 'aaaa1111', KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), true);
  assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_TOKEN: 'bbbb2222', KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), false, 'a second launch of the same agent saw it again');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1 }), false, 'the session spelling of the same agent saw it again');
});

test('#11957 fails open: a person, a test process with no record folder, a folder that cannot hold marks, a bad name', () => {
  const root = fresh();
  for (let k = 0; k < 2; k += 1) assert.equal(hh.onceToday(NAME, { env: { KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), true, 'a person\'s call was hidden');
  assert.equal(daily(root), null, 'a person\'s call wrote a mark');
  const store = { isTestProcess: () => true, currentDataRoot: () => root };
  for (let k = 0; k < 2; k += 1) assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_SESSION: 'mona' }, store, now: DAY1 }), true, 'a test process hid it');
  assert.equal(daily(root), null, 'a test process wrote a mark');
  const blocked = fresh();
  fs.writeFileSync(path.join(blocked, 'how-hints'), 'a file where the folder goes');
  for (let k = 0; k < 2; k += 1) assert.equal(hh.onceToday(NAME, { env: envFor('mona', blocked), now: DAY1 }), true, 'a record that cannot be kept hid it');
  for (const bad of ['', '../x', 'A', 'x/y', 'x1']) assert.equal(hh.onceToday(bad, { env: envFor('mona', root), now: DAY1 }), true, 'bad name ' + JSON.stringify(bad));
  assert.equal(daily(root), null, 'a bad name wrote a mark');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', path.join(SANDBOX, 'no-such-root')), now: DAY1 }), true, 'a missing data folder hid it');
  assert.equal(fs.existsSync(path.join(SANDBOX, 'no-such-root')), false, 'the data folder was made by a hint');
});

test('#11957 forget takes an agent\'s once-a-day marks too, so a name made again sees the line; CONTROL: another agent\'s stay', () => {
  const root = fresh();
  const today = new Date();
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: today }), true);
  assert.equal(hh.onceToday(NAME, { env: envFor('pete', root), now: today }), true);
  hh.forget('mona', root);
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: today }), true, 'a removed agent\'s mark survived forget');
  assert.equal(hh.onceToday(NAME, { env: envFor('pete', root), now: today }), false, 'CONTROL: forget took another agent\'s mark');
});

/* The way install/kosmos asks: `node howhint.js --once-today <name>`, several at once. */
function runOnce(env) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, 'howhint.js'), '--once-today', NAME], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
}
test('#11957 the program form prints 1 then 0, exits 0; six at once give exactly one 1', async () => {
  const root = fresh();
  const a = await runOnce(envFor('mona', root));
  assert.deepEqual(a, { code: 0, out: '1\n' });
  const b = await runOnce(envFor('mona', root));
  assert.deepEqual(b, { code: 0, out: '0\n' });
  const race = fresh();
  const all = await Promise.all(Array.from({ length: 6 }, () => runOnce(envFor('pete', race))));
  assert.ok(all.every((r) => r.code === 0), JSON.stringify(all));
  assert.equal(all.filter((r) => r.out === '1\n').length, 1, 'not exactly one of six calls at once showed it: ' + JSON.stringify(all));
  assert.equal(all.filter((r) => r.out === '0\n').length, 5, JSON.stringify(all));
});

test('#11957 removing older days takes only this line\'s marks; CONTROL: a longer name ending in it keeps its own', () => {
  const root = fresh();
  assert.equal(hh.onceToday('x-' + NAME, { env: envFor('mona', root), now: DAY1 }), true);
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1 }), true);
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY2 }), true);
  assert.equal(daily(root).filter((f) => f.endsWith('-x-' + NAME + '-20261228')).length, 1, 'a longer name\'s mark was taken as this line\'s older day: ' + daily(root));
  assert.equal(daily(root).filter((f) => /[0-9a-f]{16}-task-built-waiting-20261228$/.test(f) && !f.includes('-x-')).length, 0, 'this line\'s older day was kept: ' + daily(root));
});

test('#11957 the sweep takes earlier days only, any agent\'s; CONTROL: a later date (a caller whose clock is ahead) is kept', () => {
  const root = fresh();
  assert.equal(hh.onceToday(NAME, { env: envFor('pete', root), now: DAY1 }), true);
  assert.equal(hh.onceToday(NAME, { env: envFor('kitty', root), now: DAY2 }), true);   // a caller a day ahead
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY1 }), true);   // mona on DAY1 must not take kitty's DAY2
  assert.equal(daily(root).filter((f) => f.endsWith('-20261229')).length, 1, 'a later-dated mark was removed: ' + daily(root));
  assert.equal(hh.onceToday(NAME, { env: envFor('kitty', root), now: DAY2 }), false, 'the caller ahead saw it twice on its day');
  assert.equal(hh.onceToday(NAME, { env: envFor('mona', root), now: DAY2 }), true);
  assert.deepEqual(daily(root).map((f) => f.slice(-8)), ['20261229', '20261229'], 'earlier days of other agents were not swept: ' + daily(root));
});

test('#11957 a token agent whose name cannot be read just now is shown the line and nothing is marked', { skip: (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) && 'needs file modes' }, () => {
  const root = fresh();
  fs.mkdirSync(path.join(root, 'sendertokens'));
  const f = path.join(root, 'sendertokens', 'mona.json');
  fs.writeFileSync(f, JSON.stringify({ tokens: [{ token: 'cccc3333', name: 'mona' }] }));
  fs.chmodSync(f, 0o000);
  try {
    for (let k = 0; k < 2; k += 1) assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_TOKEN: 'cccc3333', KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), true, 'hidden although who it is could not be read');
    assert.deepEqual(daily(root), [], 'a mark was made for an agent that could not be named');
  } finally { fs.chmodSync(f, 0o600); }
  // CONTROL: readable again, the same token is named and marked once.
  assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_TOKEN: 'cccc3333', KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), true);
  assert.equal(hh.onceToday(NAME, { env: { KOSMOS_AGENT_TOKEN: 'cccc3333', KOSMOS_HOWHINT_ROOT: root }, now: DAY1 }), false, 'CONTROL: the readable token was not marked');
});
