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

   - footprint (macOS only, else null): the process's physical footprint, the number Activity Monitor's Memory column
     and macOS's "out of application memory" warning use. It counts compressed pages, so it is the one number that read
     5.4 GiB on 12-07 while rss read 0.4. Node cannot read it, so it comes from /usr/bin/footprint -p <this pid> (about
     20 ms), at most once a minute, in the background: a read() never waits for it and returns the last value (null
     until the first answer, or after one that could not be read).

   line() is the sentence the board writes to its log every hour (startHourly), so a series exists after the fact. */

const MIB = 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;

const mib = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n / MIB) : null);

let usage = () => process.memoryUsage();

const FOOTPRINT_BIN = '/usr/bin/footprint';
const FOOTPRINT_EVERY_MS = 60 * 1000;
let footprintPlatform = process.platform;
let runFootprint = (done) => require('node:child_process').execFile(FOOTPRINT_BIN, ['-p', String(process.pid)],
  { encoding: 'utf8', timeout: 5000 }, (err, out) => done(err ? null : out));
let fp = { mib: null, at: 0, busy: false };

/* "phys_footprint: 474 MB" in footprint's answer, as whole MiB (its MB and KB are 1024-based, as Activity Monitor's). */
function parseFootprint(text) {
  const m = /phys_footprint:\s*([\d.]+)\s*(KB|MB|GB)\b/.exec(String(text || ''));
  if (!m) return null;
  const n = Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]];
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/* The last footprint read, starting a fresh read in the background when the last is a minute old. Never throws. */
function footprint(now = Date.now()) {
  if (footprintPlatform !== 'darwin') return null;
  if (!fp.busy && now - fp.at >= FOOTPRINT_EVERY_MS) {
    fp.busy = true; fp.at = now;
    try { runFootprint((out) => { fp.busy = false; fp.mib = parseFootprint(out); }); } catch { fp.busy = false; fp.mib = null; }
  }
  return fp.mib;
}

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
    footprint: footprint(),
  };
}

const shown = (n) => (n === null || n === undefined ? '?' : String(n));

/* One log line, e.g. "board memory: 412 MiB resident (compressed pages not counted); JavaScript heap 230 of 260 MiB; outside the heap 35 MiB, of it
   buffers 12 MiB". */
function line(m = read()) {
  if (!m) return 'board memory: could not be read';
  return 'board memory: ' + shown(m.rss) + ' MiB resident (compressed pages not counted); JavaScript heap ' + shown(m.heapUsed) + ' of '
    + shown(m.heapTotal) + ' MiB; outside the heap ' + shown(m.external) + ' MiB, of it buffers '
    + shown(m.arrayBuffers) + ' MiB'
    + (Number.isFinite(m.footprint) ? '; footprint ' + m.footprint + ' MiB (what Activity Monitor shows, compressed pages counted)' : '');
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
/* `run(done)` stands in for the footprint tool (done(text) or done(null)); `platform` for process.platform. Both reset
   the cache. Called with nothing, puts the real ones back. */
function setFootprintForTests({ run, platform } = {}) {
  runFootprint = typeof run === 'function' ? run : (done) => require('node:child_process').execFile(FOOTPRINT_BIN, ['-p', String(process.pid)],
    { encoding: 'utf8', timeout: 5000 }, (err, out) => done(err ? null : out));
  footprintPlatform = platform || process.platform;
  fp = { mib: null, at: 0, busy: false };
}

module.exports = { read, line, startHourly, HOUR_MS, FOOTPRINT_EVERY_MS, parseFootprint, setUsageForTests, setFootprintForTests };
