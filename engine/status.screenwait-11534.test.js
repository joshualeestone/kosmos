'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11534: a question an agent never reported, read off its screen (a permission or confirmation question),
   carries waitingSince from its Claude transcript's oldest pending tool call in the turn, so its age shows wherever questions do. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-screenwait-11534-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const status = require('./status');
const selfreport = require('./selfreport');
const fleet = require('../test-support/fleet');

const ASKED = '2026-12-17T09:15:00.000Z';
const line = (o) => JSON.stringify(o);
/* Claude Code's transcript entries, in the shape its readers here expect: a person's prompt, an assistant tool call,
   its result, and a closing reply. */
const prompt = (at) => line({ type: 'user', timestamp: at, message: { role: 'user', content: 'please tidy the build' } });
const call = (at, id) => line({ type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', id, name: 'Bash' }] } });
const result = (at, id) => line({ type: 'user', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
const reply = (at) => line({ type: 'assistant', timestamp: at, message: { content: [{ type: 'text', text: 'Done.' }] } });
const WAITING = [prompt('2026-12-17T09:14:00.000Z'), call(ASKED, 't1')];   // stopped on t1's permission prompt

/** A registry entry and a transcript for this tmux session, as Claude Code leaves them. The fleet fixture runs an
 *  agent named x in the session x-discord (the legacy spelling), and the registry is keyed on the real session. */
function plantTranscript(session, lines) {
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const id = 'sess-' + session;
  fs.mkdirSync(path.join(root, 'agent-registry'), { recursive: true });
  fs.writeFileSync(path.join(root, 'agent-registry', session + '_0.0.json'), JSON.stringify({ session_name: session, session_id: id }));
  fs.mkdirSync(path.join(root, 'projects', 'p-' + session), { recursive: true });
  fs.writeFileSync(path.join(root, 'projects', 'p-' + session, id + '.jsonl'), lines.join('\n') + '\n');
}

test('kosmos#11534 screenWaitStartFrom: a pending tool call dates the wait; a finished turn or a prose question does not', () => {
  const now = Date.parse('2026-12-19T15:00:00Z');
  const text = (rows) => rows.join('\n');
  assert.equal(status.screenWaitStartFrom(text(WAITING), now), ASKED);
  assert.equal(status.screenWaitStartFrom(text(['{"type":"assistant","timest', ...WAITING]), now), ASKED, 'a cut first line is skipped');
  assert.equal(status.screenWaitStartFrom(text([...WAITING, result('2026-12-17T09:20:00.000Z', 't1'), reply('2026-12-17T09:21:00.000Z')]), now), null,
    'the call was answered and the turn ended: a menu opened over it now is not this wait');
  assert.equal(status.screenWaitStartFrom(text([...WAITING, result('2026-12-17T09:20:00.000Z', 't1')]), now), null,
    'the call was answered and nothing else is pending');
  assert.equal(status.screenWaitStartFrom(text([prompt('2026-12-17T09:14:00.000Z'), reply(ASKED)]), now), null, 'a question in prose: no call pending');
  assert.equal(status.screenWaitStartFrom(text([prompt('2026-12-17T09:14:00.000Z')]), now), null, 'a prompt alone');
  // Claude Code writes one entry per block. Two calls side by side; the second's prompt shows after the first returns,
  // or (in parallel) while it still runs. Either way the oldest pending call is never later than the prompt.
  const pair = [prompt('2026-12-17T09:14:00.000Z'), line({ type: 'assistant', timestamp: '2026-12-17T09:14:30.000Z', message: { content: [{ type: 'text', text: 'Running both.' }] } }),
    call(ASKED, 'a'), call('2026-12-17T09:15:01.000Z', 'b'), result('2026-12-17T11:00:00.000Z', 'a')];
  assert.equal(status.screenWaitStartFrom(text(pair), now), '2026-12-17T09:15:01.000Z', "b's own call, not a's later result");
  assert.equal(status.screenWaitStartFrom(text(pair.slice(0, 4)), now), ASKED, 'both pending: the older call');
  // A call refused or interrupted gets an error result and a closing text: the turn ended.
  assert.equal(status.screenWaitStartFrom(text([...WAITING,
    line({ type: 'user', timestamp: '2026-12-17T09:20:00.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true }] } }),
    line({ type: 'user', timestamp: '2026-12-17T09:20:00.100Z', message: { content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } })]), now), null);
  // An orphan call (a crash) under a later turn or a closing reply: a menu opened now is not that wait.
  assert.equal(status.screenWaitStartFrom(text([...WAITING, prompt('2026-12-17T10:00:00.000Z'), reply('2026-12-17T10:01:00.000Z')]), now), null);
  assert.equal(status.screenWaitStartFrom(text([...WAITING, reply('2026-12-17T10:01:00.000Z')]), now), null, 'a reply after an orphan call ends the turn');
  // A sub-agent's entries are not the main thread's.
  assert.equal(status.screenWaitStartFrom(text([...WAITING, line({ type: 'assistant', isSidechain: true, timestamp: '2026-12-18T01:00:00.000Z', message: { content: [{ type: 'text', text: 'x' }] } })]), now), ASKED);
  assert.equal(status.screenWaitStartFrom(text([prompt('2026-12-17T09:14:00.000Z'), call('2026-12-19T15:00:30Z', 't1')]), now), null, 'ahead of the clock');
  assert.equal(status.screenWaitStartFrom(text([prompt('2026-12-17T09:14:00.000Z'), call('yesterday', 't1')]), now), null);
  // A meta entry written mid-turn (a reminder Claude Code adds) is not the person's prompt.
  const meta = line({ type: 'user', isMeta: true, timestamp: '2026-12-17T10:00:00.000Z', message: { content: 'a reminder' } });
  assert.equal(status.screenWaitStartFrom(text([...pair.slice(0, 3), meta, pair[3]]), now), ASKED, "a's call, past the meta entry");
  // The end of a longer file: the turn's start must be in it, or an older pending call could be cut off.
  assert.equal(status.screenWaitStartFrom(text(WAITING), now, false), ASKED, 'the turn start is in the tail');
  assert.equal(status.screenWaitStartFrom(text(pair.slice(3, 4)), now, false), null, "a tail with no turn start: a pending call may lie before the cut");
  assert.equal(status.screenWaitStartFrom(text(pair.slice(3, 4)), now), '2026-12-17T09:15:01.000Z', 'CONTROL: the same lines as a whole file');
  assert.equal(status.screenWaitStartFrom('', now), null);
  assert.equal(status.screenWaitStartFrom(null, now), null);
});

function cardsFor(agents) {
  const board = fleet.install(agents);
  try { return board.agents; } finally { board.restore(); }
}

test('kosmos#11534: a pane card asking a question it never reported carries the transcript time', () => {
  plantTranscript('swasker-discord', WAITING);
  assert.equal(selfreport.read('swasker').found, false, 'PRE-CONTROL: no self-report, so only the screen says it is asking');
  const card = cardsFor([fleet.agent('swasker', { state: 'needs_you' })]).find((c) => c.sessionName === 'swasker');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: the screen reads as a question');
  assert.equal(card.waitingSince, ASKED);
});

test('kosmos#11534 CONTROLS: no transcript, or a card that is not asking, carries no time', () => {
  plantTranscript('swidle-discord', WAITING);
  const cards = cardsFor([fleet.agent('swnofile', { state: 'needs_you' }), fleet.agent('swidle', { state: 'idle' })]);
  assert.equal(cards.find((c) => c.sessionName === 'swnofile').state, 'needs_you');
  assert.equal(cards.find((c) => c.sessionName === 'swnofile').waitingSince, null, 'no transcript: no age, never "just now"');
  assert.equal(cards.find((c) => c.sessionName === 'swidle').waitingSince, null, 'idle: not waiting, no time');
});

test("kosmos#11534: an agent's own report still dates its question; the transcript is not read over it", () => {
  plantTranscript('swreported-discord', WAITING);
  assert.equal(selfreport.record('swreported', { state: 'needs_you', because: 'a question for the person' }).recorded, true);
  const askedAt = selfreport.read('swreported').askedAt;
  assert.equal(typeof askedAt, 'string', 'PRE-CONTROL: the report carries its own start');
  const card = cardsFor([fleet.agent('swreported', { state: 'needs_you' })]).find((c) => c.sessionName === 'swreported');
  assert.equal(card.state, 'needs_you');
  assert.equal(card.waitingSince, new Date(Date.parse(askedAt)).toISOString(), "the report's own askedAt wins");
});

test('kosmos#11534: a blocked report under a question on the screen (a different wait) is dated from the transcript', () => {
  plantTranscript('swblocked-discord', WAITING);
  assert.equal(selfreport.record('swblocked', { state: 'blocked', because: 'waiting on a build' }).recorded, true);
  const card = cardsFor([fleet.agent('swblocked', { state: 'needs_you' })]).find((c) => c.sessionName === 'swblocked');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: the question on the screen wins over the blocked report');
  assert.equal(card.waitingSince, ASKED);
});

/* The live trust dialog, as status.test.js's #1629 fixture has it (a dialog a session shows when it starts). */
const TRUST_DIALOG = [
  ' Accessing workspace:',
  ' /Users/somebody/work/workers/rosie',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
  ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  ' Security guide',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  ' Enter to confirm · Esc to cancel',
  '',
].join('\n');

test("kosmos#11534: the trust dialog is not dated from the previous session's transcript", () => {
  plantTranscript('swtrust-discord', WAITING);
  const card = cardsFor([fleet.agent('swtrust', { state: 'needs_you', screen: TRUST_DIALOG })]).find((c) => c.sessionName === 'swtrust');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: the dialog reads as waiting');
  assert.equal(card.reason, 'trust_prompt', 'PRE-CONTROL: it is the trust dialog');
  assert.equal(card.waitingSince, null);
});

test('kosmos#11534: another runner on its question is not read as a Claude transcript', () => {
  plantTranscript('swcodex-discord', WAITING);
  const card = cardsFor([fleet.agent('swcodex', { state: 'needs_you', runner: 'codex', command: 'node', screen: 'Allow this command?\n› 1. Yes\n  2. No\n' })]).find((c) => c.sessionName === 'swcodex');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: it is asking');
  assert.equal(card.because, 'it is asking you something', 'PRE-CONTROL: in the words a Claude question uses, so only the runner checks keep it out');
  assert.equal(card.waitingSince, null);
});

test('kosmos#11534: a menu opened over a finished turn is not dated from its last reply', () => {
  plantTranscript('swpicker-discord', [prompt('2026-12-17T09:14:00.000Z'), reply(ASKED)]);
  const card = cardsFor([fleet.agent('swpicker', { state: 'needs_you', screen: 'Select model\n❯ 1. Default\n  2. Fable\n' })]).find((c) => c.sessionName === 'swpicker');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: the menu reads as asking');
  assert.equal(card.because, 'it is asking you something', 'PRE-CONTROL: in the same words as a question menu');
  assert.equal(card.waitingSince, null);
});

test("kosmos#11534: a new session with no file yet is not dated from the previous session's file", () => {
  /* The previous session's file where the folder fallback finds it: under the agent's own folder, saying that folder. */
  const dir = require('./create').workerDir('swfresh');
  const flat = String(require('./trust').canonicalOnDisk(dir)).replace(/[^A-Za-z0-9]/g, '-');
  const old = path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', flat);
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'sess-old.jsonl'), [line({ type: 'summary', cwd: dir }), ...WAITING].join('\n') + '\n');
  const reg = path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'agent-registry', 'swfresh-discord_0.0.json');
  fs.rmSync(reg, { force: true });
  assert.equal(status.screenWaitStart('swfresh', 'swfresh-discord', Date.parse('2026-12-19T15:00:00Z')), ASKED,
    'PRE-CONTROL: with no registry the folder fallback finds the old file');
  fs.mkdirSync(path.dirname(reg), { recursive: true });
  fs.writeFileSync(reg, JSON.stringify({ session_name: 'swfresh-discord', session_id: 'sess-new' }));
  assert.equal(status.screenWaitStart('swfresh', 'swfresh-discord', Date.parse('2026-12-19T15:00:00Z')), null,
    'the registry names a session with no file yet: no age, not the old file');
});

test('kosmos#11534: an untagged pane running another runner by command is not read as Claude', () => {
  plantTranscript('swcmd-discord', WAITING);
  const card = cardsFor([fleet.agent('swcmd', { state: 'needs_you', command: 'codex', screen: 'Allow this command?\n› 1. Yes\n  2. No\n' })]).find((c) => c.sessionName === 'swcmd');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: it is asking');
  assert.equal(card.runner, 'codex', 'PRE-CONTROL: read as Codex from its command, with no tag');
  assert.equal(card.waitingSince, null);
});

test('kosmos#11534: a question menu (asking you something) is dated too, not only an approval', () => {
  plantTranscript('swmenu-discord', WAITING);
  const card = cardsFor([fleet.agent('swmenu', { state: 'needs_you', screen: 'Which build should I use?\n❯ 1. Release\n  2. Debug\n' })]).find((c) => c.sessionName === 'swmenu');
  assert.equal(card.because, 'it is asking you something', 'PRE-CONTROL: the generic question wording');
  assert.equal(card.waitingSince, ASKED);
});

test('kosmos#11534: a transcript longer than the tail read, with the turn start cut off, gives no age', () => {
  /* The turn's first call lies before the 256 KB tail; only a later call is inside it. */
  const filler = line({ type: 'assistant', isSidechain: true, timestamp: ASKED, message: { content: [{ type: 'text', text: 'x'.repeat(300 * 1024) }] } });
  plantTranscript('swlong', [prompt('2026-12-17T09:14:00.000Z'), call(ASKED, 'a'), filler, call('2026-12-17T09:15:01.000Z', 'b')]);
  assert.equal(status.screenWaitStart('swlong', 'swlong', Date.parse('2026-12-19T15:00:00Z')), null);
  plantTranscript('swshort', [prompt('2026-12-17T09:14:00.000Z'), call(ASKED, 'a'), call('2026-12-17T09:15:01.000Z', 'b')]);
  assert.equal(status.screenWaitStart('swshort', 'swshort', Date.parse('2026-12-19T15:00:00Z')), ASKED, 'CONTROL: the whole file');
});

test('kosmos#11534: the transcript is read again only when it changes', () => {
  plantTranscript('swcache', WAITING);
  const first = status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z'));
  assert.equal(first, ASKED);
  const file = path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', 'p-swcache', 'sess-swcache.jsonl');
  /* The same size and modification time: served from what was read, not read again. Whole seconds, so the restored
     time compares equal. */
  fs.utimesSync(file, 1766000000, 1766000000);
  assert.equal(status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z')), ASKED, 'PRE-CONTROL: read at that time');
  const st = fs.statSync(file);
  fs.writeFileSync(file, [prompt('2026-12-17T09:14:00.000Z'), call(ASKED.replace('09:15', '09:16'), 't1')].join('\n') + '\n');
  fs.utimesSync(file, 1766000000, 1766000000);
  assert.equal(fs.statSync(file).size, st.size, 'PRE-CONTROL: same size');
  assert.equal(status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z')), ASKED, 'an unchanged file is not read again');
  fs.appendFileSync(file, result('2026-12-19T13:59:00.000Z', 't1') + '\n' + call('2026-12-19T14:00:00.000Z', 't2') + '\n');
  assert.equal(status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z')), '2026-12-19T14:00:00.000Z', 'a changed file is read again');
});
