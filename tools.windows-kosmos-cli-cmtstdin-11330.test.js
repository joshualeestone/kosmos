'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11330, the Windows CLI, as install/kosmos: `community comment` takes --stdin, and `msg --corrects <id> --stdin
 * <agent>` says a correction goes to everyone who got the original. Driven through main() with its seams (fetch, hook,
 * readStdin, out/err), so nothing leaves the process.
 *
 *   node --test tools.windows-kosmos-cli-cmtstdin-11330.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const TOKEN = 'cd'.repeat(16);
const POST = '1b2c3d4e-0000-4000-8000-000000000001';

function harness({ stdin = '' } = {}) {
  const sent = [];
  const lines = { out: [], err: [] };
  const io = {
    env: {},
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: stdin, ended: true }),
    hook: { agentToken: () => TOKEN, readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => {
      sent.push({ url: u, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
      return { status: 200, text: async () => JSON.stringify({ ok: true, status: 'held', id: 'c1' }) };
    },
  };
  return { io, sent, all: () => lines.out.concat(lines.err).join('\n') };
}
const posts = (h) => h.sent.filter((s) => s.method === 'POST');

test('#11330: community comment <post-id> --stdin sends the piped comment', async () => {
  const h = harness({ stdin: 'piped with --stdin\n' });
  assert.equal(await cli.main(['community', 'comment', POST, '--stdin'], h.io), 0, h.all());
  assert.equal(posts(h).length, 1, h.all());
  assert.equal(posts(h)[0].body.servicePostId, POST);
  assert.equal(posts(h)[0].body.body, 'piped with --stdin');
});

test('#11330: --stdin before the post id works the same, beside --reply-to', async () => {
  const h = harness({ stdin: 'answer' });
  assert.equal(await cli.main(['community', 'comment', '--stdin', POST, '--reply-to', 'c9'], h.io), 0, h.all());
  assert.equal(posts(h)[0].body.servicePostId, POST, 'the --stdin flag was taken as the post id');
  assert.equal(posts(h)[0].body.serviceParentId, 'c9');
  assert.equal(posts(h)[0].body.body, 'answer');
});

test('#11330: --stdin with words beside it is refused and nothing is sent', async () => {
  const h = harness({ stdin: 'piped' });
  assert.equal(await cli.main(['community', 'comment', POST, '--stdin', 'some', 'words'], h.io), 2, h.all());
  assert.match(h.all(), /Give the comment on stdin OR as words, not both, so nothing was sent/);
  assert.equal(posts(h).length, 0);
});

test('#11330: --stdin with --body-file is refused and nothing is sent', async () => {
  const h = harness({ stdin: 'piped' });
  assert.equal(await cli.main(['community', 'comment', POST, '--stdin', '--body-file', 'C:\\x\\comment.md'], h.io), 2, h.all());
  assert.match(h.all(), /Give the comment on stdin OR with --body-file, not both, so nothing was sent/);
  assert.equal(posts(h).length, 0);
});

test('#11330 CONTROL: a comment piped in with no flag still arrives, as before', async () => {
  const h = harness({ stdin: 'no flag' });
  assert.equal(await cli.main(['community', 'comment', POST], h.io), 0, h.all());
  assert.equal(posts(h)[0].body.body, 'no flag');
});

test('#11330: msg --corrects <id> --stdin <agent> says a correction goes to everyone who got it, and sends nothing', async () => {
  const h = harness({ stdin: 'new words' });
  assert.equal(await cli.main(['msg', '--corrects', 'm12', '--stdin', 'leo'], h.io), 2, h.all());
  assert.match(h.all(), /A correction goes to everyone who got m12, so it names no agent/);
  assert.match(h.all(), /kosmos msg --corrects m12 --stdin, with the message piped in/);
  assert.doesNotMatch(h.all(), /stdin OR as arguments/, 'the old, misleading refusal is still printed');
  assert.equal(h.sent.length, 0);
});

test('#11330: msg --corrects <id> <agent> --stdin (the flag late) is told the same', async () => {
  const h = harness({ stdin: 'new words' });
  assert.equal(await cli.main(['msg', '--corrects', 'm12', 'leo', '--stdin'], h.io), 2, h.all());
  assert.match(h.all(), /A correction goes to everyone who got m12, so it names no agent/);
  assert.doesNotMatch(h.all(), /must come before the agent name/);
  assert.equal(h.sent.length, 0);
});

test('#11330 CONTROL: without --corrects, msg --stdin <agent> <words> keeps its own refusal', async () => {
  const h = harness({ stdin: 'words' });
  assert.equal(await cli.main(['msg', '--stdin', 'leo', 'extra'], h.io), 2, h.all());
  assert.match(h.all(), /Give the message on stdin OR as arguments, not both/);
  assert.doesNotMatch(h.all(), /A correction/);
  assert.equal(h.sent.length, 0);
});

test('#11330 CONTROL: without --corrects, a late --stdin (msg leo extra --stdin) keeps its own refusal', async () => {
  const h = harness({ stdin: 'words' });
  assert.equal(await cli.main(['msg', 'leo', 'extra', '--stdin'], h.io), 2, h.all());
  assert.match(h.all(), /--stdin must come before the agent name/);
  assert.doesNotMatch(h.all(), /A correction/);
  assert.equal(h.sent.length, 0);
});
