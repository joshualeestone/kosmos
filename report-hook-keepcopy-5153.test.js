'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* #5153 slice 4: just before Claude edits a file, the report hook asks the board to keep a copy (`kosmos keep-copy`),
 * for the four editing tools only, with jq and without it (a clean Mac has none). The real hook, a recording stand-in
 * for the CLI.
 *   node --test report-hook-keepcopy-5153.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const HOOK = path.join(__dirname, 'install', 'kosmos-report-hook.sh');
const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'rhkc-'));
const LOG = path.join(SB, 'calls.log');
const CLI = path.join(SB, 'kosmos');
/* Speaks `report` (answers with the six words, as the hook's probe expects) and records every call. */
fs.writeFileSync(CLI, '#!/bin/bash\nprintf "%s|" "$@" >> "' + LOG + '"; printf "\\n" >> "' + LOG + '"\n'
  + '[ "$1" = report ] && [ -z "${2:-}" ] && echo "started working idle needs_you blocked stopped"\n'
  // kosmos#9950: keep-copy prints what KC_REPLY holds, as the real one prints the board's hook answer.
  + '[ "$1" = keep-copy ] && [ -n "${KC_REPLY:-}" ] && printf "%s\\n" "$KC_REPLY"\nexit 0\n');
fs.chmodSync(CLI, 0o755);

function run(event, env = {}) {
  fs.writeFileSync(LOG, '');
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000,
    env: { ...process.env, KOSMOS_REPORT_CLI: CLI, TMPDIR: SB, KOSMOS_KILL_GUARD: 'off', ...env } });
  assert.equal(r.status, 0, 'the hook must let the edit go ahead: ' + r.stderr);
  return fs.readFileSync(LOG, 'utf8').split('\n').filter((l) => l.startsWith('keep-copy|'));
}
const pre = (tool, input) => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: '/w/agent', session_id: 'sess-1' });

for (const [label, env] of [['with jq', {}], ['without jq', { KOSMOS_REPORT_HOOK_NO_JQ: '1' }]]) {
  test('an Edit or a Write asks the board to keep a copy first, with the session\'s folder and id (' + label + ')', () => {
    assert.deepEqual(run(pre('Edit', { file_path: '/w/agent/notes.md', old_string: 'a', new_string: 'b' }), env),
      ['keep-copy|/w/agent/notes.md|/w/agent|sess-1|--hook|']);
    assert.deepEqual(run(pre('Write', { file_path: '/w/agent/new file.md', content: 'x' }), env),
      ['keep-copy|/w/agent/new file.md|/w/agent|sess-1|--hook|'], 'a path with a space stays one argument');
  });
  test('a command, a read or a search asks for no copy (' + label + ')', () => {
    assert.deepEqual(run(pre('Bash', { command: 'rm notes.md' }), env), []);
    assert.deepEqual(run(pre('Read', { file_path: '/w/agent/notes.md' }), env), []);
  });
}

test('a NotebookEdit keeps a copy of the notebook (its path field differs)', () => {
  assert.deepEqual(run(pre('NotebookEdit', { notebook_path: '/w/agent/a.ipynb', new_source: 'x' })), ['keep-copy|/w/agent/a.ipynb|/w/agent|sess-1|--hook|']);
});

/* kosmos#9950: keep-copy --hook prints the board's PreToolUse JSON when another agent wrote the file minutes ago; the hook
   prints that line (Claude Code hands it to the model), and nothing that is not that JSON. */
function stdoutOf(event, env = {}) {
  fs.writeFileSync(LOG, '');
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000,
    env: { ...process.env, KOSMOS_REPORT_CLI: CLI, TMPDIR: SB, KOSMOS_KILL_GUARD: 'off', ...env } });
  assert.equal(r.status, 0, 'the hook must let the edit go ahead: ' + r.stderr);
  return r.stdout;
}
const NOTICE = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'Kosmos: another agent, kitty, wrote "a.md"' } });
for (const [label, env] of [['with jq', {}], ['without jq', { KOSMOS_REPORT_HOOK_NO_JQ: '1' }]]) {
  test('kosmos#9950: the CLI\'s PreToolUse notice is printed by the hook, alone (' + label + ')', () => {
    assert.equal(stdoutOf(pre('Write', { file_path: '/w/agent/a.md', content: 'x' }), { ...env, KC_REPLY: NOTICE }), NOTICE + '\n');
  });
  test('kosmos#9950: nothing is printed when the CLI prints nothing, or anything that is not that JSON (' + label + ')', () => {
    assert.equal(stdoutOf(pre('Edit', { file_path: '/w/agent/a.md', old_string: 'a', new_string: 'b' }), env), '');
    assert.equal(stdoutOf(pre('Edit', { file_path: '/w/agent/a.md', old_string: 'a', new_string: 'b' }), { ...env, KC_REPLY: '{"kept":true}' }), '');
    assert.equal(stdoutOf(pre('Edit', { file_path: '/w/agent/a.md', old_string: 'a', new_string: 'b' }),
      { ...env, KC_REPLY: '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"x"}}' }), '', 'another event\'s JSON');
    // CONTROL: a Bash call never asks keep-copy, so a reply set for it is never printed.
    assert.equal(stdoutOf(pre('Bash', { command: 'ls' }), { ...env, KC_REPLY: NOTICE }), '');
  });
}
