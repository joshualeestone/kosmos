'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#9096 item 3: a project member is taught --no-reply for a post or message that only closes a thread, so it
 * arrives marked no reply requested instead of with the answer command. (A delivery test is no longer one of them: it
 * sends nothing, kosmos#9240, probe-9240.test.js.)
 *
 *   node --test engine/fyihint-9096.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fyi-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fyi-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');

const P = [{ id: 'p1', name: 'Henderson lease', folder: '/tmp/henderson', agents: ['writer'] }];
// kosmos#9240: "or tests delivery" is gone: a delivery check sends nothing, it reads msg --status (probe-9240.test.js).
const RULE = 'When a post or message only closes a thread (thanks, nothing needed), put --no-reply first:';

const END = 'nobody is asked to answer it, so name only who must see it.';
// The rule's text, from its first line to its closing sentence. Not a fixed width: each command carries the CLI's
// full path, which is about 120 characters in the release cut. The bound keeps the slice inside this one rule.
function ruleText() {
  const text = projects.blockBody(P, 'writer');
  const at = text.indexOf(RULE);
  assert.ok(at >= 0, 'the rule is missing from the member block');
  const stop = text.indexOf(END, at);
  assert.ok(stop > at, 'the rule has lost its closing sentence');
  assert.ok(stop - at < 2000, 'the closing sentence found is ' + (stop - at) + ' characters after the rule');
  return text.slice(at, stop + END.length);
}

test('a member is taught --no-reply for closing notes, on both post and msg, as a leading flag', () => {
  const rest = ruleText();
  assert.match(rest, /`\S*kosmos post --no-reply <project-id> \.\.\.`/);
  assert.match(rest, /`\S*kosmos msg --no-reply <agent> \.\.\.`/);
  assert.match(rest, /`\S*kosmos task message --no-reply <project-id> <task-number> \.\.\.`/);   // kosmos#11665
});

test('control: a block with no member (no session name) does not carry it, as the other member rules', () => {
  assert.ok(!projects.blockBody(P, '').includes(RULE));
});

test('the taught flag is one both CLIs take as a leading flag on post and msg', () => {
  const root = path.join(__dirname, '..');
  const sh = fs.readFileSync(path.join(root, 'install/kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(root, 'tools/windows/kosmos-cli.js'), 'utf8');
  for (const verb of ['post', 'msg', 'task message']) {   // kosmos#11665: task message too
    assert.ok(sh.includes('Usage: kosmos ' + verb + ' [--no-reply]'), 'install/kosmos ' + verb + ' has no leading --no-reply');
    assert.ok(win.includes('Usage: kosmos ' + verb + ' [--no-reply]'), 'Windows CLI ' + verb + ' has no leading --no-reply');
  }
});

test('no em dash in the new lines', () => {
  assert.ok(!/[—]|&mdash;|&#8212;|&#x2014;/i.test(ruleText()));
});
