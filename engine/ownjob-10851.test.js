'use strict';
/* kosmos#10851 review 1: the iPhone's NewAgent.withJob is checked against test-support/ownjob-10851-cases.json
   (ios/LogicTests/room/main.swift). This holds the file's expected values to the engine, so a later change to
   roles.withJob turns this red instead of leaving the phone pinned to old answers. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const roles = require('./roles');

const file = path.join(__dirname, '..', 'test-support', 'ownjob-10851-cases.json');
const { cases } = JSON.parse(fs.readFileSync(file, 'utf8'));

test('#10851: the shared withJob cases are the engine\'s own answers', () => {
  assert.ok(Array.isArray(cases) && cases.length >= 7, 'the cases file lost its cases');
  for (const c of cases) assert.equal(roles.withJob(c.text, c.words), c.expected, 'stale expected value for ' + JSON.stringify(c.words));
});

test('#10851: the cases cover CRLF, a heading at the start, and no heading', () => {
  assert.ok(cases.some((c) => c.text.includes('\r\n')), 'no CRLF case');
  assert.ok(cases.some((c) => c.text.startsWith('\n## ')), 'no heading-at-the-start case');
  assert.ok(cases.some((c) => !c.text.includes('\n## ')), 'no case without a heading');
});

test('#10851: the iPhone suite reads the same file and count', () => {
  const swift = fs.readFileSync(path.join(__dirname, '..', 'ios', 'LogicTests', 'room', 'main.swift'), 'utf8');
  assert.ok(swift.includes('test-support/ownjob-10851-cases.json'), 'the phone suite no longer reads the cases');
  assert.ok(swift.includes('cases.count == ' + cases.length + ' {'), 'the phone suite expects a different number of cases');
});
