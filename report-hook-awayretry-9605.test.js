'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9605: the Mac report hook marks a startup greeting read the board gave no 200 to (the CLI exits 3 under
 * KOSMOS_AWAY_MISS_EXIT), and asks again at the next prompts (KOSMOS_AWAY_AGAIN), AWAY_TRIES times in all, printing it
 * as that prompt's context. An answered read, even an empty one, is not asked again (the control). The real hook, a
 * stand-in for the CLI.
 *   node --test report-hook-awayretry-9605.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const HOOK = path.join(__dirname, 'install', 'kosmos-report-hook.sh');
const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'rhretry-'));
const LOG = path.join(SB, 'calls.log');
const QUEUE = path.join(SB, 'away.queue');
const RC = path.join(SB, 'report.rc');
const CLI = path.join(SB, 'kosmos');
/* Speaks `report`, logs each `away` call with the two variables, and answers `away` from QUEUE: each line is
   "<exit code> <body>", taken from the top; an empty queue answers "0" with no body. */
fs.writeFileSync(CLI, '#!/bin/bash\n'
  + '[ "$1" = report ] && [ -z "${2:-}" ] && { echo "started working idle needs_you blocked stopped"; exit 0; }\n'
  + 'if [ "$1" = away ]; then\n'
  + '  printf "away again=%s miss=%s\\n" "${KOSMOS_AWAY_AGAIN:-}" "${KOSMOS_AWAY_MISS_EXIT:-}" >> "' + LOG + '"\n'
  + '  L=$(head -n 1 "' + QUEUE + '" 2>/dev/null); tail -n +2 "' + QUEUE + '" > "' + QUEUE + '.n" 2>/dev/null; mv "' + QUEUE + '.n" "' + QUEUE + '"\n'
  + '  rc=${L%% *}; body=${L#* }; [ "$body" = "$L" ] && body=""; [ -n "$body" ] && printf "%s\\n" "$body"; exit "${rc:-0}"\n'
  + 'fi\n'
  + 'if [ "$1" = report ] && [ "$2" = started ]; then exit "$(cat "' + RC + '" 2>/dev/null || echo 0)"; fi\nexit 0\n');
fs.chmodSync(CLI, 0o755);

const GREETING = 'Kosmos: waiting on this agent now: 1 direct message from the person it has not answered: kosmos inbox --unanswered.';
const JSONLINE = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: GREETING } });
const PREFIX = 'The startup summary Kosmos could not give at the start of this session, counted as of now, so a message from the person that came with this prompt may be counted in it:';
let paneN = 0;

function pane() {
  const p = '%rt' + (paneN++);
  const run = (event, queue, startedRc = 0, extraEnv = {}) => {
    fs.writeFileSync(LOG, '');
    fs.writeFileSync(QUEUE, queue.map((q) => q + '\n').join(''));
    fs.writeFileSync(RC, String(startedRc));
    const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000,
      env: { ...process.env, KOSMOS_REPORT_CLI: CLI, TMPDIR: SB, KOSMOS_KILL_GUARD: 'off', TMUX_PANE: p, KOSMOS_AGENT_TOKEN: '', KOSMOS_WAIT_RETRY_S: '0', ...extraEnv } });
    assert.equal(r.status, 0, 'the hook always exits 0: ' + r.stderr);
    return { out: r.stdout, aways: fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean) };
  };
  return { p, run };
}
const start = (source = 'startup') => ({ hook_event_name: 'SessionStart', source, session_id: 's', cwd: '/w' });
const prompt = { hook_event_name: 'UserPromptSubmit', prompt: 'hi', session_id: 's', cwd: '/w' };

test('#9605: a startup read the board gave no 200 to is said at the next prompt, as that prompt\'s context, once', () => {
  const a = pane();
  const s = a.run(start(), ['3']);
  assert.deepEqual(s.aways, ['away again= miss=1']);
  assert.equal(s.out, '');
  const p = a.run(prompt, ['0 ' + JSONLINE]);
  assert.deepEqual(p.aways, ['away again=1 miss=1']);
  const out = JSON.parse(p.out);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.equal(out.hookSpecificOutput.additionalContext, PREFIX + '\n\n' + GREETING);
  assert.deepEqual(a.run(prompt, ['0 ' + JSONLINE]).aways, [], 'answered: not asked again');
});

test('#9605 CONTROL: a startup read answered with nothing to say is not asked again', () => {
  const a = pane();
  a.run(start(), ['0']);
  assert.deepEqual(a.run(prompt, ['0 ' + JSONLINE]).aways, []);
});

test('#9605: a retry that misses again is asked once more at the next prompt, then never', () => {
  const a = pane();
  a.run(start(), ['3']);
  assert.equal(a.run(prompt, ['3']).aways.length, 1);
  const second = a.run(prompt, ['3']);
  assert.equal(second.aways.length, 1, 'the second of AWAY_TRIES asks');
  assert.equal(second.out, '');
  assert.deepEqual(a.run(prompt, ['0 ' + JSONLINE]).aways, [], 'not a third time');
});

test('#9605: a startup whose started report failed leaves no mark (reporting being off is said instead)', () => {
  const a = pane();
  a.run(start(), ['3'], 1);
  assert.deepEqual(a.run(prompt, ['0 ' + JSONLINE]).aways, []);
});

test('#9605: a newer startup and a resume drop the mark; SessionEnd, /clear (the conversation after it never saw the greeting), a compaction and a turn end keep it', () => {
  for (const [drop, ev] of [[false, { hook_event_name: 'SessionEnd', session_id: 's', cwd: '/w' }], [false, start('clear')],
    [true, start('resume')], [false, start('compact')], [false, { hook_event_name: 'Stop', session_id: 's', cwd: '/w' }]]) {
    const a = pane();
    a.run(start(), ['3']);
    a.run(ev, ['0']);
    assert.equal(a.run(prompt, ['0 ' + JSONLINE]).aways.length, drop ? 0 : 1, JSON.stringify(ev));
  }
  const b = pane();
  b.run(start(), ['3']);
  b.run(start(), ['0']);
  assert.deepEqual(b.run(prompt, ['0 ' + JSONLINE]).aways, [], 'a newer startup');
});

test('#9605: a prompt that carries a lost-report notice puts the retry off to the next prompt', () => {
  const a = pane();
  a.run(start(), ['3']);
  fs.writeFileSync(path.join(SB, 'kosmos-report-throttle', a.p.replace(/[^A-Za-z0-9_-]/g, '_') + '.reportlost'), 'working not delivered: test');
  const lost = a.run(prompt, ['0 ' + JSONLINE]);
  assert.deepEqual(lost.aways, []);
  assert.match(lost.out, /did not reach it/);
  assert.equal(a.run(prompt, ['0 ' + JSONLINE]).aways.length, 1);
});

test('#9605: the hook\'s splice reads the board\'s own hook JSON (engine/awaydigest hookJson), not only this file\'s copy', () => {
  const real = require('./engine/awaydigest').hookJson(null, null, { openWork: { open: [], unanswered: 2 } });
  assert.ok(real.startsWith('{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"'), real);
  const a = pane();
  a.run(start(), ['3']);
  const out = JSON.parse(a.run(prompt, ['0 ' + real]).out);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.equal(out.hookSpecificOutput.additionalContext, PREFIX + '\n\n' + JSON.parse(real).hookSpecificOutput.additionalContext);
});

test('#9605: a session with no pane of its own (only an agent token) leaves no mark: every such session shares one key', () => {
  const a = pane();
  const env = { TMUX_PANE: '', KOSMOS_AGENT_TOKEN: 'ef'.repeat(8) };
  const s = a.run(start(), ['3'], 0, env);
  assert.equal(s.aways.length, 1, 'it still asks at startup');
  assert.deepEqual(a.run(prompt, ['0 ' + JSONLINE], 0, env).aways, [], 'no retry without a pane');
});
