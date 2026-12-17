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
process.env.CLAUDE_REDRAW_BACKUP = '';   // no second reader, except in the tests about it

const w = require('./tools/claude-redraw');
const standin = require('./tools/lib/claude-redraw-standin');
const { screens, TRUST } = require('./tools/lib/claude-redraw-screens');
const readers = { status: require('./engine/status'), chat: require('./engine/chat') };
const kept = (f) => fs.readFileSync(path.join(__dirname, 'test-support', 'claude-screens', f), 'utf8');

const HOUR = 3600 * 1000;
const T0 = Date.parse('2026-12-11T10:00:00Z');
const fresh = () => fs.rmSync(process.env.CLAUDE_REDRAW_STATE, { recursive: true, force: true });
const OUT = { next: '2.1.350', latest: '2.1.341', installer: '2.1.345' };
const KNOWN = { versions: { '2.1.341': { result: 'read' }, '2.1.345': { result: 'read' } } };   // so only 2.1.350 is left to run
const drawn = (over = {}) => ({ id: 'question', width: 80, title: 'a question with three choices', fixture: 'question-menu', text: '❯ SCREEN question\n  ❯ 1. Red\n', came: true, pressed: null, bad: [], ...over });
const good = (v) => ({ version: v, result: 'read', screens: [drawn()] });
async function turn(over) {
  const said = [];
  const code = await w.tick({ now: T0, lookFn: async () => OUT, runFn: async (v) => good(v), sayFn: (t) => { said.push(t); return true; }, ...over });
  return { code, said, state: w.readState() };
}

test('every version out that has no result of its own is run, oldest first, each once', async () => {
  assert.deepEqual(w.toRun(OUT, { versions: {} }), ['2.1.341', '2.1.345', '2.1.350']);
  const at = { seen: T0 };
  assert.deepEqual(w.toRun(OUT, { versions: { '2.1.345': { result: 'read' } } }, T0), ['2.1.341', '2.1.350']);
  assert.deepEqual(w.toRun({ ...OUT, next: '2.1.1000' }, { versions: { '2.1.341': { result: 'unread' } } }, T0), ['2.1.345', '2.1.1000'], 'by number, not by letters');
  const newer = { versions: { '2.1.345': { ...at, tries: 1 }, '2.1.350': { ...at, result: 'read' } } };
  const moved = { next: '2.1.350', latest: '2.1.350', installer: '2.1.350' };
  assert.deepEqual(w.toRun(moved, newer, T0 + HOUR), ['2.1.345'], 'a newer version that reads does not answer for an older one');
  assert.deepEqual(w.toRun(moved, newer, T0 + 80 * HOUR), [], 'nobody gets it any more');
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
  await turn({ lookFn: async () => ({ next: '2.1.345', latest: '2.1.341', installer: '2.1.345' }) });
  const run = (v) => ({ version: v, result: 'unread', screens: [drawn({ text: '❯ SCREEN question\n  ◆ 1) Red\n', bad: ['no choices are read, so no buttons'] }), drawn({ width: 44, text: 'x', bad: ['no choices are read, so no buttons'] })] });
  const { code, said, state } = await turn({ runFn: async (v) => run(v) });
  assert.equal(code, 1);
  assert.equal(said.length, 1);
  assert.match(said[0], /Claude Code 2\.1\.350 draws 2 of 2 screens in a way Kosmos does not read \(the installer serves 2\.1\.345\)/);
  assert.match(said[0], /a question with three choices: no choices are read, so no buttons \(80 and 44 columns\)/);
  assert.match(said[0], /2\.1\.345 beside 2\.1\.350/);
  const beside = fs.readFileSync(/changed rows marked \*: (\S+)/.exec(said[0])[1], 'utf8');
  assert.match(beside, /BEFORE +\| NOW\n.*❯ SCREEN question +\| ❯ SCREEN question/);
  assert.match(beside, /\* .*❯ 1\. Red\s+\|\s+◆ 1\) Red/, 'old and new on one row, marked');
  // Measured: with a drawing in it, claude-msg pasted the message and took the pasted prompt for an open one: no Enter.
  assert.doesNotMatch(said[0], /❯|◆|\d[.)] Red|────|Do you want|Esc to cancel/i, 'no drawing in the message itself');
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
    w.writeState(KNOWN);
    const said = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await turn({ runFn, now: T0 + i * 900000 });
      assert.equal(r.code, 2, name);
      assert.equal(r.state.versions['2.1.350'].result, undefined, name);
      assert.equal(r.said.length, i < 2 ? 0 : 1, `${name}: try ${i + 1}`);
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

test('a message that did not go is kept and sent an hour later', async () => {
  fresh();
  const bad = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['no buttons'] })] });
  w.writeState(KNOWN);
  await turn({ runFn: bad, sayFn: () => false });
  const next = await turn({ now: T0 + HOUR });
  assert.equal(next.said.length, 1);
  assert.match(next.said[0], /2\.1\.350 draws/);
  assert.deepEqual(next.state.unsaid, []);
});

test('what is out: no answer, or no version from the installer, is "could not look", not "nothing new"', async () => {
  const get = (tags, served, ok = true) => async (url) => ({ ok, status: ok ? 200 : 503, text: async () => (/npmjs/.test(url) ? tags : served) });
  assert.deepEqual(await w.look(get('{"next":"2.1.350","latest":"2.1.341","stable":"2.1.332"}', '2.1.345\n')), { ...OUT, odd: '' });
  assert.match((await w.look(get('{"latest":"2.1.341"}', '2.1.345'))).odd, /^next is "undefined"$/, 'a tag that went away is said');
  await assert.rejects(w.look(get('{"next":"2.1.350","latest":"2.1.341"}', '<html>')), /not a version: installer/);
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
  assert.match(w.alive(T0 + 4 * HOUR + 60000), /stopped: no turn of it has ended for 4 hours/);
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

test('kosmos#10769: the tick-several judge passes the tick buttons and refuses buttons that are not this form\'s rows', () => {
  const s = screens('/private/tmp/x/bakery-files');
  for (const f of ['question-menu-multiselect-2.1.345.txt', 'question-menu-multiselect-submit-highlighted-2.1.345.txt']) {
    assert.deepEqual(s.ticks.judge(readers, kept(f)), [], f);
  }
  const text = kept('question-menu-multiselect-2.1.345.txt');
  const real = readers.status.claudeAnswerableMenu(text);
  assert.ok(real && real.multi, 'CONTROL: the kept 2.1.345 drawing reads as a tick form, or the arms below test nothing');
  const said = (menu) => s.ticks.judge({ ...readers, status: { ...readers.status, claudeAnswerableMenu: () => menu } }, text).join(' | ');
  assert.match(said({ ...real, multi: undefined }), /one key cannot answer/, 'a form not marked as ticks would send a digit as an answer');
  assert.match(said({ ...real, options: [{ n: 1, label: 'Tick Wheat' }] }), /is not row 1's own/);
  assert.match(said({ ...real, options: [{ n: 1, label: 'Untick Rye' }] }), /does the opposite/);
  assert.match(said({ ...real, options: [{ n: 1, label: 'Rye' }] }), /not a row, Submit or Next/);
  assert.match(said({ ...real, question: 'Which colour would you like? [[ ] Rye; [ ] Wheat; [ ] Spelt]' }), /not this form's own/);
  assert.match(said({ ...real, question: 'Which breads would you like to show?' }), /no row list/);
  // Submit (review of the judge): only the walk's own button, on the last row, with the rows' own ticks.
  const ticked = kept('question-menu-multiselect-submit-highlighted-2.1.345.txt');
  const sub = readers.status.claudeAnswerableMenu(ticked);
  assert.ok(sub && sub.options.some((o) => o.submit), 'CONTROL: the kept Submit drawing offers a Submit, or the arms below test nothing');
  const saidT = (menu) => s.ticks.judge({ ...readers, status: { ...readers.status, claudeAnswerableMenu: () => menu } }, ticked).join(' | ');
  const one = sub.options.find((o) => o.submit);
  assert.match(saidT({ ...sub, options: [{ ...one, submit: undefined }] }), /not marked for the walk/);
  assert.match(saidT({ ...sub, options: [{ ...one, n: 2 }] }), /not the form's last row/);
  assert.match(saidT({ ...sub, options: [{ ...one, label: 'Submit: Rye; Wheat' }] }), /but the rows show/);
  // Two rows ticked, as the reader joins them ('; '): passes. Built from the kept drawing with Wheat's box ticked too.
  const two = ticked.replace(/\[ \] Wheat/, '[✔] Wheat');
  const subTwo = readers.status.claudeAnswerableMenu(two);
  assert.ok(subTwo && subTwo.options.some((o) => o.submit && o.label === 'Submit: Rye; Wheat'), 'CONTROL: two ticks read as one Submit: ' + JSON.stringify(subTwo && subTwo.options));
  assert.deepEqual(s.ticks.judge(readers, two), [], 'a real two-tick Submit is refused by the judge');
  assert.match(said({ ...real, options: [{ n: real.count, label: 'Submit: Rye', submit: true }] }), /nothing ticked/);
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

test('a run that dies, is cut off, or cannot keep its drawings is said too, and never passes', async () => {
  fresh();
  w.writeState(KNOWN);
  for (let i = 0; i < 3; i += 1) {   // killed during the run: the turn never comes back
    const state = w.readState();
    state.versions['2.1.350'] = { ...state.versions['2.1.350'], tries: i + 1, tried: T0 + i * 900000, running: true, seen: T0 };
    w.writeState(state);
  }
  const cut = await turn({ now: T0 + 3 * 900000 });
  assert.equal(cut.said.length, 1);
  assert.match(cut.said[0], /COULD NOT RUN Claude Code 2\.1\.350.*not a pass.*cut off/s);

  fresh();
  w.writeState(KNOWN);
  fs.writeFileSync(path.join(process.env.CLAUDE_REDRAW_STATE, 'captures'), 'a file where the folder should be');
  const said = [];
  for (let i = 0; i < 3; i += 1) said.push(...(await turn({ now: T0 + i * 900000 })).said);
  assert.equal(said.length, 1, 'a good run whose drawings cannot be kept');
  assert.match(said[0], /not a pass/);
  assert.equal(w.readState().versions['2.1.350'].result, undefined);
});

test('a message is on disk before it is sent, and one nobody got is reported by the other job', async () => {
  fresh();
  w.writeState(KNOWN);
  const bad = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['no buttons'] })] });
  let onDisk = null;
  await assert.rejects(turn({ runFn: bad, sayFn: () => { onDisk = w.readState(); throw new Error('killed while sending'); } }), /killed while sending/);
  assert.equal(onDisk.unsaid.length, 1);
  assert.equal(onDisk.versions['2.1.350'].result, 'unread', 'the result and its message are one write');
  assert.equal((await turn({ sayFn: () => false, now: T0 + HOUR })).code, 2, 'a turn with something unsaid is not a good one');
  await turn({ sayFn: () => false, now: T0 + 4 * HOUR });
  assert.match(w.alive(T0 + 4 * HOUR), /could not send for 4 hours: Claude Code 2\.1\.350 draws/);
  assert.equal((await turn({ now: T0 + 5 * HOUR })).said.length, 1);
  assert.equal(w.alive(T0 + 5 * HOUR), null);
});

test('a damaged memory is kept aside and said, not taken for an empty one', async () => {
  fresh();
  w.writeState(KNOWN);
  fs.writeFileSync(path.join(process.env.CLAUDE_REDRAW_STATE, 'state.json'), '{"versions":{"2.1.3');
  const { said } = await turn({});
  assert.match(said[0], /memory was damaged/);
  assert.equal(fs.readFileSync(path.join(process.env.CLAUDE_REDRAW_STATE, 'state.json.damaged'), 'utf8'), '{"versions":{"2.1.3');
});

test('a pass needs every screen at every width: up once, read, and pressed right', () => {
  const ids = ['trust', ...Object.keys(screens('/x'))];
  const all = () => w.WIDTHS.flatMap((width) => ids.map((id) => ({ id, width, came: true, bad: [] })));
  assert.equal(w.verdict(all()), 'read');
  assert.equal(w.verdict([]), 'incomplete');
  assert.equal(w.verdict(all().slice(1)), 'incomplete');
  assert.equal(w.verdict([...all().slice(1), all()[1]]), 'incomplete', 'one twice does not stand in for one missing');
  for (let i = 0; i < all().length; i += 1) {
    const a = all(); a[i].came = false;
    const b = all(); b[i].bad = ['no choices'];
    assert.deepEqual([w.verdict(a), w.verdict(b)], ['incomplete', 'unread'], a[i].id + a[i].width);
  }
});

test('a screen is called unread only when two goes agree', () => {
  const r = (bad, came = true) => [{ id: 'question', width: 80, came, bad }];
  assert.deepEqual(w.both(r(['a']), r(['b']))[0].bad, ['b']);
  assert.deepEqual(w.both(r(['a']), r([]))[0], r([])[0]);
  assert.deepEqual(w.both(r(['a']), r([], false))[0].came, false);
  const odd = w.both(r([]), r(['slow']))[0];
  assert.deepEqual([odd.bad, odd.came], [[], false], 'bad only the second time: not known, so no pass either');
});

test('a job has no $TMUX and the message still goes; a pasted one is not pasted twice', { skip: process.platform === 'win32' ? 'it sends through a #!/bin/sh stub run by its shebang line' : false }, () => {
  const out = path.join(dir, 'sent');
  const stub = path.join(dir, 'msg.sh');
  const was = { TMUX: process.env.TMUX, CMD: process.env.CLAUDE_REDRAW_MSG_CMD };
  const write = (end) => fs.writeFileSync(stub, `#!/bin/sh\n[ -n "$TMUX" ] || exit 3\necho "$TMUX" > '${out}'; cat >> '${out}'; echo "to $*" >> '${out}'; : >> '${out}'\nexit ${end}\n`, { mode: 0o755 });
  try {
    delete process.env.TMUX;
    process.env.CLAUDE_REDRAW_MSG_CMD = stub;
    write(0);
    assert.equal(w.say('a', 'second:0.0'), true);
    assert.match(fs.readFileSync(out, 'utf8'), /^to second:0\.0 -$/m, 'it went to somebody else');
    assert.equal(w.say('a screen changed'), true);
    assert.match(fs.readFileSync(out, 'utf8'), /\/default,0,0\nclaude-redraw \(automated, kosmos#10779\): a screen changed/);
    write(7);
    assert.equal(w.say('x'), true);
    write(8);
    assert.equal(w.say('x'), false);
  } finally {
    if (was.TMUX === undefined) delete process.env.TMUX; else process.env.TMUX = was.TMUX;
    if (was.CMD === undefined) delete process.env.CLAUDE_REDRAW_MSG_CMD; else process.env.CLAUDE_REDRAW_MSG_CMD = was.CMD;
  }
});

test('one run at a time, and a dead one blocks nobody and leaves nothing behind', { skip: process.platform === 'win32' ? 'the watch runs on a Mac; it asks for the owner of a folder' : false }, () => {
  fresh();
  const free = w.lock();
  assert.equal(typeof free, 'function');
  assert.equal(w.lock(), null);
  free();
  const lock = path.join(process.env.CLAUDE_REDRAW_STATE, 'lock');
  fs.writeFileSync(lock, '99999999');   // above any pid
  const again = w.lock();
  assert.equal(typeof again, 'function');
  again();
  assert.equal(fs.existsSync(lock), false);
  const mine = w.lock();
  fs.writeFileSync(lock, '1');          // taken over by another run
  mine();
  assert.equal(fs.existsSync(lock), true, 'a run never removes a lock that is not its own');
  fs.rmSync(lock);
  const root = fs.mkdtempSync(path.join(dir, 'root-'));
  fs.mkdirSync(path.join(root, 'claude-redraw-cccccc'));
  assert.deepEqual(w.sweep(Date.now(), root), [], 'a run that has just made its folder');
  assert.deepEqual(w.sweep(Date.now() + 120000, root), ['claude-redraw-cccccc']);
  const theirs = path.join(root, 'claude-redraw-review');   // six letters after the name, and not ours
  fs.mkdirSync(theirs);
  fs.writeFileSync(path.join(theirs, 'notes'), 'kept');
  assert.deepEqual(w.sweep(Date.now() + 24 * HOUR, root), []);
  assert.equal(fs.readFileSync(path.join(theirs, 'notes'), 'utf8'), 'kept');
  fs.rmSync(theirs, { recursive: true });
  for (const [n, pid] of [['claude-redraw-aaaaaa', '99999999'], ['claude-redraw-bbbbbb', String(process.pid)], ['claude-redraw-test-x', '99999999']]) { fs.mkdirSync(path.join(root, n)); fs.writeFileSync(path.join(root, n, 'pid'), pid); }
  assert.deepEqual(w.sweep(Date.now(), root), ['claude-redraw-aaaaaa']);
  assert.deepEqual(fs.readdirSync(root).sort(), ['claude-redraw-bbbbbb', 'claude-redraw-test-x']);
  assert.deepEqual(w.sweep(Date.now() + 4 * HOUR, root), ['claude-redraw-bbbbbb'], 'no run lasts that long');
});

test('a program that Anthropic did not sign is never run', { skip: process.platform !== 'darwin' ? 'macOS signatures' : false }, () => {
  const own = path.join(dir, 'claude');
  fs.writeFileSync(own, '#!/bin/sh\necho 2.1.350\n', { mode: 0o755 });
  assert.throws(() => w.signed(own), /not signed by Anthropic/);
  assert.throws(() => w.signed('/bin/ls'), /not signed by Anthropic/, 'signed, by somebody else');
});

const TMUX = ['/opt/homebrew/bin/tmux', '/usr/bin/tmux', '/usr/local/bin/tmux'].find((f) => fs.existsSync(f));
test('clearing a run ends what it started', { skip: !TMUX || process.platform === 'win32' ? 'no tmux here' : false }, async () => {
  const { execFileSync } = require('node:child_process');
  const at = fs.mkdtempSync('/tmp/cr-');       // short: a socket path has a limit
  const env = { ...process.env };
  delete env.TMUX;
  const pid = Number(execFileSync(TMUX, ['-S', path.join(at, 't44'), '-f', '/dev/null', 'new-session', '-d', '-P', '-F', '#{pane_pid}', '/bin/sleep', '60'], { env, encoding: 'utf8' }));
  assert.doesNotThrow(() => process.kill(pid, 0));
  w.clear(at);
  let left = true;
  for (let i = 0; i < 100 && left; i += 1) { try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 50)); } catch { left = false; } }
  assert.deepEqual([left, fs.existsSync(at)], [false, false]);
});

test('the drawing to put beside a new one is the newest that read, whatever was run last', () => {
  fresh();
  const state = { versions: {} };
  for (const v of ['2.1.345', '2.1.337']) w.keep(good(v), state);
  assert.equal(state.reads['question-80'], '2.1.345');
});

test('a tag of another form hides nothing: the others are run, and it is said once', async () => {
  const get = (next, served = '2.1.345') => async (url) => ({ ok: true, text: async () => (String(url).endsWith('/latest') ? served : JSON.stringify({ next, latest: '2.1.341' })) });
  const out = await w.look(get('2.2.0-beta.1'));
  assert.match(out.odd, /next is "2\.2\.0-beta\.1"/);
  assert.deepEqual(w.toRun(out, {}, T0), ['2.1.341', '2.1.345']);
  assert.equal((await w.look(get('2.1.350'))).odd, '');
  await assert.rejects(w.look(get('2.1.350', '<html>')), /not a version: installer/);
  fresh();
  const first = await turn({ lookFn: async () => out });
  assert.equal(first.said.length, 1);
  assert.match(first.said[0], /2\.2\.0-beta\.1.*nobody checks that one/);
  assert.equal(first.state.versions['2.1.341'].result, 'read');
  assert.deepEqual((await turn({ lookFn: async () => out, now: T0 + HOUR })).said, []);
});

test('a version that never works is neither downloaded all day nor said all day', async () => {
  fresh();
  w.writeState(KNOWN);
  let runs = 0;
  let said = 0;
  for (let at = T0; at < T0 + 7 * 24 * HOUR; at += 900000) said += (await turn({ now: at, runFn: async () => { runs += 1; throw new Error('no screen'); } })).said.length;
  assert.ok(runs >= 14 && runs <= 24, `${runs} runs in a week`);
  assert.ok(said >= 6 && said <= 12, `${said} messages in a week`);
});

test('a reader that falls over a drawing is a screen that does not read, and a try that came to nothing takes no drawing away', () => {
  const [one] = w.judge([{ id: 'question', width: 80, text: 'x', came: true, pressed: null }], { status: {}, chat: {} });
  assert.match(one.bad[0], /the reader fell over it/);
  fresh();
  const state = { versions: {} };
  w.keep(good('2.1.345'), state);
  w.keep({ ...good('2.1.350'), result: 'incomplete' }, state);
  assert.equal(state.reads['question-80'], '2.1.345');
});

test('asking whether the watch lives changes nothing it remembers', () => {
  fresh();
  w.writeState(KNOWN);
  const file = path.join(process.env.CLAUDE_REDRAW_STATE, 'state.json');
  fs.writeFileSync(file, '{"versions":');
  assert.match(w.alive(T0), /damaged memory/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"versions":');
});

test('a new watch whose first look failed is not called blind, and turns that begin and never end are not called alive', async () => {
  fresh();
  const lookFn = async () => { throw new Error('no network'); };
  await turn({ lookFn });
  assert.equal(w.alive(T0), null);
  for (let h = 1; h <= 28; h += 1) await turn({ lookFn, now: T0 + h * HOUR });
  assert.match(w.alive(T0 + 28 * HOUR), /not been able to look for over a day/);
  fresh();
  w.writeState({ versions: {}, firstTick: T0, lastLook: T0 + 4 * HOUR, lastTick: T0 + 4 * HOUR });   // each turn died after it wrote that it began
  assert.match(w.alive(T0 + 4 * HOUR), /no turn of it has ended for 4 hours/);
});

test('the job reads with today\'s main, not with the checkout it runs from', { skip: process.platform === 'win32' ? 'the watch runs on a Mac; it unpacks with /usr/bin/tar' : false }, () => {
  const { execFileSync } = require('node:child_process');
  const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const up = fs.mkdtempSync(path.join(dir, 'up-'));
  const write = (n) => { fs.mkdirSync(path.join(up, 'engine'), { recursive: true }); for (const f of ['status', 'chat']) fs.writeFileSync(path.join(up, 'engine', f + '.js'), `module.exports = { n: ${n} };\n`); fs.writeFileSync(path.join(up, 'package.json'), '{}\n'); git(up, 'add', '.'); git(up, 'commit', '-qm', 'n' + n); };
  git(up, 'init', '-q', '-b', 'main');
  write(1);
  const here = path.join(dir, 'behind');
  git(dir, 'clone', '-q', up, here);
  write(2);
  const run = fs.mkdtempSync(path.join(dir, 'run-'));
  const r = w.mainReaders(run, here);
  assert.deepEqual([r.status.n, r.chat.n, r.commit], [2, 2, git(up, 'rev-parse', 'HEAD').slice(0, 10)]);
  assert.match(fs.readFileSync(path.join(here, 'engine', 'status.js'), 'utf8'), /n: 1/, 'the checkout itself is not changed');
  fs.renameSync(up, up + '-gone');
  assert.throws(() => w.mainReaders(fs.mkdtempSync(path.join(dir, 'run-')), here), 'main that cannot be fetched is no run, not a run with old readers');
});

test('the readers of a commit of this repo load and read from the unpacked folder alone', { skip: process.platform === 'win32' ? 'the watch runs on a Mac; it unpacks with /usr/bin/tar' : false }, () => {
  const run = fs.mkdtempSync(path.join(dir, 'real-'));
  const r = w.mainReaders(run, __dirname, 'HEAD');
  assert.deepEqual(w.controls(r), []);
  const from = Object.keys(require.cache).filter((f) => f.startsWith(fs.realpathSync(run)));
  assert.ok(from.some((f) => f.endsWith(path.join('engine', 'status.js'))) && from.length > 5, 'CONTROL: they are the unpacked ones');
});

test('a version announced before it can be downloaded is waited for, and said when it never comes', async () => {
  fresh();
  w.writeState(KNOWN);
  const get = async () => ({ ok: false, status: 404 });
  const runFn = (v) => w.download(v, dir, get);
  const said = [];
  for (let at = T0; at < T0 + 5 * HOUR; at += 900000) said.push(...(await turn({ now: at, runFn })).said);
  assert.deepEqual(said, []);
  for (let at = T0 + 5 * HOUR; at < T0 + 8 * HOUR; at += 900000) said.push(...(await turn({ now: at, runFn })).said);
  assert.equal(said.length, 1);
  assert.match(said[0], /COULD NOT RUN Claude Code 2\.1\.350.*no build list/s);
  fresh();
  w.writeState(KNOWN);
  const broken = [];
  for (let i = 0; i < 3; i += 1) broken.push(...(await turn({ now: T0 + i * 900000, runFn: (v) => w.download(v, dir, async () => ({ ok: false, status: 500 })) })).said);
  assert.equal(broken.length, 1, 'CONTROL: any other answer counts at once');
});

test('a run by hand leaves a damaged memory for the job to say', () => {
  fresh();
  w.writeState(KNOWN);
  const file = path.join(process.env.CLAUDE_REDRAW_STATE, 'state.json');
  fs.writeFileSync(file, '{bad');
  assert.deepEqual(w.readState({ look: true }), { versions: {} });
  assert.equal(fs.readFileSync(file, 'utf8'), '{bad');
  assert.equal(w.readState().unsaid.length, 1);
});

test('a message that does not go is not pasted again and again', async () => {
  fresh();
  w.writeState(KNOWN);
  let tries = 0;
  const bad = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['no buttons'] })] });
  for (let at = T0; at < T0 + 24 * HOUR; at += 900000) await turn({ now: at, runFn: bad, sayFn: () => { tries += 1; return false; } });
  assert.equal(tries, 4, 'now, after 1 and 2 hours, then 12 hours on');
  assert.match(w.alive(T0 + 24 * HOUR), /could not send/);
  assert.equal((await turn({ now: T0 + 30 * HOUR })).said.length, 1);
  assert.equal(w.alive(T0 + 30 * HOUR), null);
});

test('an old message that will not go holds up no new one, and one that pasted nothing is tried every turn', async () => {
  fresh();
  w.writeState({ ...KNOWN, unsaid: [{ at: T0 - HOUR, text: 'old' }] });
  const bad = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['no buttons'] })] });
  const tried = [];
  await turn({ runFn: bad, sayFn: (t) => { tried.push(t.split(' ')[0]); return t === 'old' ? false : true; } });
  assert.deepEqual(tried, ['old', 'Claude'], 'the new one went in the same turn');
  assert.deepEqual(w.readState().unsaid.map((m) => m.text), ['old']);
  fresh();
  w.writeState(KNOWN);
  let tries = 0;
  for (let i = 0; i < 4; i += 1) await turn({ now: T0 + i * 900000, runFn: bad, sayFn: () => { tries += 1; return null; } });
  assert.equal(tries, 7, 'once in the turn that found it, then at the start and the end of each');
  w.writeState({ ...w.readState(), unsaid: [{ at: T0 - 5 * HOUR, text: 'old' }, { at: T0, text: 'Claude Code 9 draws' }] });
  assert.match(w.alive(T0 + HOUR), /2 messages nobody has answered or it could not send for 6 hours: old \| Claude Code 9 draws/);
});

test('what the message tool answers decides when it is tried again', { skip: process.platform === 'win32' ? 'a shell script' : false }, () => {
  const cmd = path.join(dir, 'msg');
  const was = process.env.CLAUDE_REDRAW_MSG_CMD;
  process.env.CLAUDE_REDRAW_MSG_CMD = cmd;
  try {
    for (const [code, want] of [[0, true], [7, true], [1, null], [2, null], [3, null], [5, null], [6, null], [9, null], [4, false], [8, false]]) {
      fs.writeFileSync(cmd, `#!/bin/sh\ncat > /dev/null\nexit ${code}\n`, { mode: 0o755 });
      assert.equal(w.say('hello'), want, 'exit ' + code);
    }
    process.env.CLAUDE_REDRAW_MSG_CMD = path.join(dir, 'not-there');
    assert.equal(w.say('hello'), null);
  } finally { if (was === undefined) delete process.env.CLAUDE_REDRAW_MSG_CMD; else process.env.CLAUDE_REDRAW_MSG_CMD = was; }
});

test('a version withdrawn before anybody could get it is not said', async () => {
  fresh();
  w.writeState(KNOWN);
  const runFn = (v) => w.download(v, dir, async () => ({ ok: false, status: 404 }));
  await turn({ runFn });
  const said = [];
  for (let at = T0 + HOUR; at < T0 + 80 * HOUR; at += 900000) said.push(...(await turn({ now: at, runFn, lookFn: async () => ({ next: '2.1.345', latest: '2.1.341', installer: '2.1.345' }) })).said);
  assert.deepEqual(said, []);
});

test('review 10: --check-alive says the same problem every 6 hours at most, a new one at once, and one that did not go again', () => {
  fresh();
  const said = [];
  const ask = (h, goes = true) => w.checkAlive({ now: T0 + h * HOUR, sayFn: (t) => { said.push(t); return goes; }, noticeFn: () => false });
  assert.match(ask(0, false), /never run/);
  ask(1);
  assert.equal(said.length, 2, 'the one that did not go was not tried again');
  for (const h of [2, 3, 6]) assert.match(ask(h), /never run/, 'the caller still hears it');
  assert.equal(said.length, 2, 'said every hour');
  ask(7);
  assert.equal(said.length, 3, 'never said again');
  w.writeState({ versions: {}, lastTick: T0, lastLook: T0, lastDone: T0 });
  ask(8);
  assert.match(said[3], /stopped: no turn of it has ended for 8 hours/, 'another problem waits for nothing');
  ask(9);
  assert.equal(said.length, 4, 'one hour more is not another problem');
  w.writeState({ versions: {}, lastTick: T0 + 10 * HOUR, lastLook: T0 + 10 * HOUR, lastDone: T0 + 10 * HOUR });
  assert.equal(ask(10), null);
  ask(14);
  assert.equal(said.length, 5, 'after it was well, the same problem is new');
});

test('review 10: a program without the signature is never started, and its run leaves nothing', { skip: process.platform !== 'darwin' }, async () => {
  const ran = path.join(dir, 'it-ran');
  const bin = path.join(dir, 'unsigned-claude');
  fs.writeFileSync(bin, '#!/bin/sh\necho x > "' + ran + '"\necho 2.1.350\n', { mode: 0o755 });
  const runs = () => fs.readdirSync('/private/tmp').filter((n) => /^claude-redraw-\w{6}$/.test(n));
  const before = runs();
  await assert.rejects(w.runVersion('2.1.350', { binary: bin, readersIn: () => readers }), /not signed by Anthropic, so it was not run/);
  assert.equal(fs.existsSync(ran), false, 'it was started');
  assert.deepEqual(runs().filter((n) => !before.includes(n)), [], 'its folder is left');
  // CONTROL: started by hand, the stub does leave its mark.
  require('node:child_process').execFileSync(bin);
  assert.equal(fs.existsSync(ran), true);
});

test('kosmos#10769: the several-question judge passes the open tab\'s own buttons and refuses any that could answer the wrong tab', () => {
  const s = screens('/private/tmp/x/bakery-files');
  const t = kept('question-menu-multiquestion-2.1.345.txt');
  assert.deepEqual(s.several.judge(readers, t), [], 'the 2.1.345 form: Red and Blue for the Sign colour tab');
  assert.deepEqual(s.several.judge(readers, kept('question-menu-multiquestion-2.1.29x.txt')), [], 'an older layout with no buttons is still safe');
  const real = readers.status.claudeAnswerableMenu(t);
  const fake = (m) => ({ ...readers, status: { ...readers.status, claudeAnswerableMenu: () => m } });
  assert.match(s.several.judge(fake({ ...real, many: false }), t).join(), /as if the form held one question/);
  assert.match(s.several.judge(fake({ ...real, options: [{ n: 1, label: 'Friday' }, { n: 2, label: 'Saturday' }] }), t).join(), /choices read as/);
  assert.match(s.several.judge(fake({ ...real, question: 'Which colour would you like for the sign?' }), t).join(), /no tab header/);
  assert.match(s.several.judge(fake({ ...real, question: 'Which day would you like to open? [Ask Sign colour Opening day Submit]' }), t).join(), /open tab's question reads as/);
  const submit = s.several.judge(readers, kept('question-menu-multiquestion-review-2.1.345.txt'));
  assert.match(submit.join(), /choices read as/, 'the Submit step is refused for its choices');
  assert.match(submit.join(), /open tab's question reads as/, 'and for its question, which is not the colour question');
});

/* Two readers: run `fn` with a second one named. `said` holds [hour, reader, text]; a reader answers with the command its
   text names. */
async function withBackup(fn) {
  process.env.CLAUDE_REDRAW_BACKUP = 'second:0.0';
  fresh();
  const said = [];
  const to2 = () => said.filter((x) => x[1] === 'second:0.0').length;
  const heard = (h, goes) => (t, to) => { said.push([h, to || 'first', t]); return typeof goes === 'function' ? goes(to) : goes; };
  const at = (h, goes = true) => w.tick({ now: T0 + h * HOUR, lookFn: async () => ({ ...OUT, next: '2.1.345' }), runFn: async (v) => good(v), sayFn: heard(h, goes) });
  const put = (h, ...texts) => w.writeState({ ...w.readState(), ...KNOWN, unsaid: texts.map((text) => ({ at: T0 + h * HOUR, text })) });
  const answer = (text) => w.noteSeen(/ --seen ([0-9a-f]{6})$/.exec(text)[1]);
  try { await fn({ said, to2, at, put, answer, heard }); } finally { process.env.CLAUDE_REDRAW_BACKUP = ''; }
}

test('a message nobody answered for an hour goes to the second reader, once; an answered one does not', () => withBackup(async ({ said, to2, at, put, answer }) => {
  put(0, 'screen A changed');
  await at(0);
  assert.equal(said.length, 1);
  assert.match(said[0][2], /^screen A changed\n\nRead it\? .* second:0\.0 .* --seen [0-9a-f]{6}$/s, 'how to answer is said');
  await at(0.5);
  assert.equal(said.length, 1, 'too early');
  await at(1);
  assert.equal(said[1][1], 'second:0.0');
  assert.match(said[1][2], /^\S+ has not answered this, or could not be reached, so it comes to you\. screen A changed\n\nRead it\? node .* --seen [0-9a-f]{6}$/);
  await at(2);
  assert.equal(said.length, 2, 'passed on twice');
  put(3, 'screen B changed');
  await at(3);
  answer(said[2][2]);
  await at(5);
  assert.equal(said.length, 3, 'an answered message was passed on');
  // The first reader cannot be reached at all: the second gets it, and the first still does once it can be.
  put(6, 'screen C changed');
  for (const h of [6, 7, 8]) await at(h, (to) => (to ? true : null));
  assert.equal(to2(), 2, JSON.stringify(said));
  await at(9);
  await at(11);
  assert.equal(to2(), 2, 'passed on once more after it arrived');
  assert.deepEqual(w.readState().unsaid, []);
}));

test('an answer ends its own message only, whoever gave it', () => withBackup(async ({ said, to2, at, put, answer }) => {
  put(0, 'screen A changed', 'screen B changed');
  let n = 0;
  await at(0, () => (n += 1) === 1);                       // A arrived; of B nobody knows
  answer(said[0][2]);
  await at(1.1);
  assert.ok(said.slice(2).some((x) => /screen B/.test(x[2])), 'the answer to A took B with it');
  assert.ok(!said.slice(2).some((x) => /screen A/.test(x[2])), 'A was answered');
  fresh();
  said.length = 0;
  put(0, 'screen C changed');
  for (const h of [0, 1]) await at(h, (to) => (to ? true : null));
  assert.equal(to2(), 1);
  answer(said.find((x) => x[1] === 'second:0.0')[2]);      // the second reader's answer
  said.length = 0;
  await at(2);
  assert.deepEqual([said, w.readState().unsaid, w.alive(T0 + 2 * HOUR)], [[], [], null]);
}));

test('a try that may have arrived: answered, it is over; unanswered, neither reader is asked every hour without end', () => withBackup(async ({ said, to2, at, put, answer }) => {
  put(0, 'screen A changed');
  await at(0, false);
  answer(said[0][2]);
  for (const h of [1, 2, 14]) await at(h, false);
  assert.equal(said.length, 1, 'an answered one was sent again or passed on');
  fresh();
  said.length = 0;
  put(0, 'screen A changed');
  for (let h = 0; h <= 48; h += 1) await at(h, false);
  assert.ok(to2() > 0 && to2() <= 7 && said.length - to2() <= 7, JSON.stringify(said.map((x) => x.slice(0, 2))));
}));

test('the hour counts from when the message went, also after a long run, and an answer during the turn counts', () => withBackup(async ({ said, to2, answer, heard }) => {
  const look = { lookFn: async () => OUT };
  const unread = async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['x'] })] });
  const now = Date.now() - 59 * 60000;                     // a turn that began 59 minutes ago and sends now
  w.writeState({ versions: { ...KNOWN.versions } });
  const real = Date.now;
  let ahead = -59 * 60000;
  Date.now = () => real() + ahead;
  try { await w.tick({ now, ...look, runFn: async (v) => { ahead = 0; return unread(v); }, sayFn: heard(0, true) }); } finally { Date.now = real; }
  await w.tick({ now: Date.now() + 60000, ...look, sayFn: heard(1, true) });
  assert.equal(to2(), 0, 'passed on a minute after it went');
  // Answered while another version is being run: the same turn's last sending knows it.
  fresh();
  said.length = 0;
  w.writeState({ versions: { ...KNOWN.versions }, open: [{ id: 'abcdef', at: now, tried: now, text: 'screen A changed' }] });
  await w.tick({ now: Date.now(), ...look, runFn: async (v) => { answer('x --seen abcdef'); return good(v); }, sayFn: heard(0, (to) => (to ? null : true)) });
  assert.deepEqual([to2(), w.readState().open], [1, []]);
}));

test('the answer command itself ends the wait, and refuses to run without an id', () => withBackup(async ({ said, at }) => {
  const run = (...a) => require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'tools', 'claude-redraw.js'), '--seen', ...a], { encoding: 'utf8', timeout: 60000 });
  w.writeState({ ...KNOWN, open: [{ id: 'abcdef', at: T0, text: 'screen A changed' }] });
  assert.equal(run().status, 2);
  const r = run('abcdef');
  assert.equal(r.status, 0, r.stderr);
  await at(2);
  assert.deepEqual([said, w.readState().open], [[], []]);
}));

test('--check-alive: the second reader hears of a dead watch after an hour without an answer', () => withBackup(async ({ said, to2, answer, heard }) => {
  const ask = (h, goes = true) => w.checkAlive({ now: T0 + h * HOUR, sayFn: heard(h, goes), noticeFn: () => false });
  ask(0);
  ask(0.5);
  assert.equal(said.length, 1, 'too early');
  for (const h of [1, 2, 3]) ask(h);
  assert.deepEqual(said.map((x) => x[1]), ['first', 'second:0.0']);
  for (const x of said) assert.match(x[2], /Read it\?.* --seen [0-9a-f]{6}$/s, 'how to answer is said');
  ask(6);
  answer(said[2][2]);
  ask(7);
  assert.equal(said.length, 3, 'an answered one was passed on');
  said.length = 0;
  ask(12);
  for (const h of [13, 14, 15, 16, 17]) ask(h, false);
  assert.equal(to2(), 2, 'an uncertain try was repeated every hour');
}));

test('a turn killed while it sends keeps the id its text named', () => withBackup(async ({ said, at, put, answer }) => {
  const dies = () => { throw new Error('killed'); };
  put(0, 'screen A changed');                                // without an id, as an older version wrote it
  await assert.rejects(at(0, dies), /killed/);
  answer(said[0][2]);
  await at(2);
  assert.equal(said.length, 1, 'the answer did not count');
  fresh();
  said.length = 0;
  w.writeState({ versions: { ...KNOWN.versions } });
  const look = { lookFn: async () => OUT, runFn: async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['x'] })] }) };
  await assert.rejects(w.tick({ now: T0, ...look, sayFn: (t) => { said.push([0, 'first', t]); dies(); } }), /killed/);
  answer(said[0][2]);
  await w.tick({ now: T0 + 2 * HOUR, ...look, sayFn: (t) => { said.push([2, 'x', t]); return true; } });
  assert.equal(said.length, 1);
}));

test('--check-alive: what an older version said, without an id, is not passed on', () => withBackup(async ({ said, heard }) => {
  const ask = (h) => w.checkAlive({ now: T0 + h * HOUR, sayFn: heard(h, true), noticeFn: () => false });
  ask(0);
  const file = path.join(process.env.CLAUDE_REDRAW_STATE, 'alive-said.json');
  const { id, ...old } = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(id);
  fs.writeFileSync(file, JSON.stringify(old));
  ask(1);
  assert.equal(said.length, 1);
}));

test('--check-alive: told to the second reader at once when nobody else could be, and it speaks of a message nobody took', () => withBackup(async ({ said, heard }) => {
  for (const h of [0, 1, 2]) w.checkAlive({ now: T0 + h * HOUR, sayFn: heard(h, (to) => (to ? true : null)), noticeFn: () => false });
  assert.deepEqual(said.map((x) => x[1]), ['first', 'second:0.0']);
  const t = T0 + 5 * HOUR;
  w.writeState({ ...KNOWN, lastTick: t, lastLook: t, lastDone: t, open: [{ id: 'abcdef', at: T0, text: 'screen A changed' }] });
  assert.match(w.alive(t), /a message nobody has answered or .* for 5 hours: screen A changed/);
  w.noteSeen('abcdef');
  assert.equal(w.alive(t), null);
}));

test('a quiet turn leaves a line in the log, and so does one that waits', () => {
  // In a process of its own, since nothing is logged under the test runner. Nothing is looked up and nothing is sent.
  const go = (state) => {
    fresh();
    w.writeState(state);
    const kid = { ...process.env };
    delete kid.NODE_TEST_CONTEXT;
    const r = require('node:child_process').spawnSync(process.execPath, ['-e', `const w = require(${JSON.stringify(path.join(__dirname, 'tools', 'claude-redraw.js'))});
      w.tick({ lookFn: async () => (${JSON.stringify(OUT)}), runFn: async () => { throw new Error('not to be run'); }, sayFn: () => true });`], { encoding: 'utf8', timeout: 60000, env: kid });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.match(go({ versions: { ...KNOWN.versions, '2.1.350': { result: 'read' } } }), /nothing new: the installer serves 2\.1\.345, npm has 2\.1\.341 and 2\.1\.350/);
  assert.match(go({ versions: { ...KNOWN.versions, '2.1.350': { tries: 3, tried: Date.now(), first: Date.now() } } }), /2\.1\.350: still not run, 3 tries/);
});

test('both readers stand in the job file, so installing it again keeps them', () => withBackup(async () => {
  assert.match(w.plist(), /<key>CLAUDE_REDRAW_TO<\/key><string>[^<]+:0\.0<\/string><key>CLAUDE_REDRAW_BACKUP<\/key><string>second:0\.0<\/string>/);
  delete process.env.CLAUDE_REDRAW_BACKUP;
  const p = w.plist();
  assert.match(p, /<key>CLAUDE_REDRAW_BACKUP<\/key><string>[^<]+:0\.0<\/string>/, 'without a word from outside there is still a second reader');
  assert.notEqual(/REDRAW_TO<\/key><string>([^<]+)/.exec(p)[1], /REDRAW_BACKUP<\/key><string>([^<]+)/.exec(p)[1]);
}));

test('kosmos#10781: claude-passed.json names the newest version that read', async () => {
  fresh();
  const pf = w.passedFile();
  await turn({ runFn: async (v) => ({ version: v, result: 'unread', screens: [drawn({ bad: ['x'] })] }) });
  assert.equal(fs.existsSync(pf), false, 'a version that did not read was written as passed');
  fresh();
  fs.mkdirSync(process.env.CLAUDE_REDRAW_STATE, { recursive: true });
  w.writeState(JSON.parse(JSON.stringify(KNOWN)));
  await turn();
  assert.equal(fs.readFileSync(pf, 'utf8'), '{"version":"2.1.345"}\n', 'an npm-only build the installer does not serve was passed');
  await turn({ now: T0 + HOUR, lookFn: async () => ({ ...OUT, installer: '2.1.350' }) });
  assert.equal(fs.readFileSync(pf, 'utf8'), '{"version":"2.1.350"}\n', 'the installer serves 2.1.350 now and it read');
  // The record is the source: a record missing newer versions writes an older one, which the promote refuses (kosmos#11337).
  assert.equal(w.writePassed({ versions: { '2.1.345': { result: 'read', installer: true } } }), '2.1.345');
  assert.equal(w.passedVersion({ versions: { '2.1.9': { result: 'read', installer: true }, '2.1.10': { result: 'read', installer: true }, '2.1.11': { result: 'unread', installer: true }, '2.1.12': { result: 'read' }, 'x': { result: 'read', installer: true } } }), '2.1.10', 'compared as text, or counted an unread or never-served one');
});

test('kosmos#10781: claude-passed.json is rewritten from the record, and a write still failing is said after 3 turns, then every 6 hours', async () => {
  fresh();
  fs.mkdirSync(process.env.CLAUDE_REDRAW_STATE, { recursive: true });
  for (const junk of ['not json', '{"version":"x"}', '{"version":"2.1.999"}', '{"version":"2.1.345","extra":1}']) {
    fs.writeFileSync(w.passedFile(), junk);
    assert.equal(w.writePassed({ versions: { '2.1.345': { result: 'read', installer: true } } }), '2.1.345');
    assert.equal(fs.readFileSync(w.passedFile(), 'utf8'), '{"version":"2.1.345"}\n', 'kept ' + junk);
  }
  assert.deepEqual(fs.readdirSync(process.env.CLAUDE_REDRAW_STATE).filter((f) => f.startsWith('claude-passed.json.tmp')), [], 'a temp file was left');
  fresh();
  fs.mkdirSync(process.env.CLAUDE_REDRAW_STATE, { recursive: true });
  w.writeState(JSON.parse(JSON.stringify(KNOWN)));
  fs.mkdirSync(w.passedFile());   // a folder where the file goes: reading it fails, so the write cannot happen
  const said = [];
  for (let i = 0; i < 4; i++) {
    const r = await turn({ now: T0 + i * HOUR, sayFn: (t) => { said.push(t); return true; } });
    assert.equal(r.code, 2, 'a turn whose passed file could not be written exited ' + r.code);
    const n = said.filter((t) => /could not write .*claude-passed\.json/.test(t)).length;
    assert.equal(n, i < 2 ? 0 : 1, `after failed turn ${i + 1} it had been said ${n} times (it is said in the third failed turn itself)`);
  }
  assert.equal(said.filter((t) => /could not write .*claude-passed\.json/.test(t)).length, 1, 'repeated failures were said ' + said.length + ' times');
  const later = await turn({ now: T0 + 9 * HOUR, sayFn: (t) => { said.push(t); return true; } });
  assert.equal(later.state.passedSaid, T0 + 9 * HOUR, 'a write still failing six hours later was not said again');
  fs.rmSync(w.passedFile(), { recursive: true, force: true });
  const ok = await turn({ now: T0 + 10 * HOUR });
  assert.equal(ok.code, 0, 'CONTROL: the same turn with the file writable');
  assert.equal(ok.state.passedFails, undefined);
  assert.equal(ok.state.passedSaid, undefined);
});
