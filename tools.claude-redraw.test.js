'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits

/* kosmos#10779: the watch that says when a new Claude Code draws a screen Kosmos no longer reads. A real run needs a
   real Claude Code and tmux, so it is not done here; these hold everything around it, and above all that nothing but a
   full, good run is ever recorded or said as a pass. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-redraw-test-'));
process.env.AGENT_WORKFORCE_DATA = path.join(dir, 'data');
process.env.CLAUDE_REDRAW_STATE = path.join(dir, 'state');

const w = require('./tools/claude-redraw');
const standin = require('./tools/lib/claude-redraw-standin');
const { screens, TRUST } = require('./tools/lib/claude-redraw-screens');
const readers = { status: require('./engine/status'), chat: require('./engine/chat') };
const kept = (f) => fs.readFileSync(path.join(__dirname, 'test-support', 'claude-screens', f), 'utf8');

const HOUR = 3600 * 1000;
const T0 = Date.parse('2026-12-11T10:00:00Z');
const fresh = () => fs.rmSync(process.env.CLAUDE_REDRAW_STATE, { recursive: true, force: true });
const OUT = { next: '2.1.350', latest: '2.1.341', installer: '2.1.345' };
const drawn = (over = {}) => ({ id: 'question', width: 80, title: 'a question with three choices', fixture: 'question-menu', text: '❯ SCREEN question\n  ❯ 1. Red\n', came: true, pressed: null, bad: [], ...over });
const good = (v) => ({ version: v, result: 'read', screens: [drawn()] });
async function turn(over) {
  const said = [];
  const code = await w.tick({ now: T0, lookFn: async () => OUT, runFn: async (v) => good(v), sayFn: (t) => { said.push(t); return true; }, ...over });
  return { code, said, state: w.readState() };
}

test('only versions newer than the newest judged one are run, oldest first, each once', async () => {
  assert.deepEqual(w.toRun(OUT, { versions: {} }), ['2.1.341', '2.1.345', '2.1.350']);
  assert.deepEqual(w.toRun(OUT, { versions: { '2.1.345': { result: 'read' } } }), ['2.1.350']);
  assert.deepEqual(w.toRun({ ...OUT, next: '2.2.0' }, { versions: { '2.1.350': { result: 'unread' } } }), ['2.2.0'], 'by number, not by letters');
  assert.deepEqual(w.toRun(OUT, { versions: { '2.1.350': { tries: 2 } } }), ['2.1.341', '2.1.345', '2.1.350'], 'a run that never finished judged nothing');
  fresh();
  const ran = [];
  const runFn = async (v) => { ran.push(v); return good(v); };
  assert.equal((await turn({ runFn })).code, 0);
  const again = await turn({ runFn, now: T0 + HOUR });
  assert.deepEqual([ran, again.said], [['2.1.341', '2.1.345', '2.1.350'], []]);
});

test('a screen that does not read is said once, with the version, the screen, the file and the last good drawing beside it', async () => {
  fresh();
  await turn({ lookFn: async () => ({ next: '2.1.345', latest: '2.1.345', installer: '2.1.345' }) });
  const run = (v) => ({ version: v, result: 'unread', screens: [drawn({ text: '❯ SCREEN question\n  ◆ 1) Red\n', bad: ['no choices are read, so no buttons'] }), drawn({ width: 44, text: 'x', bad: ['no choices are read, so no buttons'] })] });
  const { code, said, state } = await turn({ runFn: async (v) => run(v) });
  assert.equal(code, 1);
  assert.equal(said.length, 1);
  assert.match(said[0], /Claude Code 2\.1\.350 draws 2 of 2 screens in a way Kosmos does not read \(the installer still serves 2\.1\.345\)/);
  assert.match(said[0], /a question with three choices: no choices are read, so no buttons \(80 and 44 columns\)/);
  assert.match(said[0], /2\.1\.345 beside 2\.1\.350/);
  assert.match(said[0], /\* .*❯ 1\. Red\s+\|\s+◆ 1\) Red/, 'old and new on one row, marked');
  const file = path.join(process.env.CLAUDE_REDRAW_STATE, 'captures', '2.1.350', 'question-menu-2.1.350.txt');
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.existsSync(path.join(path.dirname(file), 'question-menu-44cols-2.1.350.txt')), true);
  assert.ok(said[0].includes(path.dirname(file)));
  assert.equal(state.versions['2.1.350'].result, 'unread');
  assert.deepEqual((await turn({ now: T0 + HOUR })).said, [], 'not said again');
});

test('a run that could not finish is never a pass: tried three times, then said, and tried again later', async () => {
  for (const [name, runFn, words] of [
    ['could not run', async () => { throw new Error('no tmux here'); }, /COULD NOT RUN Claude Code 2\.1\.350.*not a pass.*no tmux here/s],
    ['a screen never came', async (v) => ({ version: v, result: 'incomplete', screens: [drawn(), drawn({ width: 44, came: false, why: 'the typed line never reached the model' })] }), /1 of 2 screens never came up.*not a pass.*never reached the model/s],
  ]) {
    fresh();
    w.writeState({ versions: { '2.1.345': { result: 'read' } } });
    const said = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await turn({ runFn, now: T0 + i * 900000 });
      assert.equal(r.code, 2, name);
      assert.equal(r.state.versions['2.1.350'].result, undefined, name);
      said.push(...r.said);
    }
    assert.equal(said.length, 1, name + ': after the third try');
    assert.match(said[0], words);
    let ran = 0;
    const count = async (v) => { ran += 1; return runFn(v); };
    assert.equal((await turn({ runFn: count, now: T0 + 3 * 900000 })).code, 2);
    assert.equal(ran, 0, 'then once an hour');
    assert.deepEqual((await turn({ runFn: count, now: T0 + 2 * HOUR })).said, []);
    assert.equal(ran, 1);
    assert.equal((await turn({ runFn: count, now: T0 + 8 * HOUR })).said.length, 1, 'and said again while it lasts');
    assert.equal((await turn({ now: T0 + 10 * HOUR })).state.versions['2.1.350'].result, 'read', 'a later good run passes it');
  }
});

test('could not look for a day is an alarm of its own, once a day, and a good look ends it', async () => {
  fresh();
  const lookFn = async () => { throw new Error('registry.npmjs.org answered 503'); };
  assert.deepEqual([(await turn({ lookFn })).code, (await turn({ lookFn, now: T0 + 23 * HOUR })).said], [2, []]);
  const late = await turn({ lookFn, now: T0 + 25 * HOUR });
  assert.match(late.said[0], /COULD NOT LOOK for 25 hours.*503/s);
  assert.deepEqual((await turn({ lookFn, now: T0 + 26 * HOUR })).said, []);
  await turn({ now: T0 + 27 * HOUR });
  assert.equal(w.readState().blindSaid, undefined);
});

test('a message that did not go is kept and sent on the next turn', async () => {
  fresh();
  const bad = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['no buttons'] })] });
  w.writeState({ versions: { '2.1.345': { result: 'read' } } });
  await turn({ runFn: bad, sayFn: () => false });
  const next = await turn({ now: T0 + 900000 });
  assert.equal(next.said.length, 1);
  assert.match(next.said[0], /2\.1\.350 draws/);
  assert.equal(next.state.unsaid, undefined);
});

test('what is out: anything that is not three versions is "could not look", not "nothing new"', async () => {
  const get = (tags, served, ok = true) => async (url) => ({ ok, status: ok ? 200 : 503, text: async () => (/npmjs/.test(url) ? tags : served) });
  assert.deepEqual(await w.look(get('{"next":"2.1.350","latest":"2.1.341","stable":"2.1.332"}', '2.1.345\n')), OUT);
  await assert.rejects(w.look(get('{"latest":"2.1.341"}', '2.1.345')), /next is not a version/);
  await assert.rejects(w.look(get('{"next":"2.1.350","latest":"2.1.341"}', '<html>')), /installer is not a version/);
  await assert.rejects(w.look(get('{}', '', false)), /answered 503/);
});

test('a download that does not match its published checksum is refused', async () => {
  const plat = `${process.platform}-${process.arch}`;
  const body = [Buffer.from('not it')];
  const get = (checksum) => async (url) => (/manifest/.test(url) ? { ok: true, json: async () => ({ platforms: { [plat]: { checksum } } }) } : { ok: true, body });
  const at = fs.mkdtempSync(path.join(dir, 'dl-'));
  await assert.rejects(w.download('2.1.350', at, get('a'.repeat(64))), /does not match its checksum/);
  await assert.rejects(w.download('2.1.350', at, get('')), /no build with a checksum/);
  const right = require('node:crypto').createHash('sha256').update('not it').digest('hex');
  assert.equal(fs.readFileSync(await w.download('2.1.350', fs.mkdtempSync(path.join(dir, 'dl-')), get(right)), 'utf8'), 'not it');
});

test('the watch of the watch: never ran, stopped, or never able to look', async () => {
  fresh();
  assert.match(w.alive(T0), /never run/);
  await turn({});
  assert.equal(w.alive(T0 + 2 * HOUR), null);
  assert.match(w.alive(T0 + 4 * HOUR), /stopped: its last turn was 4 hours ago/);
  w.writeState({ versions: {}, lastTick: T0, lastLook: T0 - 30 * HOUR });
  assert.match(w.alive(T0), /not been able to look/);
});

test('the controls hold with the real readers, and fail with readers that read nothing or everything', () => {
  assert.deepEqual(w.controls(readers), []);
  const blind = { ...readers, status: { ...readers.status, claudeQuestionMenu: () => null, claudePermissionPrompt: () => null } };
  assert.equal(w.controls(blind).length, 2);
  const q = { options: [{ n: 1, label: 'Red' }, { n: 2, label: 'Blue' }, { n: 3, label: 'Green' }], question: 'Which colour would you like for the shop sign?' };
  const p = { options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], question: 'mkdir -p .git/zz-one' };
  const sure = { chat: { permissionCard: () => ({}) }, status: { claudeQuestionMenu: () => q, claudeQuestionMenuUp: () => true, claudePermissionPrompt: () => p, claudePermissionPromptKind: () => 'wording' } };
  assert.equal(w.controls(sure).length, 2, 'a reader that always says yes is caught too');
});

test('each judge passes the kept drawing of its own screen and refuses another one', () => {
  const s = screens('/private/tmp/x/bakery-files');
  const idle = '❯ \n  ? for shortcuts\n';
  for (const v of ['2.1.345', '2.1.29x']) {
    assert.deepEqual(s.several.judge(readers, kept(`question-menu-multiquestion-${v}.txt`)), [], v);
    assert.deepEqual(s.ticks.judge(readers, kept(`question-menu-multiselect-${v}.txt`)), [], v);
  }
  assert.match(s.ticks.judge(readers, kept('question-menu-2.1.345.txt')).join(), /buttons are offered on a form one key cannot answer/);
  assert.deepEqual(TRUST.judge(readers, kept('folder-trust-2.1.345.txt')), []);
  for (const j of [s.question, s.several, s.ticks, s.command, s.create, s.longname, TRUST]) assert.notDeepEqual(j.judge(readers, idle), []);
});

test('a screen that came and read, but whose button does something else, is not a pass', () => {
  const g = { id: 'question', width: 80, came: true, text: '', pressed: { key: '2', ok: false, got: 'Green' } };
  const calm = { ...readers, status: { ...readers.status, claudeQuestionMenuUp: () => true, claudeQuestionMenu: () => ({ question: 'Which colour would you like for the shop sign?', options: [{ n: 1, label: 'Red' }, { n: 2, label: 'Blue' }, { n: 3, label: 'Green' }] }) } };
  assert.match(w.judge([g], calm)[0].bad.join(), /pressing 2 did not do what its button says \(Green\)/);
  assert.deepEqual(w.judge([{ ...g, pressed: { key: '2', ok: true } }], calm)[0].bad, []);
  assert.match(w.judge([{ ...g, pressed: null }], calm)[0].bad.join(), /no key could be chosen/);
  const { landed } = screens('/x').question;
  assert.deepEqual([landed({ text: 'colour?"="Blue"' }), landed({ text: 'colour?"="Red"' })], [true, false]);
});

test('the stand-in draws a screen only for a typed line that names it, and keeps what came back', async () => {
  const s = await standin.start({ question: ['AskUserQuestion', { a: 1 }] });
  try {
    const post = async (body) => (await fetch(`http://127.0.0.1:${s.port}/v1/messages?beta=true`, { method: 'POST', body: JSON.stringify(body) })).json();
    const tools = [{ name: 'AskUserQuestion' }];
    const line = { role: 'user', content: [{ type: 'text', text: 'SCREEN question' }] };
    assert.equal((await post({ messages: [line] })).content[0].type, 'text', 'a side request without tools');
    assert.equal((await post({ tools: [{ name: 'Bash' }], messages: [line] })).content[0].type, 'text');
    assert.deepEqual(s.asked, [{ name: 'question', tool: 'AskUserQuestion', offered: false }]);
    const drew = (await post({ tools, messages: [line, { role: 'system', content: 'a note after it' }] })).content[0];
    assert.deepEqual([drew.type, drew.input], ['tool_use', { a: 1 }]);
    assert.equal(s.results.size, 0);
    await post({ tools, messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: drew.id, is_error: true, content: 'declined' }] }] });
    assert.deepEqual(s.results.get('question'), { text: 'declined', error: true });
  } finally { await s.stop(); }
});

test('the job: every 15 minutes, its own log, and never installed into the real folder by a test', () => {
  const p = w.plist({ node: '/n', script: '/a & b/x.js', home: '/h' });
  assert.match(p, /<integer>900<\/integer>/);
  assert.match(p, /\/a &amp; b\/x\.js/);
  const was = process.env.AGENT_WORKFORCE_LAUNCH;
  delete process.env.AGENT_WORKFORCE_LAUNCH;
  try { assert.throws(() => w.install(), /under test/); } finally { if (was !== undefined) process.env.AGENT_WORKFORCE_LAUNCH = was; }
});
