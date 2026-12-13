'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#11009: the Windows `kosmos asks`, the twin of install/kosmos cmd_asks. Driven through the CLI's own main() with
   an injected fetch, as the away test does. */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARD11009', agentToken: realHook.agentToken };

const AGENT = 'ab'.repeat(16);
async function run(argv, answer) {
  const calls = []; const out = []; const err = [];
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url, init) => {
      calls.push({ route: url.replace('http://127.0.0.1:1', ''), method: init.method, headers: init.headers });
      const a = answer();
      if (a.throws) throw new Error('ECONNREFUSED');
      return { status: a.status || 200, text: async () => a.body };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}

const LIST = 'Waiting on your person, oldest first (1):\n- waiting 3 hours: your needs_you report, "May I merge?" (a later report of yours, or a restart, ends it)\n';

test('Windows kosmos asks reads with a GET, the agent token and the text form, and prints it', async () => {
  const r = await run(['asks'], () => ({ body: LIST }));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].route, '/api/asks?as=text&from_pane=');
  assert.equal(r.calls[0].method, 'GET');
  assert.equal(r.calls[0].headers['x-kosmos-agent-token'], AGENT);
  assert.equal(r.out, LIST.replace(/\n$/, ''));
});

test('Windows kosmos asks: --help prints the usage and sends nothing; a refusal exits 1; an argument sends nothing; no board exits 1', async () => {
  for (const args of [['asks', '--help'], ['asks', '-h']]) {
    const r = await run(args, () => ({ body: '' }));
    assert.equal(r.calls.length, 0, args.join(' '));
    assert.match(r.out + r.err, /Usage: kosmos asks /, args.join(' '));
  }
  assert.equal((await run(['asks'], () => ({ status: 403, body: 'refused\n' }))).code, 1);
  const bad = await run(['asks', '--all'], () => ({ body: '' }));
  assert.deepEqual([bad.code, bad.calls.length], [2, 0]);
  assert.match(bad.err, /kosmos asks takes no arguments/);
  assert.equal((await run(['asks'], () => ({ throws: true }))).code, 1);
});
