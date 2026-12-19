'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11131: `kosmos marketplace on|off|status` on Windows, as install/kosmos cmd_marketplace (kosmos#10403). The
 * marketplace is on by default from 0.8.62 (#11111), and a Windows board had no way to turn it off. Through main() with
 * a fetch seam: each answer prints the Mac's own sentence (read out of install/kosmos, so the two cannot drift), the
 * switch goes with the board token and never the agent token, and an agent may read it but not change it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cli = require('./tools/windows/kosmos-cli');

const MAC = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
const macSays = (start) => {   // the say "..." line of cmd_marketplace that starts with these words
  const m = MAC.match(new RegExp('say "(' + start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^"]*)"'));
  assert.ok(m, 'install/kosmos no longer says: ' + start);
  return m[1].replace(/\$\{because:-it did not say why\}/, 'it did not say why').replace(/\$1$/, '');   // $1: the word typed
};

function board(answer, { agent = null } = {}) {
  const lines = { out: [], err: [] };
  const sent = [];
  const io = {
    env: agent ? { KOSMOS_AGENT_TOKEN: agent } : {},
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => agent, readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (url, init) => {
      sent.push({ url: String(url), method: (init && init.method) || 'GET', headers: Object.assign({}, init && init.headers), body: init && init.body });
      if (answer === null) throw Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: { code: 'ENOTFOUND' } });   // never reached
      return { status: 200, text: async () => answer };
    },
  };
  return { io, sent, out: () => lines.out.join('\n'), err: () => lines.err.join('\n') };
}
const api = (b) => b.sent.filter((s) => s.url.includes('/api/marketplace-setting'));

test('#11131 marketplace on / off / status: the Mac\'s sentences, exit 0, a PUT of {on} or a GET, never the agent token', async () => {
  for (const [args, answer, start, method, body] of [
    [['on'], '{"on":true,"ok":true}', 'The marketplace is on:', 'PUT', { on: true }],
    [['off'], '{"on":false,"ok":true}', 'The marketplace is off:', 'PUT', { on: false }],
    [['status'], '{"on":true,"ok":true}', 'The marketplace is on:', 'GET', undefined],
  ]) {
    const b = board(answer);
    assert.equal(await cli.main(['marketplace', ...args], b.io), 0, args[0] + ': ' + b.err());
    assert.equal(b.out(), macSays(start), args[0]);
    const calls = api(b);
    assert.equal(calls.length, 1, args[0] + ': one request');
    assert.equal(calls[0].method, method, args[0]);
    if (body) assert.deepEqual(JSON.parse(calls[0].body), body, args[0]);
    assert.equal(calls[0].headers['x-kosmos-board-token'], 'board-tok', args[0] + ': the board token');
  }
});

test('#11131 an agent may read the switch but not change it: on and off refuse before anything is sent', async () => {
  // The Mac's marks (_invoked_by_agent): any agent token, of any shape, or an agent session with no token.
  for (const [what, env] of [['a hex agent token', { KOSMOS_AGENT_TOKEN: 'ab'.repeat(16) }], ['a token of another shape', { KOSMOS_AGENT_TOKEN: 'not-hex' }], ['an agent session only', { KOSMOS_AGENT_SESSION: 'agent-x' }]]) {
    for (const want of ['on', 'off']) {
      const b = board('{"on":true,"ok":true}');
      b.io.env = env;
      assert.equal(await cli.main(['marketplace', want], b.io), 1, what + ' ' + want);
      assert.equal(b.out(), macSays("The marketplace switch is your person's to change") + want, what);
      assert.equal(api(b).length, 0, what + ' ' + want + ': sent something');
    }
  }
  // An agent's status read goes with the board token and never its own (the hook would hand that token out).
  const r = board('{"on":false,"ok":true}', { agent: 'ab'.repeat(16) });
  assert.equal(await cli.main(['marketplace', 'status'], r.io), 0, r.err());
  assert.equal(r.out(), macSays('The marketplace is off:'));
  const read = api(r);
  assert.equal(read.length, 1);
  assert.equal(read[0].headers['x-kosmos-board-token'], 'board-tok');
  assert.ok(!Object.keys(read[0].headers).some((h) => h.toLowerCase() === 'x-kosmos-agent-token'), 'an agent status read sent the agent token');
});

test('#11131 the other answers, as the Mac: unreadable setting, a refusal, an older board; and the usage (exit 2)', async () => {
  const unread = board('{"on":false,"ok":false}');
  assert.equal(await cli.main(['marketplace', 'status'], unread.io), 1);
  assert.equal(unread.out(), macSays('Kosmos cannot read the marketplace setting'));
  const refused = board('{"error":"only the person can change that"}');
  assert.equal(await cli.main(['marketplace', 'on'], refused.io), 1);
  assert.equal(refused.out(), 'Kosmos did not change it: only the person can change that.');
  const refusedRead = board('{"error":""}');
  assert.equal(await cli.main(['marketplace', 'status'], refusedRead.io), 1);
  assert.equal(refusedRead.out(), macSays('Kosmos could not say:'));
  const older = board('<html>not found</html>');
  assert.equal(await cli.main(['marketplace', 'status'], older.io), 1);
  assert.equal(older.out(), macSays('This Kosmos did not understand that'));
  for (const args of [[], ['maybe'], ['on', 'off']]) {
    const u = board('{}');
    assert.equal(await cli.main(['marketplace', ...args], u.io), 2, JSON.stringify(args));
    assert.match(u.err(), /^Usage: kosmos marketplace on\|off\|status /);
    // kosmos#11111: the usage line is the Mac's own, word for word (it says which is the default).
    const macUsage = MAC.match(/KOSMOS_MKT_USAGE="([^"]*)"/);
    assert.ok(macUsage, 'install/kosmos no longer names KOSMOS_MKT_USAGE');
    assert.equal(u.err().split('\n')[0], macUsage[1]);
    assert.equal(api(u).length, 0);
  }
});

test('#11131 a board that is not running: the CLI\'s usual not-reached answer naming the setting, exit 1', async () => {
  for (const [args, what] of [[['status'], 'read that setting'], [['on'], 'change that setting']]) {
    const b = board(null);
    assert.equal(await cli.main(['marketplace', ...args], b.io), 1, args[0]);
    assert.match(b.err() + b.out(), new RegExp('could not reach Kosmos to ' + what), args[0]);
  }
});
