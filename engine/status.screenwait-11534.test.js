'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11534: a question an agent never reported, read off its screen (a permission or confirmation question),
   carries waitingSince from its Claude transcript's last assistant entry, so its age shows wherever questions do. */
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

test('kosmos#11534 screenWaitStartFrom: the last assistant entry, never a later non-assistant one, a cut line or a future time', () => {
  const now = Date.parse('2026-12-19T15:00:00Z');
  const text = [
    '{"type":"assistant","timest',   // a cut first line, as a tail read leaves it
    line({ type: 'user', timestamp: '2026-12-17T09:00:00.000Z' }),
    line({ type: 'assistant', timestamp: ASKED, message: { content: [{ type: 'tool_use', name: 'Bash' }] } }),
    line({ type: 'system', timestamp: '2026-12-18T00:00:00.000Z', content: 'the "assistant" word in a later line' }),
  ].join('\n');
  assert.equal(status.screenWaitStartFrom(text, now), ASKED);
  assert.equal(status.screenWaitStartFrom(line({ type: 'assistant', timestamp: '2026-12-19T15:00:30Z' }), now), null, 'ahead of the clock');
  assert.equal(status.screenWaitStartFrom(line({ type: 'assistant', timestamp: 'yesterday' }), now), null);
  assert.equal(status.screenWaitStartFrom(line({ type: 'user', timestamp: ASKED }), now), null, 'no assistant entry');
  assert.equal(status.screenWaitStartFrom('', now), null);
  assert.equal(status.screenWaitStartFrom(null, now), null);
});

function cardsFor(agents) {
  const board = fleet.install(agents);
  try { return board.agents; } finally { board.restore(); }
}

test('kosmos#11534: a pane card asking a question it never reported carries the transcript time', () => {
  plantTranscript('swasker-discord', [
    line({ type: 'user', timestamp: '2026-12-17T09:14:00.000Z' }),
    line({ type: 'assistant', timestamp: ASKED, message: { content: [{ type: 'tool_use', name: 'Bash' }] } }),
  ]);
  assert.equal(selfreport.read('swasker').found, false, 'PRE-CONTROL: no self-report, so only the screen says it is asking');
  const card = cardsFor([fleet.agent('swasker', { state: 'needs_you' })]).find((c) => c.sessionName === 'swasker');
  assert.equal(card.state, 'needs_you', 'PRE-CONTROL: the screen reads as a question');
  assert.equal(card.waitingSince, ASKED);
});

test('kosmos#11534 CONTROLS: no transcript, or a card that is not asking, carries no time', () => {
  const cards = cardsFor([fleet.agent('swnofile', { state: 'needs_you' }), fleet.agent('swidle', { state: 'idle' })]);
  plantTranscript('swidle-discord', [line({ type: 'assistant', timestamp: ASKED })]);
  const again = cardsFor([fleet.agent('swidle', { state: 'idle' })]);
  assert.equal(cards.find((c) => c.sessionName === 'swnofile').state, 'needs_you');
  assert.equal(cards.find((c) => c.sessionName === 'swnofile').waitingSince, null, 'no transcript: no age, never "just now"');
  assert.equal(again.find((c) => c.sessionName === 'swidle').waitingSince, null, 'idle: not waiting, no time');
});

test("kosmos#11534: an agent's own report still dates its question; the transcript is not read over it", () => {
  plantTranscript('swreported-discord', [line({ type: 'assistant', timestamp: '2026-12-18T12:00:00.000Z' })]);
  assert.equal(selfreport.record('swreported', { state: 'needs_you', because: 'a question for the person' }).recorded, true);
  const card = cardsFor([fleet.agent('swreported', { state: 'needs_you' })]).find((c) => c.sessionName === 'swreported');
  assert.equal(card.state, 'needs_you');
  assert.notEqual(card.waitingSince, '2026-12-18T12:00:00.000Z', "the report's own askedAt wins");
  assert.ok(typeof card.waitingSince === 'string' && Date.parse(card.waitingSince) > Date.parse('2026-12-18T12:00:00.000Z'));
});

test('kosmos#11534: the transcript is read again only when it changes', () => {
  plantTranscript('swcache', [line({ type: 'assistant', timestamp: ASKED })]);
  const first = status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z'));
  assert.equal(first, ASKED);
  const file = path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', 'p-swcache', 'sess-swcache.jsonl');
  fs.appendFileSync(file, line({ type: 'assistant', timestamp: '2026-12-19T14:00:00.000Z' }) + '\n');
  assert.equal(status.screenWaitStart('swcache', 'swcache', Date.parse('2026-12-19T15:00:00Z')), '2026-12-19T14:00:00.000Z', 'a changed file is read again');
});
