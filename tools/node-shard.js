'use strict';
/**
 * kosmos#9526: split the node part of the suite across parallel CI jobs. It is one job that takes more than 45 minutes on
 * a hosted Mac (cut twice on 2026-11-30), as test:shell was before tools/shell-shard.js (#4317).
 *
 * WHICH SHARD: shell-shard.js's rule, the file path's sha256 mod the shard count. A new test file lands in a shard with
 * no list to edit, and a file's shard does not depend on the others. The union is the whole list by construction, and
 * tools.shell-shard-4317.test.js proves it on the real one.
 *
 * kosmos#10135: with a platform, only that platform's share of the files is sharded. tools/node-macos-only.txt lists the
 * node test files that need a Mac (each with its reason): `mac` keeps only those, `linux` keeps every other file, and no
 * platform keeps them all, which is what a push to main, the release cut and a local run use. The two shares are
 * disjoint and their union is the whole list, by construction; tools.node-platform-10135.test.js proves it on the real
 * list. A listed path that is not a test file in the tree throws, so the list cannot go stale silently.
 *
 *   node tools/node-shard.js <i> <n> [linux|mac]   reads file paths, one a line, on stdin; prints shard i of n of the
 *                                                  platform's share (or of them all), in the same order
 */
const fs = require('node:fs');
const path = require('node:path');
const { select, parseShard } = require('./shell-shard');

// How many node jobs test.yml runs for the whole list, and for the Linux share on a pull request.
const NODE_SHARDS = 3;
const ROOT = path.join(__dirname, '..');
const MAC_ONLY_FILE = path.join(ROOT, 'tools', 'node-macos-only.txt');
const PLATFORMS = ['linux', 'mac'];

// The listed paths: one a line, repo-relative with forward slashes; `#` lines and blank lines are not entries.
function listedLines(text) {
  return String(text).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

// A file path as the list writes it: relative to the repo, forward slashes. run-tests.sh hands absolute paths.
function relOf(file, root = ROOT) {
  const abs = path.resolve(root, file);
  return path.relative(root, abs).split(path.sep).join('/');
}

/**
 * The platform's share of `files` (paths as given, order kept). `text` is the list file's text.
 * Throws on an unknown platform, a listed path twice, or a listed path that is not among `files` when `files` is the
 * whole list (`whole`, the default): a rename or a deletion must be made in the list too.
 */
function forPlatform(files, platform, text = fs.readFileSync(MAC_ONLY_FILE, 'utf8'), { root = ROOT, whole = true } = {}) {
  if (!platform) return files;
  if (!PLATFORMS.includes(platform)) throw new Error(`node-shard: platform must be linux or mac (got ${platform})`);
  const listed = listedLines(text);
  const mac = new Set(listed);
  if (mac.size !== listed.length) {
    const seen = new Set();
    const twice = listed.filter((l) => seen.has(l) || !seen.add(l));
    throw new Error(`node-shard: tools/node-macos-only.txt lists a file twice: ${[...new Set(twice)].join('; ')}`);
  }
  const have = new Set(files.map((f) => relOf(f, root)));
  if (whole) {
    const stale = listed.filter((l) => !have.has(l));
    if (stale.length) throw new Error(`node-shard: tools/node-macos-only.txt names files the suite does not have: ${stale.join('; ')}`);
  }
  return files.filter((f) => mac.has(relOf(f, root)) === (platform === 'mac'));
}

function main(argv) {
  const [i, n] = parseShard(argv[0], argv[1]);
  const files = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean);
  for (const f of select(forPlatform(files, argv[2] || ''), i, n)) console.log(f);
  return 0;
}

module.exports = { NODE_SHARDS, MAC_ONLY_FILE, PLATFORMS, listedLines, relOf, forPlatform };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
