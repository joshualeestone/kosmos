'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9933, the Windows half of #9897: before every Grok turn, the Windows supervisor (engine/win32codexsup.js, its
 * pre-turn chain) runs engine/win32keyed.js grokPluginsStep, which names the person's Claude Code plugins as off in
 * the agent's own work folder's .grok\config.toml. The plugin logic is the Mac's engine/grokplugins.js, with its own
 * tests; this file pins the Windows wiring: which Claude folder is read, where the list goes, that it runs before EVERY
 * turn and before the turn starts, that a stop during it means no turn, what is said when it cannot run, and that a
 * work folder which does not answer never stalls the supervisor. Every folder is in this file's sandbox; the home and
 * the managed-settings list are seams; no real grok runs (the turn is a seam).
 *
 *   node --test engine/win32keyed.grokplugins-9933.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const keyed = require('./win32keyed');
const { superviseCodexStreaming } = require('./win32codexsup');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-grokplugins-9933-')));
const NOT = 'kosmos#9897: the Claude plugins were not named as off for Grok: ';
const UNREAD = 'kosmos#9897: a Claude settings file could not be read, so plugins named only there are NOT off for Grok: ';
let n = 0;

/* A fresh case: a person's home whose ~\.claude enables `plugins`, and a work folder. */
function setup(plugins = ['discord@claude-plugins-official']) {
  const root = path.join(SANDBOX, 'case-' + (++n));
  const home = path.join(root, 'home');
  const workdir = path.join(root, 'work');
  for (const d of [path.join(home, '.claude'), workdir]) fs.mkdirSync(d, { recursive: true });
  enable(home, plugins);
  return { root, home, workdir, config: path.join(workdir, '.grok', 'config.toml') };
}
function enable(home, plugins) {
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'),
    JSON.stringify({ enabledPlugins: Object.fromEntries(plugins.map((p) => [p, true])) }));
}
/* stderr captured around one awaited call. */
async function quietly(fn) {
  const orig = process.stderr.write; const lines = [];
  process.stderr.write = (s) => { lines.push(String(s).replace(/\n$/, '')); return true; };
  try { return { result: await fn(), lines }; } finally { process.stderr.write = orig; }
}
const step = (c, extra) => quietly(() => keyed.grokPluginsStep(Object.assign({ cwd: c.workdir, homeDir: c.home, managed: [] }, extra)));
const said = (lines, prefix) => lines.filter((l) => l.startsWith(prefix));

/* ---- the step ------------------------------------------------------------------------------------------------- */

test('the step names the person\'s Claude plugins as off in <workdir>\\.grok\\config.toml, and says nothing when all is well', async () => {
  const c = setup(['discord@claude-plugins-official', 'swift-lsp@claude-plugins-official']);
  const { lines } = await step(c);
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /\[plugins\]/);
  assert.match(text, /"discord"/);
  assert.match(text, /"swift-lsp"/);
  assert.deepEqual(said(lines, 'kosmos#9897'), []);
});

test('only the person\'s ~\\.claude is read: a Grok home holding Claude-shaped settings is not', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const grokHome = path.join(c.root, 'grok-acct');   // what childEnv puts in CLAUDE_CONFIG_DIR for a named Grok account
  fs.mkdirSync(grokHome, { recursive: true });
  fs.writeFileSync(path.join(grokHome, 'settings.json'), JSON.stringify({ enabledPlugins: { 'grok-own@x': true } }));
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = grokHome;
  // Both routes: the process env and the turn env the supervisor passes (where childEnv puts it for a named account).
  try { await step(c, { env: { CLAUDE_CONFIG_DIR: grokHome } }); } finally { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; }
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /"discord"/);
  assert.doesNotMatch(text, /"grok-own"/, 'the Grok home is not read as a Claude folder');
  assert.equal(fs.existsSync(path.join(grokHome, 'config.toml')), false, 'and nothing is written there');
});

test('the turn env\'s own HOME is read too (any spelling), beside the person\'s home: the grok child may call either ~', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const otherHome = path.join(c.root, 'bash-home');
  fs.mkdirSync(path.join(otherHome, '.claude'), { recursive: true });
  enable(otherHome, ['only-in-home@x']);
  await step(c, { env: { home: otherHome } });
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /"discord"/, 'the person\'s home');
  assert.match(text, /"only-in-home"/, 'and the HOME the turn runs with');
});

test('a HOME\\.claude that does not answer (a dead mapped share) is left out and said; the list is still written from the rest, no sync read of it', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const deadHome = path.join(c.root, 'dead-share-home');
  const deadClaude = path.join(deadHome, '.claude');
  const realStat = fs.stat; const realReadFileSync = fs.readFileSync;
  let syncReadsOfDead = 0;
  fs.stat = function (p) { if (path.resolve(String(p)) === deadClaude) return undefined; return realStat.apply(fs, arguments); };   // never answers
  fs.readFileSync = function (p) { if (String(p).startsWith(deadClaude)) syncReadsOfDead++; return realReadFileSync.apply(fs, arguments); };
  let r;
  try { r = await step(c, { env: { HOME: deadHome }, workdirAnswerMs: 150 }); } finally { fs.stat = realStat; fs.readFileSync = realReadFileSync; }
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/, 'the person\'s home still read, the list still written');
  assert.ok(r.lines.includes(UNREAD + deadClaude + ' (it did not answer in time)'), r.lines.join('|'));
  assert.equal(syncReadsOfDead, 0, 'nothing under the dead home was read synchronously');
});

test('NEVER a Grok home: a work folder whose .grok is the turn\'s GROK_HOME, or the person\'s own ~\\.grok, is refused and said', async () => {
  const c = setup(['discord@claude-plugins-official']);
  /* The person's home used as a work folder: its .grok is their own ~\.grok. */
  fs.mkdirSync(path.join(c.home, '.grok'), { recursive: true });
  fs.writeFileSync(path.join(c.home, '.grok', 'config.toml'), 'model = "theirs"\n');
  const own = await step(c, { cwd: c.home });
  assert.equal(fs.readFileSync(path.join(c.home, '.grok', 'config.toml'), 'utf8'), 'model = "theirs"\n', 'the person\'s own Grok config is untouched');
  assert.ok(own.lines.includes(NOT + "the work folder's .grok is a Grok home, which this never changes"), own.lines.join('|'));
  /* A work folder whose .grok is the account's GROK_HOME (any spelling). */
  const acctParent = path.join(c.root, 'acct-parent');
  fs.mkdirSync(path.join(acctParent, '.grok'), { recursive: true });
  const acct = await step(c, { cwd: acctParent, env: { grok_home: path.join(acctParent, '.grok') } });
  assert.equal(fs.existsSync(path.join(acctParent, '.grok', 'config.toml')), false, 'nothing written into the Grok home');
  assert.ok(acct.lines.includes(NOT + "the work folder's .grok is a Grok home, which this never changes"), acct.lines.join('|'));
  /* The control: an ordinary work folder is still written. */
  await step(c);
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/);
});

test('a work folder path that is a file is said as such', async () => {
  const c = setup();
  const f = path.join(c.root, 'a-file');
  fs.writeFileSync(f, 'x');
  const { lines } = await step(c, { cwd: f });
  assert.ok(lines.includes(NOT + 'the work folder is not a folder'), lines.join('|'));
});

test('two agents (two work folders) with the same failure in one process are EACH said: one never hides the other', async () => {
  const a = setup(); const b = setup();
  for (const c of [a, b]) fs.writeFileSync(path.join(c.workdir, '.grok'), 'a file where the folder would go');
  const ra = await step(a); const rb = await step(b);
  assert.equal(said(ra.lines, NOT).length, 1, ra.lines.join('|'));
  assert.equal(said(rb.lines, NOT).length, 1, 'the second agent\'s identical line is still said: ' + rb.lines.join('|'));
});

test('an existing config.toml keeps its own lines and \\r\\n; an unchanged list is not rewritten', async () => {
  const c = setup(['discord@claude-plugins-official']);
  fs.mkdirSync(path.dirname(c.config), { recursive: true });
  fs.writeFileSync(c.config, 'model = "grok-4.6"\r\n');
  await step(c);
  const once = fs.readFileSync(c.config, 'utf8');
  assert.match(once, /^model = "grok-4\.6"\r\n/);
  assert.match(once, /"discord"/);
  const st = fs.statSync(c.config).mtimeMs;
  await step(c);
  assert.equal(fs.readFileSync(c.config, 'utf8'), once);
  assert.equal(fs.statSync(c.config).mtimeMs, st, 'idempotent: not rewritten');
});

test('no work folder, or one that is not there, is SAID in the Mac CLI\'s words, never silent', async () => {
  const c = setup();
  const none = await step(c, { cwd: null });
  assert.ok(none.lines.includes(NOT + 'no work folder given'), none.lines.join('|'));
  const gone = await step(c, { cwd: path.join(c.root, 'not-there') });
  assert.ok(gone.lines.includes(NOT + 'the work folder is not there'), gone.lines.join('|'));
});

test('a list that cannot be written is said once, not at every turn, and said AGAIN after a recovery', async () => {
  const c = setup();
  const blocker = path.join(c.workdir, '.grok');
  fs.writeFileSync(blocker, 'a file where the folder would go');
  assert.equal(said((await step(c)).lines, NOT).length, 1);
  assert.equal(said((await step(c)).lines, NOT).length, 0, 'not at every turn');
  fs.rmSync(blocker);
  assert.equal(said((await step(c)).lines, NOT).length, 0);
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/, 'written once the way is clear');
  fs.rmSync(path.join(c.workdir, '.grok'), { recursive: true });
  fs.writeFileSync(blocker, 'blocked again');
  assert.equal(said((await step(c)).lines, NOT).length, 1, 'a failure after a recovery is said again');
});

test('an unreadable Claude settings file is said once, the list is still written from the rest, and said AGAIN if it breaks again', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const local = path.join(c.home, '.claude', 'settings.local.json');
  fs.writeFileSync(local, '{ not json');
  const first = await step(c);
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/);
  assert.deepEqual(said(first.lines, UNREAD), [UNREAD + local]);
  assert.deepEqual(said((await step(c)).lines, UNREAD), [], 'not at every turn');
  fs.writeFileSync(local, '{}');
  assert.deepEqual(said((await step(c)).lines, UNREAD), []);
  fs.writeFileSync(local, '{ torn again');
  assert.deepEqual(said((await step(c)).lines, UNREAD), [UNREAD + local], 'broken again after a repair: said again');
});

test('a work folder that does not answer (a dead network drive): no synchronous read, timers keep ticking, one stat out at a time', async () => {
  const c = setup();
  const realStat = fs.stat;
  let stats = 0; let ticks = 0;
  const ticker = setInterval(() => { ticks++; }, 5);
  fs.stat = function (p) { if (String(p) === c.workdir) { stats++; return undefined; } return realStat.apply(fs, arguments); };   // never answers
  let a; let b;
  try {
    a = await step(c, { workdirAnswerMs: 300 });
    b = await step(c, { workdirAnswerMs: 300 });
  } finally { fs.stat = realStat; clearInterval(ticker); }
  assert.ok(a.lines.includes(NOT + 'the work folder did not answer in time'), a.lines.join('|'));
  /* Windows timers tick about every 15.6 ms, so 300 ms gives about 19; "not blocked" needs only some. */
  assert.ok(ticks >= 2, 'the event loop ran while the folder was asked (' + ticks + ' ticks)');
  assert.equal(fs.existsSync(c.config), false, 'nothing read or written on a folder that did not answer');
  assert.equal(stats, 1, 'while the first stat is still out, the next turn starts no second one');
  assert.equal(said(b.lines, NOT).length, 0, 'and the same reason is not said again');
});

test('a plugin name left out as not writable is said once, and said AGAIN after it was gone and came back', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const bad = 'bad' + String.fromCharCode(1) + 'name@x';   // a control character: saneName leaves it out
  const SKIP = 'kosmos#9897: 1 plugin name(s) were left out as not writable';
  enable(c.home, ['discord@claude-plugins-official', bad]);
  assert.ok((await step(c)).lines.includes(SKIP));
  assert.equal((await step(c)).lines.includes(SKIP), false, 'not at every turn');
  enable(c.home, ['discord@claude-plugins-official']);
  assert.equal((await step(c)).lines.includes(SKIP), false);
  enable(c.home, ['discord@claude-plugins-official', bad]);
  assert.ok((await step(c)).lines.includes(SKIP), 'gone and back: said again');
});

/* ---- the supervisor --------------------------------------------------------------------------------------------- */

const NO_STREAM = { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} };
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const waitFor = async (cond, ms = 2000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); };

function supervise(c, over) {
  return superviseCodexStreaming({ name: 'grokker', cwd: c.workdir, runner: 'grok' }, Object.assign({
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'i1' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: { XAI_API_KEY: 'k' },
    lastReport: () => null,
  }, over));
}

test('the supervisor runs the step before EVERY Grok turn: the list is in place when the turn starts, and a plugin enabled between turns is named at the next', async (t) => {
  const c = setup(['discord@claude-plugins-official']);
  const atTurn = [];
  const h = supervise(c, {
    grokPluginsStep: (w) => keyed.grokPluginsStep(Object.assign({ homeDir: c.home, managed: [] }, w)),
    runTurn: async () => { atTurn.push(fs.existsSync(c.config) ? fs.readFileSync(c.config, 'utf8') : null); return { ok: true, response: 'done', sessionId: 'conv-1' }; },
  });
  t.after(() => h.stop());
  h.send('one', () => {});
  await waitFor(() => atTurn.length === 1);
  assert.match(atTurn[0] || '', /"discord"/, 'the list was there when the first turn started');
  assert.doesNotMatch(atTurn[0], /"later-plugin"/);
  enable(c.home, ['discord@claude-plugins-official', 'later-plugin@x']);
  h.send('two', () => {});
  await waitFor(() => atTurn.length === 2);
  assert.match(atTurn[1] || '', /"later-plugin"/, 'enabled after the first turn, named before the second');
});

test('the supervisor\'s own default step (grokPluginsDeps: the real win32keyed step on test folders) runs before the turn', async (t) => {
  const c = setup(['discord@claude-plugins-official']);
  const atTurn = [];
  const h = supervise(c, {
    grokPluginsDeps: { homeDir: c.home, managed: [] },
    runTurn: async () => { atTurn.push(fs.existsSync(c.config) ? fs.readFileSync(c.config, 'utf8') : null); return { ok: true, response: 'done', sessionId: 'conv-1' }; },
  });
  t.after(() => h.stop());
  h.send('one', () => {});
  await waitFor(() => atTurn.length === 1);
  assert.match(atTurn[0] || '', /"discord"/, 'the default step wrote the list before the turn started');
});

test('a stop that lands while the step runs means NO turn starts (the pre-turn chain\'s running check covers it)', async () => {
  const c = setup();
  let release; const gate = new Promise((r) => { release = r; });
  let stepStarted = false; let turns = 0;
  const h = supervise(c, {
    grokPluginsStep: () => { stepStarted = true; return gate; },
    runTurn: async () => { turns++; return { ok: true, response: 'done', sessionId: 'conv-1' }; },
  });
  h.send('one', () => {});
  await waitFor(() => stepStarted);
  assert.equal(stepStarted, true);
  h.stop();
  release();
  await settle(); await new Promise((r) => setTimeout(r, 50)); await settle();
  assert.equal(turns, 0, 'stopped during the step: the turn never ran');
});

test('the controls: a step that throws still lets the turn run; in a test run with no step and no deps, none runs; a Gemini supervisor never runs it', async (t) => {
  const c = setup();
  let turns = 0;
  const runTurn = async () => { turns++; return { ok: true, response: 'done', sessionId: 'conv-1' }; };
  const h1 = supervise(c, { grokPluginsStep: () => { throw new Error('boom'); }, runTurn });
  t.after(() => h1.stop());
  h1.send('one', () => {});
  await waitFor(() => turns === 1);
  assert.equal(turns, 1, 'a failing step costs the list, never the turn');
  const h2 = supervise(c, { runTurn });
  t.after(() => h2.stop());
  h2.send('two', () => {});
  await waitFor(() => turns === 2);
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'a test run with no step and no deps: nothing written');
  let gemSteps = 0;
  const h3 = superviseCodexStreaming({ name: 'gem', cwd: c.workdir, runner: 'gemini' }, {
    stream: NO_STREAM, prepare: () => ({ ok: true, sessionId: 's', token: 't', instance: 'i' }), retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) }, env: {}, lastReport: () => null,
    grokPluginsStep: () => { gemSteps++; }, runTurn,
  });
  t.after(() => h3.stop());
  h3.send('three', () => {});
  await waitFor(() => turns === 3);
  assert.equal(gemSteps, 0, 'a Gemini turn runs no Grok step');
  const h4 = supervise(c, { grokPluginsStep: false, grokPluginsDeps: { homeDir: c.home, managed: [] }, runTurn });
  t.after(() => h4.stop());
  h4.send('four', () => {});
  await waitFor(() => turns === 4);
  assert.equal(turns, 4, 'the turn ran');
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'grokPluginsStep: false turns it off, even with deps');
});
