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

test('secretAccessKey, as JSON and code write it, is a telling name for a value with the shape of a key', () => {
  const MID = 'Ab3dEf7hJk' + '9mNp2q';      // 16 characters: only the name can catch it, not the random-run rule
  for (const o of OPTS) {
    for (const name of ['secretAccessKey', 'SecretAccessKey', 'awsSecretAccessKey', 's3SecretAccessKey', 'r2_secretAccessKey']) {
      for (const k of [LED, DOUBLE, ORDINARY, MID]) assert.deepEqual(kinds(`{"${name}": "${k}"}`, o), ['assigned_secret'], name);
      assert.equal(mask(`{${name}:${MID}}`, o).text, `{${name}:\u2022\u2022\u2022\u2022}`, 'the brace is kept');
    }
    for (const t of [`set secretAccessKey=${MID}.`, `(secretAccessKey: ${MID}). Then`, `\`secretAccessKey\`: ${MID}`, `secretAccessKey = \`${MID}\``]) {
      assert.deepEqual(kinds(t, o), ['assigned_secret'], t);
    }
    assert.deepEqual(kinds(`{"accessKeyLabel2": "${MID}"}`, o), [], 'CONTROL: another name is not');
  }
});

test('beside secretAccessKey, a value that names a setting or another variable is not a key', () => {
  const VALUES = [
    'env.R2_SECRET_ACCESS_KEY,', 'env.R2_SECRET_ACCESS_KEY}', 'c.env.R2_SECRET_ACCESS_KEY,', 'this.env.R2_SECRET_ACCESS_KEY', 'process.env.R2SECRET',
    'process.env.s3_secret', 'process.env.R2_SECRET_ACCESS_KEY||""', 'process.env.S3_SECRET_KEY!', 'config.s3.secretAccessKey })', 's3Secret',
    's3SecretAccessKeyValue,', '$R2_SECRET_ACCESS_KEY', '${R2_SECRET_ACCESS_KEY}', '${{secrets.R2_SECRET_KEY}}', 'YOUR_R2_SECRET_ACCESS_KEY',
    'R2_SECRET_ACCESS_KEY_FOR_PRODUCTION_2', 'z.string().min(16)', 'bucketSettings2024east.value', 'getSecretFromEnvironmentNumber2(x)', '/Users/agent1/work/secrets/production/file',
  ];
  for (const o of OPTS) for (const v of VALUES) for (const t of [`secretAccessKey: ${v}`, `{"secretAccessKey":"${v}"`]) assert.deepEqual(kinds(t, o), [], t);
});

test('the names that were telling before are judged as before: a setting beside them does not let its line through', () => {
  for (const o of OPTS) {
    for (const t of ['password: process.env.DB2_PASSWORD || "changeme"', 'password: env.A_B7KQ2M9X4T', 'token=env.PROD_9F3A7C21D4E85B60A1']) {
      assert.deepEqual(kinds(t, o), ['assigned_secret'], t);
    }
    assert.deepEqual(kinds('the access key is Ab3dEf7hXy', o), ['assigned_secret']);
  }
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
    '/Volumes/T7/Backups/Secrets/tokenfile',
    '/Users/agent1/Documents/OpenAI/notesfile',     // exactly 40 characters
    '/Users/j2smith/Documents/Secrets/files',
    '/Users/JSmith2/Pictures/iPhone15/Originals',
    '/Users/agent1/Documents/OpenAIProjects/tokens',
    '/Users/agent1/Developer/Xcode16Beta2/20261220',
    '/ProjectX2024/QuarterlyReport2024Final/AnnualSummary2024/x',
    '/Users/agent1/Archive/2024q3reportsarchive/notes',
    '/Users/agent1/Backups/aB3cD4eF5gH6iJ7k.pem',   // a dot: a file's name, whatever the piece before it
  ];
  for (const o of OPTS) {
    for (const p of PATHS) {
      for (const t of [p, `see ${p} for it`, `TOKEN_FILE=${p}`, `password: ${p}`]) assert.deepEqual(kinds(t, o), [], t);
    }
  }
  assert.equal(PATHS[2].length, 40);
  assert.equal(PATHS[3].length, 40);
  assert.equal(PATHS[7].length, 40);
});

test('beside a name, a 44-character key is one too, with code punctuation after it', () => {
  const k = LED + 'r7Q=';
  for (const o of OPTS) for (const t of [`password: ${k}`, `{password: ${k}}`, `password=${k}&u=x`]) assert.deepEqual(kinds(t, o), ['assigned_secret'], t.replace(k, 'KEY'));
});

test('two pieces that do not read as folder names make a key, or one of 14 or more', () => {
  const tail = '/home/lists/notes/agent1/books/Paper';   // all folder names
  for (const o of OPTS) {
    for (const ok of ['plain', 'aB3cD4e', 'aB3cD4eF5gH6i']) assert.deepEqual(kinds('password: /' + ok + tail, o), [], ok);
    for (const key of ['aB3cD4eF5gH6iJ', 'qWeRtYuIoPaSdF', 'Quarterly12Report34', 'QuarRepo12FinaDraf', 'Quarterly12345Report', 'aB3cD4e/Ab+cd', 'aB3cD4e/123456789', 'aB3cD4e/qWeRtYuIoPaS']) {
      assert.deepEqual(kinds('password: /' + key + tail, o), ['assigned_secret'], key);
    }
  }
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
    assert.ok(ms < 2000, `${t.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
});
