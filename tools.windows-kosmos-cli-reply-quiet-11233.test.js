'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11233 slice 2: the Windows CLI's half of cli.reply-quiet-11233.test.js. fetch is injected; the harness is
 * tools.windows-kosmos-cli-reply-pin-11115.test.js's.
 *
 *   node --test tools.windows-kosmos-cli-reply-quiet-11233.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

async function run(argv, answer, readStdin) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    readStdin,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '');
      calls.push({ route, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer(route, init);
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status || 200, text: async () => text };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const answer = (body) => () => ({ body });

const SENTENCE = "It is your person's quiet hours until 7am their time, so their phone is not buzzed for it now. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.";

test('#11233: the quiet sentence follows Sent, before a pin line; none without the key, or with a control character', async () => {
  const r = await run(['reply', 'Done.'], answer({ kept: true, quiet: SENTENCE }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Sent\. It is in their conversation with you\.\nIt is your person's quiet hours until 7am/);
  const p = await run(['reply', 'Ship', '--pin', 'Thursday.'], answer({ kept: true, quiet: SENTENCE, pinned: { ok: true } }));
  assert.match(p.out, /quiet hours until 7am[^\n]*\nPinned as the current decision/);
  const none = await run(['reply', 'Done.'], answer({ kept: true }));
  assert.doesNotMatch(none.out, /quiet/, 'CONTROL: no key, nothing said');
  for (const q of ['line\u001bhere', 'line\u007fhere', 'line "here"', 'line \\here']) {   // kosmos#11242: as install/kosmos
    const bad = await run(['reply', 'Done.'], answer({ kept: true, quiet: q }));
    assert.match(bad.out, /Sent\./);
    assert.doesNotMatch(bad.out, /line/, JSON.stringify(q));
  }
});
