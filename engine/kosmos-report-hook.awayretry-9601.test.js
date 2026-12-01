'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9601: on Windows the startup greeting (/api/away?as=hook, with the person's unanswered messages) had one
 * budget for the proof and the fetch, and a read the board never answered dropped it with no sign. Now a startup read
 * that was never answered is marked, and the agent's next prompt asks once more with a budget of its own and says it
 * there. A board that answered with nothing to say is not asked again (the control), and the retry happens once only.
 *
 *   node --test engine/kosmos-report-hook.awayretry-9601.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-hook-9601-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;

const test = require('node:test');
const assert = require('node:assert/strict');
const hook = require('./kosmos-report-hook');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const TOKEN = { KOSMOS_AGENT_TOKEN: 'b2b2b2' };
const GREETING = 'Kosmos: waiting on this agent now: 1 direct message from the person it has not answered: kosmos inbox --unanswered.';
const JSONLINE = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: GREETING } });
let n = 0;

/* One agent's hook runs, sharing a throttle folder. `away` is the queue of answers to /api/away: a string is the body,
   'THROW' a read that never finished (an abort). Every other request is a recorded report. */
function agent() {
  n += 1;
  const dir = path.join(SANDBOX, 'throttle-' + n);
  const ppid = 5000 + n;
  const run = async (event, away, extra) => {
    const seen = []; const printed = [];
    const answers = away.slice();
    const fetchImpl = async (url) => {
      seen.push(url);
      if (/\/api\/away\?/.test(url)) {
        const a = answers.length ? answers.shift() : '';
        if (a === 'THROW') throw new Error('aborted');
        return { ok: true, status: 200, text: async () => a };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ recorded: true }) };
    };
    const input = event === 'SessionStart' ? { hook_event_name: 'SessionStart', source: 'startup' } : { hook_event_name: event, prompt: 'hi' };
    await hook.main({ input: JSON.stringify(input), url: 'http://127.0.0.1:1', boardToken: null, throttleDir: dir,
      now: () => Date.now(), ppid, env: (extra && extra.env) || TOKEN, fetchImpl, stdout: (s) => printed.push(s), waitRetryMs: 0 });
    return { seen, printed, aways: seen.filter((u) => /\/api\/away\?/.test(u)) };
  };
  return { run, dir };
}

test('#9601: a startup read never answered is said at the next prompt, once, as that prompt\'s context', async () => {
  const a = agent();
  const s = await a.run('SessionStart', ['THROW']);
  assert.equal(s.aways.length, 1);
  assert.deepEqual(s.printed, [], 'nothing to print at the startup');
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 1, 'the next prompt asks once more: ' + p.seen.join(', '));
  assert.match(p.aways[0], /\/api\/away\?as=hook&/);
  assert.equal(p.printed.length, 1, p.printed.join(''));
  const out = JSON.parse(p.printed[0]);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /^Kosmos could not finish this at the start of this session, so it says it now\.\n\n/);
  assert.ok(out.hookSpecificOutput.additionalContext.endsWith(GREETING));
  const again = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(again.aways.length, 0, 'asked once only');
});

test('#9601 CONTROL: a board that answered with nothing to say is not asked again at the next prompt', async () => {
  const a = agent();
  await a.run('SessionStart', ['']);
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 0, p.seen.join(', '));
  assert.deepEqual(p.printed, []);
});

test('#9601: a startup greeting that was printed is not said again', async () => {
  const a = agent();
  const s = await a.run('SessionStart', [JSONLINE]);
  assert.deepEqual(s.printed, [JSONLINE + '\n']);
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 0);
});

test('#9601: a retry the board does not answer either prints nothing and is not tried a third time', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  const p = await a.run('UserPromptSubmit', ['THROW']);
  assert.equal(p.aways.length, 1);
  assert.deepEqual(p.printed, []);
  const q = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(q.aways.length, 0);
});

test('#9601: a newer startup forgets an older miss', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  await a.run('SessionStart', ['']);   // the next session's own read was answered
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 0);
});
