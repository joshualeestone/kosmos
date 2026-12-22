'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11672: the colleague instruction (messages.blockBody) says a task message can be marked "FYI, no reply
 * requested" too, since #11665 (`kosmos task message --no-reply`), and that it may still be answered in the task. The
 * words it quotes are the ending the task message route really puts on the line (server.js), and the flag it names is
 * one both CLIs' usage lines show, so the instruction cannot drift from what an agent receives.
 *
 *   node --test engine/fyitask-11672.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const messages = require('./messages');

const ROOT = path.join(__dirname, '..');
const flat = (s) => s.replace(/\s*\n\s*/g, ' ');

test('kosmos#11672: the colleague instruction says a task message can be marked FYI, and gives the command to answer it in the task', () => {
  const text = flat(messages.blockBody('kim'));
  assert.match(text, /A task message sent with --no-reply ends its line with "FYI, no reply requested" where it would say how to reply in the task\./);
  assert.match(text, /It expects no answer; when something needs saying anyway, write in the task, and add --to <their-name> if the sender is not assigned to it:/);
  // The command to answer it, as every other case in the block gives one, with this machine's CLI shown.
  assert.match(text, /\S*kosmos task message <project-id> <task-number> "what you want to say"/);
});

test('kosmos#11672 control: the direct-message sentence reads as before', () => {
  const text = flat(messages.blockBody('kim'));
  assert.match(text, /A colleague's direct message carries the line whether or not it needs an answer, unless its sender marked it "FYI, no reply requested": that one carries no command and expects no answer, though you can still answer it with msg --in-reply-to when something needs saying\./);
});

test('kosmos#11672: the words the instruction quotes are the ending the route puts on a task line, and both CLIs take the flag', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.ok(server.includes("(noReply ? 'FYI, no reply requested' : 'reply in the task: kosmos task message '"),
    'the task message route no longer ends an FYI line with the words the instruction quotes');
  for (const f of ['install/kosmos', 'tools/windows/kosmos-cli.js']) {
    assert.ok(fs.readFileSync(path.join(ROOT, f), 'utf8').includes('kosmos task message [--no-reply] <project-id>'), f + ' does not show task message --no-reply');
  }
});

test('kosmos#11672: no em dash in the instruction', () => {
  assert.ok(!messages.blockBody('kim').includes('\u2014'));
});
