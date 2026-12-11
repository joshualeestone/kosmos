'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* test-support/closed-port.js: the port a test may rely on staying closed.   node --test test-support.closed-port.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const { closedPort, LOWEST, BELOW } = require('./test-support/closed-port');

const listen = (server, port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => resolve(server.address().port));
});
const close = (server) => new Promise((resolve) => server.close(resolve));

test('the port is refused, and can be listened on', async () => {
  const port = await closedPort();
  const code = await new Promise((resolve) => {
    const c = net.connect(port, '127.0.0.1', () => { c.destroy(); resolve('connected'); });
    c.once('error', (e) => resolve(e.code));
  });
  assert.equal(code, 'ECONNREFUSED');
  const s = net.createServer();
  assert.equal(await listen(s, port), port);
  await close(s);
});

test('a port somebody listens on is passed over for the next one', async () => {
  const taken = net.createServer();
  const busy = await listen(taken, await closedPort());
  try {
    const free = await closedPort();
    const offered = [busy, busy, free];
    assert.equal(await closedPort({ pick: () => offered.shift() }), free);
    await assert.rejects(closedPort({ pick: () => busy }), /no free port found/);
  } finally { await close(taken); }
});

test('the range is below what this computer hands out for port 0', async () => {
  const servers = Array.from({ length: 50 }, () => net.createServer());
  try {
    for (const s of servers) {
      const port = await listen(s, 0);
      assert.ok(port >= BELOW, `the system handed out ${port}, inside the range ${LOWEST} to ${BELOW}`);
    }
  } finally { await Promise.all(servers.map(close)); }
  // Linux says its range outright; fifty draws could miss a range that only just overlaps.
  if (process.platform === 'linux') {
    const low = Number(fs.readFileSync('/proc/sys/net/ipv4/ip_local_port_range', 'utf8').trim().split(/\s+/)[0]);
    assert.ok(low >= BELOW, `this Linux hands out ports from ${low}`);
  }
});

test('a port a service holds on every address is passed over too', async () => {
  // On a Mac a listen on 127.0.0.1 succeeds there, and the service still answers.
  const wide = net.createServer();
  const busy = await closedPort();
  await new Promise((resolve, reject) => { wide.once('error', reject); wide.listen(busy, '0.0.0.0', resolve); });
  try {
    const free = await closedPort();
    const offered = [busy, free];
    assert.equal(await closedPort({ pick: () => offered.shift() }), free);
  } finally { await close(wide); }
});
