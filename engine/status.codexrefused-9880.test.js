'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9880: a Codex agent whose last turn ended in an error reads as blocked on its provider.
 *
 * Codex calls nobody when a turn fails, so the board reads the failure in the agent's session file
 * (engine/codexsession.js turnFailedAt) and reconciles the card as if the agent had filed the automatic
 * provider block the other runners' hooks file. These tests cover the stand-in report and what the
 * reconcile makes of it. The sweep's own call of it is pinned by reading the source (the last test):
 * no test here runs a whole sweep against a Codex pane.
 *
 * A sandboxed home and store, set before the engine loads, as the other status tests do.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-codexrefused-'));
process.env.AGENT_WORKFORCE_HOME = SB;
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, 'config');
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'store');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SB, 'LaunchAgents');
process.env.AGENT_WORKFORCE_CODEX_HOME = path.join(SB, '.codex');
process.env.KOSMOS_WORKERS_ROOT = path.join(SB, 'workers');

const status = require('./status');
const { STATE, CONFIDENCE } = status;

const FAILED_AT = '2026-12-06T21:56:29.353Z';
const NOW = Date.parse('2026-12-06T22:00:00.000Z');
const failedSess = (over) => ({ found: true, turnFailedAt: FAILED_AT, turnFailedCode: '401 other', ...over });
const screen = (state) => ({ state, confidence: CONFIDENCE.SCRAPED, because: 'what its screen shows' });
const card = (reported, state) => status.reconcileReport(reported, screen(state), NOW, undefined, null, undefined, null, 'codex');

test('#9880: a failed last turn stands in for the report Codex could not send, in the words the other runners use', () => {
  const r = status.codexFailedTurnReport({ found: false }, failedSess());
  assert.deepEqual(r, {
    found: true, state: 'blocked', at: FAILED_AT, by: 'auto',
    on: 'provider api (api_error)', owner: 'provider',
    because: 'Its last turn failed, so it is not answering: 401 other',
  });
  // The kind is one of the engine's own automatic provider kinds, read from its rule and not copied here.
  const kinds = /const TRANSIENT_PROVIDER_BLOCK = \/(.+)\/i;/.exec(fs.readFileSync(path.join(__dirname, 'selfreport.js'), 'utf8'));
  assert.ok(kinds, 'engine/selfreport.js no longer has a TRANSIENT_PROVIDER_BLOCK line; this check would test nothing');
  assert.equal(new RegExp(kinds[1], 'i').test(r.on), true);
  assert.equal(new RegExp(kinds[1], 'i').test('provider api (not_a_kind)'), false, 'CONTROL: the rule can say no');
  // The same words as the Gemini bridge's (bin/gemini-report-bridge.js), when that bridge has them (it lands separately).
  let gemini = null;
  try { gemini = require('../bin/gemini-report-bridge.js'); } catch { gemini = null; }
  if (gemini && gemini.FAILED_WORDS) assert.equal(r.because.startsWith(gemini.FAILED_WORDS), true);
  assert.equal(r.on, require('../bin/grok-report-bridge.js').FAILED_TURN_ON, 'the same kind the Grok bridge files');
});

test('#9880: the card of a Codex agent whose last turn failed reads blocked, whatever its screen shows', () => {
  for (const s of [STATE.IDLE, STATE.UNKNOWN]) {
    const c = card(status.codexFailedTurnReport({ found: false }, failedSess()), s);
    assert.equal(c.state, STATE.BLOCKED, s);
    assert.equal(c.because, 'Its last turn failed, so it is not answering: 401 other');
  }
  // CONTROL: the same agent with no failed turn reads what its screen shows.
  for (const sess of [null, { found: false }, failedSess({ turnFailedAt: null, turnFailedCode: null })]) {
    const reported = status.codexFailedTurnReport({ found: false }, sess);
    assert.deepEqual(reported, { found: false });
    assert.equal(card(reported, STATE.IDLE).state, STATE.IDLE);
  }
});

test('#9880: a report as new as the failure, or newer, stands; an older one gives way', () => {
  const older = { found: true, state: 'idle', at: '2026-12-06T21:50:00.000Z', by: 'auto' };
  assert.equal(status.codexFailedTurnReport(older, failedSess()).state, 'blocked');
  const newer = { found: true, state: 'needs_you', at: '2026-12-06T21:57:00.000Z', by: 'agent', because: 'which one?' };
  assert.equal(status.codexFailedTurnReport(newer, failedSess()), newer);
  const same = { found: true, state: 'idle', at: FAILED_AT, by: 'operator' };
  assert.equal(status.codexFailedTurnReport(same, failedSess()), same);
  // A record whose time cannot be read is left alone, and so is a failure whose time cannot be read.
  const untimed = { found: true, state: 'idle', at: 'not a time' };
  assert.equal(status.codexFailedTurnReport(untimed, failedSess()), untimed);
  assert.equal(status.codexFailedTurnReport(older, failedSess({ turnFailedAt: 'not a time' })), older);
  assert.equal(status.codexFailedTurnReport(older, failedSess({ turnFailedAt: 12345 })), older);
  // A session that was not found says nothing, whatever else the object holds.
  assert.equal(status.codexFailedTurnReport(older, failedSess({ found: false })), older);
});

test('#9880: only a short code reaches the card', () => {
  const words = (code) => status.codexFailedTurnReport({ found: false }, failedSess({ turnFailedCode: code })).because;
  assert.equal(words('429 usage_limit_exceeded'), 'Its last turn failed, so it is not answering: 429 usage_limit_exceeded');
  for (const odd of ['', null, undefined, 42, 'Has Capitals', 'a sentence, with: punctuation', 'x'.repeat(61), 'line\nbreak']) {
    assert.equal(words(odd), 'Its last turn failed, so it is not answering', String(odd));
  }
});

test('#9880: the sweep reconciles the card from the stand-in report, and keeps the record itself for the rest', () => {
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  const at = src.indexOf('const reportForCard = codexFailedTurnReport(reportNow, codexSess);');
  assert.notEqual(at, -1, 'the sweep builds the stand-in from the record and the Codex session');
  const READ = 'const codexSess = (isNamedOurs(pane) && isCodexPane) ? readCodexSession(pane.name) : null;';
  const sessAt = src.indexOf(READ);
  assert.equal(sessAt !== -1 && sessAt < at, true, 'the session is read before it is used');
  assert.equal(src.split('readCodexSession(pane.name)').length - 1, 1, 'and read once a tick, not twice');
  assert.match(src.slice(at, at + 400), /reconcileReport\(reportForCard, scrape,/);
  assert.match(src, /waitCleared: waitClearedOf\(reportNow, now\)/);
});
