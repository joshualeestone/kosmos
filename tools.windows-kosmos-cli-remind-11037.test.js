'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11037: `kosmos remind` on the Windows CLI (tools/windows/kosmos-cli.js), driven through its main with a fetch
   that records each request and answers as the board would. The same cases as cli.remind-11037.test.js on the Mac: what
   set and cancel send, what each answer prints, and what is refused before any request. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-remind-11037-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;

const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const TOKEN = 'ab'.repeat(32);
async function run(argv, answer, o = {}) {
  const calls = [], out = [], err = [];
  const token = o.noToken ? null : TOKEN;
  const code = await cli.main(argv, {
    env: token ? { KOSMOS_AGENT_TOKEN: token } : {},
    url: 'http://127.0.0.1:1',
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => null, agentToken: () => token },
    fetch: async (url, init) => {
      calls.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body ? JSON.parse(init.body) : null });
      const [status, json] = answer(calls[calls.length - 1]);
      return { status, text: async () => JSON.stringify(json) };
    },
    engine: {},
    readStdin: () => ({ text: o.stdin || '', ended: true }),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
  });
  return { code, calls: calls.filter((c) => c.url.includes('/api/remind')), out: out.join('\n'), err: err.join('\n') };
}

const AT = '2026-12-14T21:00:00.000Z';
const ok = (c) => {
  if (c.method === 'GET') return [200, { reminders: [{ id: 'r3', at: AT, text: 'check PR 41', state: 'pending' }, { id: 'r1', at: AT, doneAt: AT, text: 'old', state: 'missed' }] }];
  if (c.body && c.body.id) return [200, c.body.id === 'r3' ? { ok: true, cancelled: true } : { ok: true, cancelled: false, because: 'you have no reminder ' + c.body.id }];
  return [200, { ok: true, reminder: { id: 'r4', at: AT, text: c.body.text, state: 'pending' } }];
};

test('#11037 Windows: remind in 20m sends the relative time and the words, and names the id', async () => {
  const r = await run(['remind', 'in', '20m', 'check', 'PR 41'], ok);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Set r4 for \w{3} 12-1\d \d\d:\d\d .*kosmos remind cancel r4 takes it back\./m);
  assert.deepEqual(r.calls.map((c) => [c.method, new URL(c.url).pathname, c.body]), [['POST', '/api/remind', { when: { in: '20m' }, text: 'check PR 41' }]]);
});

test('#11037 Windows: remind <time> --stdin sends it as at, with the piped text', async () => {
  const r = await run(['remind', '2026-12-14T15:00-06:00', '--stdin'], ok, { stdin: 'run `ls` and $HOME\n' });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { when: { at: '2026-12-14T15:00-06:00' }, text: 'run `ls` and $HOME' });
});

test('#11608 Windows: a time with no zone is sent as typed, and the reply says the zone the board read it in', async () => {
  const r = await run(['remind', '2026-12-14T15:00', 'check'], (c) => { const [s, j] = ok(c); return [s, c.method === 'POST' ? { ...j, zoneAssumed: 'America/Chicago, UTC-06:00' } : j]; });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Set r4 for .*\(the clock of this computer\)\. The time had no zone, so Kosmos read it in America\/Chicago, UTC-06:00\. Kosmos types/m);
  assert.deepEqual(r.calls[0].body, { when: { at: '2026-12-14T15:00' }, text: 'check' });
  const z = await run(['remind', '2026-12-14T15:00-06:00', 'x'], ok);
  assert.doesNotMatch(z.out, /had no zone/);
});

test('#11037 Windows: list and a bare remind list, and say a missed one', async () => {
  for (const argv of [['remind'], ['remind', 'list']]) {
    const r = await run(argv, ok);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^r3  due \w{3} 12-1\d \d\d:\d\d  check PR 41$/m);
    assert.match(r.out, /^r1  MISSED \(due .*never reached you\)  old$/m);
    assert.deepEqual(r.calls.map((c) => c.method), ['GET']);
  }
});

test('kosmos#12121 Windows: a due reminder the board is holding says why, and one it is not holding says nothing more', async () => {
  const held = (c) => (c.method === 'GET'
    ? [200, { reminders: [{ id: 'r47', at: AT, text: 'r46 test', state: 'pending', held: { because: 'the agent is not running', since: AT } }, { id: 'r3', at: AT, text: 'check PR 41', state: 'pending' }] }]
    : ok(c));
  const r = await run(['remind', 'list'], held);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^r47  due \w{3} 12-1\d \d\d:\d\d  \(not typed yet: the agent is not running\)  r46 test$/m);
  assert.match(r.out, /^r3  due \w{3} 12-1\d \d\d:\d\d  check PR 41$/m);
});

test('#11037 Windows: cancel sends the id; one that is not yours says so and exits 1', async () => {
  const a = await run(['remind', 'cancel', 'r3'], ok);
  assert.equal(a.code, 0, a.err);
  assert.match(a.out, /Cancelled\. It will not be typed\./);
  const b = await run(['remind', 'cancel', 'r9'], ok);
  assert.equal(b.code, 1);
  assert.match(b.err, /Nothing cancelled: you have no reminder r9\./);
  assert.deepEqual(b.calls.map((c) => [new URL(c.url).pathname, c.body]), [['/api/remind/cancel', { id: 'r9' }]]);
});

test('#11037 Windows: the board\'s refusal is said in its words and exits 1', async () => {
  const r = await run(['remind', 'in', '40d', 'x'], () => [400, { error: 'a reminder can be at most 30 days ahead' }]);
  assert.equal(r.code, 1);
  assert.match(r.err, /Kosmos did not do that: a reminder can be at most 30 days ahead\./);
});

test('#11037 Windows: bad arguments, and a session with no agent token, are refused before any request', async () => {
  for (const argv of [['remind', 'in'], ['remind', 'in', '20m'], ['remind', 'tomorrow', 'x'], ['remind', 'cancel'], ['remind', 'list', 'x'], ['remind', 'in', '5m', '--bogus', 'x'], ['remind', 'in', '5m', 'x', '--stdin']]) {
    const r = await run(argv, ok, { stdin: 'y' });
    assert.equal(r.code, 2, argv.join(' ') + ': ' + r.err + r.out);
    assert.deepEqual(r.calls, []);
  }
  const r = await run(['remind', 'in', '5m', 'x'], ok, { noToken: true });
  assert.equal(r.code, 1);
  assert.match(r.err, /no agent token/);
  assert.deepEqual(r.calls, []);
});

test('#11037 Windows: an unknown option is named; a word starting -- past -- or with a digit is text; a long text is refused in words', async () => {
  const bad = await run(['remind', 'in', '5m', '--soon', 'x'], ok);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /--soon is not an option of kosmos remind, so nothing was done/);
  assert.deepEqual(bad.calls, []);
  const long = await run(['remind', 'in', '5m', 'y'.repeat(8001)], ok);
  assert.equal(long.code, 1);
  assert.match(long.err, /at most 300 characters, so nothing was set/);
  assert.deepEqual(long.calls, []);
  const good = await run(['remind', 'in', '5m', '--5', 'more', '--', '--soon'], ok);
  assert.equal(good.code, 0, good.err);
  assert.equal(good.calls[0].body.text, '--5 more --soon');
});

/* kosmos#11558: the same pointer as the Mac and Linux CLI's help (cli.remind-11037.test.js). */
test('#11558 Windows: remind --help points a reminder about one task at kosmos task wake --at', async () => {
  const r = await run(['remind', '--help'], ok);
  assert.equal(r.code, 0);
  assert.match(r.out, /A reminder about one task belongs on the task: kosmos task wake <project-id> <task-number> --at "YYYY-MM-DD HH:MM" \(local time on this computer, no zone, up to a year ahead\); the board shows it on the task and its holder is told once\)/);
  assert.deepEqual(r.calls, []);
});
