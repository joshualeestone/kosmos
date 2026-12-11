'use strict';
/* A port on 127.0.0.1 that nothing listens on, and that no other test can be handed while this one uses it.
 *
 * The usual way (listen on port 0, read the number, close) gives back a number the system may hand out again at once,
 * to this test's next server or to another test file running beside it. Then "a port nothing listens on" answers.
 * On Linux that turned three runs red on 2026-12-10, on pull requests that had nothing to do with ports.
 *
 * So the number comes from below every system's hand-out range (Linux 32768 and up, macOS and Windows 49152 and up):
 * `listen(0)` never returns it. It is checked free first, for a real service that lives down here. */
const net = require('node:net');
const crypto = require('node:crypto');

const LOWEST = 20000;
const BELOW = 32000;

function isFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

async function closedPort({ pick = () => crypto.randomInt(LOWEST, BELOW) } = {}) {
  for (let i = 0; i < 50; i += 1) {
    const port = pick();
    if (await isFree(port)) return port;
  }
  throw new Error(`no free port found between ${LOWEST} and ${BELOW} in 50 tries`);
}

module.exports = { closedPort, LOWEST, BELOW };
