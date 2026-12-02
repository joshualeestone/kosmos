'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#8142: an agent's instruction file that imports a file from outside its folder. Claude Code leaves that import
 * out without a word when nobody is asked (measured on the card, 2.1.333, tools off), so Kosmos says so on the card.
 * These tests hold the card's ask: a skipped import and a normal one side by side, plus every shape the measures named.
 *
 *   node --test engine/outsideimports-8142.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-outsideimports-8142-')));
const mk = (...p) => { const d = path.join(SANDBOX, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = path.join(SANDBOX, 'settings.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const oi = require('./outsideimports');
const si = require('./startimports');
const trust = require('./trust');
const status = require('./status');
const { WIN32_COMMAND } = require('./win32roster');
const { assertSandboxedDataRoot } = require('../test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

const HOME = mk('fakehome');
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
let n = 0;
/** A fresh agent folder and a sibling outside folder, under one parent. */
function scene() {
  const parent = mk('scene' + (++n));
  return { agent: mk('scene' + n, 'agent'), outside: mk('scene' + n, 'outside'), parent };
}
const real = (p) => fs.realpathSync.native(p);
const found = (dir) => oi.outsideImports(dir, { home: HOME }).outside.map((f) => [f.from, f.as]);
const rel = (s, f) => real(path.join(s.outside, f));
/* kosmos#9689: an absolute import is written with forward slashes (a space escaped). Claude Code's import grammar
   (engine/startimports.js, read from its one bundle, #5774; not run on Windows) ends a path at a backslash, so on Windows
   `@C:\Users\x.md` names `C:` and imports nothing; the test below holds that. By the same reading, and by
   path.win32.resolve, `C:/Users/x.md` names the file. */
const slashed = (p) => p.split(path.sep).join('/').replaceAll(' ', '\\ ');

test('the card\'s ask: a skipped outside import and a normal inside one, in one CLAUDE.md', () => {
  const s = scene();
  write(path.join(s.outside, 'extra.md'), 'secret\n');
  write(path.join(s.agent, 'inside.md'), 'control\n');
  write(path.join(s.agent, 'CLAUDE.md'), 'Brief.\n@../outside/extra.md\n@inside.md\n');
  const r = oi.outsideImports(s.agent, { home: HOME });
  assert.equal(r.ok, true);
  assert.deepEqual(r.outside, [{ file: rel(s, 'extra.md'), from: 'CLAUDE.md', as: rel(s, 'extra.md') }]);
  assert.equal(r.more, 0);
});

test('CONTROL: a folder whose imports are all inside reports nothing', () => {
  const s = scene();
  write(path.join(s.agent, 'a.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@a.md\n');
  assert.deepEqual(found(s.agent), []);
});

test('every shape the measures named: nested, ~/, absolute, CLAUDE.local.md, .claude/CLAUDE.md', () => {
  const s = scene();
  for (const f of ['nested.md', 'abs.md', 'fromlocal.md', 'fromdotclaude.md']) write(path.join(s.outside, f), f + '\n');
  write(path.join(HOME, '.claude', 'personal.md'), 'personal\n');
  write(path.join(s.agent, 'sub', 'deep.md'), '@../../outside/nested.md\n');
  write(path.join(s.agent, 'CLAUDE.md'), `@sub/deep.md\n@~/.claude/personal.md\n@${slashed(path.join(s.outside, 'abs.md'))}\n`);
  write(path.join(s.agent, 'CLAUDE.local.md'), '@../outside/fromlocal.md\n');
  write(path.join(s.agent, '.claude', 'CLAUDE.md'), '@../../outside/fromdotclaude.md\n');
  assert.deepEqual(found(s.agent), [
    ['CLAUDE.md', '~/.claude/personal.md'],
    ['CLAUDE.md', rel(s, 'abs.md')],
    ['CLAUDE.local.md', rel(s, 'fromlocal.md')],
    ['.claude/CLAUDE.md', rel(s, 'fromdotclaude.md')],
    ['sub/deep.md', rel(s, 'nested.md')],
  ]);
});

test('kosmos#9689: a backslash path is not an import (Claude Code\'s grammar ends a path at a backslash), so nothing is left out', () => {
  const s = scene();
  write(path.join(s.outside, 'abs.md'), 'x\n');
  // On Windows the scene's own file, spelled natively (the nightly's shape): if the grammar ever read backslashes, found()
  // would list it. Elsewhere a backslashed spelling; the importsIn check below fails on either platform.
  const backslashed = process.platform === 'win32' ? path.join(s.outside, 'abs.md') : 'C:\\Users\\someone\\abs.md';
  const file = path.join(s.agent, 'CLAUDE.md');
  write(file, `@${backslashed}\n`);
  assert.deepEqual(si.importsIn(`@${backslashed}\n`, file, HOME).filter((t) => t.endsWith('abs.md')), [],
    'the path stops at the first backslash');
  assert.deepEqual(found(s.agent), []);
  // CONTROL: the same file named with forward slashes is read, and reported as left out.
  write(file, `@${slashed(path.join(s.outside, 'abs.md'))}\n`);
  assert.deepEqual(found(s.agent), [['CLAUDE.md', rel(s, 'abs.md')]]);
});

test('not an import: code spans, fenced blocks, an email, prose mentions that name no file', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), [
    'Write `@../outside/x.md` to import it.',
    'Or in a span with a space: `see @../outside/x.md` and ``two @../outside/x.md ticks``.',
    '```',
    '@../outside/x.md',
    '```',
    '~~~md',
    '@../outside/x.md',
    '~~~',
    'Mail me at someone@../outside/x.md or ask @all and @Splinter.',
    '<!-- @../outside/x.md -->',
    '@../outside/missing.md',
    '@../outside/logo.png',
    '',
  ].join('\n'));
  write(path.join(s.outside, 'logo.png'), 'not text\n');
  assert.deepEqual(found(s.agent), [], 'a non-text file is skipped by Claude Code wherever it is, so it is not left out by the folder');
  // CONTROL: the same text with the import on a line of its own is found, so the zero above is the rule, not a blind reader.
  fs.appendFileSync(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n');
  assert.deepEqual(found(s.agent), [['CLAUDE.md', rel(s, 'x.md')]]);
});

test('the shapes Claude Code reads that a naive reader misses: a #fragment, an escaped space, emphasis edges', () => {
  const s = scene();
  write(path.join(s.outside, 'frag.md'), 'x\n');
  write(path.join(s.outside, 'two words.md'), 'x\n');
  write(path.join(s.outside, 'bold.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/frag.md#part\n@../outside/two\\ words.md\nSee **@../outside/bold.md** too.\n');
  assert.deepEqual(found(s.agent).map((x) => x[1]).sort(), [rel(s, 'bold.md'), rel(s, 'frag.md'), rel(s, 'two words.md')].sort());
});

test('a link inside the folder that points out is outside (real paths are compared)', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  fs.symlinkSync(path.join(s.outside, 'x.md'), path.join(s.agent, 'looks-inside.md'));
  write(path.join(s.agent, 'CLAUDE.md'), '@looks-inside.md\n');
  assert.deepEqual(found(s.agent), [['CLAUDE.md', rel(s, 'x.md')]]);
});

test('Claude Code\'s depth rule: an import made at depth 3 is read, one made at depth 4 is not; a loop ends', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  // CLAUDE.md is depth 0, h1 depth 1 ... h4 depth 4.
  for (let i = 1; i <= 4; i++) write(path.join(s.agent, `h${i}.md`), i < 4 ? `@h${i + 1}.md\n` : '@../outside/x.md\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@h1.md\n');
  assert.deepEqual(found(s.agent), [], 'an import made by a depth-4 file is never followed, wherever it points');
  write(path.join(s.agent, 'h3.md'), '@../outside/x.md\n@CLAUDE.md\n');
  assert.deepEqual(found(s.agent), [['h3.md', rel(s, 'x.md')]], 'CONTROL: depth 3 is followed, and the loop back ends');
  assert.equal(si.MAX_DEPTH, 5, 'the limit is startimports\' measured one');
});

test('a root CLAUDE.md that is a link elsewhere is read, its imports from where it really is (measured)', () => {
  const s = scene();
  write(path.join(s.outside, 'shared.md'), '@extra.md\n@../agent/inside.md\n');
  write(path.join(s.outside, 'extra.md'), 'x\n');
  write(path.join(s.agent, 'inside.md'), 'x\n');
  fs.symlinkSync(path.join(s.outside, 'shared.md'), path.join(s.agent, 'CLAUDE.md'));
  assert.deepEqual(found(s.agent), [['CLAUDE.md', rel(s, 'extra.md')]],
    'the linked file is named by its name in the folder; its outside import is left out, its import back inside is not');
});

test('a file reached through a linked folder inside resolves its imports from where it really is, as Claude Code does', () => {
  const s = scene();
  write(path.join(s.agent, 'a', 'b', 'f.md'), '@../../x.md\n');
  write(path.join(s.agent, 'x.md'), 'inside\n');
  write(path.join(s.parent, 'x.md'), 'outside\n');
  fs.symlinkSync(path.join(s.agent, 'a', 'b'), path.join(s.agent, 'link'));
  write(path.join(s.agent, 'CLAUDE.md'), '@link/f.md\n');
  assert.deepEqual(found(s.agent), [], 'from a/b, ../../x.md is the inside x.md, not the one beside the folder');
});

test('an outside file over Claude Code\'s size limit is not reported: a copy would be skipped too', () => {
  const s = scene();
  write(path.join(s.outside, 'big.md'), 'x'.repeat(si.MAX_BYTES + 1));
  write(path.join(s.outside, 'small.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/big.md\n@../outside/small.md\n');
  assert.deepEqual(found(s.agent), [['CLAUDE.md', rel(s, 'small.md')]], 'CONTROL: the small one beside it is reported');
});

test('a name inside the folder that starts with two dots is inside', () => {
  const s = scene();
  write(path.join(s.agent, '..data.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@./..data.md\n');
  assert.deepEqual(found(s.agent), []);
});

test('a scan stops at the file cap and keeps what it found; the cached answer cannot be changed by a caller', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n@a1.md\n');
  for (let i = 1; i <= 5; i++) write(path.join(s.agent, `a${i}.md`), `@a${i + 1}.md\n`);
  const r = oi.outsideImports(s.agent, { home: HOME, maxFiles: 2 });
  assert.equal(r.cut, true);
  assert.deepEqual(r.outside.map((f) => f.file), [rel(s, 'x.md')]);
  assert.equal(oi.outsideImports(s.agent, { home: HOME }).cut, false, 'CONTROL: under the cap it is not cut');
  const c = oi.outsideImportsCached(s.agent, { home: HOME });
  assert.throws(() => { c.outside.push({}); }, TypeError);
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 1);
});

test('one file imported twice is reported once; past the cap it is counted', () => {
  const s = scene();
  const lines = [];
  for (let i = 0; i < oi.MAX_REPORTED + 3; i++) { write(path.join(s.outside, `f${i}.md`), 'x\n'); lines.push(`@../outside/f${i}.md`); }
  lines.push('@../outside/f0.md');
  write(path.join(s.agent, 'CLAUDE.md'), lines.join('\n') + '\n');
  const r = oi.outsideImports(s.agent, { home: HOME });
  assert.equal(r.outside.length, oi.MAX_REPORTED);
  assert.equal(r.more, 3);
});

test('no instruction file, or no folder: nothing to say', () => {
  const s = scene();
  const r = oi.outsideImports(s.agent, { home: HOME });
  assert.deepEqual([r.ok, r.outside, r.more], [true, [], 0]);
  assert.equal(oi.outsideImports(path.join(s.parent, 'gone'), { home: HOME }).ok, false);
  assert.equal(oi.outsideImports('relative/dir', { home: HOME }).ok, false);
});

test('the cache sees an edit to the CLAUDE.md and to an imported inside file', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'inside.md'), 'nothing\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@inside.md\n');
  assert.deepEqual(oi.outsideImportsCached(s.agent, { home: HOME }).outside, []);
  write(path.join(s.agent, 'inside.md'), 'now\n@../outside/x.md\n');
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 1, 'an edit to the imported file is seen');
  write(path.join(s.agent, 'CLAUDE.md'), 'none now\n');
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 0, 'an edit to CLAUDE.md is seen');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/later.md\n');
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 0, 'the target does not exist yet');
  write(path.join(s.outside, 'later.md'), 'x\n');
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 1, 'a target created later is seen');
  fs.rmSync(path.join(s.outside, 'later.md'));
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }).outside.length, 0, 'a target removed later is seen');
});

test('the cache keeps a settled scan, and does not keep one whose files changed while it read them', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n');
  const old = new Date(Date.now() - 60e3);
  for (const f of [path.join(s.agent, 'CLAUDE.md'), path.join(s.outside, 'x.md')]) fs.utimesSync(f, old, old);
  const a = oi.outsideImportsCached(s.agent, { home: HOME });
  assert.equal(oi.outsideImportsCached(s.agent, { home: HOME }), a, 'settled files: the same answer, not a new scan');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n\n');
  const b = oi.outsideImportsCached(s.agent, { home: HOME });
  assert.notEqual(b, a, 'a change is a new scan');
  assert.notEqual(oi.outsideImportsCached(s.agent, { home: HOME }), b, 'a file changed just now is not kept: scanned again');
});

test('when the card says it: headless unless a Yes is recorded; in a terminal only after a No', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n');
  const field = { files: [{ as: rel(s, 'x.md'), from: 'CLAUDE.md' }], more: 0 };
  const at = (headless, answer) => oi.leftOutField(s.agent, { headless, answerOf: () => answer, home: HOME });
  assert.deepEqual(at(true, null), field, 'headless, never asked: left out');
  assert.deepEqual(at(true, false), field, 'headless, answered No: left out');
  assert.equal(at(true, true), null, 'headless, answered Yes: loads (the unmeasured arm, see leftOutField)');
  assert.equal(at(false, null), null, 'terminal, not asked yet: the question itself is on the card (#8039)');
  assert.deepEqual(at(false, false), field, 'terminal, answered No: left out from then on');
  assert.equal(at(false, true), null, 'terminal, answered Yes: loads');
  assert.equal(at(true, undefined), null, 'no claim can be made (a folder in a git checkout): nothing shown');
  assert.equal(at(false, undefined), null);
  let asked = 0;
  const empty = scene();
  write(path.join(empty.agent, 'CLAUDE.md'), 'nothing outside\n');
  assert.equal(oi.leftOutField(empty.agent, { headless: true, answerOf: () => { asked++; return null; }, home: HOME }), null);
  assert.equal(asked, 0, 'with nothing left out, the account is never read');
});

test('trust.importsAnswerOf reads the account\'s Yes, No and none for the folder, without writing', () => {
  const s = scene();
  const key = real(s.agent).split(path.sep).join('/');
  const cfg = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  const at = (entry) => {
    fs.writeFileSync(cfg, JSON.stringify({ projects: entry ? { [key]: entry } : {} }));
    const before = fs.readFileSync(cfg, 'utf8');
    const a = trust.importsAnswerOf(s.agent, { agentDefaultAccount: true });
    assert.equal(fs.readFileSync(cfg, 'utf8'), before, 'read only');
    return a;
  };
  assert.equal(at(null), null);
  assert.equal(at({ allowedTools: [] }), null, 'an entry with no answer');
  assert.equal(at({ hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true }), true);
  assert.equal(at({ hasClaudeMdExternalIncludesApproved: false, hasClaudeMdExternalIncludesWarningShown: true }), false);
  assert.equal(at({ hasClaudeMdExternalIncludesWarningShown: true }), false, 'shown without a Yes is a No');
  // The parsed answer is kept until the account file changes, and a change is seen.
  fs.writeFileSync(cfg, JSON.stringify({ projects: { [key]: { hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true } } }));
  assert.equal(trust.importsAnswerOf(s.agent, { agentDefaultAccount: true }), true);
  fs.writeFileSync(cfg, JSON.stringify({ projects: { [key]: { hasClaudeMdExternalIncludesApproved: false, hasClaudeMdExternalIncludesWarningShown: true, pad: 'xxxxxxxxxx' } } }));
  assert.equal(trust.importsAnswerOf(s.agent, { agentDefaultAccount: true }), false, 'a changed file is read again');
  fs.writeFileSync(cfg, JSON.stringify({ projects: {} }));
});

test('status.importsLeftOutOf: a Windows Claude agent\'s card carries it; other runners and untied panes do not', () => {
  const name = 'oi8142';
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  const outside = mk('workers-outside');
  write(path.join(outside, 'x.md'), 'x\n');
  write(path.join(dir, 'CLAUDE.md'), `@${slashed(path.join(outside, 'x.md'))}\n`);
  assert.equal(require('./create').workerDir(name), dir, 'the folder this test wrote is the one status reads');
  const win = { name, command: WIN32_COMMAND, runner: 'claude' };
  const got = status.importsLeftOutOf(win);
  /* kosmos#9689: status reads the computer's own home folder, and a Windows runner's temp folder is inside it, so there
     the card names the file `~/AppData/...`; on a Mac the temp folder is outside it, and the card gives the full path. */
  const x = real(path.join(outside, 'x.md'));
  // Built by a plain string prefix, not by the card's own rule (path.relative), so a break in that rule cannot hide here.
  const homeDir = real(os.homedir()) + path.sep;
  const fold = process.platform === 'win32' || process.platform === 'darwin';
  const isUnder = (fold ? x.toLowerCase() : x).startsWith(fold ? homeDir.toLowerCase() : homeDir);
  const as = isUnder ? '~/' + x.slice(homeDir.length).split(path.sep).join('/') : x;
  // The comment above, checked: a red here means this machine's temp folder moved, not an engine bug.
  if (process.platform === 'win32') assert.ok(isUnder, 'the machine: this Windows temp folder is not under the home folder');
  else assert.ok(!isUnder, 'the machine: this temp folder is under the home folder (HOME pointed at a temp folder?)');
  assert.deepEqual(got, { files: [{ as, from: 'CLAUDE.md' }], more: 0 });
  assert.equal(status.importsLeftOutOf({ ...win, runner: 'codex' }), null, 'only Claude Code reads CLAUDE.md imports this way');
  assert.equal(status.importsLeftOutOf({ name, command: 'claude' }), null, 'a Mac pane Kosmos cannot tie to the agent');
  // The answer is read through readJob and trust for real: a Yes recorded on the default account hides it.
  const key = real(dir).split(path.sep).join('/');
  const cfg = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  fs.writeFileSync(cfg, JSON.stringify({ projects: { [key]: { hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true } } }));
  assert.equal(status.importsLeftOutOf(win), null, 'a recorded Yes: it loads, nothing on the card');
  fs.writeFileSync(cfg, JSON.stringify({ projects: { [key]: { hasClaudeMdExternalIncludesApproved: false, hasClaudeMdExternalIncludesWarningShown: true, pad: 'xx' } } }));
  assert.ok(status.importsLeftOutOf(win), 'CONTROL: a recorded No: on the card');
  fs.writeFileSync(cfg, JSON.stringify({ projects: {} }));
  // A folder below a git checkout's root: no claim. (A folder that IS a checkout's root keeps the claim: there the
  // checkout and the folder are the same place.)
  const parentGit = path.join(path.dirname(dir), '.git');
  fs.mkdirSync(parentGit);
  assert.equal(status.importsLeftOutOf(win), null, 'below a git checkout\'s root, where "outside" is not measured');
  fs.rmSync(parentGit, { recursive: true });
  fs.mkdirSync(path.join(dir, '.git'));
  assert.ok(status.importsLeftOutOf(win), 'CONTROL: a folder that is itself the checkout\'s root keeps it');
  fs.rmSync(path.join(dir, '.git'), { recursive: true });
  assert.ok(status.importsLeftOutOf(win), 'CONTROL: the same folder out of the checkout');
  write(path.join(dir, 'CLAUDE.md'), 'nothing outside\n');
  assert.equal(status.importsLeftOutOf(win), null, 'CONTROL: no outside import, nothing on the card');
});

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });
