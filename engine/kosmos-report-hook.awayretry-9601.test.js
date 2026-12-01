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
  /* extra.reportDown: every /api/report fails (a board still starting); extra.source: the SessionStart source. An away
     answer of { status, body } is returned as that status. */
  const run = async (event, away, extra) => {
    const seen = []; const printed = [];
    const answers = away.slice();
    const fetchImpl = async (url) => {
      seen.push(url);
      if (/\/api\/away\?/.test(url)) {
        const a = answers.length ? answers.shift() : '';
        if (a === 'THROW') throw new Error('aborted');
        if (a && typeof a === 'object') return { ok: a.status === 200, status: a.status, text: async () => a.body || '' };
        return { ok: true, status: 200, text: async () => a };
      }
      if (extra && extra.reportDown) throw new Error('connection refused');
      return { ok: true, status: 200, text: async () => JSON.stringify({ recorded: true }) };
    };
    const input = event === 'SessionStart' ? { hook_event_name: 'SessionStart', source: (extra && extra.source) || 'startup' } : { hook_event_name: event, prompt: 'hi' };
    await hook.main({ input: JSON.stringify(input), url: 'http://127.0.0.1:1', boardToken: null, throttleDir: dir,
      now: () => Date.now(), ppid, env: (extra && extra.env) || TOKEN, fetchImpl, stdout: (s) => printed.push(s), waitRetryMs: 0,
      ...(extra && extra.proveBoard ? { proveBoard: extra.proveBoard } : {}) });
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
  assert.match(out.hookSpecificOutput.additionalContext, /^The startup summary Kosmos could not give at the start of this session, counted as of now, so a message from the person in this prompt is among the unanswered it counts:\n\n/);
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

test('#9601: a prompt whose own report the board did not take keeps the mark for the next one', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  const down = await a.run('UserPromptSubmit', [JSONLINE], { reportDown: true });
  assert.equal(down.aways.length, 0, 'the retry is not spent on a board that did not take the report');
  const up = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(up.aways.length, 1);
  assert.equal(up.printed.length, 1);
});

/* Only a 200 is an answer: a refusal on a board just up after a reboot can be a race (the roster row not yet there), and
   one more ask, once, costs less than the person's messages going unsaid. */
test('#9601: any answer but a 200 at the startup (a 403, a 503) is retried at the next prompt', async () => {
  for (const status of [403, 503]) {
    const a = agent();
    await a.run('SessionStart', [{ status, body: '' }]);
    assert.equal((await a.run('UserPromptSubmit', [JSONLINE])).aways.length, 1, status + ' was not retried');
  }
});

test('#9601: a session that ends, or a /clear, drops its miss; a turn end does not', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  await a.run('SessionEnd', []);
  assert.equal((await a.run('UserPromptSubmit', [JSONLINE])).aways.length, 0, 'SessionEnd');
  const b = agent();
  await b.run('SessionStart', ['THROW']);
  await b.run('SessionStart', [], { source: 'clear' });
  assert.equal((await b.run('UserPromptSubmit', [JSONLINE])).aways.length, 0, '/clear');
  const c = agent();
  await c.run('SessionStart', ['THROW']);
  await c.run('Stop', []);
  assert.equal((await c.run('UserPromptSubmit', [JSONLINE])).aways.length, 1, 'a Stop must not drop it');
  // A relaunch after a crash (no SessionEnd) comes back as a resume: that session is not this one.
  const r = agent();
  await r.run('SessionStart', ['THROW']);
  await r.run('SessionStart', [], { source: 'resume' });
  assert.equal((await r.run('UserPromptSubmit', [JSONLINE])).aways.length, 0, 'resume');
  // A compaction carries on the same session, so the miss stays.
  const k = agent();
  await k.run('SessionStart', ['THROW']);
  await k.run('SessionStart', [], { source: 'compact' });
  assert.equal((await k.run('UserPromptSubmit', [JSONLINE])).aways.length, 1, 'compact must not drop it');
});

test('#9601: a newer startup whose own report fails still forgets an older miss', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  await a.run('SessionStart', [], { reportDown: true });
  assert.equal((await a.run('UserPromptSubmit', [JSONLINE])).aways.length, 0);
});

test('#9601: a startup whose proof of the board fails before the away read is a miss too', async () => {
  const a = agent();
  let proofs = 0;
  // The first proof is the started report's; the second, the away read's, fails (a board still coming up).
  const s = await a.run('SessionStart', [JSONLINE], { proveBoard: async () => { proofs += 1; return proofs === 1; } });
  assert.equal(proofs, 2, 'the away read was proved separately');
  assert.equal(s.aways.length, 0, 'no away read went to an unproved board');
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 1, 'the next prompt asks once more');
});

test('#9601: a prompt that carries a lost-report notice keeps the miss for the next prompt', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  fs.writeFileSync(path.join(a.dir, hook.throttleKey(TOKEN, 0) + '.reportlost'), 'working not delivered: test');
  const lost = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(lost.aways.length, 0, 'the notice prompt does not also retry');
  assert.match(lost.printed.join(''), /did not reach it/, 'the lost-report notice is what that prompt said');
  const next = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(next.aways.length, 1, 'the retry comes at the next prompt');
});

test('#9601: a retry answered with nothing to say prints nothing and is not tried again', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  const p = await a.run('UserPromptSubmit', ['']);
  assert.equal(p.aways.length, 1);
  assert.deepEqual(p.printed, []);
  assert.equal((await a.run('UserPromptSubmit', [JSONLINE])).aways.length, 0);
});

test('#9601: a newer startup forgets an older miss', async () => {
  const a = agent();
  await a.run('SessionStart', ['THROW']);
  await a.run('SessionStart', ['']);   // the next session's own read was answered
  const p = await a.run('UserPromptSubmit', [JSONLINE]);
  assert.equal(p.aways.length, 0);
});
