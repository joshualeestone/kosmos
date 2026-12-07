'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#7535: Meta Muse names a file it changed only AFTER the write. These lines are from two real headless turns
   (Muse Code 1.4.25, 2026-12-05, the arguments turnArgs builds), copied whole; only my scratch folder's path was
   replaced. The turn that used the shell is here too: it names no file at all. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const run = require('./muserun');

const REAL = {
  INTENT_EDIT: "{\"schema_version\":1,\"id\":\"01a249af-5d03-7c51-a578-f928311cd7f8\",\"stream\":{\"kind\":\"session\",\"id\":\"c1921cc3-ff03-475b-850c-bad42ab67050\"},\"sequence\":35,\"recorded_at\":1796532559107208,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"payload_type\":\"task.lifecycle.side_effect_intent\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"task_lifecycle\",\"command_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249af-4974-7e31-899a-0053e27467a0\"},\"task_stream\":{\"kind\":\"task\",\"id\":\"01a249af-5ced-7c51-bb8a-0cee675d1ed4\"},\"task_id\":\"01a249af-5ced-7c51-bb8a-0cee675d1ed4\",\"event\":{\"kind\":\"side_effect_intent\",\"task_id\":\"01a249af-5ced-7c51-bb8a-0cee675d1ed4\",\"operation\":\"tool:edit_file\",\"idempotency_key\":\"tool:call_01a249af59ec70baae7be7b0f439ce19\",\"policy_decision\":\"allow:policy\",\"cancellation_handle\":null,\"parent_task_id\":null}}}",
  RESULT_EDIT: "{\"schema_version\":1,\"id\":\"01a249af-5d31-7e00-ab1f-748b6d260b33\",\"stream\":{\"kind\":\"session\",\"id\":\"c1921cc3-ff03-475b-850c-bad42ab67050\"},\"sequence\":40,\"recorded_at\":1796532559153779,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"payload_type\":\"tool.result\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"tool_result\",\"command_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249af-4974-7e31-899a-0053e27467a0\"},\"call_id\":\"call_01a249af59ec70baae7be7b0f439ce19\",\"text\":\"edited\\nchanged lines: line 2\\n--- original\\n+++ updated\\n@@\\n-beta\\n+delta\\n\",\"edit_facts\":{\"tool_name\":\"edit_file\",\"path\":\"list.txt\",\"added\":1,\"removed\":1},\"correlation_facts\":{\"tool_name\":\"edit_file\",\"outcome\":\"success\"}}}",
  INTENT_WRITE: "{\"schema_version\":1,\"id\":\"01a249af-664c-7d13-a2a0-b61a1d57229c\",\"stream\":{\"kind\":\"session\",\"id\":\"c1921cc3-ff03-475b-850c-bad42ab67050\"},\"sequence\":53,\"recorded_at\":1796532561484125,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"payload_type\":\"task.lifecycle.side_effect_intent\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"task_lifecycle\",\"command_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249af-4974-7e31-899a-0053e27467a0\"},\"task_stream\":{\"kind\":\"task\",\"id\":\"01a249af-6638-7e12-998f-de6d20e28f66\"},\"task_id\":\"01a249af-6638-7e12-998f-de6d20e28f66\",\"event\":{\"kind\":\"side_effect_intent\",\"task_id\":\"01a249af-6638-7e12-998f-de6d20e28f66\",\"operation\":\"tool:write_file\",\"idempotency_key\":\"tool:call_01a249af62607367a98cb706840ad555\",\"policy_decision\":\"allow:policy\",\"cancellation_handle\":null,\"parent_task_id\":null}}}",
  RESULT_WRITE: "{\"schema_version\":1,\"id\":\"01a249af-667b-7522-9a27-cd57b73fe680\",\"stream\":{\"kind\":\"session\",\"id\":\"c1921cc3-ff03-475b-850c-bad42ab67050\"},\"sequence\":58,\"recorded_at\":1796532561531045,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"payload_type\":\"tool.result\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"tool_result\",\"command_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249af-4974-7e31-899a-0053e27467a0\"},\"call_id\":\"call_01a249af62607367a98cb706840ad555\",\"text\":\"wrote 22 bytes to /tmp/muse-7535/ws2/made.txt\",\"edit_facts\":{\"tool_name\":\"write_file\",\"path\":\"made.txt\",\"added\":1},\"correlation_facts\":{\"tool_name\":\"write_file\",\"outcome\":\"success\"}}}",
  INTENT_BASH: "{\"schema_version\":1,\"id\":\"01a249ae-c9a7-7f31-8f68-bb703b46c85c\",\"stream\":{\"kind\":\"session\",\"id\":\"6387f9e9-7c16-4b35-9b87-be1dd5cea1d7\"},\"sequence\":35,\"recorded_at\":1796532521383306,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\",\"payload_type\":\"task.lifecycle.side_effect_intent\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"task_lifecycle\",\"command_id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\"},\"task_stream\":{\"kind\":\"task\",\"id\":\"01a249ae-b9e4-7e83-95d1-2a8887274d90\"},\"task_id\":\"01a249ae-b9e4-7e83-95d1-2a8887274d90\",\"event\":{\"kind\":\"side_effect_intent\",\"task_id\":\"01a249ae-b9e4-7e83-95d1-2a8887274d90\",\"operation\":\"tool:bash\",\"idempotency_key\":\"tool:call_01a249aeb871718eaad3aa3bc9c46a24\",\"policy_decision\":\"allow:llm_judge\",\"cancellation_handle\":null,\"parent_task_id\":null}}}",
  RESULT_BASH: "{\"schema_version\":1,\"id\":\"01a249ae-c9dd-7911-b321-25c4f7cd1599\",\"stream\":{\"kind\":\"session\",\"id\":\"6387f9e9-7c16-4b35-9b87-be1dd5cea1d7\"},\"sequence\":39,\"recorded_at\":1796532521437248,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\",\"payload_type\":\"tool.result\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"tool_result\",\"command_id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249ae-a0c4-7043-aa2e-437a3013c0d7\"},\"call_id\":\"call_01a249aeb871718eaad3aa3bc9c46a24\",\"text\":\"{\\n  \\\"chunk_id\\\": \\\"exec-2-1\\\",\\n  \\\"command\\\": \\\"printf 'second line\\\\\\\\n' >> notes.txt && printf 'hello' > hello.txt && echo \\\\\\\"notes:\\\\\\\" && cat notes.txt && echo \\\\\\\"hello hex:\\\\\\\" && od -c hello.txt && od -c notes.txt\\\",\\n  \\\"description\\\": \\\"Append line and create hello file\\\",\\n  \\\"exit_code\\\": 0,\\n  \\\"terminal_status\\\": \\\"completed\\\",\\n  \\\"output\\\": \\\"notes:\\\\nfirst line\\\\nsecond line\\\\nhello hex:\\\\n0000000    h   e   l   l   o                                            \\\\n0000005\\\\n0000000    f   i   r   s   t       l   i   n   e  \\\\\\\\n   s   e   c   o   n\\\\n0000020    d       l   i   n   e  \\\\\\\\n                                    \\\\n0000027\\\\n\\\",\\n  \\\"original_output_bytes\\\": 276,\\n  \\\"original_output_tokens\\\": 69,\\n  \\\"truncated\\\": false\\n}\",\"correlation_facts\":{\"tool_name\":\"bash\",\"outcome\":\"success\"}}}",
  MODEL: "{\"schema_version\":1,\"id\":\"01a249af-498e-7f42-af25-c50272b25920\",\"stream\":{\"kind\":\"session\",\"id\":\"c1921cc3-ff03-475b-850c-bad42ab67050\"},\"sequence\":3,\"recorded_at\":1796532554126260,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"payload_type\":\"run.model.configured\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"run_model_configured\",\"command_id\":\"01a249af-4974-7e31-899a-0053e27467a0\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249af-4974-7e31-899a-0053e27467a0\"},\"provider_id\":\"meta\",\"profile_id\":\"tbh\",\"model_id\":\"muse-wonder-1.0\",\"display_label\":\"muse-wonder-1.0\",\"source\":\"startup\"}}",
  // The third turn: `--approval-mode never` (as the front runs it), files OUTSIDE the workspace.
  RESULT_EDIT_OUTSIDE: "{\"schema_version\":1,\"id\":\"01a249b8-71db-7901-a13e-493787cbd2e7\",\"stream\":{\"kind\":\"session\",\"id\":\"ea465c91-41a0-4926-be0e-e8d2ed7ffa6d\"},\"sequence\":40,\"recorded_at\":1796533154267988,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\",\"payload_type\":\"tool.result\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"tool_result\",\"command_id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\"},\"call_id\":\"call_01a249b870cf704fbf586124951d94ad\",\"text\":\"edited\\nchanged lines: line 2\\n--- original\\n+++ updated\\n@@\\n-two\\n+deux\\n\",\"edit_facts\":{\"tool_name\":\"edit_file\",\"path\":\"/tmp/muse-7535/proj3/plan.txt\",\"added\":1,\"removed\":1},\"correlation_facts\":{\"tool_name\":\"edit_file\",\"outcome\":\"success\"}}}",
  RESULT_WRITE_OUTSIDE: "{\"schema_version\":1,\"id\":\"01a249b8-797d-7760-81c8-d77d9c6d6270\",\"stream\":{\"kind\":\"session\",\"id\":\"ea465c91-41a0-4926-be0e-e8d2ed7ffa6d\"},\"sequence\":58,\"recorded_at\":1796533156221977,\"record_type\":\"event\",\"durability\":\"durable\",\"causation_id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\",\"payload_type\":\"tool.result\",\"payload_schema_version\":1,\"payload\":{\"kind\":\"tool_result\",\"command_id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\",\"run_stream\":{\"kind\":\"run\",\"id\":\"01a249b8-5b0c-7620-94c5-2677d8e4c501\"},\"call_id\":\"call_01a249b8770072ae98e07fbac51ba6fc\",\"text\":\"wrote 13 bytes to /tmp/muse-7535/proj3/new.txt\",\"edit_facts\":{\"tool_name\":\"write_file\",\"path\":\"/tmp/muse-7535/proj3/new.txt\",\"added\":1},\"correlation_facts\":{\"tool_name\":\"write_file\",\"outcome\":\"success\"}}}",
};
const ev = (k) => JSON.parse(REAL[k]);

test('#7535: the real result of edit_file and write_file names the file, relative to the workspace', () => {
  assert.equal(run.editOf(ev('RESULT_EDIT')), 'list.txt');
  assert.equal(run.editOf(ev('RESULT_WRITE')), 'made.txt');
  // A file outside the workspace is named by its absolute path (review 1, W1: the case the board records).
  assert.equal(run.editOf(ev('RESULT_EDIT_OUTSIDE')), '/tmp/muse-7535/proj3/plan.txt');
  assert.equal(run.editOf(ev('RESULT_WRITE_OUTSIDE')), '/tmp/muse-7535/proj3/new.txt');
  // What the design rests on, as captured: the event BEFORE the write names the tool and no file. These lines are a
  // record of that day's Muse, not a watch on tomorrow's: a later Muse that names the file there changes no test.
  for (const k of ['INTENT_EDIT', 'INTENT_WRITE']) {
    const p = ev(k).payload;
    assert.equal(ev(k).payload_type, 'task.lifecycle.side_effect_intent');
    assert.match(p.event.operation, /^tool:(edit|write)_file$/);
    assert.equal(JSON.stringify(p).includes('.txt'), false, k + ' names a file: the record could move before the write');
    assert.equal(run.editOf(ev(k)), null);
  }
  // And the result came after the intent, by well under filewriters' two seconds (microseconds in the capture).
  assert.ok(ev('RESULT_EDIT').recorded_at - ev('INTENT_EDIT').recorded_at < 2000000);
  assert.ok(ev('RESULT_WRITE').recorded_at - ev('INTENT_WRITE').recorded_at < 2000000);
});

test('#7535: a write made through the shell names no file, so nothing is recorded for it', () => {
  assert.equal(ev('RESULT_BASH').payload.correlation_facts.tool_name, 'bash');
  assert.match(ev('RESULT_BASH').payload.text, />> notes\.txt/, 'premise: this turn did change a file');
  assert.equal(run.editOf(ev('RESULT_BASH')), null);
  assert.equal(run.editOf(ev('INTENT_BASH')), null);
});

test('#7535: editOf refuses what is not a finished edit', () => {
  const ok = ev('RESULT_EDIT');
  const With = (f) => { const o = JSON.parse(REAL.RESULT_EDIT); f(o); return o; };
  assert.equal(run.editOf(ok), 'list.txt');   // CONTROL
  assert.equal(run.editOf(With((o) => { o.payload.correlation_facts.outcome = 'error'; })), null, 'a failed tool changed nothing');
  assert.equal(run.editOf(With((o) => { delete o.payload.correlation_facts; })), 'list.txt', 'no outcome stated: the facts stand');
  assert.equal(run.editOf(With((o) => { o.payload_type = 'task.lifecycle.output'; })), null);
  assert.equal(run.editOf(With((o) => { o.payload.edit_facts.path = ''; })), null);
  assert.equal(run.editOf(With((o) => { o.payload.edit_facts.path = 7; })), null);
  assert.equal(run.editOf(With((o) => { o.payload.edit_facts.path = 'a\nb.txt'; })), null, 'a control character names another file');
  assert.equal(run.editOf(With((o) => { delete o.payload.edit_facts; })), null);
  for (const junk of [null, undefined, 7, 'x', {}, { payload_type: 'tool.result' }, { payload_type: 'tool.result', payload: 3 }]) assert.equal(run.editOf(junk), null);
});

test('#7535: the watcher names each edit once, in order, across chunk boundaries, and still names the model', () => {
  const edits = []; const models = [];
  const w = run.modelWatcher((m) => models.push(m), (f) => edits.push(f));
  const stream = [REAL.MODEL, REAL.INTENT_EDIT, REAL.RESULT_EDIT, REAL.INTENT_BASH, REAL.RESULT_BASH, REAL.INTENT_WRITE, REAL.RESULT_WRITE].join('\n') + '\n';
  const buf = Buffer.from(stream, 'utf8');
  for (let i = 0; i < buf.length; i += 97) w(buf.subarray(i, i + 97));   // cut mid-line and mid-character
  assert.deepEqual(edits, ['list.txt', 'made.txt']);
  assert.equal(models.length, 1);
  // With no edit callback (every caller before this card) nothing changes and nothing throws.
  const m2 = []; const w2 = run.modelWatcher((m) => m2.push(m));
  w2(buf);
  assert.deepEqual(m2, models);
  // A callback that throws never ends the stream: the next edit is still named.
  const e3 = []; let first = true;
  const w3 = run.modelWatcher(() => {}, (f) => { if (first) { first = false; throw new Error('boom'); } e3.push(f); });
  w3(buf);
  assert.deepEqual(e3, ['made.txt']);
  // An unfinished last line is not acted on.
  const e4 = []; const w4 = run.modelWatcher(() => {}, (f) => e4.push(f));
  w4(Buffer.from(REAL.RESULT_EDIT, 'utf8'));
  assert.deepEqual(e4, []);
});

test('#7535 review 1: a long edit result is still read, a line that only mentions edit_facts still names its model', () => {
  // W2: edit_file's result carries the whole diff before edit_facts, on one line.
  const big = (n) => { const o = JSON.parse(REAL.RESULT_EDIT); o.payload.text = 'x'.repeat(n); return JSON.stringify(o) + '\n'; };
  const named = (n, withEdit = true) => { const e = []; const w = withEdit ? run.modelWatcher(() => {}, (f) => e.push(f)) : run.modelWatcher((m) => e.push(m)); w(Buffer.from(big(n) + REAL.RESULT_WRITE + '\n' + REAL.MODEL + '\n')); return e; };
  assert.deepEqual(named(1000), ['list.txt', 'made.txt']);   // CONTROL
  assert.deepEqual(named(200000), ['list.txt', 'made.txt'], 'a large rewrite named nobody');
  assert.deepEqual(named(run.EDIT_LINE_MAX + 10), ['made.txt'], 'a line past the cap was read, or took the next line with it');
  // Review 2: the same over-long line arriving in pieces, as a pipe delivers it, is dropped by the other path.
  const e5 = []; const w5 = run.modelWatcher(() => {}, (f) => e5.push(f));
  const whole = Buffer.from(big(run.EDIT_LINE_MAX + 10) + REAL.RESULT_WRITE + '\n');
  for (let i = 0; i < whole.length; i += 65536) w5(whole.subarray(i, i + 65536));
  assert.deepEqual(e5, ['made.txt'], 'a line past the cap, in pieces, was read or took the next line with it');
  // Without an edit callback the old cap stands: the long line is skipped and the model after it is named.
  assert.equal(named(200000, false).length, 1);
  // N1: a model line that happens to hold the words edit_facts still names the model.
  const o = JSON.parse(REAL.MODEL); o.payload.note = 'edit_facts';
  const models = []; const edits = [];
  run.modelWatcher((m) => models.push(m), (f) => edits.push(f))(Buffer.from(JSON.stringify(o) + '\n'));
  assert.deepEqual([models.length, edits.length], [1, 0]);
});
