'use strict';
require('../test-support/tmpscope');
/* A slash is an ordinary base64 character: a key may start with one or hold two together, and a file path is still a
   path. Both with { plain: true } (the backup) and without. Made-up values only, joined so no scanner reads them whole. */
const test = require('node:test');
const assert = require('node:assert');
const { mask } = require('./secretmask');

const OPTS = [{ plain: true }, undefined];
const kinds = (t, o) => mask(t, o).fired.map((f) => f.kind);
const LED = '/Jq7XvRt2mW' + 'pL4sKd9ZbYc3NfHg6TuEa8VxQo5iM';      // starts with a slash
const DOUBLE = 'Jq7XvRt2mW' + '//pL4sKd9ZbYc3NfHg6TuEa8VxQo5i';     // two slashes together
const ORDINARY = 'Jq7XvRt2mWp' + 'L4sKd9ZbYc3NfHg6TuEa8VxQo5iMr';   // neither

test('the fixtures have the shape the rule is about', () => {
  for (const k of [LED, DOUBLE, ORDINARY]) assert.match(k, /^[A-Za-z0-9+/]{40}$/);
});

test('a key that starts with a slash is masked beside a telling name, and the name is kept', () => {
  for (const o of OPTS) {
    for (const head of ['password: ', 'aws_secret_access_key = ', 'DB_PASSWORD=', 'token: ', 'My password is ']) {
      const r = mask(head + LED, o);
      assert.ok(!r.text.includes(LED.slice(1, 12)), head);
      assert.ok(r.text.startsWith(head), head);
      assert.deepEqual(r.fired.map((f) => f.kind), ['assigned_secret'], head);
    }
  }
});

test('secretAccessKey, as JSON writes it, is a telling name', () => {
  for (const o of OPTS) {
    for (const name of ['secretAccessKey', 'SecretAccessKey', 'awsSecretAccessKey', 'aws_secret_access_key']) {
      for (const k of [LED, DOUBLE, ORDINARY]) assert.deepEqual(kinds(`{"${name}": "${k}"}`, o), ['assigned_secret'], name);
    }
    // A short value only the name can catch, so this arm cannot pass through the random-run rule.
    assert.deepEqual(kinds('{"secretAccessKey": "Ab3dEf7h"}', o), ['assigned_secret']);
    assert.deepEqual(kinds('{"accessKeyLabel2": "Ab3dEf7h"}', o), [], 'CONTROL: another name is not');
  }
});

test('a setting read from the environment is not a key; a value that only resembles one is', () => {
  for (const o of OPTS) {
    for (const v of ['env.R2_SECRET_ACCESS_KEY', 'process.env.S3_SECRET_KEY', 'import.meta.env.APP2_SECRET', 'process.env.S3_SECRET_KEY!']) {
      assert.deepEqual(kinds(`secretAccessKey: ${v} }`, o), [], v);
      assert.deepEqual(kinds(`password: ${v},`, o), [], v);
    }
    for (const v of ['env.Ab3dEf7hXy', 'env.AB3DEF7H', 'env.R2_SECRET_ACCESS_KEY-ab3d', 'xenv.R2_SECRET_KEY']) assert.deepEqual(kinds(`password: ${v}`, o), ['assigned_secret'], v);
  }
});

test('"the access key is" in words still works beside the new name', () => {
  for (const o of OPTS) assert.deepEqual(kinds('the access key is Ab3dEf7hXy', o), ['assigned_secret']);
});

test('a 40-character key standing alone is masked when a slash is first or two are together', () => {
  for (const o of OPTS) {
    for (const k of [LED, DOUBLE]) {
      for (const t of [k, `use ${k}. Then go`, `(${k})`, `"${k}"`, `first\n${k}\nlast`, `X=${k}`]) {
        assert.deepEqual(kinds(t, o), ['long_token'], t.replace(k, 'KEY'));
      }
    }
  }
});

test('one piece that reads as a folder name does not make a key a path', () => {
  const k = '/work/Jq7XvRt2mW' + 'pL4sKd9ZbYc3NfHg6TuEa8Vx';
  assert.equal(k.length, 40);
  for (const o of OPTS) {
    assert.deepEqual(kinds(k, o), ['long_token']);
    assert.deepEqual(kinds('password: ' + k, o), ['assigned_secret']);
  }
});

test('file paths stay readable, alone and beside a telling name', () => {
  const PATHS = [
    '/Users/agent1/work/Library/Projects/Notes',
    '/Users/agent1/Developer/CoreSimulator/Devs',   // not all plain words to isPlainPath, and no key
    '/Users/agent1/work/workspaces/myprojects',     // exactly 40 characters
    '///usr/Frameworks/CoreGraphics/2/Headers',     // exactly 40, slashes together
    '/Users/agent1/.config/secrets/token-file',
    '/Users/me/Library/Application',
  ];
  for (const o of OPTS) {
    for (const p of PATHS) {
      for (const t of [p, `see ${p} for it`, `TOKEN_FILE=${p}`, `password: ${p}`]) assert.deepEqual(kinds(t, o), [], t);
    }
  }
  assert.equal(PATHS[2].length, 40);
  assert.equal(PATHS[3].length, 40);
});

test('only exactly 40 characters standing alone: a longer run, or part of an address, is left to the other rules', () => {
  for (const o of OPTS) {
    assert.deepEqual(kinds(LED + 'Zz', o), []);
    assert.deepEqual(kinds(LED.slice(0, 39), o), []);
    assert.deepEqual(kinds('~' + LED, o), []);
    assert.deepEqual(kinds(LED + '.json', o), []);
  }
});

test('a long text of base64 characters and slashes is read in ordinary time', () => {
  for (const t of ['/'.repeat(200000), 'Ab3/'.repeat(50000), ('a'.repeat(39) + ' ').repeat(5000), 'password: /' + 'Ab'.repeat(100000)]) {
    const t0 = process.hrtime.bigint();
    mask(t, { plain: true });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 5000, `${t.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
});
