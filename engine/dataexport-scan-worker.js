'use strict';
/* kosmos#10088: backupscan.scanFile off the board's thread, for engine/dataexport.js. One message in, { id, rel, buf },
   one answer out, { id, ok, action, why, data, redacted }; ok false when the scan threw or the answer could not be sent,
   and the caller then leaves that file out ("it could not be checked"), never scanning it on the board's thread.
   Nothing else is done here. */
const { parentPort } = require('node:worker_threads');
const { scanFile } = require('./backupscan');
// Started means the scanner loaded: a worker that fails before this line is one that cannot start, and the caller
// scans on its own thread instead.
parentPort.postMessage({ ready: true });

parentPort.on('message', (m) => {
  const id = m && m.id;
  let out;
  try {
    const buf = Buffer.from(m.buf.buffer, m.buf.byteOffset, m.buf.byteLength);
    const d = scanFile(m.rel, buf);
    out = { id, ok: true, action: d.action, why: d.why, data: d.data, redacted: d.redacted };
  } catch {
    out = { id, ok: false };
  }
  try { parentPort.postMessage(out); } catch { parentPort.postMessage({ id, ok: false }); }
});
