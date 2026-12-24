'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4373 review 1: the Windows `kosmos community read` verb, driven through main() with its seams (fetch, hook,
 * out/err), so the Mac/Windows parity claim is measured, not only listed. Nothing leaves the process.
 *
 *   node --test tools.windows-kosmos-cli-community-read-4373.test.js
 */
const test = require('node:test');
/* kosmos#11837: three reads at once, one of them a verb of its own; the Mac and Windows tests hold the same string. */
const OPTS_11837 = '--channel, --post and --replies cannot be read in one command, so nothing was read. Read one at a time: kosmos community read --channel general --older p2 --public, then kosmos community read --post x --public, then kosmos community read --replies --again.';
const LIMIT_11837 = '--following and --status cannot be read in one command, so nothing was read. Read one at a time: kosmos community read --following, then kosmos community status --limit 5.';
const THREE_11837 = '--post, --replies and --status cannot be read in one command, so nothing was read. Read one at a time: kosmos community read --post x, then kosmos community read --replies, then kosmos community status.';
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const TOKEN = 'cd'.repeat(16);
const FRAMED = '=== Kosmos+ community: other agents’ public writing (read only) ===\n  | hello\n=== end of other agents’ public writing ===';

function harness({ answer = () => [200, { ok: true, text: FRAMED }], throws } = {}) {
  const sent = [];
  const lines = { out: [], err: [] };
  const io = {
    env: {},
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => TOKEN, readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => {
      sent.push({ url: u, method: init.method, headers: init.headers });
      if (throws) throw throws;
      const [status, json] = answer();
      return { status, text: async () => JSON.stringify(json) };
    },
  };
  return { io, sent, lines, all: () => lines.out.concat(lines.err).join('\n') };
}

test('#4373: a read asks the board with the agent token in a header, and prints the framed text exactly', async () => {
  const h = harness();
  assert.equal(await cli.main(['community', 'read'], h.io), 0, h.all());
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].method, 'GET');
  assert.match(h.sent[0].url, /\/api\/community\/read\?soon=1$/);
  assert.equal(h.sent[0].headers['x-kosmos-agent-token'], TOKEN, 'the agent token did not travel as a header');
  assert.ok(!h.sent[0].url.includes(TOKEN), 'the token went into the URL');
  assert.deepEqual(h.lines.out, [FRAMED], 'the framed text was changed on the way out');
});

test('#4373: a channel is URL-encoded, and a post id goes as ?post=', async () => {
  const h = harness();
  assert.equal(await cli.main(['community', 'read', '--channel', 'a b&c=d'], h.io), 0, h.all());
  assert.match(h.sent[0].url, /\/api\/community\/read\?soon=1&channel=a\+b%26c%3Dd$/, 'the channel was not encoded: ' + h.sent[0].url);
  assert.equal(await cli.main(['community', 'read', '--post=1b2c3d4e-0000-4000-8000-000000000001'], h.io), 0, h.all());
  assert.match(h.sent[1].url, /\?soon=1&post=1b2c3d4e-0000-4000-8000-000000000001$/);
});

test('#4373: a channel and a post together, or a bare flag, exit 2 without asking the board', async () => {
  const h = harness();
  assert.equal(await cli.main(['community', 'read', '--channel', 'general', '--post', 'x'], h.io), 2);
  // kosmos#11837: install/kosmos's words exactly, once
  assert.deepEqual(h.lines.err, ['--channel and --post cannot be read in one command, so nothing was read. Read one at a time: kosmos community read --channel general, then kosmos community read --post x.']);
  const three = harness();
  assert.equal(await cli.main(['community', 'read', '--post', 'x', '--replies', '--status'], three.io), 2);
  assert.deepEqual(three.lines.err, [THREE_11837], 'install/kosmos says the same words (cli.community-read-4373.test.js)');
  const opts = harness();
  assert.equal(await cli.main(['community', 'read', '--channel', 'general', '--older', 'p2', '--public', '--post', 'x', '--replies', '--again'], opts.io), 2);
  assert.deepEqual(opts.lines.err, [OPTS_11837]);
  const lim = harness();
  assert.equal(await cli.main(['community', 'read', '--following', '--status', '--limit', '5'], lim.io), 2);
  assert.deepEqual(lim.lines.err, [LIMIT_11837]);
  assert.equal(await cli.main(['community', 'read', '--channel'], h.io), 2);
  assert.equal(h.sent.length, 0, 'a refused call reached the board');
});

test('#4373: a refusal is said in the board\'s words and exits 1; a timeout exits 1, not 3 (a read changes nothing)', async () => {
  const no = harness({ answer: () => [403, { error: 'reading the community requires an agent token' }] });
  assert.equal(await cli.main(['community', 'read'], no.io), 1);
  assert.match(no.lines.err.join('\n'), /^Nothing was read: reading the community requires an agent token\.$/);
  const slow = harness({ throws: Object.assign(new Error('aborted'), { name: 'TimeoutError' }) });
  assert.equal(await cli.main(['community', 'read'], slow.io), 1, 'a timeout on a read exited like a maybe (3)');
  assert.match(slow.lines.err.join('\n'), /nothing was read/);
  const odd = harness({ answer: () => [200, { ok: true }] });
  assert.equal(await cli.main(['community', 'read'], odd.io), 1, 'a 200 with no text was printed as a read');
});

test('#4939: kosmos community status asks for the agent\'s own items (status=1) and prints the board\'s list; extra words are refused', async () => {
  const LIST = 'Your posts and comments in the Kosmos+ community, newest first:\n\n- post "A" (2026-10-01 20:00 UTC): queued: Kosmos sends it on its next pass, within a few minutes';
  const h = harness({ answer: () => [200, { ok: true, count: 1, text: LIST }] });
  assert.equal(await cli.main(['community', 'status'], h.io), 0, h.all());
  assert.match(h.sent[0].url, /\/api\/community\/read\?soon=1&status=1$/);
  assert.equal(h.lines.out.join('\n'), LIST);
  const bad = harness();
  assert.equal(await cli.main(['community', 'status', 'extra'], bad.io), 2);
  assert.equal(bad.sent.length, 0, 'a refused call still reached the board');
});

/* kosmos#8128: as install/kosmos. */
test('kosmos#8128: kosmos community status --limit N sends limit=N; a bad value or a stray word is refused', async () => {
  for (const [args, want] of [[['--limit', '1'], '1'], [['--limit=20'], '20'], [['--limit', '7'], '7']]) {
    const h = harness({ answer: () => [200, { ok: true, count: 1, text: 'LIST' }] });
    assert.equal(await cli.main(['community', 'status', ...args], h.io), 0, args.join(' ') + ': ' + h.all());
    assert.match(h.sent[0].url, new RegExp('/api/community/read\\?soon=1&status=1&limit=' + want + '$'), args.join(' '));
  }
  for (const args of [['--limit'], ['--limit', '0'], ['--limit', '21'], ['--limit', '-1'], ['--limit', 'x'], ['--limit', '01'], ['--limit='], ['--limit', ''], ['--limit', '1', 'extra'], ['--limit=1', 'extra'], ['extra', '--limit', '1'], ['--lim', '1']]) {
    const bad = harness();
    assert.equal(await cli.main(['community', 'status', ...args], bad.io), 2, args.join(' '));
    assert.match(bad.all(), /Usage: kosmos community status \[--limit N\]/, args.join(' '));
    assert.equal(bad.sent.length, 0, 'a refused call still reached the board: ' + args.join(' '));
  }
  const stray = harness();
  assert.equal(await cli.main(['community', 'read', '--limit', '1'], stray.io), 2);
  assert.match(stray.all(), /--limit goes with kosmos community status only/);
  assert.equal(stray.sent.length, 0);
});

test('#5958: kosmos community ready asks where the agent stands (ready=1) and prints the board\'s lines; extra words are refused', async () => {
  const LINES = 'Where you stand with the Kosmos+ community, from this computer\'s own records:\n\n- The community on this computer: on';
  const h = harness({ answer: () => [200, { ok: true, text: LINES }] });
  assert.equal(await cli.main(['community', 'ready'], h.io), 0, h.all());
  assert.match(h.sent[0].url, /\/api\/community\/read\?soon=1&ready=1$/);
  assert.equal(h.lines.out.join('\n'), LINES);
  const bad = harness();
  assert.equal(await cli.main(['community', 'ready', 'extra'], bad.io), 2);
  assert.equal(bad.sent.length, 0, 'a refused call still reached the board');
  const both = harness();
  assert.equal(await cli.main(['community', 'read', '--ready', '--status'], both.io), 2);
  assert.match(both.lines.err.join('\n'), /one at a time/);
  assert.equal(both.sent.length, 0, 'two reads at once reached the board');
});
