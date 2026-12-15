'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11115 slice 2: `kosmos reply --pin` on the Windows CLI (tools/windows/kosmos-cli.js), the parity half of
 * cli.reply-pin-11115.test.js. fetch is injected, so no board is needed; the harness is
 * tools.windows-kosmos-cli-reply-stdin-4582.test.js's.
 *
 *   node --test tools.windows-kosmos-cli-reply-pin-11115.test.js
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

test('#11115 slice 2: --pin sends pin: true with the words, and says it was pinned', async () => {
  const r = await run(['reply', 'Ship', '--pin', 'Thursday.'], answer({ kept: true, pinned: { ok: true } }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { text: 'Ship Thursday.', from_pane: '', pin: true });
  assert.match(r.out, /Sent\. It is in their conversation with you\.\nPinned as the current decision, above your conversation with them\./);
});

test('#11115 slice 2: replaced, refused, and an older board are each said; the reply went in all three', async () => {
  const rep = await run(['reply', '--pin', 'New.'], answer({ kept: true, pinned: { ok: true, replaced: true } }));
  assert.match(rep.out, /in place of the one pinned before/);
  const no = await run(['reply', '--pin', 'Kept.'], answer({ kept: true, pinned: { ok: false, because: 'we could not write the pin down on this computer' } }));
  assert.equal(no.code, 0);
  assert.match(no.out, /It was not pinned: we could not write the pin down on this computer\. The reply itself was sent\./);
  const old = await run(['reply', '--pin', 'Q.'], answer({ kept: true }));
  assert.equal(old.code, 0);
  assert.match(old.out, /It was not pinned: this Kosmos is older than --pin\. Update Kosmos to pin replies\./);
  assert.doesNotMatch(old.out, /pin it from your conversation/, 'an old board may have no page pin either');
});

test('#11115 slice 2: --pin twice or with a word is refused before the network; past -- it is words', async () => {
  const twice = await run(['reply', '--pin', '--pin', 'Q.'], answer({ kept: true }));
  assert.equal(twice.code, 2);
  assert.match(twice.err, /Give --pin once/);
  const word = await run(['reply', '--pin=merge-hold', 'Q.'], answer({ kept: true }));
  assert.equal(word.code, 2);
  assert.match(word.err, /--pin takes no word in a reply/);
  assert.equal(twice.calls.length + word.calls.length, 0);
  const words = await run(['reply', '--', 'use', '--pin'], answer({ kept: true }));
  assert.equal(words.code, 0, words.err);
  assert.deepEqual(words.calls[0].body, { text: 'use --pin', from_pane: '' });
});

test('#11115 slice 2: with --option too, both go and both are said', async () => {
  const r = await run(['reply', '--pin', '--option', 'Yes', '--option', 'No', 'Ship?'], answer({ kept: true, optionsKept: 2, pinned: { ok: true } }));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.pin, true);
  assert.deepEqual(r.calls[0].body.options, ['Yes', 'No']);
  assert.match(r.out, /Sent, with 2 answers to tap\.[^]*Pinned as the current decision/);
});

test('#11115 slice 2: a reply with --pin is not kept for later when another Kosmos is open', async () => {
  const r = await run(['reply', '--pin', 'Q.'], () => ({ status: 421, body: { wrongWorld: true } }));
  assert.equal(r.code, 1);
  assert.match(r.err, /a reply with --pin is not kept for later/);
});

test('#11115 slice 2 CONTROL: a reply without --pin sends no pin and says nothing of one', async () => {
  const r = await run(['reply', 'plain'], answer({ kept: true }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { text: 'plain', from_pane: '' });
  assert.doesNotMatch(r.out, /pinned/i);
});

test('#11115 slice 2 review 5: --file takes the next word as its path, so --file --pin x.txt is refused as on the Mac', async () => {
  const r = await run(['reply', '--file', '--pin', 'x.txt', 'Words.'], answer({ kept: true, pinned: { ok: true } }));
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /--file needs/);
  assert.equal(r.calls.length, 0);
  // control: --pin after a real path is still the flag
  const ok = await run(['reply', '--pin', 'Words.'], answer({ kept: true, pinned: { ok: true } }));
  assert.equal(ok.code, 0, ok.err);
  assert.equal(ok.calls[0].body.pin, true);
});
