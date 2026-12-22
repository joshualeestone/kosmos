'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11672: the colleague instruction (messages.blockBody) says a task line can end with "FYI, no reply
 * requested" too, since #11665 (`kosmos task message --no-reply`), that such a line expects no answer, and that one
 * can still be answered in the task. It is a few words in the direct-message sentence, not a paragraph: pm's brief sits
 * just under the ceiling in engine/create.brief-size-8735.test.js. The words it quotes are the ending the task message route really
 * puts on the line (server.js), and both CLIs take the flag, so the instruction cannot drift from what an agent receives.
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

test('kosmos#11672: the colleague instruction says a task line ending "FYI, no reply requested" expects no answer', () => {
  const text = flat(messages.blockBody('kim'));
  assert.match(text, /unless its sender marked it "FYI, no reply requested": that one \(or a task line ending so\) carries no command and expects no answer,/);
  // A task line has no message to answer with msg --in-reply-to, so the sentence names the task as the other way.
  assert.match(text, /though you can still answer it with msg --in-reply-to or in the task when something needs saying\./);
});

test('kosmos#11672 control: the direct-message sentence keeps its start and its end around the parenthesis', () => {
  const text = flat(messages.blockBody('kim'));
  assert.match(text, /A colleague's direct message carries the line whether or not it needs an answer, unless its sender marked it "FYI, no reply requested": that one /);
  assert.match(text, /\. Otherwise, answer it when you have something to add\./);
  assert.match(text, /\S*kosmos msg --no-reply <their-name> "what you want to tell them"/);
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
