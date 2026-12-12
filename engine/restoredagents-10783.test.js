'use strict';
require('../test-support/tmpscope');
/* kosmos#10783: a restored Kosmos lists its agents as stopped and starts one only on the person's press, after what came
   with the backup and runs then was shown. The listing itself is restoreworld's (restoreworld-5536.test.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restoredagents-'));
for (const [k, d] of [['DATA', 'data'], ['WORKERS', 'workers'], ['PROJECTS', 'projects'], ['LAUNCH', 'launch']]) {
  fs.mkdirSync(path.join(ROOT, d)); process.env['AGENT_WORKFORCE_' + k] = path.join(ROOT, d);
}
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const worlds = require('./worlds');
const rw = require('./restoreworld');
const ra = require('./restoredagents');
/* kosmos#10913: on Windows a test process never reads the real Task Scheduler (win32job.run refuses), so the real
   "known" check could only answer "unsure" and the list came back empty. A stand-in scheduler holds no agent's task. */
const win32job = require('./win32job');
win32job.setRunner((args) => (args[0] === '/Query' ? { ok: false, out: 'ERROR: The system cannot find the file specified.' } : { ok: true, out: '' }));
test.after(() => { win32job.setRunner(null); fs.rmSync(ROOT, { recursive: true, force: true }); });

const row = (name, more) => ({ folder: name, label: name, from: 'workers', name, dir: '/x/' + name, brief: 'CLAUDE.md', runs: [], because: null, ...more });
function restored(listing) {
  const base = fs.mkdtempSync(path.join(ROOT, 'base-'));
  const world = { id: 'copy' };
  const dir = worlds.worldBaseDir(base, world);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, rw.RESTORED_MARK), '{}');
  const calls = { listed: 0, connected: [] };
  const deps = { here: () => ({ base, world }), known: () => false, workerDir: (n) => '/w/' + n,
    listing: async () => { calls.listed++; return typeof listing === 'function' ? listing(calls.listed) : { shared: [], more: false, ...listing }; },
    connectable: async () => ({ ok: true }),
    connect: (dir2, o) => { calls.connected.push([dir2, o]); return { ok: true, name: o.name, displayName: 'Ada', started: true }; } };
  return { deps, calls, base, dir };
}

test('#10783: an ordinary Kosmos, and the first one, answer "not restored" and read nothing', async () => {
  const r = restored({ agents: [row('ada')] });
  fs.rmSync(path.join(r.dir, rw.RESTORED_MARK));
  assert.deepEqual(await ra.list(r.deps), { restored: false });
  assert.deepEqual(await ra.list({ ...r.deps, here: () => null }), { restored: false });
  assert.equal(r.calls.listed, 0);
  assert.equal((await ra.start('ada', {}, r.deps)).ok, false);
});

test('#10783: a raw folder name or path never leaves the engine; one that cannot start says why and has no key', async () => {
  const r = restored({ agents: [row('ada'), row(null, { folder: 'x<b>‮', label: 'x<b>', name: null, because: 'its folder name cannot be used to start it here' })] });
  const out = await ra.list(r.deps);
  assert.deepEqual(out.agents.map((a) => [a.key, a.label, a.because]), [['ada', 'ada', null], [null, 'x<b>', 'its folder name cannot be used to start it here']]);
  assert.doesNotMatch(JSON.stringify(out), /"folder"|"dir"|\/x\/|‮/);
});

test('#10783: an agent this Kosmos has a record of already is left out', async () => {
  const r = restored({ agents: [row('ada'), row('bea')] });
  assert.deepEqual((await ra.list({ ...r.deps, known: (n) => n === 'ada' })).agents.map((a) => a.key), ['bea']);
  const store = require('./store');
  store.writeProfile('ada', { displayName: 'Ada' });
  const { known, ...real } = r.deps;
  assert.deepEqual((await ra.list(real)).agents.map((a) => a.key), ['bea'], 'the real check does not see the record');
});

test('#10783: a cut list starts nothing, and says so once', async () => {
  const r = restored({ agents: [row('ada')], more: true });
  const out = await ra.list(r.deps);
  assert.equal(out.because, ra.MORE);
  assert.equal(out.agents[0].key, null);
  const s = await ra.start('ada', { accepted: ra.sign(row('ada'), []) }, r.deps);
  assert.deepEqual([s.ok, s.because, r.calls.connected.length], [false, ra.MORE, 0]);
});

test('#10783: a list that failed is never an empty one', async () => {
  const r = restored({ agents: [], more: true, because: 'it could not be listed' });
  assert.deepEqual(await ra.list(r.deps), { restored: true, agents: [], shared: [], more: true, because: 'it could not be listed' });
});

test('#10783: it starts only what was accepted: a hook that appeared since is shown first', async () => {
  const hook = '.claude/settings.json can run commands';
  const r = restored((n) => ({ agents: [row('ada', { runs: n > 1 ? [hook] : [] })], shared: [], more: false }));
  const first = (await ra.list(r.deps)).agents[0];
  const out = await ra.start('ada', { accepted: first.sign }, r.deps);
  assert.deepEqual([out.ok, out.changed, r.calls.connected.length], [false, true, 0]);
  const second = (await ra.list(r.deps)).agents[0];
  assert.deepEqual(second.runs, [hook]);
  assert.equal((await ra.start('ada', { accepted: second.sign }, r.deps)).ok, true);
  assert.equal((await ra.start('ada', {}, r.deps)).ok, false, 'a start with nothing accepted went through');
  // What every agent reads is part of what is accepted.
  assert.notEqual(ra.sign(first, []), ra.sign(first, [{ label: 'notes', runs: ['is a git repository'] }]));
});

test('#10783: an instructions file several providers read asks which; one that is Claude\'s alone does not', async () => {
  const r = restored({ agents: [row('ada'), row('cy', { brief: 'AGENTS.md' })] });
  const [ada, cy] = (await ra.list(r.deps)).agents;
  assert.deepEqual(ada.providers.map((p) => p.id), ['anthropic']);
  assert.ok(cy.providers.length > 1 && cy.providers.some((p) => p.id === 'openai') && !cy.providers.some((p) => p.id === 'anthropic'));
  assert.match((await ra.start('cy', { accepted: cy.sign }, r.deps)).because, /Choose/);
  assert.equal((await ra.start('cy', { accepted: cy.sign, provider: 'anthropic' }, r.deps)).ok, false, 'a provider that cannot read its instructions was taken');
  assert.equal((await ra.start('cy', { accepted: cy.sign, provider: 'openai' }, r.deps)).ok, true);
  assert.deepEqual(r.calls.connected, [['/w/cy', { name: 'cy', provider: 'openai', projects: [] }]]);
});

test('#10783: with no working sign-in nothing is written, and two presses start it once', async () => {
  const r = restored({ agents: [row('ada')] });
  const { sign } = (await ra.list(r.deps)).agents[0];
  const dead = await ra.start('ada', { accepted: sign }, { ...r.deps, connectable: async () => ({ ok: false, because: 'sign in first' }) });
  assert.deepEqual([dead.ok, dead.signin, dead.because, r.calls.connected.length], [false, true, 'sign in first', 0]);
  const both = await Promise.all([ra.start('ada', { accepted: sign }, r.deps), ra.start('ada', { accepted: sign }, r.deps)]);
  assert.deepEqual([both.filter((x) => x.ok).length, r.calls.connected.length], [1, 1]);
});

test('#10783: the other computer\'s setup guide is not offered: this Kosmos makes its own', async () => {
  const dir = fs.mkdtempSync(path.join(ROOT, 'guide-'));
  const r = restored({ agents: [row('josh', { dir }), row('ada')] });
  assert.equal((await ra.list(r.deps)).agents.length, 2, 'the control: without the marker it is listed');
  fs.writeFileSync(path.join(dir, require('./setup-assistant').GUIDE_MARKER), '');
  assert.deepEqual((await ra.list(r.deps)).agents.map((a) => a.key), ['ada']);
});

test('#10783: an @word in its instructions is a warning only when it names a file that is there', async () => {
  const dir = fs.mkdtempSync(path.join(ROOT, 'brief-'));
  const runs = async (text) => {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), text);
    return (await ra.list(restored({ agents: [row('ada', { dir, runs: ['CLAUDE.md imports', '.claude'] })] }).deps)).agents[0].runs;
  };
  const settings = '.claude: its Claude settings, which can hold commands that run by themselves';
  // Kosmos's own words, in every agent it makes.
  assert.deepEqual(await runs('Mention @<their-name>. Start with a name, @-name them, or use @all): `x`\n'), [settings]);
  fs.writeFileSync(path.join(dir, 'notes.md'), 'x');
  for (const t of ['Read @notes.md', 'Read (@notes.md).', 'Read @./notes.md, then go', 'x@notes.md']) {
    assert.match((await runs(t))[0], /^its instructions \(CLAUDE\.md\) load "(\.\/)?notes\.md"$/, t);
  }
  fs.symlinkSync('/nowhere/at/all', path.join(dir, 'gone'));
  assert.match((await runs('@gone'))[0], /load "gone/, 'a link to nothing yet is named: it may not stay that way');
  assert.match((await runs('@my\\ file.md'))[0], /may load other files/);
  // A whole path, cut short for the screen. On Windows a whole path starts with its drive and holds backslashes, which
  // read as escapes here, so it is the general warning there: a warning either way, never none (kosmos#10913).
  if (process.platform === 'win32') assert.match((await runs('@' + path.join(dir, 'notes.md')))[0], /^its instructions \(CLAUDE\.md\) (load "|may load other files)/);
  else assert.match((await runs('@' + path.join(dir, 'notes.md')))[0], /\) load "\//, 'a whole path, cut short for the screen');
  assert.match((await runs('see @../outside.md'))[0], /load "\.\.\/outside\.md/, 'outside its folder: named without a look');
  assert.match((await runs('see @~/x.md'))[0], /load "~\/x\.md/);
  // A name with an @ or a # in it.
  fs.writeFileSync(path.join(dir, 'a@b.md'), 'x');
  assert.match((await runs('Read @a@b.md'))[0], /load "a@b\.md/);
  assert.match((await runs('Read @notes.md#part'))[0], /load "notes\.md/);
  assert.match((await runs(Array.from({ length: 5000 }, (_, i) => '@w' + i).join(' ')))[0], /may load other files/, 'more than it looks up is a warning, never none');
  fs.symlinkSync(path.join(ROOT, 'nowhere'), path.join(dir, 'link'));
  assert.match((await runs('Read @link/x.md'))[0], /load "link\/x\.md"/, 'through a link: named, never followed');
  // A provider ends a name at a space, not at a non-breaking one; and a name outside is said whatever its letters.
  assert.match((await runs('Read @a\u00a0b.md'))[0], /may load other files/);
  assert.match((await runs('Read @../_'))[0], /load "\.\.\/_"/);
  // An embedded picture: one unbroken run, as long as a file that is read can be.
  const t0 = Date.now();
  assert.match((await runs('@x ' + 'a'.repeat(250 * 1024)))[0], /^\.claude/);
  assert.ok(Date.now() - t0 < 2000, 'the board waited ' + (Date.now() - t0) + ' ms on one file');
  fs.rmSync(path.join(dir, 'CLAUDE.md'));
  assert.match((await ra.list(restored({ agents: [row('ada', { dir, runs: ['CLAUDE.md imports'] })] }).deps)).agents[0].runs[0], /may load other files/);
});

test('#10783: what came is compared again after the sign-in check, by the listing\'s own lines', async () => {
  const r = restored((n) => ({ shared: [], more: false, agents: [row('ada', { runs: n > 2 ? ['.claude', '.mcp.json'] : ['.claude'] })] }));
  const shown = (await ra.list(r.deps)).agents[0];
  const out = await ra.start('ada', { accepted: shown.sign }, r.deps);   // it appeared while the sign-in was checked
  assert.deepEqual([out.ok, out.changed, r.calls.connected.length], [false, true, 0]);
  assert.notEqual(ra.sign({ runs: ['x'], raw: ['a'] }, []), ra.sign({ runs: ['x'], raw: ['b'] }, []), 'a change the words do not show counts too');
});

test('#10783: an agent whose start failed is still on the list, through the real connect; one with a record is not', async () => {
  const store = require('./store'), create = require('./create');
  require('./status').setPaneSource(() => '');
  const dir = path.join(ROOT, 'workers', 'bea');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'You are Bea, a writer.\n');
  const r = restored({ agents: [row('bea', { dir })] });
  const { connect, known, workerDir, ...deps } = r.deps;
  const real = create.installJob;
  create.installJob = () => ({ ok: false, because: 'we could not find Claude' });
  try {
    const shown = (await ra.list(deps)).agents[0];
    const out = await ra.start('bea', { accepted: shown.sign }, deps);
    assert.deepEqual([out.ok, out.because], [false, 'we could not find Claude']);
  } finally { create.installJob = real; }
  assert.ok(Object.keys(store.readProfile('bea') || {}).length, 'the put-back leaves a record, or this test says nothing');
  assert.deepEqual((await ra.list(deps)).agents.map((a) => a.key), ['bea']);
  store.writeProfile('bea', { dir, displayName: 'Bea', connectedAs: 'bea' });
  assert.equal(ra.known('bea'), true);
  assert.deepEqual((await ra.list(deps)).agents, []);
});

test('#10783: another job that starts it is said with words for this window, and only a second press goes on', async () => {
  const r = restored({ agents: [row('ada')] });
  const asked = [];
  const deps = { ...r.deps, connect: (d, o) => { asked.push(o.anyway === true); return o.anyway ? { ok: true, name: 'ada', started: false } : { ok: false, otherJob: true, because: 'close the agent it started, then add it again. If that job is something else, press Add again' }; } };
  const shown = (await ra.list(deps)).agents[0];
  const no = await ra.start('ada', { accepted: shown.sign }, deps);
  assert.deepEqual([no.otherJob, no.because], [true, 'close the agent it started, then start it again. If that job is something else, press Start anyway']);
  const yes = await ra.start('ada', { accepted: shown.sign, anyway: true }, deps);
  assert.deepEqual([yes.ok, yes.started, asked], [true, false, [false, true]]);
  assert.match(fs.readFileSync(path.join(__dirname, 'discover.js'), 'utf8'), /then add it again\. If that job is something else, press Add again/, 'connect changed its words: change them here too');
});

test('#10783: once a list came back empty, a page load asks for no other; a name made to look like a warning stays one', async () => {
  const r = restored({ agents: [row('ada', { runs: ['.x imports'] })] });
  assert.deepEqual((await ra.list(r.deps)).agents[0].runs, ['.x imports'], 'only a real instructions file has its line looked up');
  assert.equal(ra.waiting(r.deps), true);
  assert.equal((await ra.list({ ...r.deps, known: () => 'unsure' })).unsure, true, 'and the page can say so');
  assert.equal(ra.waiting(r.deps), true, 'a record that could not be read is asked again');
  await ra.list({ ...r.deps, known: () => true });
  assert.equal(ra.waiting(r.deps), false);
});
