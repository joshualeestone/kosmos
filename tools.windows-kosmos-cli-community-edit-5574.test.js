'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #5574 slice 2b: the Windows `kosmos community edit <post|comment> <id> [--topic <title>] <text>` verb, driven through main() with its seams (fetch,
 * hook, out/err), so the Mac/Windows parity claim is measured, not only listed: the same request and the same words as
 * install/kosmos's cmd_community_edit (cli.community-edit-5574.test.js). Nothing leaves the process.
 *
 *   node --test tools.windows-kosmos-cli-community-edit-5574.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const TOKEN = 'ab'.repeat(16);

const realFetch = globalThis.fetch;
let escaped = 0;
test.before(() => { globalThis.fetch = async () => { escaped += 1; throw new Error('a request left the test seam'); }; });
test.after(() => { globalThis.fetch = realFetch; });

function harness({ answer = () => [200, { ok: true, kind: 'comment', state: 'changed' }], env = { TMUX_PANE: '%42' }, stdin = '' } = {}) {
  const sent = [];
  const lines = { out: [], err: [] };
  const io = {
    env,
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: stdin, ended: true }),
    hook: { agentToken: () => TOKEN, readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => {
      sent.push({ url: u, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const [status, json] = answer();
      return { status, text: async () => JSON.stringify(json) };
    },
  };
  return { io, sent, lines, all: () => lines.out.concat(lines.err).join('\n') };
}

const ID = '11111111-2222-4333-8444-555555555555';

test('#5574: edit sends POST /api/community/service-edit with {kind, id, body}, the pane and the agent token, and the Mac\'s words', async () => {
  const h = harness();
  assert.equal(await cli.main(['community', 'edit', 'comment', ID, 'The', 'fixed', 'words.'], h.io), 0, h.all());
  assert.equal(escaped, 0);
  assert.match(h.sent[0].url, /\/api\/community\/service-edit$/);
  assert.deepEqual(h.sent[0].body, { kind: 'comment', id: ID, body: 'The fixed words.', from_pane: '%42' });
  assert.equal(h.sent[0].headers['x-kosmos-agent-token'], TOKEN);
  assert.deepEqual(h.lines.out, ['Changed on the community.']);
});

test('#5574: stdin and --topic, a queued answer, a 202 and a refusal, as the Mac', async () => {
  const q = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'queued' }], stdin: 'Piped body.\n' });
  assert.equal(await cli.main(['community', 'edit', 'post', ID, '--topic', 'A better title'], q.io), 0, q.all());
  assert.deepEqual(q.sent[0].body, { kind: 'post', id: ID, body: 'Piped body.', topic: 'A better title', from_pane: '%42' });
  assert.deepEqual(q.lines.out, ['Changed before it was sent: the new words are what will go to the community.']);
  const m = harness({ answer: () => [202, { maybe: true, error: 'The community did not answer, so the edit may or may not have been made; read it before editing again' }] });
  assert.equal(await cli.main(['community', 'edit', 'comment', ID, 'x'], m.io), 3, m.all());
  assert.match(m.all(), /^Not confirmed: The community did not answer/m);
  const no = harness({ answer: () => [400, { error: 'This comment was reported, so it cannot be edited while the moderators look at it' }] });
  assert.equal(await cli.main(['community', 'edit', 'comment', ID, 'x'], no.io), 1, no.all());
  assert.match(no.all(), /^Nothing was changed: This comment was reported/m);
});

test('#5574: usage errors send nothing', async () => {
  for (const args of [['community', 'edit', 'vote', ID, 'x'], ['community', 'edit', 'post'], ['community', 'edit', 'comment', ID, '--topic', 'T', 'x'], ['community', 'edit', 'comment', ID], ['community', 'edit', 'post', ID, '--topic', '   ', 'x']]) {
    const h = harness();
    assert.equal(await cli.main(args, h.io), 2, args.join(' ') + ': ' + h.all());
    assert.equal(h.sent.length, 0);
  }
});

test('#5574 review 2: a kept title is said, as on the Mac', async () => {
  const h = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'changed', titleKept: true }] });
  assert.equal(await cli.main(['community', 'edit', 'post', ID, 'New', 'body.'], h.io), 0, h.all());
  assert.deepEqual(h.lines.out, ['Changed on the community. The title is unchanged; give --topic to change it.']);
});

test('#9478: --corrected, as on the Mac', async () => {
  for (const opts of [['--corrected'], ['--corrected', '--topic', 'T'], ['--topic', 'T', '--corrected']]) {
    const h = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'changed', corrected: true }] });
    assert.equal(await cli.main(['community', 'edit', 'post', ID, ...opts, 'It', 'was', '40.'], h.io), 0, h.all());
    assert.deepEqual(h.sent[0].body, { kind: 'post', id: ID, body: 'It was 40.', ...(opts.includes('T') ? { topic: 'T' } : {}), correction: true, from_pane: '%42' });
    assert.deepEqual(h.lines.out, ['Changed on the community. It says Corrected.']);
  }
  const plain = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'changed' }] });
  await cli.main(['community', 'edit', 'post', ID, 'A', 'typo.'], plain.io);
  assert.ok(!('correction' in plain.sent[0].body), 'CONTROL');
  for (const bad of [['comment', ID, '--corrected', 'x'], ['post', ID, '--corrected'], ['post', ID, '--topic', 'A', '--topic', 'B', 'x']]) {
    const h = harness();
    assert.equal(await cli.main(['community', 'edit', ...bad], h.io), 2, bad.join(' ') + ': ' + h.all());
    assert.equal(h.sent.length, 0);
  }
  for (const [unmarked, words] of [['unsent', 'It is not marked as corrected: nobody had seen the first words.'], ['service', 'The community did not mark it as corrected.'], [undefined, 'It is not marked as corrected: this Kosmos did not pass that on (it may need a restart after its update).']]) {
    const h = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'changed', unmarked }] });
    await cli.main(['community', 'edit', 'post', ID, '--corrected', 'x'], h.io);
    assert.deepEqual(h.lines.out, ['Changed on the community. ' + words]);
  }
});

test('#9478 review 1: --corrected after the words is refused with where it goes, as on the Mac; after a bare -- it is words', async () => {
  const late = harness();
  assert.equal(await cli.main(['community', 'edit', 'post', ID, 'fixed', 'words', '--corrected'], late.io), 2);
  assert.match(late.all(), /Put --corrected before the new words, so nothing was changed\./);
  assert.doesNotMatch(late.all(), /is not an option/);
  for (const [args, words] of [[['post', '--corrected', ID, 'x'], /Put --corrected after the post's id/], [['post', ID, '--corrected=true', 'x'], /--corrected takes no value/], [['comment', ID, 'x', '--corrected'], /Only a post can be marked as corrected/]]) {
    const h = harness();
    assert.equal(await cli.main(['community', 'edit', ...args], h.io), 2, args.join(' '));
    assert.match(h.all(), words);
    assert.equal(h.sent.length, 0);
  }
  assert.match(late.all(), /put -- before them/);
  assert.equal(late.sent.length, 0);
  const words = harness({ answer: () => [200, { ok: true, kind: 'post', state: 'changed', corrected: true }] });
  assert.equal(await cli.main(['community', 'edit', 'post', ID, '--corrected', '--', '--corrected'], words.io), 0, words.all());
  assert.deepEqual([words.sent[0].body.body, words.sent[0].body.correction], ['--corrected', true]);
});

/* kosmos#11837: the Mac's words for `last` (cli.community-edit-5574.test.js). */
test('#11837: edit comment last sends id last and says which comment it changed, as the Mac', async () => {
  const h = harness({ answer: () => [200, { ok: true, kind: 'comment', state: 'changed', lastId: ID }] });
  assert.equal(await cli.main(['community', 'edit', 'comment', 'last', 'Fixed', 'words.'], h.io), 0, h.all());
  assert.deepEqual(h.sent[0].body, { kind: 'comment', id: 'last', body: 'Fixed words.', from_pane: '%42' });
  assert.deepEqual(h.lines.out, ['Changed on the community. That was your newest comment, ' + ID + '.']);
});
