'use strict';
/**
 * #4317: split `yarn test:shell` across parallel CI jobs, deterministically.
 *
 * The test job ran the node suite and then `test:shell` (185 commands, run one after another) in
 * one job, 24 to 28 minutes on main. Measured on macos-latest (probe run 36412608975): the node
 * part 517 s, the shell part 1,021 s. So CI runs the node part apart (kosmos#9526: in shards of its own,
 * tools/node-shard.js) and the shell commands as SHELL_SHARDS jobs, each command in exactly one of them.
 *
 * WHICH SHARD: a command's sha256, mod the shard count. A new command lands in a shard with no list
 * to edit, and the same command always lands in the same shard. The union of the shards is the
 * full list by construction, and tools.shell-shard-4317.test.js proves it on the real list.
 *
 * HOW A SHARD RUNS: each of its commands with `sh -c`, from the repository root, in the order
 * test:shell lists them, stopping at the first that fails, exactly as the `&&` chain does. It
 * writes nothing into the checkout (a test here scans the repository, and a stray output file in
 * it was once read as a leaked signing id).
 *
 *   node tools/shell-shard.js list <i> <n> [linux|mac]   print shard i of n (1-based), one command per line
 *   node tools/shell-shard.js run <i> <n> [linux|mac]    run it
 * #6791: with a platform, only that platform's share of test:shell (tools/shell-macos-only.txt) is sharded.
 *
 * #5907: a local full run (tools/run-tests.sh, part all or shell with no shard) runs test:shell here
 * as shard 1 of 1, the whole list in order, so every log, local or CI, names each command's time and
 * ends on the slowest ones. The card found the local suite running 75 to 110 minutes with no way to
 * tell from its log which files the time went to.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { performance } = require('node:perf_hooks');

const ROOT = path.join(__dirname, '..');
// How many shell jobs test.yml runs. 2 was projected at 464 s and 557 s of shell time from the
// probe's per-command timings (run 36412608975); the measured shard jobs are in the plan
// (.claude/plans/shard-4317.md), each well under 60% of the job's 45 minutes.
const SHELL_SHARDS = 2;

function commands(pkg) {
  const script = (pkg || JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))).scripts['test:shell'];
  const list = String(script || '').split(' && ').map((c) => c.trim()).filter(Boolean);
  if (!list.length) throw new Error('shell-shard: package.json has no test:shell commands');
  return list;
}

// #6791: the test:shell commands that need macOS (tools/shell-macos-only.txt, with each one's reason and the probe that
// measured them). A platform of `linux` keeps every command NOT listed (and the `both:` ones), `mac` only the listed
// ones, and none (a local full run) the whole list. A listed command that test:shell does not have refuses, so the list cannot go stale quietly.
const MAC_ONLY_FILE = path.join(ROOT, 'tools', 'shell-macos-only.txt');
const PLATFORMS = ['linux', 'mac'];

// #6799: a line written `both: <command>` runs in the macOS job AND stays in the Linux shards, for a test whose macOS
// and Linux arms each cover something the other platform cannot (as the syntax checks below do, by pattern).
const BOTH = /^both:\s*/;

function listedLines(text) {
  return String(text).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

function macOnly(text, list) {
  const listed = listedLines(text).map((l) => l.replace(BOTH, ''));
  const known = new Set(list);
  const stale = listed.filter((c) => !known.has(c));
  if (stale.length) throw new Error(`shell-shard: tools/shell-macos-only.txt names commands test:shell does not have: ${stale.join('; ')}`);
  return new Set(listed);
}

function bothOf(text) {
  return new Set(listedLines(text).filter((l) => BOTH.test(l)).map((l) => l.replace(BOTH, '')));
}

// #6791 review 3: a syntax-only check (`sh -n` / `bash -n`) runs on BOTH platforms. On a Mac /bin/sh is bash 3.2 in POSIX
// mode and on ubuntu-latest it is dash, which accepts shapes bash 3.2 refuses (measured: `x=$(case a in a) echo y;; esac)`
// is rc 2 under macOS /bin/sh, rc 0 under dash), so a check that only ran on Linux could pass an installer users' Macs
// cannot parse. They take about no time, so the macOS job runs every one of them as well.
const SYNTAX_ONLY = /^(ba)?sh -n /;

function forPlatform(list, platform, mac, both) {
  if (!platform) return list;
  if (!PLATFORMS.includes(platform)) throw new Error(`shell-shard: platform must be linux or mac (got ${platform})`);
  const text = mac ? '' : fs.readFileSync(MAC_ONLY_FILE, 'utf8');
  const set = mac || macOnly(text, list);
  const twice = both || bothOf(text);
  if (platform === 'linux') return list.filter((c) => !set.has(c) || twice.has(c));
  return list.filter((c) => set.has(c) || SYNTAX_ONLY.test(c));
}

function shardOf(command, n) {
  return (crypto.createHash('sha256').update(command).digest().readUInt32BE(0) % n) + 1;
}

function select(list, i, n) {
  return list.filter((c) => shardOf(c, n) === i);
}

function parseShard(i, n) {
  const ii = Number(i); const nn = Number(n);
  if (!Number.isInteger(nn) || nn < 1 || !Number.isInteger(ii) || ii < 1 || ii > nn) {
    throw new Error(`shell-shard: shard must be i n with 1 <= i <= n (got ${i} ${n})`);
  }
  return [ii, nn];
}

// #5907: how many of the slowest commands the closing summary names.
const SLOWEST = 10;

// #5907: the closing summary: the shard's total and its slowest commands, slowest first. `times` is
// [command, seconds] in run order; it is printed for a red shard too, since a slow red is still slow.
function slowestSummary(ii, nn, times) {
  const total = times.reduce((s, [, t]) => s + t, 0);
  const lines = [`shell-shard ${ii}/${nn}: ${times.length} commands took ${total.toFixed(1)} s; the slowest:`];
  for (const [c, t] of [...times].sort((a, b) => b[1] - a[1]).slice(0, SLOWEST)) lines.push(`  ${t.toFixed(1).padStart(7)} s  ${c}`);
  return lines.join('\n') + '\n';
}

// #5907: write all of `s` to `fd`, synchronously. A child that inherits a pipe can leave it
// non-blocking, so a full pipe answers EAGAIN: wait a moment and retry (up to `tries` times), and
// finish a partial write rather than drop its tail. `writeSync` is a seam for the test.
// The default bound is 2000 waits of 5 ms, 10 s in all.
function writeAll(fd, s, writeSync = fs.writeSync, tries = 2000) {
  const buf = Buffer.from(s);
  let off = 0; let waits = 0;
  while (off < buf.length) {
    try {
      off += writeSync(fd, buf, off, buf.length - off);
    } catch (err) {
      if (!err || err.code !== 'EAGAIN' || ++waits > tries) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

// Run a shard's commands in order, stopping at the first that fails, and return its exit status
// (a signal is 1). `list` is the whole test:shell list, or (#6791) a platform's whole share of it, so the count in the
// first line is honest about what this job's list was.
// #5907: each command's place is printed before it starts and its time after it ends, and the shard
// ends on a summary of its slowest commands. `write(s, fd)` and `clock` (seconds) are seams for the test.
function runShard(list, ii, nn, stdio = 'inherit', write = (s, fd = 1) => writeAll(fd, s), clock = () => performance.now() / 1000) {
  const mine = select(list, ii, nn);
  // The shard's own lines are diagnostics: the status comes from its commands. So a line that cannot
  // be written is dropped, and so is every later line to that fd, rather than ending the shard.
  const broken = new Set();
  const say = (s, fd = 1) => {
    if (broken.has(fd)) return;
    try { write(s, fd); } catch { broken.add(fd); }
  };
  // A shard with nothing to run would pass having run nothing.
  if (!mine.length) { console.error(`shell-shard ${ii}/${nn}: no commands in this shard; refusing to report green`); return 1; }
  // Written synchronously: stdout to a pipe is asynchronous on macOS, and the first command's own
  // output (inherited stdio) would otherwise land in the log before this line.
  say(`shell-shard ${ii}/${nn}: ${mine.length} of ${list.length} test:shell commands\n`);
  const times = [];
  for (const [k, c] of mine.entries()) {
    say(`shell-shard ${ii}/${nn} [${k + 1}/${mine.length}] start: ${c}\n`);
    const t0 = clock();
    const r = cp.spawnSync('sh', ['-c', c], { cwd: ROOT, stdio });
    const took = clock() - t0;
    times.push([c, took]);
    say(`shell-shard ${ii}/${nn} [${k + 1}/${mine.length}] ${took.toFixed(1)} s: ${c}\n`);
    if (r.status !== 0) {
      const why = r.error ? `could not run: ${r.error.message}` : `exit ${r.status === null ? r.signal : r.status}`;
      say(slowestSummary(ii, nn, times));
      say(`shell-shard ${ii}/${nn}: FAILED (${why}): ${c} (its own output is between its [${k + 1}/${mine.length}] start and time lines)\n`, 2);
      return r.status || 1;
    }
  }
  say(slowestSummary(ii, nn, times));
  say(`shell-shard ${ii}/${nn}: all ${mine.length} passed\n`);
  return 0;
}

function main(argv) {
  const [verb, i, n, platform] = argv;
  if (verb !== 'list' && verb !== 'run') { console.error('usage: node tools/shell-shard.js list|run <i> <n> [linux|mac]'); return 2; }
  const [ii, nn] = parseShard(i, n);
  const list = forPlatform(commands(), platform || '');   // #6791
  if (verb === 'list') { for (const c of select(list, ii, nn)) console.log(c); return 0; }
  return runShard(list, ii, nn);
}

module.exports = { commands, shardOf, select, parseShard, runShard, writeAll, macOnly, bothOf, forPlatform, SHELL_SHARDS, SLOWEST, MAC_ONLY_FILE, SYNTAX_ONLY };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
