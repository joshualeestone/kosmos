'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9933 follow-up (round 8's WARNING): the Claude-plugin step, its order and its log wording, has ONE copy,
 * engine/grokplugins.js namePluginsOff, run by the Mac CLI (node grokplugins.js <workdir> <claude home> ...) and by
 * the Windows turn step (engine/win32keyed.js grokPluginsStep). This file pins that: the shared function's results,
 * the CLI's exit codes and stderr from it, and that the Mac CLI and the Windows step say the SAME lines for the same
 * folders. Every folder this file writes is in its sandbox; the host's own settings files are read too, and their
 * lines filtered out (see `ours`). No real grok runs.
 *
 *   node --test engine/win32keyed.grokplugins-shared-9933.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const gp = require('./grokplugins');
const keyed = require('./win32keyed');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-grokplugins-shared-9933-')));
const CLI = path.join(__dirname, 'grokplugins.js');
let n = 0;

/* A fresh case: a person's home whose .claude enables one plugin, and a work folder. */
function setup() {
  const root = path.join(SANDBOX, 'case-' + (++n));
  const home = path.join(root, 'home');
  const claude = path.join(home, '.claude');
  const workdir = path.join(root, 'work');
  for (const d of [claude, workdir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({ enabledPlugins: { 'discord@claude-plugins-official': true } }));
  return { root, home, claude, workdir, config: path.join(workdir, '.grok', 'config.toml') };
}
/* A second settings file that is there and cannot be read as JSON. */
function breakLocal(c) {
  const bad = path.join(c.claude, 'settings.local.json');
  fs.writeFileSync(bad, '{ not json');
  return bad;
}
/* Only the lines about THIS test's folders. claudePlugins also reads the host's own files (the walk up from the
   sandbox reaches the real home's .claude, and the CLI reads the real managed settings), so a broken settings file on
   the machine running the test would add an unread line, and a plugin name there that cannot be written a "left out"
   line, neither of them this change's doing (reviews 1 and 2). So only two kinds are kept: a NOT_NAMED line (about
   the work folder or its config file, always the sandbox's) and a line naming a sandbox path. */
/* The "left out" line names no path, so it is always dropped here; both platforms make it from grokplugins.js's one
   skippedLine, so it cannot drift apart. */
const ours = (lines) => lines.filter((l) => l.startsWith(gp.NOT_NAMED) || l.includes(SANDBOX));
const own = (r) => Object.assign({}, r, { lines: ours(r.lines) });
function cli(args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { code: r.status, lines: ours(r.stderr.split(/\r?\n/).filter(Boolean)) };
}
async function windowsLines(c) {
  const orig = process.stderr.write; const lines = [];
  process.stderr.write = (s) => { lines.push(String(s).replace(/\n$/, '')); return true; };
  try { await keyed.grokPluginsStep({ cwd: c.workdir, homeDir: c.home, managed: [] }); } finally { process.stderr.write = orig; }
  return ours(lines.filter((l) => l.startsWith('kosmos#9897')));
}

test('namePluginsOff: a good case writes the list and has nothing to say', () => {
  const c = setup();
  const r = gp.namePluginsOff(c.workdir, [c.claude], []);
  assert.deepEqual(own(r), { lines: [], read: true, written: true });
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/);
});

test('namePluginsOff: no work folder, or one that is not there, is said and nothing is read or written', () => {
  const c = setup();
  assert.deepEqual(own(gp.namePluginsOff('', [c.claude], [])), { lines: [gp.NOT_NAMED + 'no work folder given'], read: false, written: false });
  const gone = path.join(c.root, 'gone');
  assert.deepEqual(own(gp.namePluginsOff(gone, [c.claude], [])), { lines: [gp.NOT_NAMED + 'the work folder is not there'], read: false, written: false });
  assert.equal(fs.existsSync(path.join(gone, '.grok')), false);
});

test('namePluginsOff: an unreadable settings file is said and the list is still written from the rest', () => {
  const c = setup();
  const bad = breakLocal(c);
  const r = gp.namePluginsOff(c.workdir, [c.claude], []);
  assert.deepEqual(own(r), { lines: [gp.UNREAD + bad], read: true, written: true });
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/);
});

test('namePluginsOff: a list that cannot be written is said with the reason, after the settings were read', () => {
  const c = setup();
  fs.mkdirSync(c.config, { recursive: true });   // the config path is a folder
  const r = gp.namePluginsOff(c.workdir, [c.claude], []);
  assert.deepEqual(own(r), { lines: [gp.NOT_NAMED + 'the config path is not a file'], read: true, written: false });
});

test('the Mac CLI: exit 0 and silent when all is well; exit 0 with the unread line; exit 1 with the reason', () => {
  const good = setup();
  assert.deepEqual(cli([good.workdir, good.claude]), { code: 0, lines: [] });
  const unread = setup();
  const bad = breakLocal(unread);
  assert.deepEqual(cli([unread.workdir, unread.claude]), { code: 0, lines: [gp.UNREAD + bad] });
  assert.deepEqual(cli([]), { code: 1, lines: [gp.NOT_NAMED + 'no work folder given'] });
  assert.deepEqual(cli([path.join(good.root, 'gone'), good.claude]), { code: 1, lines: [gp.NOT_NAMED + 'the work folder is not there'] });
});

test('one wording: the Mac CLI and the Windows step say the SAME lines for the same folders', async () => {
  const a = setup();
  const bad = breakLocal(a);
  const mac = cli([a.workdir, a.claude]).lines;
  assert.deepEqual(mac, [gp.UNREAD + bad]);   // the control: the case does produce a line, so equality is not two empties
  assert.deepEqual(await windowsLines(a), mac);

  const b = setup();
  fs.mkdirSync(b.config, { recursive: true });
  const macFail = cli([b.workdir, b.claude]);
  assert.equal(macFail.code, 1);
  assert.deepEqual(macFail.lines, [gp.NOT_NAMED + 'the config path is not a file']);   // the same control as case a
  assert.deepEqual(await windowsLines(b), macFail.lines);
});

test('the lines the Windows step says before grokplugins.js loads use its NOT_NAMED and UNREAD word for word', async () => {
  const orig = process.stderr.write; const lines = [];
  process.stderr.write = (s) => { lines.push(String(s).replace(/\n$/, '')); return true; };
  try { await keyed.grokPluginsStep({ cwd: '', homeDir: SANDBOX, managed: [] }); } finally { process.stderr.write = orig; }
  assert.deepEqual(ours(lines), [gp.NOT_NAMED + 'no work folder given']);

  /* UNREAD: a HOME\.claude that never answers (claudeHomesOf says it before the shared step runs). */
  const c = setup();
  const deadClaude = path.join(c.root, 'dead-home', '.claude');
  const realStat = fs.stat;
  fs.stat = function (p) { if (path.resolve(String(p)) === deadClaude) return undefined; return realStat.apply(fs, arguments); };   // never answers
  const said = [];
  process.stderr.write = (s) => { said.push(String(s).replace(/\n$/, '')); return true; };
  try {
    await keyed.grokPluginsStep({ cwd: c.workdir, homeDir: c.home, env: { HOME: path.dirname(deadClaude) }, managed: [], workdirAnswerMs: 150 });
  } finally { fs.stat = realStat; process.stderr.write = orig; }
  assert.deepEqual(ours(said), [gp.UNREAD + deadClaude + ' (it did not answer in time)']);
});
