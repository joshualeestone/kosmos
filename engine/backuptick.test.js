'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5535 E0.6 slice (d): engine/backuptick.js, what a company backup covers (rootsFor, on real folders in a
 * sandbox, checked by the real snapshot's own root rules) and the tick (startTick, with a stand-in run and clock).
 *   node --test engine/backuptick.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tick = require('./backuptick');
const snap = require('./backupsnapshot');
const NO_CHMOD_LOCK = require('../test-support/skip-on-win32').skipOnWin32('it makes a file or folder unreadable or read-only with chmod, which Windows does not enforce');   // kosmos#8378

function sandbox() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-backuptick-')));
  const mk = (...p) => { const d = path.join(base, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  return { base, mk, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('rootsFor: the workers folder is the one required root; projects, outside folders and transcripts are optional', () => {
  const s = sandbox();
  try {
    const workers = s.mk('work', 'workers');
    const a = s.mk('work', 'workers', 'ann');
    const outsideAgent = s.mk('elsewhere', 'bob');
    const projects = s.mk('Kosmos', 'Projects');
    const inProjects = s.mk('Kosmos', 'Projects', 'alpha');
    const farProject = s.mk('far', 'beta');
    const sessions = (dir, id) => [{ name: `sessions/${id}/claude`, path: s.mk('claude', id), optional: true, only: ['x.jsonl'] }];
    const { roots, left } = tick.rootsFor({
      workersDir: workers, projectsDir: projects, sessions,
      agents: [{ id: 'ann', dir: a }, { id: 'bob', dir: outsideAgent }],
      projects: [{ slug: 'alpha', folder: inProjects }, { slug: 'beta', folder: farProject }],
    });
    assert.deepEqual(roots.map((r) => [r.name, r.optional === true]), [
      ['workers', false], ['projects', true], ['elsewhere/beta', true],
      ['sessions/ann/claude', true], ['agents/bob', true], ['sessions/bob/claude', true],
    ]);
    assert.deepEqual(left, []);
    // Every name is one the snapshot itself accepts.
    for (const r of roots) assert.equal(snap.rootNameProblem(r.name), null, r.name);
  } finally { s.done(); }
});

test('rootsFor: nothing is added twice; names a root cannot carry as they are are MAPPED, never dropped (review 9)', () => {
  const s = sandbox();
  try {
    const workers = s.mk('w');
    const projectsInsideWorkers = s.mk('w', 'projects');
    const far = s.mk('far');
    const seen = [];
    const { roots, left } = tick.rootsFor({
      workersDir: workers, projectsDir: projectsInsideWorkers,
      agents: [{ id: 'ice_cream', dir: s.mk('w', 'ice_cream') }, { id: 'Also Bad', dir: s.mk('out', 'x') }],
      projects: [{ slug: 'inside', folder: s.mk('w', 'p') }, { slug: 'q3_plan', folder: far }, { slug: 'missing', folder: path.join(s.base, 'nope') }],
      sessions: (dir, id) => { seen.push(id); return []; },
    });
    const names = roots.map((r) => r.name);
    assert.equal(names[0], 'workers');
    assert.ok(!names.includes('projects'), 'a folder inside workers was added again');
    assert.match(names.find((n) => n.startsWith('elsewhere/')), /^elsewhere\/q3-plan-[0-9a-f]{8}$/);
    assert.match(names.find((n) => n.startsWith('agents/')), /^agents\/also-bad-[0-9a-f]{8}$/);
    for (const n of names) assert.equal(snap.rootNameProblem(n), null, n);
    assert.deepEqual(left, [], 'a real agent or project was left out');
    // Transcripts are asked for under the mapped segment, the same one every snapshot.
    assert.equal(seen.length, 2);
    assert.ok(seen.every((id) => /^[a-z0-9][a-z0-9-]{0,31}$/.test(id)), JSON.stringify(seen));
    assert.deepEqual(tick.rootsFor({ workersDir: workers, agents: [{ id: 'ice_cream', dir: s.mk('w', 'ice_cream') }], sessions: (d, id) => { seen.push(id); return []; } }).roots.length, 1);
    assert.equal(seen[2], seen[0], 'the same agent mapped to another name');
    // A good id is kept as it is (CONTROL), and two ids that clean alike do not share a name.
    const c = tick.rootsFor({ workersDir: workers, projects: [{ slug: 'okname', folder: s.mk('f1') }, { slug: 'a_b', folder: s.mk('f2') }, { slug: 'a-b', folder: s.mk('f3') }] });
    const cn = c.roots.map((r) => r.name);
    assert.ok(cn.includes('elsewhere/okname') && cn.includes('elsewhere/a-b'));
    assert.equal(new Set(cn).size, cn.length);
  } finally { s.done(); }
});

test('rootsFor: no workers folder, no roots; a sessions step that throws costs only that agent\'s transcripts', () => {
  const s = sandbox();
  try {
    const none = tick.rootsFor({ workersDir: path.join(s.base, 'absent'), agents: [], projects: [] });
    assert.deepEqual([none.roots.length, none.left.length], [0, 1]);
    const w = s.mk('w');
    const r = tick.rootsFor({ workersDir: w, agents: [{ id: 'ann', dir: s.mk('w', 'ann') }], projects: [], sessions: () => { throw new Error('x'); } });
    assert.deepEqual(r.roots.map((x) => x.name), ['workers']);
  } finally { s.done(); }
});

/* A tick driven by hand: no real timer, a clock we move, a run that answers from a list. */
function driven(answers, { enrolled = () => true } = {}) {
  let t = Date.parse('2026-10-08T12:00:00Z');
  const runs = [], said = [];
  const runBackup = async (input) => { runs.push(input); const a = answers.length > 1 ? answers.shift() : answers[0]; return typeof a === 'function' ? a() : a; };
  const stop = tick.startTick({ runBackup, roots: () => [{ name: 'workers', path: '/w' }], enrolled, say: (x) => said.push(x), now: () => t,
    setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  return { stop, runs, said, advance: (ms) => { t += ms; }, now: () => t };
}

test('the tick runs only on an enrolled Kosmos, with the roots it is given', async () => {
  let on = false;
  const d = driven([{ ok: true }], { enrolled: () => on });
  await d.stop.tick();
  assert.equal(d.runs.length, 0, 'ran while not enrolled');
  on = true;
  await d.stop.tick();
  assert.deepEqual(d.runs, [{ roots: [{ name: 'workers', path: '/w' }] }]);
});

test('backup_off pauses a day without asking; overAllowance pauses until the next week starts', async () => {
  const d = driven([{ ok: false, refusal: { code: 'backup_off' }, because: 'off' }, { ok: true }]);
  await d.stop.tick();
  d.advance(23 * 3600 * 1000); await d.stop.tick();
  assert.equal(d.runs.length, 1, 'asked again inside the day');
  d.advance(3600 * 1000); await d.stop.tick();
  assert.equal(d.runs.length, 2);
  // Thursday 2026-10-08: the week's allowance is new on Monday 2026-10-12 00:00 UTC.
  const w = driven([{ ok: false, overAllowance: true, because: 'used up' }, { ok: true }]);
  await w.stop.tick();
  assert.equal(tick.nextWeekStart(w.now()), Date.parse('2026-10-12T00:00:00Z'));
  w.advance(Date.parse('2026-10-11T23:59:00Z') - w.now()); await w.stop.tick();
  assert.equal(w.runs.length, 1, 'ran before the new week');
  w.advance(60 * 1000); await w.stop.tick();
  assert.equal(w.runs.length, 2);
  // A Monday itself: the NEXT Monday, never the same instant.
  assert.equal(tick.nextWeekStart(Date.parse('2026-10-12T00:00:00Z')), Date.parse('2026-10-19T00:00:00Z'));
});

test('a reason a person must act on is said once, again only when it changes or after a success', async () => {
  // Real shapes: runBackup names the pair on every result once it knew one (refusedState always does).
  const P = { org: 'o1', member: 'm1' };
  const refused = { ok: false, refusedState: true, because: 'the backup state file is not one this computer wrote', pair: P };
  const missing = { ok: false, missing: true, because: 'remote access is not set up' };
  const d = driven([refused, refused, missing, { ok: true, pair: P }, missing, { ok: false, retry: true, because: 'busy', pair: P }]);
  for (let i = 0; i < 6; i++) await d.stop.tick();
  assert.deepEqual(d.said, [`company backup: ${refused.because}`, `company backup: ${missing.because}`, `company backup: ${missing.because}`]);
});

test('a tick while a run is going is skipped, not queued; a run that throws or answers nothing never stops the tick', async () => {
  let release;
  const d = driven([() => new Promise((r) => { release = () => r({ ok: true }); }), async () => { throw new Error('x'); }, null, { ok: true }]);
  const first = d.stop.tick();
  await d.stop.tick();
  assert.equal(d.runs.length, 1, 'a second run started while the first was going');
  release(); await first;
  await d.stop.tick(); await d.stop.tick(); await d.stop.tick();
  assert.equal(d.runs.length, 4);
  assert.equal(d.stop.state.running, false);
});

test('review 1: nesting both ways. An outer folder replaces the inner roots it holds; one that would hold workers is refused', () => {
  const s = sandbox();
  try {
    const workers = s.mk('work', 'workers');
    const app = s.mk('code', 'app');
    const docs = s.mk('code', 'app', 'docs');
    const kosmos = s.mk('Kosmos');
    const projects = s.mk('Kosmos', 'Projects');
    const { roots, left } = tick.rootsFor({
      workersDir: workers, projectsDir: projects,
      projects: [{ slug: 'docs', folder: docs }],
      agents: [{ id: 'ann', dir: app }, { id: 'kos', dir: kosmos }, { id: 'big', dir: s.mk('work') }],
    });
    // docs (added first) is inside ann's folder: ann's replaces it. projects is inside kos's: kos's replaces it.
    assert.deepEqual(roots.map((r) => r.name), ['workers', 'agents/ann', 'agents/kos']);
    assert.deepEqual(left, [{ what: 'an agent folder', why: 'it holds the workers folder' }]);
    // No two roots nest, by real path: what the snapshot would otherwise drop both of.
    for (const a of roots) for (const b of roots) if (a !== b) assert.ok(!(b.path + path.sep).startsWith(a.path + path.sep), `${b.name} inside ${a.name}`);
  } finally { s.done(); }
});

test('review 1: a root that holds, or is inside, the data root or a provider config home is refused', () => {
  const s = sandbox();
  try {
    const workers = s.mk('work', 'workers');
    const data = s.mk('Library', 'kosmos-data');
    const claude = s.mk('home', '.claude');
    const { roots, left } = tick.rootsFor({
      workersDir: workers, protect: [data, claude],
      projects: [{ slug: 'lib', folder: s.mk('Library') }, { slug: 'inside', folder: s.mk('Library', 'kosmos-data', 'p') }],
      agents: [{ id: 'home', dir: s.mk('home') }],
    });
    assert.deepEqual(roots.map((r) => r.name), ['workers']);
    assert.equal(left.length, 3);
    assert.ok(left.every((l) => /Kosmos's own data, a provider's sign-in folder, or a hidden folder/.test(l.why)), JSON.stringify(left));
    // The workers folder itself inside protected data: nothing at all, said.
    const none = tick.rootsFor({ workersDir: s.mk('Library', 'kosmos-data', 'workers'), protect: [data] });
    assert.deepEqual([none.roots.length, none.left[0].what], [0, 'workers']);
  } finally { s.done(); }
});

test('review 1: no workers root, no request; what was left out is said once per change', async () => {
  const said = [], runs = [];
  let plan = { roots: [], left: [{ what: 'workers', why: 'the workers folder could not be found' }] };
  const stop = tick.startTick({ runBackup: async (i) => { runs.push(i); return { ok: true }; }, roots: () => plan, enrolled: () => true,
    say: (x) => said.push(x), now: () => 0, setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  await stop.tick(); await stop.tick();
  assert.deepEqual([runs.length, said.length], [0, 1], JSON.stringify(said));
  plan = { roots: [{ name: 'workers', path: '/w' }], left: [{ what: 'a project', why: 'x' }] };
  await stop.tick(); await stop.tick();
  assert.deepEqual([runs.length, said.length], [2, 2]);
});

test('review 1: refused before Kosmos+ named the company (an old connector gives no code): backs off, doubling to a day', async () => {
  const blind = { ok: false, because: 'mac-request does not sign' };
  const d = driven([blind]);
  const gaps = [];
  for (let i = 0; i < 8; i++) {
    const before = d.runs.length;
    await d.stop.tick();
    assert.equal(d.runs.length, before + 1);
    const until = d.stop.state.pausedUntil;
    gaps.push((until - d.now()) / 3600000);
    d.advance(until - d.now() - 1); await d.stop.tick();
    assert.equal(d.runs.length, before + 1, 'asked during the pause');
    d.advance(1);
  }
  assert.deepEqual(gaps, [1, 2, 4, 8, 16, 24, 24, 24]);
  // A result naming the pair resets it.
  const r = driven([blind, { ok: false, because: 'quota', pair: { org: 'o', member: 'm' } }, blind]);
  await r.stop.tick(); r.advance(3600000); await r.stop.tick(); await r.stop.tick();
  assert.equal(r.stop.state.blind, 1);
});

test('review 2: transcript roots that nest with a folder root are resolved: inside one, dropped (covered); holding one, left and said', () => {
  const s = sandbox();
  try {
    const workers = s.mk('w');
    const proj = s.mk('Kosmos', 'Projects');
    const insideProj = s.mk('Kosmos', 'Projects', 'linked-claude');     // a provider folder linked into a project
    const holder = s.mk('provider');                                        // a provider folder that holds an agent folder
    const agentIn = s.mk('provider', 'bob');
    const sessions = (dir, id) => (id === 'ann' ? [{ name: 'sessions/ann/claude', path: insideProj, optional: true, only: ['a.jsonl'] }]
      : [{ name: 'sessions/bob/claude', path: holder, optional: true, only: ['b.jsonl'] }]);
    const { roots, left } = tick.rootsFor({ workersDir: workers, projectsDir: proj, sessions,
      agents: [{ id: 'ann', dir: s.mk('w', 'ann') }, { id: 'bob', dir: agentIn }] });
    assert.deepEqual(roots.map((r) => r.name), ['workers', 'projects', 'agents/bob']);
    assert.deepEqual(left, [{ what: 'an agent\'s transcripts', why: 'their folder holds another folder being backed up' }]);
  } finally { s.done(); }
});

test('review 2 and 9: a name the snapshot refuses is mapped to one it accepts; a relative protected path fails closed', () => {
  const s = sandbox();
  try {
    const workers = s.mk('w');
    // `secrets` passes the segment rule but the snapshot never stores it: it is mapped (review 9), not dropped.
    const r = tick.rootsFor({ workersDir: workers, projects: [{ slug: 'secrets', folder: s.mk('far', 'secrets') }] });
    assert.match(r.roots[1].name, /^elsewhere\/secrets-[0-9a-f]{8}$/);
    assert.equal(snap.rootNameProblem(r.roots[1].name), null);
    assert.deepEqual(r.left, []);
    const c = tick.rootsFor({ workersDir: workers, protect: ['relative/data'] });
    assert.deepEqual([c.roots.length, c.left[0].what], [0, 'everything']);
  } finally { s.done(); }
});

test('review 2: a roots() that throws is said once with no run; overAllowance is said once; a missing because is never "undefined"', async () => {
  const said = [], runs = [];
  let boom = true;
  const stop = tick.startTick({ runBackup: async (i) => { runs.push(i); return { ok: false, overAllowance: true, pair: { org: 'o', member: 'm' } }; },
    roots: () => { if (boom) throw new Error('/secret/path'); return { roots: [{ name: 'workers', path: '/w' }], left: [] }; },
    enrolled: () => true, say: (x) => said.push(x), now: () => 0, setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  await stop.tick(); await stop.tick();
  assert.deepEqual([runs.length, said.length], [0, 1]);
  assert.doesNotMatch(said[0], /secret/);
  boom = false;
  await stop.tick();
  stop.state.pausedUntil = 0; await stop.tick();
  assert.equal(runs.length, 2);
  assert.deepEqual(said.slice(1), ['company backup: it did not run, and did not say why'], JSON.stringify(said));
});

test('review 3: a protected folder spelled in another case is still protected (case-insensitive volumes)', () => {
  const s = sandbox();
  try {
    const data = s.mk('Library', 'kosmos-data');
    const otherCase = data.replace('Library', 'LIBRARY');
    if (!fs.existsSync(otherCase)) return;   // a case-sensitive volume: there is no second spelling to confuse
    const workers = s.mk('w');
    // The project names the folder holding the data root, in lower case; the data root is protected in its own case.
    const r = tick.rootsFor({ workersDir: workers, protect: [data], projects: [{ slug: 'lib', folder: path.dirname(otherCase).replace('LIBRARY', 'library') }] });
    assert.deepEqual(r.roots.map((x) => x.name), ['workers'], 'a folder holding the data root was added under another spelling');
    // And the other way: the protected entry given in another case.
    const r2 = tick.rootsFor({ workersDir: workers, protect: [otherCase], projects: [{ slug: 'lib', folder: path.dirname(data) }] });
    assert.deepEqual(r2.roots.map((x) => x.name), ['workers']);
    // CONTROL: an unrelated far folder is added, so the refusal above is the protection, not a broken rootsFor.
    const c = tick.rootsFor({ workersDir: workers, protect: [otherCase], projects: [{ slug: 'far', folder: s.mk('far') }] });
    assert.deepEqual(c.roots.map((x) => x.name), ['workers', 'elsewhere/far']);
  } finally { s.done(); }
});

test('review 4: a runBackup that throws is said once; transcripts are looked up by the folder as Kosmos recorded it', async () => {
  const said = [];
  const stop = tick.startTick({ runBackup: async () => { throw new Error('/secret'); }, roots: () => ({ roots: [{ name: 'workers', path: '/w' }], left: [] }),
    enrolled: () => true, say: (x) => said.push(x), now: () => 0, setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  await stop.tick(); await stop.tick();
  assert.deepEqual(said, ['company backup: the backup stopped on an unexpected error on this computer']);
  assert.equal(stop.state.running, false);
  const s = sandbox();
  try {
    const w = s.mk('w');
    // A spelling that is not the resolved one: a link to the agent's folder (path.join would normalise a '.' away).
    const target = s.mk('w', 'ann');
    const given = path.join(s.base, 'ann-link');
    fs.symlinkSync(target, given);
    assert.notEqual(fs.realpathSync.native(given), given, 'the control: the two spellings differ');
    const seen = [];
    tick.rootsFor({ workersDir: w, agents: [{ id: 'ann', dir: given }], sessions: (dir) => { seen.push(dir); return []; } });
    assert.deepEqual(seen, [given]);
  } finally { s.done(); }
});

test('review 7: a reason that comes back after runs that failed for other reasons is said again', async () => {
  const P = { org: 'o1', member: 'm1' };
  const missing = { ok: false, missing: true, because: 'remote access is not set up' };
  const d = driven([missing, { ok: false, retry: true, because: 'busy', pair: P }, missing]);
  for (let i = 0; i < 3; i++) { d.stop.state.pausedUntil = 0; await d.stop.tick(); }
  assert.deepEqual(d.said, [`company backup: ${missing.because}`, `company backup: ${missing.because}`]);
});

test('review 8: a folder named ..x inside a protected folder is inside it; protection that cannot be checked fails closed', () => {
  const s = sandbox();
  try {
    const workers = s.mk('w');
    const ssh = s.mk('home', '.ssh');
    const dotdot = s.mk('home', '.ssh', '..x');
    const r = tick.rootsFor({ workersDir: workers, protect: [ssh], projects: [{ slug: 'odd', folder: dotdot }] });
    assert.deepEqual(r.roots.map((x) => x.name), ['workers'], 'a ..x folder inside a protected folder was added');
    // A protected folder that exists but cannot be resolved (its parent unreadable): no roots, said. Only this part
    // needs a chmod lock that holds (kosmos#8378: not on Windows, nor for root); the rest of the arm runs everywhere.
    if (!NO_CHMOD_LOCK && process.getuid?.() !== 0) {
      const locked = s.mk('locked');
      const inner = s.mk('locked', 'data');
      fs.chmodSync(locked, 0o000);
      try {
        const c = tick.rootsFor({ workersDir: workers, protect: [inner], projects: [{ slug: 'far', folder: s.mk('far') }] });
        assert.deepEqual([c.roots.length, c.left[0].what], [0, 'everything'], JSON.stringify(c));
      } finally { fs.chmodSync(locked, 0o700); }
    }
    // inputsHere's flag: a home it could not list.
    const f = tick.rootsFor({ workersDir: workers, protectIncomplete: true });
    assert.deepEqual([f.roots.length, f.left[0].what], [0, 'everything']);
    // CONTROL: a protected folder that does not exist protects nothing and blocks nothing.
    const ok = tick.rootsFor({ workersDir: workers, protect: [path.join(s.base, 'never-made')], projects: [{ slug: 'far', folder: s.mk('far2') }] });
    assert.deepEqual(ok.roots.map((x) => x.name), ['workers', 'elsewhere/far']);
  } finally { s.done(); }
});

// A timeout of its own: the broken shape does not fail, it hangs (the first run's roots() is never released).
test('#5883 slice 3 review 1: a tick while roots() is still being awaited does not start a second run', { timeout: 5000 }, async () => {
  let release;
  const runs = [];
  const stop = tick.startTick({
    runBackup: async (i) => { runs.push(i); return { ok: true }; },
    roots: () => new Promise((r) => { release = () => r({ roots: [{ name: 'workers', path: '/w' }], left: [] }); }),
    enrolled: () => true, now: () => 0, setInterval: () => ({ unref() {} }), clearInterval: () => {},
  });
  const first = stop.tick();
  await new Promise((r) => setImmediate(r));
  await stop.tick();   // during the awaited roots()
  release(); await first;
  assert.equal(runs.length, 1, 'a second run started while the first was still listing its roots');
  assert.equal(stop.state.running, false);
});

/* kosmos#12032: a paced run (no backup, no failure) neither backs off nor clears a said-once reason; unchanged:true is a success. */
test('#12032: a paced answer is neither a failure (no backoff) nor a success (the said reason stays); unchanged clears it', async () => {
  const d = driven([{ ok: false, missing: true, because: 'the key file is missing' }, { ok: false, paced: true, because: 'backed up less than four hours ago' },
    { ok: false, missing: true, because: 'the key file is missing' }, { ok: true, unchanged: true }, { ok: false, missing: true, because: 'the key file is missing' }]);
  await d.stop.tick();
  assert.equal(d.said.length, 1, 'the reason is said once');
  await d.stop.tick();   // paced
  assert.equal(d.runs.length, 2);
  await d.stop.tick();   // the same reason again: still not said a second time, so paced did not clear it
  assert.equal(d.runs.length, 3, 'paced started no backoff: the next tick ran at once');
  assert.equal(d.said.length, 1, 'paced did not clear the said-once reason');
  await d.stop.tick();   // unchanged: a success
  await d.stop.tick();   // the reason again: said again, because unchanged cleared it
  assert.equal(d.said.length, 2, 'unchanged:true cleared the reason as a success does');
});

test('#12032: a paced answer with no pair still starts no backoff (CONTROL: a plain no-pair failure does)', async () => {
  const p = driven([{ ok: false, paced: true }]);
  await p.stop.tick(); await p.stop.tick();
  assert.equal(p.runs.length, 2, 'paced: the next tick runs');
  const f = driven([{ ok: false, because: 'unreachable' }]);
  await f.stop.tick(); await f.stop.tick();
  assert.equal(f.runs.length, 1, 'CONTROL: a failure before any pair backs off');
});
