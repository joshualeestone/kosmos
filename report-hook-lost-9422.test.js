'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9422 item 1 slice 2: a turn-end report this pane lost is told to the agent once, at its next prompt.
 * The real hook and report-hook-turnend-7977.test.js's stand-in CLI (copied below), driven by its mode file.
 *   node --test report-hook-lost-9422.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const HOOK = path.join(__dirname, 'install', 'kosmos-report-hook.sh');
const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'rhlost-'));
const LOG = path.join(SB, 'calls.log');
const MODE = path.join(SB, 'mode');      // "<fails-left> <unreached|refused> <sleep-seconds>"
const CLI = path.join(SB, 'kosmos');   // indents its lines by two spaces, as install/kosmos's say() does
const NOTE = path.join(SB, 'kosmos-report-throttle', 'turn-end-failures.log');
fs.writeFileSync(CLI, '#!/bin/bash\n'
  + 'L=$(printf "%s|" "$@"); printf "%s\\n" "$L" >> "' + LOG + '"\n'
  + '[ "$1" = report ] && [ -z "${2:-}" ] && { echo "started working idle needs_you blocked stopped"; exit 0; }\n'
  + 'if [ "$1" = report ] && [ "$2" = idle ]; then read n kind wait < "' + MODE + '"; sleep "${wait:-0}";\n'
  // kosmos#11147: written to a temp file and renamed, never rewritten in place. A rename is atomic, so a second send
  // reading MODE sees the old count or the new one; a `>` empties the file first, and a send that read it then found
  // no count, exited 0 and was not retried (2 sends where the test counts 3, CI 12-15).
  + '  if [ "$n" -gt 0 ]; then echo "$((n-1)) $kind 0" > "' + MODE + '.$$" && mv -f "' + MODE + '.$$" "' + MODE + '";\n'
  + '    case "$kind" in waiting) echo "  That was not recorded: it is waiting on a person (needs_you), so an automatic idle did not overwrite that." ;;\n'
  + '      unsaved) echo "  That was not recorded: we could not save that report." ;; down) echo "  Kosmos is not running, so this could not be recorded. Start it with: kosmos start" ;; refused) echo "  Kosmos refused that: something went wrong." ;; unmatched) echo "  That was not recorded: we could not match that to one of your agents." ;; busy) echo "  Kosmos is running but too busy to answer (no reply in 4 s), so this could not be recorded. Wait a minute and try again; it does not need a restart." ;; account) echo "  That was not recorded: this board only records a report from the account that started it; run kosmos report from that account, or present an agent token." ;; *) echo "  Kosmos is not reachable right now." ;; esac; exit 1; fi; fi\n'
  + 'exit 0\n');
fs.chmodSync(CLI, 0o755);

const ENV = { KOSMOS_REPORT_CLI: CLI, TMPDIR: SB, KOSMOS_KILL_GUARD: 'off', KOSMOS_REPORT_RETRY_S: '1.5', TMUX_PANE: '%7' };
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function hook(event, extra = {}) {
  const t0 = Date.now();
  const env = { ...process.env, ...ENV, ...extra };
  if (extra.TMUX_PANE === null) delete env.TMUX_PANE;
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify({ hook_event_name: event, session_id: 's', cwd: '/w/a' }),
    encoding: 'utf8', timeout: 20000, env });
  assert.equal(r.status, 0, 'the hook always exits 0: ' + r.stderr);
  return Date.now() - t0;
}
function setup(mode) { fs.writeFileSync(LOG, ''); fs.writeFileSync(MODE, mode); fs.rmSync(NOTE, { force: true }); }
const idle = () => fs.readFileSync(LOG, 'utf8').split('\n').filter((l) => l.startsWith('report|idle|'));
/* Waits for n idle calls (at most 8 s), then 2.5 s more: past the 1.5 s retry delay with room for a loaded machine, so a
   retry that should not happen has had time to. */
function settle(n) { for (let i = 0; i < 160 && idle().length < n; i++) sleepMs(50); sleepMs(2500); }

/* kosmos#9422 item 1 slice 2: a turn-end report this pane lost is told to the agent once, at its next prompt, as that
   turn's additionalContext (labelled as the start-of-session sentence is). Uses report-hook-turnend-7977's stub CLI. */
const LOST = path.join(SB, 'kosmos-report-throttle', '_7.reportlost');
/* Review 5: a mark is written only in a pane the board has taken a turn end from (an agent's, not the person's own
   Claude in tmux). agent() makes this pane one the real way, with a turn end that lands; stranger() makes it none. */
const SEEN = path.join(SB, 'kosmos-report-throttle', '_7.agentseen');
function agent() { setup('0 unreached 0'); hook('Stop'); settle(1); assert.ok(fs.existsSync(SEEN), 'a landed turn end did not record the pane'); fs.rmSync(LOST, { force: true }); }
function stranger() { fs.rmSync(SEEN, { force: true }); fs.rmSync(LOST, { force: true }); }
const NOTICE = require('./engine/kosmos-report-hook').REPORT_OFF_NOTICE;
function prompt() {
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: '/w/a' }),
    encoding: 'utf8', timeout: 20000, env: { ...process.env, ...ENV } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const told = (out) => { const l = out.split('\n').find((x) => x.includes('hookSpecificOutput')); return l ? JSON.parse(l).hookSpecificOutput : null; };

test('a turn end lost twice is told to the agent at its next prompt, once, with the CLI\'s own words', () => {
  agent();
  setup('2 unsaved 0'); hook('Stop'); settle(2);
  assert.ok(fs.existsSync(LOST), 'no mark was left for the next prompt');
  const h = told(prompt());
  assert.ok(h, 'the next prompt told the agent nothing');
  assert.equal(h.hookEventName, 'UserPromptSubmit');
  assert.ok(h.additionalContext.startsWith(NOTICE + 'Your last report to the board, at the end of a turn, did not reach it ('), h.additionalContext);
  assert.match(h.additionalContext, /idle not delivered after a retry: That was not recorded: we could not save that report\./);
  assert.match(h.additionalContext, /If this keeps happening, tell your person\.$/);
  assert.equal(fs.existsSync(LOST), false, 'the mark stayed, so it would be told again');
  assert.equal(told(prompt()), null, 'told twice');
});

test('CONTROL: a turn end that lands leaves no mark, and the next prompt tells nothing', () => {
  agent();
  setup('0 unreached 0'); hook('Stop'); settle(1);
  assert.equal(fs.existsSync(LOST), false);
  assert.equal(told(prompt()), null);
});

test('a deliberate keep ("did not overwrite") is not a loss: no mark', () => {
  agent();
  setup('2 waiting 0'); hook('Stop'); settle(1);
  assert.equal(fs.existsSync(LOST), false);
});

test('a board too busy to answer marks it at once (not retried), and the next prompt tells it', () => {
  agent();
  setup('1 busy 0'); hook('Stop'); settle(1);
  const h = told(prompt());
  assert.ok(h && /too busy/.test(h.additionalContext), JSON.stringify(h));
});

test('a later Stop clears an earlier lost one\'s mark', () => {
  agent();
  setup('2 unsaved 0'); hook('Stop'); settle(2);
  assert.ok(fs.existsSync(LOST), 'premise: a mark was left');
  setup('0 unreached 0'); hook('Stop'); settle(1);
  assert.equal(fs.existsSync(LOST), false, 'a newer turn end and the old mark stayed');
});

test('a session with no TMUX_PANE (the person\'s own Claude) never gets a mark', () => {
  const nopane = path.join(SB, 'kosmos-report-throttle', 'nopane.reportlost');
  fs.rmSync(nopane, { force: true });
  setup('2 unsaved 0'); hook('Stop', { TMUX_PANE: null }); settle(1);
  assert.equal(fs.existsSync(nopane), false);
});

test('review 5: a tmux pane the board never took a turn end from (the person\'s own Claude in tmux) gets no mark, even from a busy board', () => {
  stranger();
  setup('1 busy 0'); hook('Stop'); settle(1);
  assert.ok(fs.existsSync(NOTE), 'premise: the loss was noted in the log');
  assert.equal(fs.existsSync(LOST), false, 'a pane not known to be an agent\'s was marked');
  assert.equal(told(prompt()), null);
  stranger();
  setup('2 unsaved 0'); hook('Stop'); settle(2);
  assert.equal(fs.existsSync(LOST), false, 'nor after a retry');
});

test('a reason with quotes, backslashes, a tab and a cut multibyte character still gives one valid object, the sentence whole', () => {
  fs.mkdirSync(path.dirname(LOST), { recursive: true });
  fs.writeFileSync(LOST, Buffer.concat([Buffer.from('idle not delivered: refused "x" \\ \t '), Buffer.from('é'.repeat(140)).subarray(0, 280)]));
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: '/w/a' }),
    encoding: 'utf8', timeout: 20000, env: { ...process.env, ...ENV, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } });
  const h = told(r.stdout);
  assert.ok(h, 'no valid object: ' + r.stdout);
  assert.match(h.additionalContext, /refused "x" \\/);
  assert.match(h.additionalContext, /If this keeps happening, tell your person\.$/);
});

test('a prompt that comes while the lost Stop is still sending stops its mark (the Stop is no longer the latest event)', () => {
  agent();
  // The busy path notes straight after the first send (no retry, so no earlier token check): only the gate can stop it.
  setup('1 busy 2'); hook('Stop'); prompt(); settle(1); sleepMs(2500);
  assert.equal(fs.existsSync(LOST), false, 'a mark written after the next prompt looked would be told a turn late');
});

test('a new conversation (SessionStart startup) and SessionEnd clear a mark; a compact keeps it', () => {
  const sess = (event, source) => cp.spawnSync('bash', [HOOK], { input: JSON.stringify({ hook_event_name: event, session_id: 's', cwd: '/w/a', ...(source ? { source } : {}) }),
    encoding: 'utf8', timeout: 20000, env: { ...process.env, ...ENV } });
  for (const [event, source, kept] of [['SessionStart', 'startup', false], ['SessionEnd', null, false], ['SessionStart', 'compact', true]]) {
    setup('0 unreached 0');
    fs.mkdirSync(path.dirname(LOST), { recursive: true });
    fs.writeFileSync(LOST, 'idle not delivered: x');
    fs.writeFileSync(SEEN, '');
    sess(event, source);
    assert.equal(fs.existsSync(LOST), kept, event + ' ' + source);
    assert.equal(fs.existsSync(SEEN), kept, 'review 5: whose pane it is goes with the session too: ' + event + ' ' + source);
  }
  fs.rmSync(LOST, { force: true });
});

test.after(() => { try { fs.rmSync(SB, { recursive: true, force: true }); } catch { /* best effort */ } });
