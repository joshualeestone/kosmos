'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11125, the Windows half: a write that times out may have been kept, so it is a maybe (exit 3) like a cut
 * write; a connection that never opened (ENETDOWN, or EACCES, where a firewall block lands) sent nothing (exit 1,
 * never "it may still have happened"). ETIMEDOUT can come after the request went, so it stays a maybe (CONTROL).
 * Through main() with a fetch seam, as tools.windows-kosmos-cli-busy-4466.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

function harness(throws) {
  const lines = { out: [], err: [] };
  const io = {
    env: { TMUX_PANE: '%42' },
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'ab'.repeat(16), readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async () => { throw throws; },
  };
  return { io, err: () => lines.err.join('\n') };
}
const failedWith = (code) => Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: Object.assign(new Error(code), { code }) });

test('#11125 Windows: a write that TIMES OUT is a maybe, exit 3, as a cut write is', async () => {
  const h = harness(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
  assert.equal(await cli.main(['report', 'working', 'on it'], h.io), 3, h.err());
  assert.match(h.err(), /It may still have happened: check before doing it again\./);
});

test('#11125 Windows CONTROL: a READ that times out is still exit 1 (it changed nothing)', async () => {
  const h = harness(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
  assert.equal(await cli.main(['room', 'proj'], h.io), 1, h.err());
  assert.doesNotMatch(h.err(), /may still have happened/);
});

for (const code of ['ENETDOWN', 'EACCES']) {
  test(`#11125 Windows: a write whose connection failed with ${code} sent nothing: exit 1, never "may still have happened"`, async () => {
    const h = harness(failedWith(code));
    assert.equal(await cli.main(['report', 'working', 'on it'], h.io), 1, h.err());
    assert.doesNotMatch(h.err(), /may still have happened|may have been done/, h.err());
  });
}

test('#11125 Windows CONTROL: ETIMEDOUT can follow a request that went, so a write is still a maybe (exit 3)', async () => {
  const h = harness(failedWith('ETIMEDOUT'));
  assert.equal(await cli.main(['report', 'working', 'on it'], h.io), 3, h.err());
  assert.match(h.err(), /may still have happened/);
});

test('#11125 Windows: file-notices (not the hook) is a read: a timeout is exit 1, as on the Mac', async () => {
  const h = harness(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
  assert.equal(await cli.main(['file-notices'], h.io), 1, h.err());
  assert.doesNotMatch(h.err(), /may still have happened/);
});

test('#11125 Windows connect: a cut after connecting is a maybe (exit 3); a connection never opened sent nothing (exit 1)', async () => {
  const cut = harness(failedWith('ECONNRESET'));
  cut.io.readStdin = async () => ({ text: 'tok123', ended: true });
  assert.equal(await cli.main(['connect', 'cloudflare'], cut.io), 3, cut.err());
  assert.match(cut.err(), /It may have connected; check with: kosmos connections/);
  const down = harness(failedWith('ENETDOWN'));
  down.io.readStdin = async () => ({ text: 'tok123', ended: true });
  assert.equal(await cli.main(['connect', 'cloudflare'], down.io), 1, down.err());
  assert.match(down.err(), /nothing was connected/);
});
