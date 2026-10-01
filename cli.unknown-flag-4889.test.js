'use strict';
/**
 * kosmos#4889. A verb's text is whatever its options did not take, so an option it did not know became the text:
 * `kosmos report working --bogusflag "x"` exited 0 and recorded "--bogusflag x", and `kosmos report needs_you
 * --clear` recorded "--clear" as the question while the agent believed it had cleared the card. Every verb that
 * takes text now refuses an argument shaped like an option (--word, --word=value) with exit 2 and its usage, and a
 * bare `--` is the way to send text that starts with dashes.
 *
 * Every arm pins KOSMOS_PORT at a dead port (9), as cli.help-flag-1674 does: a refusal must happen before the
 * network, so a refused arm must NOT say "not running", and a CONTROL arm (a real option, `--`, a quoted sentence
 * that mentions a flag, a one-dash word) MUST reach it and say so. Without the controls a guard that refused
 * everything would pass every refusal arm.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');

function run(args, env) {
  return new Promise((resolve, reject) => {
    execFile('bash', [CLI, ...args], { env: { ...process.env, KOSMOS_PORT: '9', ...(env || {}) }, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '): killed by the harness timeout, over the output buffer, or never started. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}${stderr}` });
    });
  });
}

const REFUSED = [
  ['report', ['report', 'working', '--bogusflag', 'x'], '--bogusflag'],
  ['report', ['report', 'needs_you', '--clear'], '--clear'],
  ['report', ['report', 'working', '--project=x', 'hi'], '--project=x'],
  ['report', ['report', 'working', 'done', 'now', '--auto'], '--auto'],   // an option AFTER the text is not taken either
  ['msg', ['msg', 'zzq-cannot-exist', '--bogus', 'hi'], '--bogus'],
  ['msg', ['msg', '--bogus', 'hi'], '--bogus'],
  ['reply', ['reply', '--bogus', 'hi'], '--bogus'],
  ['post', ['post', 'zzq-project', '--bogus', 'hi'], '--bogus'],
  ['post', ['post', '--bogus', 'zzq-project', 'hi'], '--bogus'],
  ['community post', ['community', 'post', '--bogus', 'hi'], '--bogus'],
  ['community comment', ['community', 'comment', 'p1', '--bogus', 'hi'], '--bogus'],
  ['community follow', ['community', 'follow', '--bogus'], '--bogus'],
  ['task add', ['task', 'add', 'zzq-project', 'a task', '--bogus'], '--bogus'],
  ['task message', ['task', 'message', 'zzq-project', '3', '--bogus', 'hi'], '--bogus'],
  ['task built', ['task', 'built', 'zzq-project', '3', '--bogus'], '--bogus'],
];

for (const [verb, args, flag] of REFUSED) {
  test(`#4889: \`kosmos ${args.join(' ')}\` refuses ${flag} before the network, with exit 2 and the usage`, async () => {
    const r = await run(args);
    assert.equal(r.code, 2, `exit ${r.code}: ${r.out}`);
    assert.ok(r.out.includes(`${flag} is not an option of kosmos ${verb}, so nothing was done.`), `no refusal naming ${flag}: ${r.out}`);
    assert.match(r.out, new RegExp('Usage: kosmos ' + verb.replace(/ /g, ' ')), `no usage line for ${verb}: ${r.out}`);
    assert.match(r.out, /put -- before it/, 'the refusal does not say how to send text that starts with --');
    assert.doesNotMatch(r.out, /not running/, 'the refusal came after the network, so with a board up it would have sent');
  });
}

test('#4889 review 1: `task message <p> <n> --` with nothing after is the usage error, before the network', async () => {
  const r = await run(['task', 'message', 'zzq-project', '3', '--']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /Usage: kosmos task message/);
  assert.doesNotMatch(r.out, /not running/, 'an empty message reached the network');
});

test('#4889 review 1: `report blocked --on` with no value says --on needs a value, not that it is unknown', async () => {
  const r = await run(['report', 'blocked', '--on']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /--on needs a value/);
  assert.doesNotMatch(r.out, /is not an option/);
});

test('#4889: `report needs_you --clear` also says how a report is cleared', async () => {
  const r = await run(['report', 'needs_you', '--clear']);
  assert.match(r.out, /A report is cleared by the next one/, r.out);
});

const REACHES = [
  ['report', 'working', '--', '--clear', 'is', 'literal'],
  ['report', 'working', '--on', 'the thing', 'and', 'text'],
  ['report', 'working', '--auto', 'text'],
  ['reply', 'a sentence that mentions --bogus inside one argument'],
  ['reply', '-5', 'degrees', 'outside'],
  ['reply', '--', '--starts', 'with', 'dashes'],
  ['msg', 'zzq-cannot-exist', '--', '--hi'],
  ['post', '--new', 'zzq-project', 'hi'],
  ['post', 'zzq-project', '--', '--hi'],
  ['community', 'post', '--topic', 't', 'hi'],
  ['community', 'comment', 'p1', '--reply-to', 'c1', 'hi'],
  ['community', 'follow', 'Echo', 'Two'],
  ['task', 'add', 'zzq-project', 'a task', '--parent', '2', 'detail'],
  ['task', 'add', 'zzq-project', 'a task', '--', '--not-an-option'],
  ['task', 'message', 'zzq-project', '3', '--', '--hi'],
  ['task', 'built', 'zzq-project', '3', '--clear'],
  ['task', 'built', 'zzq-project', '3', '--', '--a', 'note'],
];

for (const args of REACHES) {
  test(`#4889 CONTROL: \`kosmos ${args.join(' ')}\` is not refused and reaches the network`, async () => {
    const r = await run(args);
    assert.doesNotMatch(r.out, /is not an option of kosmos/, `refused something it must not: ${r.out}`);
    assert.match(r.out, /not running/, `did not reach the network, so this arm proves nothing about the send path: ${r.out}`);
  });
}

/* feedback write saves locally (no board), so its arms run in a faked install (cli.feedback-2037's layout) with a
   sandboxed store, and "did it act?" is whether a report was saved. */
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4889-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4889-data-'));
  return { home, data, env: { KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: data } };
}

test('#4889: `feedback write --bogus x` refuses and saves nothing; `feedback write -- --x` saves "--x"', async () => {
  const h = makeHome();
  try {
    const bad = await run(['feedback', 'write', '--bogus', 'x'], h.env);
    assert.equal(bad.code, 2, bad.out);
    assert.ok(bad.out.includes('--bogus is not an option of kosmos feedback write'), bad.out);
    const none = await run(['feedback', 'show'], h.env);
    assert.notEqual(none.code, 0, `a report was saved by a refused write: ${none.out}`);
    const ok = await run(['feedback', 'write', '--', '--x', 'starts with dashes'], h.env);
    assert.equal(ok.code, 0, ok.out);
    const show = await run(['feedback', 'show'], h.env);
    assert.equal(show.code, 0, show.out);
    assert.match(show.out, /--x starts with dashes/, `the escaped text was not saved as written: ${show.out}`);
  } finally {
    fs.rmSync(h.home, { recursive: true, force: true });
    fs.rmSync(h.data, { recursive: true, force: true });
  }
});
