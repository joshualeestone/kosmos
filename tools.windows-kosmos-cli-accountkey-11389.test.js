'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11389 slice 2, the Windows half: `kosmos accounts key <gemini|grok> "<account>" --stdin` in
 * tools/windows/kosmos-cli.js. Driven through main() with its seams (fetch, hook, readStdin, out/err); nothing leaves
 * the process. The words and decisions are engine/accountkey.js's (engine/accountkey-11389.test.js).
 *
 *   node --test tools.windows-kosmos-cli-accountkey-11389.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const KEY = 'xai-secret-key-11389-do-not-print';
const BOARD = { accounts: [{ provider: 'xai', providerName: 'xAI Grok', dir: 'C:/h/.grok-work', name: 'Work key', authMode: 'apikey' }],
  unlistedAccounts: [{ provider: 'xai', providerName: 'xAI Grok', dir: 'C:/h/.grok-t5948', name: 't5948 test', authMode: null }] };

function harness({ stdin = KEY, env = {}, post = () => [200, { because: 'The new key is saved. Agents on this account use it from their next turn.' }] } = {}) {
  const sent = [];
  const lines = { out: [], err: [] };
  const io = {
    env: Object.assign({ KOSMOS_RETRY_PAUSE_MS: '0' }, env),
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: stdin, ended: true }),
    hook: { agentToken: () => 'agent-tok', readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => {
      sent.push({ url: u, method: init.method, headers: init.headers, body: init.body });
      const [status, json] = init.method === 'GET' ? [200, BOARD] : post(u, init);
      return { status, text: async () => JSON.stringify(json) };
    },
  };
  return { io, sent, lines, all: () => lines.out.concat(lines.err).join('\n') };
}

test('kosmos#11389: a lapsed account named as kosmos accounts prints it gets the key from stdin, board token only, key never printed', async () => {
  const h = harness();
  assert.equal(await cli.main(['accounts', 'key', 'grok', 't5948 test', '--stdin'], h.io), 0, h.all());
  assert.deepEqual(h.sent.map((s) => s.method), ['GET', 'POST']);
  const put = h.sent[1];
  assert.match(put.url, /\/api\/accounts\/grok\/key$/);
  assert.deepEqual(JSON.parse(put.body), { dir: 'C:/h/.grok-t5948', key: KEY });
  assert.equal(put.headers['x-kosmos-board-token'], 'board-tok');
  assert.ok(!('x-kosmos-agent-token' in put.headers), 'the agent token was sent with a key');
  assert.match(h.lines.out.join('\n'), /The new key is saved/);
  assert.ok(!h.all().includes('secret-key'), 'the key was printed');
});

test('kosmos#11389: an agent is refused before anything is read or sent (a key is the person\'s)', async () => {
  let read = 0;
  const h = harness({ env: { KOSMOS_AGENT_TOKEN: 'abc' } });
  h.io.readStdin = async () => { read += 1; return { text: KEY, ended: true }; };
  assert.equal(await cli.main(['accounts', 'key', 'grok', 'Work key', '--stdin'], h.io), 1);
  assert.equal(h.sent.length, 0, 'an agent\'s request reached the board');
  assert.equal(read, 0, 'an agent\'s stdin was read');
  assert.match(h.all(), /your person's to put on an account, not an agent's/);
});

test('kosmos#11389: no key on stdin, no --stdin, a key as an argument, or a wrong shape: the usage, nothing sent', async () => {
  const cases = [
    [['accounts', 'key', 'grok', 'Work key', '--stdin'], { stdin: '   ' }, /No key came on standard input/],
    [['accounts', 'key', 'grok', 'Work key'], {}, /Usage: kosmos accounts key/],
    [['accounts', 'key', 'grok', 'Work key', KEY, '--stdin'], {}, /Usage: kosmos accounts key/],
    [['accounts', 'key', 'grok', '--key', 'x', '--stdin'], {}, /Usage: kosmos accounts key/],
  ];
  for (const [argv, opts, want] of cases) {
    const h = harness(opts);
    assert.equal(await cli.main(argv, h.io), 2, argv.join(' '));
    assert.equal(h.sent.length, 0, argv.join(' '));
    assert.match(h.all(), want, argv.join(' '));
    assert.ok(!h.all().includes('secret-key'), 'the key was printed: ' + argv.join(' '));
  }
});

test('kosmos#11389: a name the board does not have, and a key the provider refuses, change nothing and say why', async () => {
  let h = harness();
  assert.equal(await cli.main(['accounts', 'key', 'grok', 'Nope', '--stdin'], h.io), 1);
  assert.deepEqual(h.sent.map((s) => s.method), ['GET'], 'a POST went out for an account that is not there');
  assert.match(h.all(), /no Grok account called "Nope"/);
  h = harness({ post: () => [400, { error: 'xAI did not accept this key.' }] });
  assert.equal(await cli.main(['accounts', 'key', 'grok', 'Work key', '--stdin'], h.io), 1);
  assert.match(h.all(), /The key was not changed: xAI did not accept this key\./);
});

test('kosmos#11389: plain kosmos accounts is unchanged (CONTROL: the list, one GET, no key read)', async () => {
  let read = 0;
  const h = harness();
  h.io.readStdin = async () => { read += 1; return { text: '', ended: true }; };
  assert.equal(await cli.main(['accounts'], h.io), 0, h.all());
  assert.deepEqual(h.sent.map((s) => s.method), ['GET']);
  assert.equal(read, 0);
  assert.match(h.lines.out.join('\n'), /Work key/);
});
