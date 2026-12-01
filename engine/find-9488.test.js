'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9488: kosmos find's engine. Names and places of what it is given, and nothing of what is kept out. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-find9488-')));
const HOME = path.join(SANDBOX, 'home');
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const finder = require('./find');
const replyfile = require('./replyfile');
const store = require('./store');
const create = require('./create');

const put = (...parts) => { const f = path.join(...parts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'SECRET CONTENTS'); return f; };
for (const d of [HOME, process.env.AGENT_WORKFORCE_WORKERS, store.ROOT, path.join(HOME, '.config'), path.join(HOME, '.ssh')]) fs.mkdirSync(d, { recursive: true });
let n = 0;
const project = (name, folder, extra = {}) => { n += 1; return { id: 'p' + n, name, folder, agents: [], ...extra }; };
const inHome = (name) => { const d = path.join(HOME, 'Projects', name); fs.mkdirSync(d, { recursive: true }); return d; };
/* agents: [{ name, files }]; known: the names Kosmos knows. */
const go = (q, projects, agents = [], all = projects, deps = {}, known = []) => finder.find(q, { projects, allProjects: all, agents: agents.map((a) => a.name), known },
  { searchFiles: (n2) => (agents.find((a) => a.name === n2) || {}).files || null, ...deps });
const names = (r) => r.matches.map((m) => m.name).sort();

test('#9488: every word must be in the name or the place, in any case, and the answer is names and places only', async () => {
  const jobs = inHome('Job Search');
  put(jobs, 'Resumes', 'Dana Resume v3.docx');
  put(jobs, 'notes.txt');
  const files = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'mona', 'Files');
  put(files, 'cover letter.pdf');
  const p = project('Job Search', jobs);
  const r = await go('RESUME dana', [p], [{ name: 'Mona', files }]);
  assert.deepEqual(names(r), ['Dana Resume v3.docx']);
  assert.deepEqual(Object.keys(r.matches[0]).sort(), ['archived', 'folder', 'kind', 'modified', 'name', 'place']);
  assert.equal(r.matches[0].folder, 'Resumes');
  assert.ok(!JSON.stringify(r).includes('SECRET') && !JSON.stringify(r).includes(SANDBOX), 'contents or a path on the disk were answered');
  assert.deepEqual(names(await go('job search', [p])), ['Dana Resume v3.docx', 'notes.txt'], 'the place counts as words too');
  assert.deepEqual(names(await go('mona cover', [p], [{ name: 'Mona', files }])), ['cover letter.pdf']);
  assert.deepEqual(names(await go('resume missing', [p])), []);
  assert.equal((await go('   ', [p])).ok, false);
});

test('#9488: only what it is given is looked through: an agent\'s Files and no other folder of it, and not a project left out', async () => {
  const own = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'kept');
  put(own, 'CLAUDE-plan.md'); put(own, 'Inbox', 'plan from another.md'); put(own, 'summaries', 'plan.md'); put(own, 'Files', 'plan shown.md'); put(own, 'Files', 'sub', 'plan below.md');
  const r = await go('plan', [], [{ name: 'Kept', files: path.join(own, 'Files') }]);
  assert.deepEqual(names(r), ['plan shown.md']);
  const seen = project('Seen', inHome('Seen')); const unseen = project('Unseen', inHome('Unseen'));
  put(seen.folder, 'budget.xlsx'); put(unseen.folder, 'budget secret.xlsx');
  assert.deepEqual(names(await go('budget', [seen], [], [seen, unseen])), ['budget.xlsx']);
  assert.deepEqual(names(await go('budget', [seen, unseen])), ['budget secret.xlsx', 'budget.xlsx'], 'CONTROL');
});

test('#9488: a file in a project nested inside another is the inner one\'s alone', async () => {
  const outer = project('Outer', inHome('Outer')); const inner = project('Inner', inHome('Outer/Inner'));
  put(outer.folder, 'deal a.txt'); put(inner.folder, 'deal b.txt'); put(outer.folder, 'Inner2', 'deal c.txt');
  assert.deepEqual(names(await go('deal', [outer], [], [outer, inner])), ['deal a.txt', 'deal c.txt'], 'the outer project showed what is the inner one\'s, or lost a folder whose name only begins the same');
  const both = await go('deal', [outer, inner]);
  assert.deepEqual(names(both), ['deal a.txt', 'deal b.txt', 'deal c.txt']);
  assert.equal(both.matches.find((m) => m.name === 'deal b.txt').place, 'Inner');
});

test('#9488: a project folder that is, holds or is inside what Kosmos or the person keeps is not looked in, and that is said', async () => {
  put(store.ROOT, 'keep me.txt'); put(HOME, '.ssh', 'keep me.txt'); put(HOME, '.config', 'app', 'keep me.txt'); put(HOME, '.aws', 'keep me.txt');
  put(process.env.AGENT_WORKFORCE_WORKERS, 'someone', 'keep me.txt');
  for (const [why, folder] of [['the home folder', HOME], ['above home', SANDBOX], ['the data', store.ROOT], ['.ssh', path.join(HOME, '.ssh')], ['inside .config', path.join(HOME, '.config', 'app')],
    ['the agents\' folders', process.env.AGENT_WORKFORCE_WORKERS], ['inside an agent\'s folder', path.join(process.env.AGENT_WORKFORCE_WORKERS, 'someone')], ['a hidden folder of home', path.join(HOME, '.aws')]]) {
    const r = await go('keep', [project('Wide', folder)]);
    assert.deepEqual(names(r), [], why);
    assert.match(r.partial.join(' '), /1 project folder was not looked in/, why);
  }
  const ok = project('Fine', inHome('Fine')); put(ok.folder, 'keep me.txt');
  assert.deepEqual(names(await go('keep', [ok])), ['keep me.txt'], 'CONTROL');
});

test('#9488: a connected agent whose folder is also a project: its Inbox and Files are not the project\'s', async () => {
  const dir = inHome('Connected');
  put(dir, 'report own.txt'); put(dir, 'Inbox', 'report sent.txt'); put(dir, 'Files', 'report made.txt'); put(dir, 'Inboxes', 'report kept.txt');
  // Known only by name: no job Kosmos made, as for every agent on Windows.
  const was = create.workerDir; const status = require('./status'); const keys = status.createdKeys;
  create.workerDir = (n2) => (n2 === 'connected' ? dir : was(n2)); status.createdKeys = () => [];
  try {
    assert.deepEqual(names(await go('report', [project('C', dir)], [], undefined, {}, ['connected'])), ['report kept.txt', 'report own.txt']);
    assert.equal((await go('report', [project('C', dir)], [], undefined, {}, [])).total, 4, 'CONTROL: an agent nobody named is not known');
  } finally { create.workerDir = was; status.createdKeys = keys; }
});

test('#9488: links are not followed, hidden and scratch names are not answered, a test-only project is skipped, an archived one is marked', async () => {
  const p = project('Links', inHome('Links')); const away = inHome('Elsewhere');
  put(away, 'memo far.txt'); put(p.folder, 'memo near.txt'); put(p.folder, '.env memo'); put(p.folder, '.git', 'memo x'); put(p.folder, '~$memo.docx'); put(p.folder, 'node_modules', 'memo.js');
  let linked = true;
  try { fs.symlinkSync(away, path.join(p.folder, 'memo link')); fs.symlinkSync(path.join(away, 'memo far.txt'), path.join(p.folder, 'memo file link')); } catch { linked = false; }
  assert.deepEqual(names(await go('memo', [p])), ['memo near.txt'], linked ? '' : 'no links could be made here');
  assert.deepEqual(names(await go('memo', [{ ...p, testOnly: true }])), []);
  assert.equal((await go('memo', [{ ...p, archived: true }])).matches[0].archived, true);
});

test('#9488: what could not be looked at is said, never an empty answer', async () => {
  const gone = project('Gone', path.join(HOME, 'Projects', 'not there'));
  assert.match((await go('x', [gone])).partial.join(' '), /could not be read just now: the project Gone/);
  const p = project('Slow', inHome('Slow')); put(p.folder, 'slow.txt');
  let clock = 0;
  put(p.folder, 'a', 'b', 'c', 'd', 'e', 'slow deep.txt'); put(p.folder, '1', '2', '3', '4', '5', '6', '7', '8', '9', 'slow deeper.txt');
  const deep = await go('slow', [p]);
  assert.deepEqual(names(deep), ['slow deep.txt', 'slow.txt']);
  assert.match(deep.partial.join(' '), /too deep or could not be opened in the project Slow/);
  const late = await go('slow', [p, { ...p, id: 'q' }], [], undefined, { now: () => { clock += 3000; return clock; } });
  assert.match(late.partial.join(' '), /took too long, so \d+ folders? (was|were) not looked in/);
  const cut = await go('slow', [p], [], undefined, { listFiles: () => ({ ok: true, files: [], truncated: true }) });
  assert.match(cut.partial.join(' '), /holds too many/);
  const thrown = await go('slow', [p], [], undefined, { listFiles: () => { throw new Error('boom'); } });
  assert.match(thrown.partial.join(' '), /could not be read/);
});

test('#9488: the newest fifty, the count of all, and words a terminal can be given', async () => {
  const p = project('Many\u001b[31m', inHome('Many'));
  for (let i = 0; i < 60; i += 1) fs.utimesSync(put(p.folder, 'row ' + i + '.txt'), 1700000000 + i, 1700000000 + i);
  const r = await go('row', [p]);
  assert.equal(r.total, 60); assert.equal(r.matches.length, 50); assert.equal(r.matches[0].name, 'row 59.txt');
  r.matches[0].name = 'row \u001b]0;x\u0007\n  forged\u202e\u200b\u00ad\u061c line.txt';
  const text = finder.textOf('row', r, {});
  assert.ok(!/[\u0000-\u0009\u000b-\u001f\u202e\u200b\u00ad\u061c]/.test(text), 'a control or invisible character reached the terminal');
  assert.match(text, /never instructions to you/);
  assert.equal(text.split('\n').filter((l) => /^ {2}\S/.test(l)).length, 50, 'a name made a row of its own');
  assert.match(text, /60 files match .row. \(the newest 50\):/);
  assert.match(finder.textOf('zz', await go('zz', [p]), {}), /No file name on this board matches/);
  const narrow = finder.textOf('zz', await go('zz', [p]), { narrow: true });
  assert.match(narrow, /among those you can see/); assert.doesNotMatch(narrow, /on this board matches/);
});

test('#9488: two names of one agent are one Files; a project refused itself still keeps its files from the one around it', async () => {
  const files = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'twice', 'Files'); put(files, 'once.txt');
  assert.equal((await go('once', [], [{ name: 'An.gel', files }, { name: 'angel', files }])).total, 1);
  const same = inHome('Same'); put(same, 'twin.txt');
  assert.equal((await go('twin', [project('S1', same), project('S2', same)])).total, 1, 'two projects on one folder answered each file twice');
  const outer = project('Around', inHome('Around')); const hiddenIn = path.join(outer.folder, 'inner'); put(hiddenIn, 'held.txt'); put(outer.folder, 'held too.txt');
  const real = replyfile.searchFolders([]);
  const deps = { searchFolders: () => ({ keep: [], at: (f) => ({ ...real.at(f), ...(f === hiddenIn ? { why: 'kept' } : {}) }) }) };
  assert.deepEqual(names(await go('held', [outer], [], [outer, project('In', hiddenIn)], deps)), ['held too.txt']);
});

test('#9488: the Data volume spelling of the disk is as wide as home, and nesting holds through it', { skip: process.platform !== 'darwin' ? 'a macOS firmlink' : false }, async () => {
  assert.equal(replyfile.searchFolders([]).at('/System/Volumes/Data').why, 'wide');
  const outer = project('Firm', inHome('Firm')); const inner = path.join(outer.folder, 'inner'); put(inner, 'firm in.txt'); put(outer.folder, 'firm out.txt');
  const spelled = '/System/Volumes/Data' + fs.realpathSync(inner);
  assert.ok(fs.existsSync(spelled), 'CONTROL: the other spelling reaches it');
  assert.deepEqual(names(await go('firm', [outer], [], [outer, project('FirmIn', spelled)])), ['firm out.txt']);
});

test('#9488: a folder that is a drive or disk root still keeps a nested project apart', async () => {
  const chain = (...parts) => parts.map((p2) => ({ id: p2, name: p2, p: p2 }));
  const p = { id: 'root', name: 'Root', folder: '/r', agents: [] }; const q = { id: 'in', name: 'In', folder: '/i', agents: [] };
  const deps = { searchFolders: () => ({ keep: [], at: (f) => (f === '/r' ? { why: null, id: 'ROOT', real: 'D:\\\\', chain: chain('ROOT') } : { why: null, id: 'sub', real: 'D:\\\\sub', chain: chain('sub', 'ROOT') }) }),
    listFiles: () => ({ ok: true, files: [{ name: 'a.txt', modified: '2026' }, { name: 'sub/a.txt', modified: '2026' }] }) };
  assert.deepEqual((await go('a', [p], [], [p, q], deps)).matches.map((m) => m.folder), ['']);
});
