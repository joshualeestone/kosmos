'use strict';
/* kosmos#10380: the board's own memory, in its own words.

   On 12-07 the fleet's board (0.8.51) held 5.4 GiB four hours after it started, and macOS told the person it had run
   out of application memory. Where that memory sat took an outside tool (vmmap) to say: the JavaScript heap was about
   260 MiB and the rest native memory outside it (kosmos#10379). Nothing in the board said so itself.

   read() is process.memoryUsage(): no snapshot, nothing that pauses the board, cheap enough for every status answer.
   The five numbers are whole MiB, so a reader compares them at a glance:
   - rss: resident memory now. On macOS it leaves out compressed pages, so a board whose memory was compressed (12-07:
     5.4 GiB footprint, 0.4 GiB resident) reads small here; the next three numbers do not depend on that;
   - heapUsed of heapTotal: the JavaScript heap;
   - external: memory outside the heap that JavaScript objects hold (Buffers among it);
   - arrayBuffers: the part of external that is ArrayBuffer and Buffer backing stores.
   A large rss with a small heap and small external is native memory nothing in JavaScript accounts for; a large
   arrayBuffers is Buffers kept alive. That split is what #10379 could not read from outside.

   line() is the sentence the board writes to its log every hour (startHourly), so a series exists after the fact. */

const MIB = 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;

const mib = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n / MIB) : null);

let usage = () => process.memoryUsage();

/* The five numbers in MiB, or null when the runtime could not say (never throws). */
function read() {
  let u;
  try { u = usage(); } catch { return null; }
  if (!u || typeof u !== 'object') return null;
  return {
    rss: mib(u.rss),
    heapUsed: mib(u.heapUsed),
    heapTotal: mib(u.heapTotal),
    external: mib(u.external),
    arrayBuffers: mib(u.arrayBuffers),
  };
}

const shown = (n) => (n === null || n === undefined ? '?' : String(n));

/* One log line, e.g. "board memory: 412 MiB resident (compressed pages not counted); JavaScript heap 230 of 260 MiB; outside the heap 35 MiB, of it
   buffers 12 MiB". */
function line(m = read()) {
  if (!m) return 'board memory: could not be read';
  return 'board memory: ' + shown(m.rss) + ' MiB resident (compressed pages not counted); JavaScript heap ' + shown(m.heapUsed) + ' of '
    + shown(m.heapTotal) + ' MiB; outside the heap ' + shown(m.external) + ' MiB, of it buffers '
    + shown(m.arrayBuffers) + ' MiB';
}

/* Writes line() once now and then every hour. The timer is unref'd, so it never keeps the process alive. Returns a
   stop function. `write` and `every` are for tests. */
function startHourly({ write = (s) => process.stdout.write(s + '\n'), every = HOUR_MS } = {}) {
  const tick = () => { try { write(line()); } catch { /* a log that cannot be written is no reason to stop the board */ } };
  tick();
  const t = setInterval(tick, every);
  if (t && typeof t.unref === 'function') t.unref();
  return () => clearInterval(t);
}

function setUsageForTests(fn) { usage = typeof fn === 'function' ? fn : () => process.memoryUsage(); }

module.exports = { read, line, startHourly, HOUR_MS, setUsageForTests };
