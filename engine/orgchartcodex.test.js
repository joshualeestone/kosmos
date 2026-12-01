'use strict';
// First, for its side effect: every temp dir this file makes lands in its own, removed at exit (#4273).
require('../test-support/tmpscope');
/**
 * #5346: the org chart reader over a ChatGPT subscription, through Codex. A FAKE codex (a node script) records the
 * argv and environment it was started with and prints scripted JSON events, so these tests run the reader's real
 * spawn path and read exactly what Codex would be given, with no subscription. The capture test
 * (orgchartcodex.capture.test.js) runs the REAL Codex for the tools guarantee. Synthetic names only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// No Claude here, whatever this machine has: an empty home has no Claude account.
process.env.AGENT_WORKFORCE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5346-home-'));
delete process.env.CLAUDE_CONFIG_DIR;

const c = require('./orgchartcodex');
const keys = require('./orgchartkeys');
const o = require('./orgchartfile');

// kosmos#8378: the tests below that need something Windows does not have skip there, each saying what.
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const SKIP_READER_OFF = skipOnWin32('the Codex org-chart reader is off on Windows by design (engine/orgchartcodex.js WHY_WINDOWS)');

const PNG = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'orgchart-4559', 'chart.png'));
const PEOPLE = { people: [
  { person: 'Avery Quill', title: 'Chief Executive', reportsTo: null, sure: true, why: null },
  { person: 'Bo Linden', title: 'Head of Sales', reportsTo: 'Avery Quill', sure: true, why: null },
] };

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5346-'));
/* An account folder with the catalog Codex fetched (two models carrying the two tool fields the read must clear). */
const acct = path.join(root, 'codex-acct');
fs.mkdirSync(acct);
const CACHE = { client_version: require('./runners').MANIFEST.openai.version, models: [
  { slug: 'm1', apply_patch_tool_type: 'freeform', tool_mode: 'code_mode_only', context_window: 1 },
  { slug: 'm2', apply_patch_tool_type: 'freeform', context_window: 2, experimental_supported_tools: ['read_file'], node_repl_disabled: false, supports_search_tool: true, multi_agent_version: 'v2', include_apps_usage_instructions: true },
] };
fs.writeFileSync(path.join(acct, 'models_cache.json'), JSON.stringify(CACHE));
const record = path.join(root, 'record.json');
const gpid = path.join(root, 'grandchild.pid');
const script = path.join(root, 'events.jsonl');
const fake = path.join(root, 'codex');
/* The fake: records argv, CODEX_HOME, the picture's bytes and the catalog file's contents, then prints the scripted
   events (or sleeps forever when the script says "hang"). Like the npm launcher, it first starts a CHILD of its own (a
   long sleep) and records its pid: a read must leave that grandchild dead however it ends (#5346 review). */
fs.writeFileSync(fake, '#!' + process.execPath + '\n' + `
const fs = require('fs');
const g = require('child_process').spawn('/bin/sleep', ['300'], { stdio: 'ignore' });
g.unref();   // the fake exits when its script ends, as the launcher does when native Codex finishes
// Renamed into place, so a read ended at any moment leaves the whole pid or none (kosmos#9527: an empty one was read as 0).
fs.writeFileSync(${JSON.stringify(gpid)} + '.new', String(g.pid));
fs.renameSync(${JSON.stringify(gpid)} + '.new', ${JSON.stringify(gpid)});
const a = process.argv.slice(2);
const at = (f) => a[a.indexOf(f) + 1];
const cat = (a.find((x) => x.startsWith('model_catalog_json=')) || '').slice('model_catalog_json='.length);
const catPath = JSON.parse(cat || '""');
fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ argv: a, home: process.env.CODEX_HOME,
  homeVar: process.env.HOME,
  inherited: Object.keys(process.env).filter((k) => /^(OPENAI_|CODEX_|AGENT_WORKFORCE_|NODE_OPTIONS$|ANTHROPIC_)/i.test(k)),
  proxy: process.env.HTTPS_PROXY || null,
  image: fs.readFileSync(at('-i')).toString('base64'), imagePath: at('-i'),
  catalog: catPath ? JSON.parse(fs.readFileSync(catPath, 'utf8')) : null,
  schema: JSON.parse(fs.readFileSync(at('--output-schema'), 'utf8')) }));
const s = fs.readFileSync(${JSON.stringify(script)}, 'utf8');
if (s === 'hang') setInterval(() => {}, 1000);
else if (s.startsWith('stderr:')) { process.stderr.write('Reading additional input from stdin...\\n' + s.slice(7)); process.exitCode = 1; }
else process.stdout.write(s);
`);
fs.chmodSync(fake, 0o755);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/* The grandchild the fake started is gone (polled, up to 30 s: a SIGKILL is delivered asynchronously, and a slow machine is slow to reap). Its record is taken
   away, so a later read can only pass on a grandchild of its own (kosmos#9527). */
async function grandchildGone() {
  assert.ok(fs.existsSync(gpid), 'the fake recorded no grandchild');
  const pid = Number(fs.readFileSync(gpid, 'utf8'));
  fs.rmSync(gpid);
  assert.ok(pid > 1, 'the fake recorded no grandchild');
  for (let i = 0; i < 600 && alive(pid); i += 1) await new Promise((r) => setTimeout(r, 50));
  const left = alive(pid);
  if (left) process.kill(pid, 'SIGKILL');   // exact pid this test's fake started; never a pattern
  assert.equal(left, false, 'Codex\'s own child outlived the read');
}
const events = (...evs) => fs.writeFileSync(script, evs.map((e) => JSON.stringify(e)).join('\n') + '\n');
const answer = (obj) => events({ type: 'thread.started' }, { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: JSON.stringify(obj) } }, { type: 'turn.completed' });

const SUB = { dir: acct, authMode: 'chatgpt', isDefault: true, email: 'ceo@example.test' };
c.setBin(() => fake);
c.setAccounts(() => [SUB]);
const PINNED = require('./runners').MANIFEST.openai.version;
c.setVersion(() => PINNED);
c.setSystemConfigPaths(() => []);
keys.setAccounts(() => []);
test.after(() => { c.setBin(null); c.setVersion(null); c.setSystemConfigPaths(null); c.setAccounts(null); c.setSpawn(null); c.setTimeoutMs(null); keys.setAccounts(null); });

/* #5346 step 2: what a person whose ChatGPT cannot be used is told: that reason, then what does read (Claude first). */
const tail = ' ' + c.ANY_PROVIDER;
const combined = (why, platform = process.platform, short = null) => [o.noModelFor(platform, { chatgpt: false }).slice(0, -tail.length), why.slice(0, -tail.length), short, c.ANY_PROVIDER].filter(Boolean).join(' ');
/* The Claude-first sentence leads, and it does not offer ChatGPT (the person's own ChatGPT cannot be used). */
const noChatgptAfterClaude = (why) => { const m = /^Claude reads [^]*?PDF\)\./.exec(String(why)); return !!m && !/ChatGPT/.test(m[0]); };

test('pick: a ChatGPT-subscription account reads, default first; key accounts and no Codex do not', { skip: SKIP_READER_OFF }, () => {
  c.setAccounts(() => [{ dir: '/k', authMode: 'apikey', isDefault: true }, { dir: '/b', authMode: 'chatgpt', email: 'b@x.test' }, { ...SUB, isDefault: true }]);
  assert.deepEqual(c.pick(), { kind: 'codex', provider: 'openai', dir: acct, account: 'ceo@example.test' });
  c.setAccounts(() => [{ dir: '/k', authMode: 'apikey' }]);
  assert.equal(c.pick(), null);
  c.setAccounts(() => [SUB]);
  c.setBin(() => null);
  assert.equal(c.pick(), null, 'no Codex this board can run: no reader');
  assert.equal(c.pickWithWhy().offWhy, c.WHY_NO_CODEX, 'review 3: a ChatGPT account with no Codex is told why, not left with a sentence saying ChatGPT reads');
  c.setAccounts(() => [{ dir: '/k', authMode: 'apikey' }]);
  assert.equal(c.pickWithWhy().offWhy, null, 'control: no ChatGPT account, no Codex: nothing to say about ChatGPT');
  c.setAccounts(() => [SUB]);
  c.setBin(() => fake);
});

test('order: no Claude, a ChatGPT subscription is chosen before a key account', { skip: SKIP_READER_OFF }, () => {
  keys.setAccounts(() => [{ provider: 'openai', dir: '/k', account: 'work' }]);
  try {
    assert.equal(o.currentReader().kind, 'codex');
    c.setAccounts(() => []);
    assert.equal(o.currentReader().kind, 'key', 'CONTROL: with no subscription the key reads');
  } finally { c.setAccounts(() => [SUB]); keys.setAccounts(() => []); }
});

test('consent names OpenAI, ChatGPT and the account, on the plan, with what OpenAI does with it', { skip: SKIP_READER_OFF }, () => {
  const r = o.currentReader();
  const got = o.consentFor(r);
  assert.equal(got.provider, 'OpenAI (ChatGPT, ceo@example.test)');
  assert.equal(got.uses, 'using your plan');
  assert.equal(got.keeps, c.KEEPS);
  assert.match(got.reader, /^codex:[0-9a-f]{12}$/);
  assert.notEqual(got.reader, o.readerId({ kind: 'codex', dir: acct + '-other' }), 'another account is another reader');
});

test('a PDF is refused before the consent, in words', { skip: SKIP_READER_OFF }, () => {
  assert.match(o.readerProblem('chart.pdf', o.currentReader()), /^ChatGPT cannot read a PDF/);
  assert.equal(o.readerProblem('chart.png', o.currentReader()), null);
});

test('a read: every switch is on the command line, the picture goes in, the catalog is cleared, the answer is used', { skip: SKIP_READER_OFF }, async () => {
  answer(PEOPLE);
  const got = await o.readWithModel('chart.png', PNG, { reader: o.currentReader() });
  assert.deepEqual(got.rows.map((r) => r.person), ['Avery Quill', 'Bo Linden']);
  const rec = JSON.parse(fs.readFileSync(record, 'utf8'));
  // As argv pairs, so `multi_agent` is not "found" inside `multi_agent_v2`.
  for (const f of c.DISABLED_FEATURES) assert.ok(rec.argv.some((a, i) => a === '--disable' && rec.argv[i + 1] === f), 'missing --disable ' + f);
  for (const k of c.CONFIG) assert.ok(rec.argv.includes(k), 'missing -c ' + k);
  for (const f of ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--json']) assert.ok(rec.argv.includes(f), 'missing ' + f);
  assert.equal(rec.home, acct, 'run on the account the consent named');
  assert.equal(rec.image, PNG.toString('base64'), 'the picture itself is handed to Codex');
  assert.deepEqual(rec.catalog.models.map((m) => [m.slug, m.apply_patch_tool_type, m.tool_mode]), [['m1', null, null], ['m2', null, null]]);
  // Every tool-switching field the server could set is forced off, whatever the cache said.
  for (const m of rec.catalog.models) {
    for (const [k, v] of Object.entries(c.FORCED)) assert.deepEqual(m[k], v, m.slug + ' ' + k);
    assert.equal('multi_agent_version' in m, false, m.slug);
  }
  // Spelled out here, not read from c.FORCED, so dropping a field from FORCED reds this.
  const m2 = rec.catalog.models.find((m) => m.slug === 'm2');
  assert.deepEqual([m2.experimental_supported_tools, m2.node_repl_disabled, m2.supports_search_tool, m2.include_apps_usage_instructions], [[], true, false, false]);
  assert.notEqual(rec.homeVar, process.env.HOME, 'Codex runs with a home of its own, not the person\'s');
  assert.equal(path.dirname(rec.homeVar), path.dirname(rec.imagePath), 'inside the read\'s own folder, removed afterwards');
  assert.equal(rec.catalog.models[0].context_window, 1, 'the rest of the catalog is the account\'s own');
  assert.deepEqual(rec.schema, keys.STRICT_SCHEMA);
  assert.equal(fs.existsSync(path.dirname(rec.imagePath)), false, 'the picture\'s folder is removed after the read');
  await grandchildGone();
});

test('only allowlisted variables reach Codex: no key, token, base URL or NODE_OPTIONS; the proxy is kept', { skip: SKIP_READER_OFF }, async () => {
  const NAMES = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'Openai_Api_Key', 'NODE_OPTIONS', 'ANTHROPIC_API_KEY', 'AGENT_WORKFORCE_TOKEN', 'HTTPS_PROXY'];
  const saved = Object.fromEntries(NAMES.map((k) => [k, process.env[k]]));
  for (const k of NAMES) process.env[k] = k === 'HTTPS_PROXY' ? 'http://proxy.example.test:3128' : k === 'NODE_OPTIONS' ? '--no-warnings' : 'TEST-5346';
  try {
    answer(PEOPLE);
    await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null);
    const rec = JSON.parse(fs.readFileSync(record, 'utf8'));
    assert.deepEqual(rec.inherited, ['CODEX_HOME']);
    assert.equal(rec.home, acct);
    assert.equal(rec.proxy, 'http://proxy.example.test:3128', 'the person\'s proxy is kept, or a company network cannot reach OpenAI');
  } finally {
    for (const k of NAMES) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
  await grandchildGone();
});

test('reader id: another ChatGPT account signed in to the same folder is another reader', () => {
  assert.notEqual(o.readerId({ kind: 'codex', dir: acct, account: 'a@x.test' }), o.readerId({ kind: 'codex', dir: acct, account: 'b@x.test' }));
});

test('tripwire: any tool event refuses the answer', { skip: SKIP_READER_OFF }, async () => {
  for (const type of ['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'something_new']) {
    events({ type: 'turn.started' }, { type: 'item.started', item: { id: 'i1', type } },
      { type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: JSON.stringify(PEOPLE) } });
    const got = await o.readWithModel('chart.png', PNG, { reader: o.currentReader() });
    assert.deepEqual(got.rows, [], type);
    assert.match(got.problems[0], /tried to use a tool/, type);
    await grandchildGone();
  }
});

test('no catalog in the account: refused in words, Codex never started', { skip: SKIP_READER_OFF }, async () => {
  const bare = path.join(root, 'bare');
  fs.mkdirSync(bare, { recursive: true });
  fs.rmSync(record, { force: true });
  const got = await c.read({ kind: 'codex', dir: bare }, 'p', 'image/png', PNG, null);
  assert.equal(got.ok, false);
  assert.equal(got.because, c.WHY_CATALOG);
  assert.equal(fs.existsSync(record), false);
});

test('a hung Codex ends at the timeout; a stopped read ends at once', { skip: SKIP_READER_OFF }, async () => {
  fs.writeFileSync(script, 'hang');
  /* kosmos#9527: each ending comes once the fake has started its grandchild, not after a number of ms a slow machine can
     spend starting it. The read's own timer is held here and fired by hand; it is found by its length. */
  const LIMIT = 90123;
  const started = async (reading) => {
    let over = false;
    reading.then(() => { over = true; });
    while (!fs.existsSync(gpid) && !over) await new Promise((r) => setTimeout(r, 20));
    assert.equal(over, false, 'the read ended before its Codex was running');
  };
  const realSetTimeout = global.setTimeout;
  let fire = null;
  const ctls = [new AbortController(), new AbortController()];   // both stopped at the end, so a failure leaves nothing running
  global.setTimeout = function (fn, ms, ...rest) {
    if (ms === LIMIT) fire = fn;
    return realSetTimeout(fn, ms, ...rest);
  };
  c.setTimeoutMs(LIMIT);
  try {
    const timedOut = c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, ctls[0].signal);
    await started(timedOut);
    assert.equal(typeof fire, 'function', 'the read set no timer of the length it was given');
    fire();
    assert.deepEqual(await timedOut, { ok: false, because: 'reading the file took too long' });
    await grandchildGone();
    const stopped = c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, ctls[1].signal);
    await started(stopped);
    ctls[1].abort();   // its own timer ends it too, 90 s on, in other words
    assert.deepEqual(await stopped, { ok: false, because: 'the read was stopped' });
    await grandchildGone();
  } finally { for (const x of ctls) x.abort(); c.setTimeoutMs(null); global.setTimeout = realSetTimeout; }
});

test('an answer that is not JSON, and no answer at all, are refusals', { skip: SKIP_READER_OFF }, async () => {
  events({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'Here is your chart!' } }, { type: 'turn.completed' });
  assert.match((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, /not the list asked for/);
  await grandchildGone();
  events({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: JSON.stringify(PEOPLE) } }, { type: 'turn.failed', error: { message: 'stream cut' } });
  assert.deepEqual(await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null), { ok: false, because: 'ChatGPT did not answer' }, 'a message before a failed turn is not used');
  await grandchildGone();
  events({ type: 'turn.failed', error: { message: 'Not logged in' } });
  assert.match((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, /sign-in on this computer has ended/);
  await grandchildGone();
});

test('offeredTools finds tools nested in a developer message, by name or built-in type', () => {
  const body = { input: [{ role: 'developer', tools: [{ type: 'namespace', name: 'functions', tools: [
    { type: 'function', name: 'update_plan' }, { type: 'function', name: 'request_user_input' }] }] },
  { role: 'user', content: [{ type: 'input_text', text: 'exec_command is only named here' }] }], tools: [{ type: 'web_search' }] };
  assert.deepEqual(c.offeredTools(body), ['update_plan', 'request_user_input', 'web_search']);
});

test('a Codex that is not the version Kosmos pins is not used, and the person is told why', { skip: SKIP_READER_OFF }, () => {
  c.setVersion(() => '9.9.9');
  try {
    assert.equal(o.currentReader(), null);
    assert.match(o.whyNoReader(), /Codex on this computer \(version 9\.9\.9\): Kosmos has checked only version /);
    c.setVersion(() => null);
    assert.equal(o.currentReader(), null, 'a version that cannot be read is not used either');
  } finally { c.setVersion(() => PINNED); }
  assert.equal(o.currentReader().kind, 'codex', 'CONTROL: the pinned version reads');
});

test('an account with its own instructions file (AGENTS.md or AGENTS.override.md) is not used: Codex would send it', { skip: SKIP_READER_OFF }, async () => {
  for (const f of c.INSTRUCTION_FILES) {
    fs.writeFileSync(path.join(acct, f), 'private instructions');
    try {
      assert.equal(o.currentReader(), null, f);
      assert.equal(o.whyNoReader(), combined(c.WHY_INSTRUCTIONS), f);
    } finally { fs.rmSync(path.join(acct, f)); }
  }
  assert.equal(o.currentReader().kind, 'codex', 'CONTROL: without the file it reads');
});

test('a file made after the consent is caught at the read: Codex is never started', { skip: SKIP_READER_OFF }, async () => {
  const r = o.currentReader();
  fs.writeFileSync(path.join(acct, 'AGENTS.md'), 'private instructions');
  fs.rmSync(record, { force: true });
  try {
    const got = await c.read(r, 'p', 'image/png', PNG, null);
    assert.deepEqual(got, { ok: false, because: c.WHY_INSTRUCTIONS });
    assert.equal(fs.existsSync(record), false);
  } finally { fs.rmSync(path.join(acct, 'AGENTS.md')); }
});

test('#5346 step 2: with no reader at all, the person\'s own ChatGPT account\'s reason is told (after Claude first), and Gemini\'s in one sentence', { skip: SKIP_READER_OFF }, () => {
  keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'g' }]);
  c.setVersion(() => '9.9.9');
  try {
    assert.equal(o.currentReader(), null);
    assert.match(o.whyNoReader(), /Kosmos has checked only version/, 'the Gemini reason (which says ChatGPT reads) hid why their ChatGPT did not');
    assert.match(o.whyNoReader(), /Claude reads a picture or PDF, connected in Settings, AI Models/, 'review 3: it named nothing that does read');
    assert.ok(noChatgptAfterClaude(o.whyNoReader()), o.whyNoReader());
    assert.ok(o.whyNoReader().includes(keys.OFF_SHORT.google), 'review 4: a Gemini key holder was not told Gemini is off');
    c.setVersion(() => PINNED);
    c.setAccounts(() => []);
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), keys.OFF_WHY.google, 'CONTROL: with no ChatGPT account, the Gemini reason is shown');
  } finally { keys.setAccounts(() => []); c.setVersion(() => PINNED); c.setAccounts(() => [SUB]); }
});

test('a catalog with a field this Codex does not know, or written by another Codex version, is not used', { skip: SKIP_READER_OFF }, async () => {
  const write = (cache) => fs.writeFileSync(path.join(acct, 'models_cache.json'), JSON.stringify(cache));
  try {
    write({ ...CACHE, models: [...CACHE.models, { slug: 'm3', new_tool_switch: true }] });
    assert.equal(c.deriveCatalog(acct), null);
    const got = await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null);
    assert.equal(got.because, c.WHY_CATALOG_UNKNOWN);
    assert.equal(o.currentReader(), null, 'and the reader is not offered: the reason shows before the consent box');
    assert.equal(o.whyNoReader(), combined(c.WHY_CATALOG_UNKNOWN));
    write({ ...CACHE, client_version: '9.9.9' });
    assert.equal(c.deriveCatalog(acct), null);
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), combined(c.WHY_CATALOG_VERSION));
    write(CACHE);
    assert.ok(c.deriveCatalog(acct), 'CONTROL: the known catalog is used');
  } finally { write(CACHE); }
});

test('a computer with Codex settings an administrator manages is not used', { skip: SKIP_READER_OFF }, async () => {
  const managed = path.join(root, 'etc-codex');
  fs.mkdirSync(managed, { recursive: true });
  c.setSystemConfigPaths(() => [managed]);
  try {
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), combined(c.WHY_MANAGED));
    fs.rmSync(record, { force: true });
    assert.deepEqual(await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null), { ok: false, because: c.WHY_MANAGED });
    assert.equal(fs.existsSync(record), false, 'Codex never started');
  } finally { c.setSystemConfigPaths(() => []); }
  assert.equal(o.currentReader().kind, 'codex', 'CONTROL: without it the read is offered');
});

test('a reconnect error followed by a completed turn is still an answer; one with no completed turn is not', { skip: SKIP_READER_OFF }, async () => {
  events({ type: 'error', message: 'Reconnecting... 1/5' }, { type: 'item.completed', item: { id: 'i', type: 'agent_message', text: JSON.stringify(PEOPLE) } }, { type: 'turn.completed' });
  assert.equal((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).ok, true);
  events({ type: 'error', message: 'Reconnecting... 5/5' }, { type: 'item.completed', item: { id: 'i', type: 'agent_message', text: JSON.stringify(PEOPLE) } });
  assert.equal((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).ok, false);
  await grandchildGone();
});

test('a PDF with ChatGPT and a key account goes to the key; with no key, ChatGPT is the reader and says it cannot', { skip: SKIP_READER_OFF }, () => {
  keys.setAccounts(() => [{ provider: 'openai', dir: '/k', account: 'work' }]);
  try {
    assert.equal(o.currentReader('chart.pdf').kind, 'key');
    assert.equal(o.currentReader('chart.png').kind, 'codex', 'CONTROL: a picture still goes to ChatGPT first');
    assert.equal(o.readerAndWhy('chart.pdf').reader.kind, 'key');
  } finally { keys.setAccounts(() => []); }
  const r = o.currentReader('chart.pdf');
  assert.equal(r.kind, 'codex');
  assert.match(o.readerProblem('chart.pdf', r), /^ChatGPT cannot read a PDF/);
});

test('Windows: ChatGPT is not used to read org charts, and the person is told why', async () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), combined(c.WHY_WINDOWS, 'win32'));
    fs.rmSync(record, { force: true });
    assert.deepEqual(await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null), { ok: false, because: c.WHY_WINDOWS });
    assert.equal(fs.existsSync(record), false);
  } finally { Object.defineProperty(process, 'platform', real); }
  // kosmos#8378: the control needs a host where the reader is on; the faked-Windows half above runs everywhere.
  if (!SKIP_READER_OFF) assert.equal(o.currentReader().kind, 'codex', 'CONTROL: on this platform it reads');
});

test('a Codex upgraded after the consent is caught at the read: Codex is never started', { skip: SKIP_READER_OFF }, async () => {
  const r = o.currentReader();
  c.setVersion(() => '9.9.9');
  fs.rmSync(record, { force: true });
  try {
    const got = await c.read(r, 'p', 'image/png', PNG, null);
    assert.equal(got.ok, false);
    assert.match(got.because, /version 9\.9\.9/);
    assert.equal(fs.existsSync(record), false);
  } finally { c.setVersion(() => PINNED); }
});

test('a read stopped before it starts never starts Codex', { skip: SKIP_READER_OFF }, async () => {
  const ctl = new AbortController();
  ctl.abort();
  fs.rmSync(record, { force: true });
  assert.deepEqual(await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, ctl.signal), { ok: false, because: 'the read was stopped' });
  assert.equal(fs.existsSync(record), false);
});

test('tripwire: an item with no readable type is refused too', { skip: SKIP_READER_OFF }, async () => {
  events({ type: 'item.started', item: { id: 'x' } }, { type: 'item.completed', item: { id: 'i', type: 'agent_message', text: JSON.stringify(PEOPLE) } }, { type: 'turn.completed' });
  assert.match((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, /tried to use a tool/);
  await grandchildGone();
});

test('offeredTools fails closed: a tool of a kind never seen before, in any tools list, is counted', () => {
  const body = { tools: [{ type: 'tool_search' }, {}], input: [{ role: 'developer', tools: [{ type: 'namespace', name: 'functions', tools: [{ type: 'web_fetch' }, { type: 'function', name: 'update_plan' }] }] }] };
  assert.deepEqual(c.offeredTools(body).sort(), ['tool_search', 'unknown', 'update_plan', 'web_fetch'].sort());
});

test('only PNG and JPEG are read: a GIF or WebP is refused before the consent, in words', { skip: SKIP_READER_OFF }, () => {
  const r = o.currentReader('chart.png');
  assert.match(o.readerProblem('chart.gif', r), /^ChatGPT cannot read this kind of picture/);
  assert.match(o.readerProblem('chart.webp', r), /^ChatGPT cannot read this kind of picture/);
  assert.equal(o.readerProblem('chart.jpg', r), null);
});

test('a read removes a read folder left by a board that died over 15 minutes ago, and keeps a recent one', { skip: SKIP_READER_OFF }, async () => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), c.TMP_PREFIX));
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), c.TMP_PREFIX));
  const past = (Date.now() - 16 * 60 * 1000) / 1000;
  fs.utimesSync(old, past, past);
  try {
    answer(PEOPLE);
    await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null);
    assert.equal(fs.existsSync(old), false, 'the stale folder (a chart with real names) is gone');
    assert.equal(fs.existsSync(fresh), true, 'CONTROL: a recent one, maybe another read in progress, is kept');
  } finally { fs.rmSync(old, { recursive: true, force: true }); fs.rmSync(fresh, { recursive: true, force: true }); }
  await grandchildGone();
});

test('tripwire: an event of an unknown kind (a tool call outside an item, say) is refused', { skip: SKIP_READER_OFF }, async () => {
  events({ type: 'turn.started' }, { type: 'function_call', name: 'exec_command' }, { type: 'item.completed', item: { id: 'i', type: 'agent_message', text: JSON.stringify(PEOPLE) } }, { type: 'turn.completed' });
  assert.match((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, /tried to use a tool/);
  await grandchildGone();
  answer(PEOPLE);
  assert.equal((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).ok, true, 'CONTROL: the events a real read sends pass');
  await grandchildGone();
});

/* Runs everywhere, Codex installed or not: the exact command line the capture test certified. Any change to a switch
   reds here, so the capture test (which needs the pinned Codex) is re-run before the change ships. */
test('the exact Codex command line is pinned', () => {
  const a = c.codexArgs({ dir: '/D', catalog: '/C', schema: '/S', image: '/I', prompt: 'P' });
  assert.deepEqual(a, ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '--sandbox', 'read-only', '-C', '/D',
    '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'apps', '--disable', 'browser_use',
    '--disable', 'browser_use_external', '--disable', 'browser_use_full_cdp_access', '--disable', 'computer_use',
    '--disable', 'image_generation', '--disable', 'multi_agent', '--disable', 'multi_agent_v2', '--disable', 'hooks',
    '--disable', 'memories', '--disable', 'plugins', '--disable', 'remote_plugin', '--disable', 'view_image',
    '--disable', 'in_app_browser', '--disable', 'code_mode_host', '--disable', 'tool_suggest', '--disable', 'skill_search',
    '--disable', 'goals', '--disable', 'shell_snapshot', '--disable', 'skill_mcp_dependency_install',
    '--disable', 'workspace_dependencies', '--disable', 'enable_request_compression', '--disable', 'recommended_plugins',
    '-c', 'web_search="disabled"', '-c', 'tools.view_image=false', '-c', 'agents.enabled=false', '-c', 'history.persistence="none"',
    '-c', 'skills.bundled.enabled=false', '-c', 'skills.include_instructions=false', '-c', 'include_permissions_instructions=false',
    '-c', 'include_environment_context=false', '-c', 'include_apps_instructions=false',
    '-c', 'include_collaboration_mode_instructions=false', '-c', 'project_doc_max_bytes=0',
    '-c', 'model_catalog_json="/C"', '--output-schema', '/S', '-i', '/I', '--', 'P']);
});

test('Codex exiting before any turn with its own reason: a missing sign-in is named as one', { skip: SKIP_READER_OFF }, async () => {
  fs.writeFileSync(script, 'stderr:Error: no Codex credentials were found. Run codex login to sign in.\n');
  assert.match((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, /sign-in on this computer has ended/);
  await grandchildGone();
  fs.writeFileSync(script, 'stderr:Error: something else went wrong\n');
  assert.equal((await c.read({ kind: 'codex', dir: acct }, 'p', 'image/png', PNG, null)).because, 'ChatGPT did not answer', 'CONTROL: any other reason is not called a sign-in');
  await grandchildGone();
});

test('a model catalog far past a real one is refused unread, so its size cannot stall the board', () => {
  const big = path.join(root, 'big-acct');
  fs.mkdirSync(big, { recursive: true });
  fs.writeFileSync(path.join(big, 'models_cache.json'), JSON.stringify({ ...CACHE, pad: 'x'.repeat(c.MAX_CATALOG_BYTES) }));
  assert.equal(c.deriveCatalog(big), null);
  fs.writeFileSync(path.join(big, 'models_cache.json'), JSON.stringify(CACHE));
  assert.ok(c.deriveCatalog(big), 'CONTROL: the same catalog at its real size is used');
});

test('#5346 step 2: both no-reader sentences lead with Claude, name ChatGPT only off Windows, and never say API key', () => {
  for (const [label, f] of [['NO_MODEL', o.noModelFor], ['Gemini off-reason', keys.googleOffWhyFor]]) {
    const mac = f('darwin');
    const win = f('win32');
    assert.match(mac, /^Claude (reads|can read) a picture or PDF, connected in Settings, AI Models/, label + ': Claude first');
    assert.match(win, /^Claude (reads|can read) a picture or PDF, connected in Settings, AI Models/, label + ': Claude first');
    assert.match(mac, /ChatGPT/, label + ': a Mac is told ChatGPT reads a picture');
    assert.doesNotMatch(win, /ChatGPT/, label + ': Windows is told ChatGPT reads, which it does not yet (WHY_WINDOWS)');
    for (const t of [mac, win]) {
      assert.doesNotMatch(t, /API key/i, label);
      assert.match(t, /connected with a key/, label + ': the key routes are still named');
      assert.match(t, /A CSV or Excel export works with any provider|a CSV or Excel export works with any provider/, label);
    }
  }
  assert.equal(o.NO_MODEL, o.noModelFor(process.platform), 'NO_MODEL is the sentence for this computer');
  assert.equal(keys.OFF_WHY.google, keys.googleOffWhyFor(process.platform));
});

test('#5346 step 2 review 2/3: on Windows, a ChatGPT account hears Claude first, then why ChatGPT does not read here', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'g' }]);
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), combined(c.WHY_WINDOWS, 'win32', keys.OFF_SHORT.google), 'the Windows ChatGPT reason, Gemini off, then Claude first');
    assert.match(o.whyNoReader(), /Claude reads a picture or PDF/);
    assert.ok(noChatgptAfterClaude(o.whyNoReader()), 'it said ChatGPT reads right after saying it does not here');
    keys.setAccounts(() => []);
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), combined(c.WHY_WINDOWS, 'win32'), 'CONTROL: the same with no key provider');
  } finally { Object.defineProperty(process, 'platform', real); keys.setAccounts(() => []); }
});

test('#5346 step 2 review 5: Windows with no Codex says Windows, not "install Codex"; after a failed ChatGPT read ChatGPT is not offered again', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  c.setBin(() => null);
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(c.pickWithWhy().offWhy, c.WHY_WINDOWS);
    Object.defineProperty(process, 'platform', real);
    // kosmos#8378: the off-Windows control needs a host where the reader is on; the faked-Windows half runs everywhere.
    if (!SKIP_READER_OFF) assert.equal(c.pickWithWhy().offWhy, c.WHY_NO_CODEX, 'control: off Windows, no Codex is the reason');
  } finally { Object.defineProperty(process, 'platform', real); c.setBin(() => fake); }
  assert.ok(noChatgptAfterClaude(o.noModelAfter({ kind: 'codex', dir: acct })), o.noModelAfter({ kind: 'codex', dir: acct }));
  assert.ok(o.noModelAfter({ kind: 'codex', dir: acct }).includes(c.WHY_NO_CODEX.slice(0, -tail.length)), 'the reason itself is said');
});

test('#5346 step 2 review 5: one combination written out in full (Mac, a Codex version mismatch, and a Gemini key)', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'g' }]);
  c.setVersion(() => '9.9.9');
  try {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), 'Claude reads a picture or PDF, connected in Settings, AI Models. OpenAI or Grok connected with a key can also read a PNG or JPG picture (an OpenAI key also reads a PDF).'
      + ' ChatGPT does not read org charts with the Codex on this computer (version 9.9.9): Kosmos has checked only version ' + PINNED + '.'
      + ' Gemini is not used for org charts: Google\'s terms say not to send personal information on a free Gemini key, and Kosmos cannot tell a free key from a paid one.'
      + ' A CSV or Excel export works with any provider, and so does typing the list.');
  } finally { Object.defineProperty(process, 'platform', real); keys.setAccounts(() => []); c.setVersion(() => PINNED); }
  // Windows, written out too: a ChatGPT account and a Gemini key.
  keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'g' }]);
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(o.currentReader(), null);
    assert.equal(o.whyNoReader(), 'Claude reads a picture or PDF, connected in Settings, AI Models. OpenAI or Grok connected with a key can also read a PNG or JPG picture (an OpenAI key also reads a PDF).'
      + ' ChatGPT does not read org charts on Windows yet.'
      + ' Gemini is not used for org charts: Google\'s terms say not to send personal information on a free Gemini key, and Kosmos cannot tell a free key from a paid one.'
      + ' A CSV or Excel export works with any provider, and so does typing the list.');
  } finally { Object.defineProperty(process, 'platform', real); keys.setAccounts(() => []); }
});

test('#5346 step 2 review 6: every refusal ends with ANY_PROVIDER, which currentReader takes off by value', () => {
  const whys = Object.keys(c).filter((k) => /^WHY_/.test(k) && typeof c[k] === 'string');
  assert.ok(whys.length >= 6, 'control: the scan finds the refusals: ' + whys.join(','));
  for (const k of whys) assert.ok(c[k].endsWith(' ' + c.ANY_PROVIDER), k + ' does not end with ANY_PROVIDER, so the composed reason would say it twice');
});

test('#5346 step 2 review 8: after a Claude read could not run, a refused ChatGPT here is said, not offered', { skip: SKIP_READER_OFF }, () => {
  c.setVersion(() => '9.9.9');
  try {
    const after = o.noModelAfter({ kind: 'claude' });
    assert.match(after, /Kosmos has checked only version/, after);
    assert.ok(noChatgptAfterClaude(after), after);
  } finally { c.setVersion(() => PINNED); }
  assert.equal(o.noModelAfter({ kind: 'claude' }), o.NO_MODEL, 'control: a usable ChatGPT here: the usual sentence (ChatGPT does read)');
});

test('#5346 step 2 review 13: faked Windows with a Gemini key and NO ChatGPT account is never told ChatGPT reads', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  c.setAccounts(() => []);
  keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'g' }]);
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(o.currentReader(), null);
    assert.equal(keys.OFF_WHY.google, keys.googleOffWhyFor('win32'), 'the Gemini reason is read for the platform now, not at load');
    assert.equal(o.NO_MODEL, o.noModelFor('win32'), 'NO_MODEL too');
    assert.doesNotMatch(o.whyNoReader(), /ChatGPT/, 'Windows is not told ChatGPT reads');
    assert.match(o.whyNoReader(), /Gemini/, 'CONTROL: this is the Gemini sentence');
  } finally { Object.defineProperty(process, 'platform', real); c.setAccounts(() => [SUB]); keys.setAccounts(() => []); }
});
