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

test('the card\'s ask: a skipped outside import and a normal inside one, in one CLAUDE.md', () => {
  const s = scene();
  write(path.join(s.outside, 'extra.md'), 'secret\n');
  write(path.join(s.agent, 'inside.md'), 'control\n');
  write(path.join(s.agent, 'CLAUDE.md'), 'Brief.\n@../outside/extra.md\n@inside.md\n');
  const r = oi.outsideImports(s.agent, { home: HOME });
  assert.equal(r.ok, true);
  assert.deepEqual(r.outside, [{ file: real(path.join(s.outside, 'extra.md')), from: 'CLAUDE.md', as: '@../outside/extra.md' }]);
  assert.ok(r.read.includes(real(path.join(s.agent, 'inside.md'))), 'the inside import was followed');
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
  write(path.join(s.agent, 'CLAUDE.md'), `@sub/deep.md\n@~/.claude/personal.md\n@${path.join(s.outside, 'abs.md')}\n`);
  write(path.join(s.agent, 'CLAUDE.local.md'), '@../outside/fromlocal.md\n');
  write(path.join(s.agent, '.claude', 'CLAUDE.md'), '@../../outside/fromdotclaude.md\n');
  assert.deepEqual(found(s.agent), [
    ['CLAUDE.md', '@~/.claude/personal.md'],
    ['CLAUDE.md', '@' + path.join(s.outside, 'abs.md')],
    ['CLAUDE.local.md', '@../outside/fromlocal.md'],
    ['.claude/CLAUDE.md', '@../../outside/fromdotclaude.md'],
    ['sub/deep.md', '@../../outside/nested.md'],
  ]);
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
    '@../outside/missing.md',
    '',
  ].join('\n'));
  assert.deepEqual(found(s.agent), []);
  // CONTROL: the same text with the import on a line of its own is found, so the zero above is the rule, not a blind reader.
  fs.appendFileSync(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n');
  assert.deepEqual(found(s.agent), [['CLAUDE.md', '@../outside/x.md']]);
});

test('a link inside the folder that points out is outside (real paths are compared)', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  fs.symlinkSync(path.join(s.outside, 'x.md'), path.join(s.agent, 'looks-inside.md'));
  write(path.join(s.agent, 'CLAUDE.md'), '@looks-inside.md\n');
  assert.deepEqual(found(s.agent), [['CLAUDE.md', '@looks-inside.md']]);
});

test('followed five hops deep and no further; a loop ends', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  for (let i = 1; i <= 6; i++) write(path.join(s.agent, `h${i}.md`), i < 6 ? `@h${i + 1}.md\n` : '@../outside/x.md\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@h1.md\n');
  assert.deepEqual(found(s.agent), [], 'six hops is past Claude Code\'s five, so it never reaches the import');
  write(path.join(s.agent, 'h4.md'), '@../outside/x.md\n@CLAUDE.md\n');
  assert.deepEqual(found(s.agent), [['h4.md', '@../outside/x.md']], 'CONTROL: four hops is reached, and the loop back ends');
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
  assert.deepEqual(oi.outsideImports(s.agent, { home: HOME }), { ok: true, outside: [], more: 0, read: [] });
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
});

test('when the card says it: headless unless a Yes is recorded; in a terminal only after a No', () => {
  const s = scene();
  write(path.join(s.outside, 'x.md'), 'x\n');
  write(path.join(s.agent, 'CLAUDE.md'), '@../outside/x.md\n');
  const field = { files: [{ as: '../outside/x.md', from: 'CLAUDE.md' }], more: 0 };
  const at = (headless, answer) => oi.leftOutField(s.agent, { headless, answer, home: HOME });
  assert.deepEqual(at(true, null), field, 'headless, never asked: left out');
  assert.deepEqual(at(true, false), field, 'headless, answered No: left out');
  assert.equal(at(true, true), null, 'headless, answered Yes: loads (the unmeasured arm, see leftOutField)');
  assert.equal(at(false, null), null, 'terminal, not asked yet: the question itself is on the card (#8039)');
  assert.deepEqual(at(false, false), field, 'terminal, answered No: left out from then on');
  assert.equal(at(false, true), null, 'terminal, answered Yes: loads');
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
  fs.writeFileSync(cfg, JSON.stringify({ projects: {} }));
});

test('status.importsLeftOutOf: a Windows Claude agent\'s card carries it; other runners and untied panes do not', () => {
  const name = 'oi8142';
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  const outside = mk('workers-outside');
  write(path.join(outside, 'x.md'), 'x\n');
  write(path.join(dir, 'CLAUDE.md'), `@${path.join(outside, 'x.md')}\n`);
  assert.equal(require('./create').workerDir(name), dir, 'the folder this test wrote is the one status reads');
  const win = { name, command: WIN32_COMMAND, runner: 'claude' };
  const got = status.importsLeftOutOf(win);
  assert.deepEqual(got, { files: [{ as: path.join(outside, 'x.md'), from: 'CLAUDE.md' }], more: 0 });
  assert.equal(status.importsLeftOutOf({ ...win, runner: 'codex' }), null, 'only Claude Code reads CLAUDE.md imports this way');
  assert.equal(status.importsLeftOutOf({ name, command: 'claude' }), null, 'a Mac pane Kosmos cannot tie to the agent');
  write(path.join(dir, 'CLAUDE.md'), 'nothing outside\n');
  assert.equal(status.importsLeftOutOf(win), null, 'CONTROL: no outside import, nothing on the card');
});

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });
