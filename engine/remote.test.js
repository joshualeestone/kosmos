'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * The tunnel supervisor: off by default, the switch is the only starter,
 * honest states with because sentences, and every process this module
 * manages in these tests is a FAKE binary through the env seam; the suite
 * never runs the real tunnel and never reaches any network. Sandboxed data
 * root before the require.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { EventEmitter } = require('node:events');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-remote-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
// #1848: remote.js now routes its base through store.ROOT (= dataRootFor), which
// appends the `AgentWorkforce` leaf to AGENT_WORKFORCE_DATA -- so its state files
// (remote.json, remote-status.json, remote/) live under SANDBOX/AgentWorkforce, not
// the bare SANDBOX. Derive the SAME root the code does rather than hardcoding the
// leaf name, so this follows any future rename.
const DATA_ROOT = require('./store').ROOT;
// kosmos#8378: a .js name, so remote.js runs it through node (engine/tunnelcommand.js); Windows cannot run a script by
// its shebang line.
const FAKE_BIN = nodePath.join(SANDBOX, 'fake-kosmos-tunnel.js');
const RECORD = nodePath.join(SANDBOX, 'fake-record.jsonl');
// kosmos#5422: the id the fake tunnel answers for its default key (the fingerprint of the bytes 'fake key').
const FAKE_KEYED = 'k1.' + require('node:crypto').createHash('sha256').update('fake key').digest('base64url').slice(0, 32);
process.env.AGENT_WORKFORCE_TUNNEL_BIN = FAKE_BIN;
/* A browser opener that exits 0, as /usr/bin/true did. kosmos#8378: this node with an empty script, so it also runs on
   Windows, which has no /usr/bin/true. */
const OPENS = [process.execPath, '-e', ''];
// kosmos#8378: the arms that cannot run on Windows, each with why (test-support/skip-on-win32.js).
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const NO_POSIX_MODES = skipOnWin32('it checks POSIX file modes, which Windows does not keep');
const NO_READONLY_FOLDER = skipOnWin32('it makes saves fail with a read-only POSIX folder mode (chmod 0o500), which Windows does not keep');
const NO_CASE_PAIRS = skipOnWin32('it sends two environment names that differ only in case (ALL_PROXY and all_proxy), which cannot both exist in a Windows environment');

/* The fake speaks the binary's contract: setup start/complete exit codes
   and sentences, and run writes the status file. Its behavior bends
   through FAKE_TUNNEL_MODE so one script covers the failure shapes. */
fs.writeFileSync(FAKE_BIN, `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
// kosmos#6595: the board asks every connector it starts what it vouches for, in the background; answered here, never
// recorded, so it cannot land in a test's record after the test cleared it.
if (process.argv[2] === 'capabilities') process.exit(0);
fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify(process.argv.slice(2)) + '\\n');
if (process.argv[2] === 'run') {
  fs.writeFileSync(${JSON.stringify(RECORD)} + '.run-env', process.env.KOSMOS_BOARD_TOKEN_FILE || '(unset)');
  // Never the environment itself (it can hold real credentials on a shared box):
  // only the NAMES of variables holding the probe value a test planted, if any.
  let probe = '';
  try { probe = fs.readFileSync(${JSON.stringify(RECORD)} + '.probe', 'utf8'); } catch { /* no probe */ }
  const hits = probe ? Object.keys(process.env).filter((k) => String(process.env[k]).includes(probe)) : [];
  fs.writeFileSync(${JSON.stringify(RECORD)} + '.run-env-hits', JSON.stringify(hits));
}
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
const mode = process.env.FAKE_TUNNEL_MODE || '';
// kosmos#5422: a made key's bytes, fixed by default so tests can name its id (FAKE_KEYED), random in devkey-random so
// two keys made by two runs differ, as real ones do.
const newFakeKey = () => (mode.includes('devkey-random') ? 'fake key ' + require('node:crypto').randomBytes(8).toString('hex') : 'fake key');
const fakeKeyId = (bytes) => 'k1.' + require('node:crypto').createHash('sha256').update(bytes).digest('base64url').slice(0, 32);
if (args[0] === 'second' && args[1] === 'reset') {
  // #6611: the real connector prints the coordinator's answer. FAKE_SECOND_HAD picks it: a kind, 'null', or 'absent'.
  const h = process.env.FAKE_SECOND_HAD || 'totp';
  if (h === 'garbled') { console.log('{not json'); process.exit(0); }
  if (h === 'number') { console.log(JSON.stringify({ ok: true, had: 1 })); process.exit(0); }
  if (h === 'empty') { console.log(JSON.stringify({ ok: true, had: '' })); process.exit(0); }
  console.log(JSON.stringify(h === 'absent' ? { ok: true } : { ok: true, had: h === 'null' ? null : h }));
  process.exit(0);
}
// kosmos#11089: the hand try for a first certificate. FAKE_CERT picks the answer: refused (the coordinator's refusal
// line, as the tunnel prints it), down (never sent), or by default fetched.
if (args[0] === 'setup' && args[1] === 'cert') {
  const c = process.env.FAKE_CERT || '';
  if (c === 'refused') { process.stderr.write('Error: fetching the certificate: Kosmos+ refused this computer: the certificate limit clears on its own, in about 5 hours (HTTP 429 on /v1/mac/cert, code cert_limit)\\n'); process.exit(1); }
  if (c === 'down') { process.stderr.write('Error: fetching the certificate: Kosmos+ unreachable for /v1/mac/cert: connection refused\\n'); process.exit(1); }
  if (c.startsWith('hang:')) {   // a slow order: wait (at most 20s) until the test makes this file, then fetch
    const until = Date.now() + 20000; const nap = new Int32Array(new SharedArrayBuffer(4));
    while (!fs.existsSync(c.slice(5)) && Date.now() < until) Atomics.wait(nap, 0, 0, 50);
  }
  fs.writeFileSync(path.join(flag('--state-dir'), 'tls.crt'), 'fake certificate');   // as the real one does
  process.exit(0);
}
if (args[0] === 'setup' && args[1] === 'start') {
  if ((flag('--email') || '').includes('down')) {
    process.stderr.write('the coordinator is unreachable: connect refused\\n');
    process.exit(1);
  }
  console.log('if the address is reachable, a code is on its way');
  process.exit(0);
}
// kosmos#5628: the company sign-in setup. Each verb that takes the secret records what it read on stdin (never argv).
// An older tunnel (company-old): clap's usage error, exit 2, as for any verb it does not know.
if (mode.includes('company-old') && args[0] === 'setup' && (args[1] === 'company-start' || args[1] === 'company-status')) {
  process.stderr.write("error: unrecognized subcommand '" + args[1] + "'\\n\\nUsage: kosmos-tunnel setup <COMMAND>\\n\\nFor more information, try '--help'.\\n");
  process.exit(2);
}
if (args[0] === 'setup' && args[1] === 'company-start') {
  if (mode.includes('company-http-url')) { console.log(JSON.stringify({ setupId: 'setup-abc', secret: 'S', matchCode: 'K7-3M', url: 'javascript:alert(1)', interval: 5, expiresIn: 900 })); process.exit(0); }
  if (mode.includes('slow-company-start')) { const until = Date.now() + Number(process.env.FAKE_REGISTER_MS || 1500); while (Date.now() < until) { /* wait */ } }
  if (mode.includes('company-other-origin')) { console.log(JSON.stringify({ setupId: 'setup-abc', secret: 'S', matchCode: 'K7-3M', url: 'https://elsewhere.example/v1/sso/begin', interval: 5, expiresIn: 900 })); process.exit(0); }
  if (mode.includes('company-unavailable')) { process.stderr.write('Kosmos+ said no (404): this address does not sign in through a company provider here\\n'); process.exit(1); }
  console.log(JSON.stringify({ setupId: 'setup-abc', secret: 'S3CRET-only-in-the-engine', matchCode: 'K7-3M',
    url: flag('--coordinator').replace(/\\/+$/, '') + '/v1/sso/begin?email=x&device_id=setup-abc', interval: 5, expiresIn: 900 }));
  process.exit(0);
}
// kosmos#5651: the second-step text.
if (args[0] === 'setup' && args[1] === 'company-second') {
  if (mode.includes('company-old-second')) { process.stderr.write("error: unrecognized subcommand 'company-second'\\n"); process.exit(2); }
  fs.writeFileSync(${JSON.stringify(RECORD)} + '.stdin', fs.readFileSync(0, 'utf8'));
  if (mode.includes('slow-company-second')) { const until = Date.now() + 1200; while (Date.now() < until) { /* wait */ } }
  if (mode.includes('company-second-nojson')) { console.log('ok'); process.exit(0); }
  if (mode.includes('company-second-off')) { process.stderr.write("Kosmos+ said no (401): your company's sign-in was turned off; sign in with your email code\\n"); process.exit(1); }
  if (mode.includes('company-second-404')) { process.stderr.write('Kosmos+ said no (404): \\n'); process.exit(1); }
  if (mode.includes('company-second-401')) { process.stderr.write('Kosmos+ said no (401): that company sign-in is not approved yet, or has expired; start again on the computer\\n'); process.exit(1); }
  console.log(JSON.stringify({ sent: true, second: 'sms', sentTo: '4567' }));
  process.exit(0);
}
if (args[0] === 'setup' && args[1] === 'company-status') {
  fs.writeFileSync(${JSON.stringify(RECORD)} + '.stdin', fs.readFileSync(0, 'utf8'));
  if (mode.includes('slow-company-status')) { const until = Date.now() + Number(process.env.FAKE_REGISTER_MS || 1200); while (Date.now() < until) { /* wait */ } }
  if (mode.includes('company-gone')) { console.log(JSON.stringify({ ready: false, gone: true })); process.exit(0); }
  if (mode.includes('company-fail')) { process.stderr.write('Kosmos+ is unreachable\\n'); process.exit(1); }
  console.log(JSON.stringify({ ready: true, gone: false }));
  process.exit(0);
}
if (args[0] === 'setup' && args[1] === 'complete') {
  if (flag('--sso-setup') && mode.includes('company-complete-refused')) { fs.readFileSync(0, 'utf8'); process.stderr.write('Kosmos+ said no (409): your account was just set up on another computer; start setting up this one again\\n'); process.exit(1); }
  if (flag('--sso-setup')) fs.writeFileSync(${JSON.stringify(RECORD)} + '.stdin', fs.readFileSync(0, 'utf8'));
  if (mode.includes('setup-409-computer')) { process.stderr.write('Kosmos+ said no (409): The name ' + flag('--name') + ' is already in use by a computer on this account, at ' + flag('--name') + '.kosmos.invalid. If that is this computer, it is already set up and there is nothing more to do here. If it is a different computer, press Turn off there first, or pick another name.\\n'); process.exit(1); }
  if (mode.includes('setup-409')) { process.stderr.write('Kosmos+ said no (409): The name ' + flag('--name') + ' is already in use by a Mac on this account, at ' + flag('--name') + '.kosmos.invalid. If that is this Mac, it is already set up and there is nothing more to do here. If it is a different Mac, press Turn off there first, or pick another name.\\n'); process.exit(1); }
  if (mode.includes('slow-setup')) { const until = Date.now() + Number(process.env.FAKE_REGISTER_MS || 2500); while (Date.now() < until) { /* wait */ } }
  if (flag('--code') === '000000') {
    process.stderr.write('the coordinator said no (401): that code is not right\\n');
    process.exit(1);
  }
  const dir = flag('--state-dir');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'tls.crt', 'tls.key']) {
    fs.writeFileSync(path.join(dir, f), 'fake');
  }
  fs.writeFileSync(path.join(dir, 'address'), flag('--name') + '.kosmos.invalid\\n');
  console.log('registered. address: ' + flag('--name') + '.kosmos.invalid');
  process.exit(0);
}
if (args[0] === 'signin') {
  const verb = args[1];
  // kosmos#5422: a tunnel that keeps a device key (FAKE_TUNNEL_MODE devkey) answers its id; without that mode this
  // fake is an older tunnel, which refuses the verb (falls through to 'unknown signin verb').
  if (verb === 'device-id') {
    // An older tunnel: clap's usage error, exit 2 (measured on two 0.7.25-era builds).
    if (!mode.includes('devkey')) { process.stderr.write("error: unrecognized subcommand 'device-id'\\n\\nUsage: kosmos-tunnel signin <COMMAND>\\n"); process.exit(2); }
    // anyhow's shape, as the real tunnel prints it: the message on the Error line, the innermost cause last.
    if (mode.includes('devkey-unreadable')) { process.stderr.write('Error: reading the device key ' + flag('--device-key') + '\\n\\nCaused by:\\n    Permission denied (os error 13)\\n'); process.exit(1); }
    // A file that is not a key: the real tunnel refuses it with these words (devkey.rs), whatever else the mode says.
    if (fs.existsSync(flag('--device-key')) && fs.readFileSync(flag('--device-key'), 'utf8') === 'corrupt') { process.stderr.write('Error: the device key ' + flag('--device-key') + ' is not a P-256 key; remove it to make a new one (this device must then be allowed again)\\n\\nCaused by:\\n    ASN.1 error: unexpected end\\n'); process.exit(1); }
    if (mode.includes('devkey-k2')) { console.log(JSON.stringify({ device_id: 'k2.' + 'Z'.repeat(32) })); process.exit(0); }
    if (mode.includes('devkey-usage')) { process.stderr.write("error: unexpected argument '--device-key' found\\n"); process.exit(2); }
    // Whole mode words: 'devkey-slow' must not also match 'devkey-slow-start'.
    if (mode.split(/[ ,]+/).includes('devkey-slow')) { const until = Date.now() + 800; while (Date.now() < until) { /* making the key */ } }
    fs.mkdirSync(path.dirname(flag('--device-key')), { recursive: true });
    if (!fs.existsSync(flag('--device-key'))) fs.writeFileSync(flag('--device-key'), newFakeKey());
    // As the real tunnel does, the id is the key's own fingerprint (here: of the file's bytes), not a constant.
    console.log(JSON.stringify({ device_id: mode.includes('devkey-rotated') ? 'k1.' + 'R'.repeat(32) : fakeKeyId(fs.readFileSync(flag('--device-key'))) }));
    process.exit(0);
  }
  if (verb === 'start') {
    // kosmos#5422: as the real tunnel does, a keyed start makes a missing key (slowly in devkey-slow-start).
    if (flag('--device-key')) {
      if (mode.includes('devkey-slow-start')) { const until = Date.now() + 800; while (Date.now() < until) { /* making the key */ } }
      // kosmos#6770: a long start that records when it ends, so a test can ask whether a Forget finished before it
      // instead of timing the Forget. kosmos#10631: it lasts until the test releases it (FAKE_HANG_RELEASE, a file),
      // capped at FAKE_HANG_START_MS, asleep between 50 ms looks for the release.
      if (mode.split(/[ ,]+/).includes('devkey-hang-start')) {
        const end = Date.now() + (Number(process.env.FAKE_HANG_START_MS) || 3000);
        const rel = process.env.FAKE_HANG_RELEASE || '';
        while (Date.now() < end && !(rel && fs.existsSync(rel))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify(['start-done']) + '\\n');
      }
      fs.mkdirSync(path.dirname(flag('--device-key')), { recursive: true });
      if (!fs.existsSync(flag('--device-key'))) fs.writeFileSync(flag('--device-key'), newFakeKey());
    }
    // Anti-enum: the same answer whatever the email, except an unreachable
    // coordinator (email carrying 'down'), which fails like setup start.
    if ((flag('--email') || '').includes('down')) {
      process.stderr.write('the coordinator is unreachable: connect refused\\n');
      process.exit(1);
    }
    console.log(JSON.stringify({ stage: 'code_sent' }));
    process.exit(0);
  }
  if (verb === 'verify') {
    const code = flag('--code');
    if (code === '000000') { process.stderr.write('the coordinator said no (401): that code is not right\\n'); process.exit(1); }
    if (code === '222222') { console.log(JSON.stringify({ stage: 'second', challenge: 'ch_fake_123', second: 'totp', sent_to: null })); process.exit(0); }
    // #3796: an sms account, and one whose answer carries shapes the page must never render.
    if (code === '242424') { console.log(JSON.stringify({ stage: 'second', challenge: 'ch_fake_124', second: 'sms', sent_to: '\u2022\u2022\u2022 4321' })); process.exit(0); }
    if (code === '252525') { console.log(JSON.stringify({ stage: 'second', challenge: 'ch_fake_125', second: 'carrier-pigeon', sent_to: '<b>555-0100</b>' })); process.exit(0); }
    // #3796 addendum 8: a session for an account that already owns an address, and one with a bad address shape.
    if (code === '262626') { console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-owned', account_address: 'josh0925-150pm.kosmosplus.com' })); process.exit(0); }
    // kosmos#11773: as the coordinator answers once the account's name is held by its own live computer: no
    // account_address, the account's computers in addresses (and waiting_labels). One lists hers.kosmos.invalid, one
    // lists only another computer, one lists hers as waiting to be allowed, and one answers late (a second tab).
    if (code === '282828') { console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-hers', addresses: ['hers.kosmos.invalid'], waiting_labels: [] })); process.exit(0); }
    if (code === '292929') { console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-other', addresses: ['someone-else.kosmos.invalid'], waiting_labels: ['hers-not'] })); process.exit(0); }
    if (code === '323232') { console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-waiting', addresses: [], waiting_labels: ['hers'] })); process.exit(0); }
    if (code === '313131') { const until = Date.now() + 1200; while (Date.now() < until) { /* answer late */ } console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-late' })); process.exit(0); }
    if (code === '272727') { console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-odd', account_address: 'javascript:alert(1)' })); process.exit(0); }
    if (code === '333333') { console.log(JSON.stringify({ stage: 'enrol_second_factor', enrol: true, token: 'kst1.enrol-fake', sms_available: true, why_authenticator: 'stronger than sms' })); process.exit(0); }
    if (code === '777777') { console.log(JSON.stringify({ stage: 'enrol_second_factor', enrol: true, sms_available: true })); process.exit(0); }  // enrol stage with NO token -> engine guard
    if (code === '888888') { console.log(JSON.stringify({ stage: 'enrol_second_factor', enrol: true, token: 'kst1.enrol-nomaterial', sms_available: true, why_authenticator: 'why' })); process.exit(0); }  // holds a token whose enrol answer omits the material -> engine fail-closed
    if (code === '999999') { console.log(JSON.stringify({ stage: 'enrol_second_factor', enrol: true, token: 'kst1.enrol-badtype', sms_available: true, why_authenticator: 'why' })); process.exit(0); }  // holds a token whose enrol answer returns TRUTHY NON-STRING material -> engine fail-closed
    if (code === '303030') { console.log(JSON.stringify({ stage: 'enrol_second_factor', enrol: true, token: 'kst1.enrol-sms-nomaterial', sms_available: true, why_authenticator: 'why' })); process.exit(0); }  // holds a token whose SMS enrol answer omits sent_to -> engine fail-closed (pins the sms guard branch)
    // Malformed coordinator answers, so the engine's guard paths are exercised:
    // a session with no token, a challenge with no id, and an unknown stage.
    if (code === '444444') { console.log(JSON.stringify({ stage: 'session' })); process.exit(0); }
    if (code === '555555') { console.log(JSON.stringify({ stage: 'second' })); process.exit(0); }
    if (code === '666666') { console.log(JSON.stringify({ stage: 'bogus' })); process.exit(0); }
    console.log(JSON.stringify({ stage: 'session', token: 'kst1.session-fake' }));
    process.exit(0);
  }
  if (verb === 'second') {
    if (flag('--code') === '000000') { process.stderr.write('the coordinator said no (401): that code is not right\\n'); process.exit(1); }
    if (flag('--code') === '232323') { const until = Date.now() + 1500; while (Date.now() < until) { /* kosmos#11773: answer late */ } }
    console.log(JSON.stringify({ stage: 'session', token: 'kst1.second-fake' }));
    process.exit(0);
  }
  if (verb === 'enrol') {
    // The enrol-only token arrives on stdin, NEVER argv (same contract as register).
    const token = fs.readFileSync(0, 'utf8').trim();
    if (!token) { process.stderr.write('no token on stdin\\n'); process.exit(1); }
    const kind = flag('--kind');
    // A 200 whose material is present-but-EMPTY (secret:''/otpauth:'') -- the harder
    // case: a typeof check would let it through, so this proves the guard uses
    // truthiness and fails closed rather than showing a blank enrol screen.
    if (token === 'kst1.enrol-nomaterial') { console.log(JSON.stringify({ stage: 'enrolment_started', kind: 'totp', secret: '', otpauth: '', why_authenticator: 'why' })); process.exit(0); }
    // Truthy-but-NON-STRING material (secret a number, otpauth an object): the mirror
    // of the empty-string case. A truthiness-only guard would believe material is
    // present while the string-only copy drops it -> a blank screen as false success.
    if (token === 'kst1.enrol-badtype') { console.log(JSON.stringify({ stage: 'enrolment_started', kind: 'totp', secret: 123, otpauth: {}, why_authenticator: 'why' })); process.exit(0); }
    // An sms enrol answer with NO sent_to: the engine sms guard branch must fail closed
    // (pins the kind==='sms' + no-sentTo path so a future sent_to/sentTo typo goes red).
    if (token === 'kst1.enrol-sms-nomaterial') { console.log(JSON.stringify({ stage: 'enrolment_started', kind: 'sms', why_authenticator: 'why' })); process.exit(0); }
    // The coordinator's answer carries a session-bearing token; the engine allowlist
    // must strip it so it never reaches the caller (asserted at the enrol boundary below).
    // The stray sent_to is wrong-kind material a misbehaving coordinator might send on
    // a totp answer; the engine's kind-scoped copy must drop it (mirror of the sms case).
    if (kind === 'totp') { console.log(JSON.stringify({ stage: 'enrolment_started', kind: 'totp', token: 'kst1.should-be-stripped', secret: 'JBSWY3DPEHPK3PXP', otpauth: 'otpauth://totp/x', sent_to: '*** *** 9999', why_authenticator: 'why' })); process.exit(0); }
    if (kind === 'sms') {
      const phone = flag('--phone');
      if (!phone) { process.stderr.write('the coordinator said no (400): phone required for sms\\n'); process.exit(1); }
      // The phone rides argv (recorded above), so a test asserts it reached the
      // binary; the answer carries only the masked tail, never the full number.
      // Includes a STRAY secret/otpauth (wrong-kind material a misbehaving coordinator
      // might send on an sms answer): the engine's kind-scoped copy must drop them.
      console.log(JSON.stringify({ stage: 'enrolment_started', kind: 'sms', token: 'kst1.should-be-stripped', sent_to: '*** *** ' + phone.slice(-4), secret: 'STRAYSECRET', otpauth: 'otpauth://stray', why_authenticator: 'why' }));
      process.exit(0);
    }
    process.stderr.write('the coordinator said no (400): kind is totp or sms\\n'); process.exit(1);
  }
  if (verb === 'confirm-enrol') {
    const token = fs.readFileSync(0, 'utf8').trim();
    if (!token) { process.stderr.write('no token on stdin\\n'); process.exit(1); }
    if (flag('--code') === '000000') { process.stderr.write('the coordinator said no (401): that code is not right\\n'); process.exit(1); }
    if (flag('--code') === '232323') { const until = Date.now() + 1500; while (Date.now() < until) { /* kosmos#11773: answer late */ } }
    // On confirm the coordinator issues the person's FIRST session.
    console.log(JSON.stringify({ stage: 'session', token: 'kst1.enrol-session-fake' }));
    process.exit(0);
  }
  if (verb === 'addresses') {
    // kosmos#4756: the session token on stdin (never argv); the answer is the coordinator's JSON, from a file a test writes.
    // 'OLDBIN' in that file plays a tunnel binary older than the verb (clap's own two-part error).
    let first = '';
    try { first = fs.readFileSync(${JSON.stringify(RECORD)} + '.addresses', 'utf8'); } catch { first = ''; }
    if (first === 'OLDBIN') { process.stderr.write("error: unrecognized subcommand 'addresses'\\n\\nUsage: kosmos-tunnel signin <COMMAND>\\n\\nFor more information, try '--help'.\\n"); process.exit(2); }
    const token = fs.readFileSync(0, 'utf8').trim();
    fs.writeFileSync(${JSON.stringify(RECORD)} + '.addresses-token', token);
    if (!token) { process.stderr.write('no session token on stdin\\n'); process.exit(1); }
    let ans = '';
    try { ans = fs.readFileSync(${JSON.stringify(RECORD)} + '.addresses', 'utf8'); } catch { ans = ''; }
    if (ans.startsWith('ERR ')) { process.stderr.write(ans.slice(4) + '\\n'); process.exit(1); }
    console.log(ans || JSON.stringify({ addresses: [] }));
    process.exit(0);
  }
  if (verb === 'register') {
    // A child that exits BEFORE reading stdin, so the engine's EPIPE-swallow path
    // (setupRun's stdin.on('error')) is exercised rather than crashing the write.
    if (flag('--name') === 'earlyexit') { process.stderr.write('the coordinator said no (500): try again\\n'); process.exit(1); }
    // The token arrives on stdin, NEVER argv. Record what we received so a test
    // can assert it landed via stdin and is absent from the recorded argv.
    const token = fs.readFileSync(0, 'utf8').trim();
    if (!token) { process.stderr.write('no session token on stdin\\n'); process.exit(1); }
    // A register that takes its time and keeps this Mac's identity and certificate, writing
    // nothing (#4277: a restart timer fires inside it, and no new id stops the tunnel after it).
    if (mode.includes('slow-signin')) {
      const until = Date.now() + Number(process.env.FAKE_REGISTER_MS || 2500); while (Date.now() < until) { /* wait */ }
      console.log(JSON.stringify({ stage: 'registered', mac_id: 'fake', name: flag('--name'), address: flag('--name') + '.kosmos.invalid', standing: 'good', kept_certificate: true }));
      process.exit(0);
    }
    const name = flag('--name');
    if (name === 'taken') { process.stderr.write('the coordinator said no (409): a Mac on this account already has that name\\n'); process.exit(1); }
    // The coordinator's own sentences, as the tunnel prints them (setup.rs: "Kosmos+ said no (<code>): <words>").
    if (mode.includes('register-409-computer')) { process.stderr.write('Kosmos+ said no (409): The name ' + name + ' is already in use by a computer on this account, at ' + name + '.kosmos.invalid. If that is this computer, it is already signed in. If it is a different computer, turn it off there first, or pick another name.\\n'); process.exit(1); }
    if (mode.includes('register-409')) { process.stderr.write('Kosmos+ said no (409): The name ' + name + ' is already in use by a Mac on this account, at ' + name + '.kosmos.invalid. If that is this Mac, it is already signed in. If it is a different Mac, turn it off there first, or pick another name.\\n'); process.exit(1); }
    // A rename whose certificate step fails: the new key, id and address are
    // written (write_registration), then the fetch fails.
    if (mode.includes('slow-write-then-fail')) {
      const d4 = flag('--state-dir'); fs.mkdirSync(d4, { recursive: true });
      for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'allow_list']) fs.writeFileSync(path.join(d4, f), f === 'mac_id' ? 'mac-' + name : 'fake');
      fs.writeFileSync(path.join(d4, 'address'), name + '.kosmos.invalid\\n');
      const until = Date.now() + 2500; while (Date.now() < until) { /* the certificate step */ }
      process.stderr.write('Error: Kosmos+ answered 502 for /v1/mac/cert: bad gateway\\n'); process.exit(1);
    }
    if (mode.includes('write-then-fail')) {
      const d3 = flag('--state-dir'); fs.mkdirSync(d3, { recursive: true });
      for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'allow_list']) fs.writeFileSync(path.join(d3, f), f === 'mac_id' ? 'mac-' + name : 'fake');
      fs.writeFileSync(path.join(d3, 'address'), name + '.kosmos.invalid\\n');
      process.stderr.write('Error: Kosmos+ answered 502 for /v1/mac/cert: bad gateway\\n'); process.exit(1);
    }
    if (mode.includes('slow-fail')) { const until = Date.now() + 2500; while (Date.now() < until) { /* wait */ } process.stderr.write('Kosmos+ said no (409): that name is taken\\n'); process.exit(1); }
    if (mode.includes('register-taken')) { process.stderr.write('Kosmos+ said no (409): that name is taken\\n'); process.exit(1); }
    // #3827: a register that is still out when Sign out or Forget lands (busy wait: no timers here).
    // A register killed mid-certificate: the Mac's key and id are written, then it hangs.
    if (mode.includes('partial-register')) {
      const d0 = flag('--state-dir'); fs.mkdirSync(d0, { recursive: true });
      // What the tunnel's write_registration writes before the certificate fetch.
      for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'allow_list']) fs.writeFileSync(path.join(d0, f), 'fake');
      fs.writeFileSync(path.join(d0, 'address'), flag('--name') + '.kosmos.invalid\\n');
      // kosmos#9574: 'partial-register-now' is the same register killed mid-certificate, killed at once instead of by
      // the caller's bound, so a test that only needs the half identity does not wait KILL_BOUND_MS for it.
      if (mode.includes('partial-register-now')) process.kill(process.pid, 'SIGKILL');
      const until = Date.now() + 15000; while (Date.now() < until) { /* hung at the certificate */ }
    }
    // A register that wrote the whole identity and then hung, so its bound kills it
    // after the write: the answer says failed while the Mac is set up.
    if (mode.includes('write-then-hang')) {
      const d1 = flag('--state-dir'); fs.mkdirSync(d1, { recursive: true });
      for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(d1, f), 'fake');
      fs.writeFileSync(path.join(d1, 'address'), name + '.kosmos.invalid\\n');
      const until = Date.now() + 15000; while (Date.now() < until) { /* hung after writing */ }
    }
    // Like the real register: the new key, id and address are written first, then
    // the certificate takes its time (setup.rs write_registration).
    if (mode.includes('slow-register')) {
      const d2 = flag('--state-dir'); fs.mkdirSync(d2, { recursive: true });
      for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'allow_list']) fs.writeFileSync(path.join(d2, f), f === 'mac_id' ? 'mac-' + name : 'fake');
      fs.writeFileSync(path.join(d2, 'address'), name + '.kosmos.invalid\\n');
      const until = Date.now() + Number(process.env.FAKE_REGISTER_MS || 2500); while (Date.now() < until) { /* wait on the certificate */ }
    }
    const dir = flag('--state-dir');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ['mac_id', 'mac_key', 'coordinator_pubkey', 'tls.crt', 'tls.key']) {
      // Each registration is its own Mac at the coordinator: its own mac_id.
      fs.writeFileSync(path.join(dir, f), f === 'mac_id' ? 'mac-' + name : 'fake');
    }
    fs.writeFileSync(path.join(dir, 'address'), name + '.kosmos.invalid\\n');
    fs.writeFileSync(path.join(dir, 'stdin-token'), token);
    // The kept-certificate answer shape (setup.rs certificate_survives): JSON only, no certificate line.
    if (name === 'kept') { console.log(JSON.stringify({ stage: 'registered', mac_id: 'mac-fake', name: name, address: name + '.kosmos.invalid', standing: 'good', kept_certificate: true })); process.exit(0); }
    // As the real one does on a fresh register (setup.rs fetch_certificate), before its JSON.
    console.log('certificate for ' + name + '.kosmos.invalid written to ' + path.join(dir, 'tls.crt') + ' (key stayed here)');
    console.log(JSON.stringify({ stage: 'registered', mac_id: 'mac-fake', name: name, address: name + '.kosmos.invalid', standing: 'good', kept_certificate: false }));
    process.exit(0);
  }
  process.stderr.write('unknown signin verb\\n');
  process.exit(1);
}
// A device verb on a dead network (signed_request sets no timeout of its own).
if (args[0] === 'devices' && mode.includes('hung-devices')) { const until = Date.now() + Number(process.env.FAKE_DEVICE_HANG_MS || 3000); while (Date.now() < until) { /* wait */ } fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify(['devices-done']) + '\\n'); }
if (args[0] === 'devices') {
  const verb = args[1];
  if (mode === 'devices-fail') {
    process.stderr.write('the coordinator said no (404): no such pending device\\n');
    process.exit(1);
  }
  if (verb === 'list' && mode === 'list-allowed-on') { console.log(JSON.stringify({ devices: [
    { device_id: 'dev-1', name: 'iPhone', allowed_at: 1756000000, last_seen: 0, code: 'K7-3M', allowed_on: 'windowsbox' },
    { device_id: 'dev-2', name: 'iPad', allowed_at: 1756000000, last_seen: 0, code: 'Q2-8P', allowed_on: null },
    { device_id: 'dev-3', name: 'Mac', allowed_at: 1756000000, last_seen: 0, code: 'Z9-4T', allowed_on: 42 },
    { device_id: 'dev-4', name: 'Pixel', allowed_at: 1756000000, last_seen: 0, code: 'W3-1N', allowed_on: '   ' },
    { device_id: 'dev-5', name: 'Phone', allowed_at: 1756000000, last_seen: 0, code: 'R5-6V', allowed_on: 'x'.repeat(80) },
  ] })); process.exit(0); }
  if (verb === 'list') { console.log(JSON.stringify({ devices: [{ device_id: 'dev-1', name: 'iPhone', allowed_at: 1756000000, last_seen: 0, code: 'K7-3M' }] })); process.exit(0); }
  if (verb === 'pending') { console.log(JSON.stringify({ devices: [] })); process.exit(0); }
  // #4824: a connector from before kosmos#4803 (clap's own words and exit code, measured on that build).
  if (verb === 'remove' && mode.includes('flag-words-exit1') && args.includes('--coordinator')) {
    process.stderr.write("error: unexpected argument '--coordinator' found\\n");
    process.exit(1);
  }
  if (verb === 'remove' && mode.includes('old-remove') && args.includes('--coordinator')) {
    process.stderr.write((mode.includes('ansi') ? "\\u001b[1m\\u001b[31merror:\\u001b[0m unexpected argument '\\u001b[33m--coordinator\\u001b[0m' found\\n" : "error: unexpected argument '--coordinator' found\\n") + "\\nUsage: kosmos-tunnel devices remove --state-dir <STATE_DIR> --device-id <DEVICE_ID>\\n\\nFor more information, try '--help'.\\n");
    process.exit(2);
  }
  // kosmos#9731: a tunnel from before Remove everywhere (clap's refusal of the unknown flag, exit 2, nothing done).
  if (verb === 'remove' && mode.includes('no-everywhere') && args.includes('--everywhere')) {
    process.stderr.write("error: unexpected argument '--everywhere' found\\n");
    process.exit(2);
  }
  // kosmos#9767: a tunnel from before --keep-key (clap's refusal of the unknown flag, exit 2, nothing done). After
  // --everywhere, as clap names the first flag it does not know and argv carries --everywhere first.
  if (verb === 'remove' && mode.includes('no-keep-key') && args.includes('--keep-key')) {
    process.stderr.write("error: unexpected argument '--keep-key' found\\n");
    process.exit(2);
  }
  if (verb === 'remove' && args.includes('--coordinator')) {
    console.log(JSON.stringify({ removed: true, device_id: flag('--device-id'), local_cutoff: !mode.includes('remove-no-cutoff'), signed_out: !mode.includes('remove-not-told'), everywhere_asked: args.includes('--everywhere') }));
    process.exit(0);
  }
  // kosmos#5786 (b): a deny the tunnel refuses, and an allow that takes a while.
  if (verb === 'deny' && mode.includes('deny-fails')) { process.stderr.write('error: the coordinator refused\\n'); process.exit(1); }
  // kosmos#6404: Not me on a code check: the tunnel drops only the check and says so.
  if (verb === 'deny' && mode.includes('deny-check')) { console.log(JSON.stringify({ denied: true, device_id: flag('--device-id'), check: true })); process.exit(0); }
  if (verb === 'allow' && mode.includes('slow-allow')) { const until = Date.now() + 1500; while (Date.now() < until) { /* wait */ } }
  // kosmos#5786 (b): an allow the tunnel refuses (the vouch path's retry cap).
  if (verb === 'allow' && mode.includes('allow-fails')) { process.stderr.write('error: the coordinator refused\\n'); process.exit(1); }
  // kosmos#6666: an Allow refused because Kosmos+ is paused for maintenance (kosmos-relay #509: exit 0, paused true).
  if (verb === 'allow' && mode.includes('allow-paused')) { console.log(JSON.stringify({ device_id: flag('--device-id'), acked: false, check: false, allowed: false, paused: true })); process.exit(0); }
  if (verb === 'allow' && mode.includes('allow-unknown')) { console.log(JSON.stringify({ allowed: true, acked: false, account_ack: 'unknown_device', device_id: flag('--device-id') })); process.exit(0); }
  console.log(JSON.stringify({ [verb === 'allow' ? 'allowed' : verb === 'deny' ? 'denied' : 'removed']: true, device_id: flag('--device-id') }));
  process.exit(0);
}
// #3827: a retire that hangs (a dead network).
if (args[0] === 'retire' && mode.includes('hung-retire')) { const until = Date.now() + 15000; while (Date.now() < until) { /* wait */ } }
if (args[0] === 'retire' && mode.includes('slow-retire')) { const until = Date.now() + 2500; while (Date.now() < until) { /* wait */ } }
// A definite refusal: Kosmos+ answered, and it will not retire this key. (Its sentence is the older "this Mac was retired"
// wording, which Forget, and since kosmos#6390's half-identity fix a sign-in too, reads as retired. The stranded-name tests
// use retire-401-other, a final refusal that is not "retired".)
// The tunnel's own sentences for a retire (crates/tunnel coordinator.rs signed_request).
if (args[0] === 'retire' && mode.includes('retire-refused')) { process.stderr.write('Error: Kosmos+ refused this Mac: this Mac was retired; set Kosmos up again to give it a new key (HTTP 401 on /v1/mac/retire)\\n'); process.exit(1); }
// kosmos#6390 controls: each keeps all but one part of the match (the sentence, the status, the route).
// The Windows build's prefix (crates/tunnel words.rs REFUSED_PREFIX: "this computer"), and a gateway's line that carries
// the sentence under another prefix.
if (args[0] === 'retire' && mode.includes('retire-win-already')) { process.stderr.write('Error: Kosmos+ refused this computer: this computer was retired; set Kosmos up again to give it a new key (HTTP 401 on /v1/mac/retire)\\r\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-gateway-retired')) { process.stderr.write('Error: Kosmos+ answered 401 for /v1/mac/retire: this computer was retired (HTTP 401 on /v1/mac/retire)\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-401-route')) { process.stderr.write('Error: Kosmos+ refused this Mac: this computer was retired; set Kosmos up again to give it a new key (HTTP 401 on /v1/mac/request)\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-401-other')) { process.stderr.write('Error: Kosmos+ refused this Mac: signature does not verify (HTTP 401 on /v1/mac/retire)\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-403-retired')) { process.stderr.write('Error: Kosmos+ refused this Mac: this computer was retired; set Kosmos up again to give it a new key (HTTP 403 on /v1/mac/retire)\\n'); process.exit(1); }
// kosmos#6390: the coordinator's sentence for a computer removed on the account page (relay auth.rs).
if (args[0] === 'retire' && mode.includes('retire-already')) { process.stderr.write('Error: Kosmos+ refused this Mac: this computer was retired; set Kosmos up again to give it a new key (HTTP 401 on /v1/mac/retire)\\n'); process.exit(1); }
// kosmos#6390 review 3: the line today's tunnel prints on every platform since relay #8029 ("this computer", a plain line end).
if (args[0] === 'retire' && mode.includes('retire-mac-now')) { process.stderr.write('Error: Kosmos+ refused this computer: this computer was retired; set Kosmos up again to give it a new key (HTTP 401 on /v1/mac/retire)\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-down')) { process.stderr.write('Error: Kosmos+ unreachable for /v1/mac/retire: connection refused\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-429')) { process.stderr.write('Error: Kosmos+ refused this Mac: too many requests; wait a minute (HTTP 429 on /v1/mac/retire)\\n'); process.exit(1); }
// A gateway's error page: the tunnel prints the raw body, many lines, when it is not the API's JSON.
if (args[0] === 'retire' && mode.includes('retire-502html')) { process.stderr.write('Error: Kosmos+ answered 502 for /v1/mac/retire: <html>\\n<head><title>502 Bad Gateway</title></head>\\n<body>Bad Gateway</body>\\n</html>\\n'); process.exit(1); }
if (args[0] === 'retire' && mode.includes('retire-5xx')) { process.stderr.write('Error: Kosmos+ answered 503 for /v1/mac/retire: unavailable\\n'); process.exit(1); }
// A retire that worked prints the coordinator's answer, as the real one does.
if (args[0] === 'retire') { console.log(JSON.stringify({ retired: true })); process.exit(0); }
// A signed request: tracing logs to stdout by default (kosmos-relay main.rs), so a warn line can come first.
if (args[0] === 'mac-request' && mode.includes('hung-macreq')) { const until = Date.now() + Number(process.env.FAKE_DEVICE_HANG_MS || 700); while (Date.now() < until) { /* wait */ } fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify(['macreq-done']) + '\\n'); }
// The hosted assistant, a signed call on the same key (#3827 review 22).
if (args[0] === 'assistant-chat' && mode.includes('hung-assistant')) { const until = Date.now() + Number(process.env.FAKE_DEVICE_HANG_MS || 700); while (Date.now() < until) { /* wait */ } fs.appendFileSync(${JSON.stringify(RECORD)}, JSON.stringify(['assistant-done']) + '\\n'); }
if (args[0] === 'assistant-chat') { console.log(JSON.stringify({ reply: 'hello' })); process.exit(0); }
if (args[0] === 'mac-request') { console.log('\\u001b[33m WARN\\u001b[0m kosmos_tunnel::coordinator: could not record mac_last_signed'); console.log(JSON.stringify({ standing: 'good' })); process.exit(0); }
if (args[0] === 'run') {
  if (mode === 'crash') process.exit(3);
  const statusFile = flag('--status-file');
  // Like the real run_forever: a session fails (restarting, with a reason), then the next retry
  // rewrites the status to connecting with NO reason (#4277).
  if (mode.includes('slow-up')) {
    // A process that has written nothing yet (the board reads "starting the connection"), then is up.
    const address = fs.readFileSync(path.join(flag('--state-dir'), 'address'), 'utf8').trim();
    setTimeout(() => fs.writeFileSync(statusFile, JSON.stringify({ state: 'up', address, because: null, pid: process.pid }) + '\\n'), 1500);
    setInterval(() => {}, 1000);
    process.on('SIGTERM', () => process.exit(0));
  } else if (mode.includes('retry-loop')) {
    const w = (o) => fs.writeFileSync(statusFile, JSON.stringify(Object.assign({ address: null, pid: process.pid }, o)) + '\\n');
    w({ state: 'connecting', because: null });
    setTimeout(() => w({ state: 'restarting', because: process.env.FAKE_TUNNEL_BECAUSE || 'relay refused the tunnel: bad ticket' }), 100);
    setTimeout(() => w({ state: 'connecting', because: null }), 2500);
    // kosmos#4640: a later, different failure from the same process. The #4640 runs (FAKE_TUNNEL_BECAUSE set) get a wider
    // gap after the second connecting, so asserting the wait is kept there is not a race against a busy machine.
    const late = process.env.FAKE_TUNNEL_BECAUSE ? 4500 : 2900;
    if (mode.includes('then-fail')) setTimeout(() => w({ state: 'restarting', because: 'relay refused the tunnel: bad ticket' }), late);
    if (mode.includes('then-up')) {
      const address = fs.readFileSync(path.join(flag('--state-dir'), 'address'), 'utf8').trim();
      setTimeout(() => w({ state: 'up', address, because: null }), late);
    }
    setInterval(() => {}, 1000);
    process.on('SIGTERM', () => process.exit(0));
  } else {
  const address = fs.readFileSync(path.join(flag('--state-dir'), 'address'), 'utf8').trim();
  const up = { state: 'up', address, because: null, pid: process.pid };
  if (mode.includes('admits-hooks-string')) up.admits_hooks = 'true';
  else if (mode.includes('admits-hooks')) up.admits_hooks = true;
  fs.writeFileSync(statusFile, JSON.stringify(up) + '\\n');
  setInterval(() => {}, 1000);
  process.on('SIGTERM', () => process.exit(0));
  }
}
`, { mode: 0o755 });

const remote = require('./remote');
const { eventually } = require('../test-support/eventually');

/* The same for the Settings setup's `setup complete`. */
async function setupSent() {
  await eventually(
    () => recorded().some((c) => c[0] === 'setup' && c[1] === 'complete'),
    (v) => v,
    { timeoutMs: 5000, stepMs: 25, describe: () => 'fixture: the setup was never sent' },
  );
}

/* Wait until the fake has been asked to register, so a cancel lands while the
   register is out at the coordinator, not before it was sent (#3827). */
async function registerSent() {
  await eventually(
    () => recorded().some((c) => c[0] === 'signin' && c[1] === 'register'),
    (v) => v,
    { timeoutMs: 5000, stepMs: 25, describe: () => 'fixture: the register was never sent' },
  );
}

/* #6140 review 3: the kill steps below stop a register by its bound, and the fake writes the key and id only once it
   has started. On a loaded box the kill can land first, leaving no half identity; the later steps would then red on a
   precondition that names the wrong cause. So each kill is checked to have left key and id with no certificate. */
function halfHere() {
  const d = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  // remote.js halfRegistered(): key and id, not held (enrolment.js HELD_FILE), no certificate.
  return ['mac_id', 'mac_key'].every((f) => fs.existsSync(nodePath.join(d, f)))
    && !fs.existsSync(nodePath.join(d, require('./enrolment').HELD_FILE)) && !fs.existsSync(nodePath.join(d, 'tls.crt'));
}
const HALF_MSG = 'fixture: the kill landed before the half identity was written (a loaded box: #6140)';
/* #6140 review 5: the kill step's bound. The partial-register fake writes key and id and then hangs 15 s, so any
   bound well under 15 s still kills it AFTER the write; 1.5 s let a slow spawn on a loaded box kill it before.
   kosmos#9574: only the one test on the plain hanging fake is ended by this bound; the partial-register-now tests end
   by the fake's own kill, and the bound stays set as their fallback. */
const KILL_BOUND_MS = '5000';

function recorded() {
  try { return fs.readFileSync(RECORD, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); }
  catch { return []; }
}
// #5727: delegate to the shared load-aware poll helper. NOTE this changes `until` from a COUNT-based
// loop (ms/25 fixed iterations) to a WALL-CLOCK deadline -- a deliberate refinement, not a pure
// refactor, and the first count-based helper in this sweep. The old count loop's real duration
// stretched with per-iteration lag: accidentally load-adaptive, but UNBOUNDED (on a very slow box a
// 15000ms wait could run for minutes). eventually replaces that with an explicit deadline scaled by
// KOSMOS_TEST_TIME_SCALE, which tools/run-tests.sh computes from load and caps at 4x. Under the runner
// the scaled budget tracks the load the count loop adapted to by accident, now BOUNDED; at scale 1 on
// an unloaded box the real durations match (~ms, plus one extra probe past the deadline -- more lenient,
// never stricter, for these positive waits). The one case where the new path is STRICTER than the old
// count loop is a bare `node --test` (scale 1) on a LOADED box -- the exact scenario this sweep targets,
// and the suite runs via the runner that sets the scale. Every call site is a positive wait (audited);
// probe-at-t=0 and the 25ms step match the old cadence; the 'timed out waiting for <what>' diagnostic is
// preserved via describe.
async function until(check, what, ms = 5000) {
  await eventually(check, (v) => v, {
    timeoutMs: ms,
    stepMs: 25,
    describe: () => 'timed out waiting for ' + what,
  });
}
// kosmos#5422: a test run alone (--test-name-pattern) must find the data folder an earlier test would have made, or a
// mutant run of it fails on ENOENT and reads as a red it never earned.
test.beforeEach(() => { fs.mkdirSync(nodePath.dirname(remote.FILE), { recursive: true }); });
test.afterEach(() => {
  remote.resetForTests();
  delete process.env.FAKE_TUNNEL_MODE;
  fs.rmSync(remote.FILE, { force: true });
  fs.rmSync(RECORD, { force: true });
  fs.rmSync(nodePath.join(DATA_ROOT, 'remote'), { recursive: true, force: true });
  fs.rmSync(nodePath.join(DATA_ROOT, 'remote-status.json'), { force: true });
  delete process.env.AGENT_WORKFORCE_TUNNEL_RELAY;
});

test('off by default, refusals in words, and nothing spawns while off', async () => {
  assert.equal(remote.read().on, false);
  assert.equal(remote.status().state, 'off');
  assert.match(remote.setOn('yes').because, /on or off/);
  remote.ensure(3000);
  /* Deterministic: spawn() sets the child handle synchronously inside
     ensure(), so a null handle right now proves nothing spawned, with no
     timing wait that could false-green if a real spawn were merely slow. */
  assert.equal(remote.currentChildPid(), null, 'a child exists while the switch is off');
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(recorded(), [], 'something spawned while the switch was off');
});

test('#2013 tripwire: remote defaults OFF, and an array config reads OFF -- the coupling that keeps the shape guard safe', () => {
  /* engine/remote.js's shape guard is `!parsed || typeof parsed !== 'object'`,
     which lets a JSON ARRAY through, because `typeof [] === 'object'`. That is
     harmless ONLY because remote reads `on: parsed.on === true` (an explicit-true
     test) and is OFF by default -- an array's undefined `.on` reads false either
     way. #2013 fixed the SAME typeof-array hole in heartbeat-setting.js, which DID
     default true and so turned a corrupt array config into phoning home.
     This test is the tripwire for the day remote's default flips. That day is a
     COMMERCIAL decision, not a technical one: Josh carved remote out of the
     on-by-default sweep (2026-09-03) because the Remote tunnel is a paid service,
     and commercial reasons change. When the default changes, one of these reds is
     the signal to fix the shape guard first -- in front of the person making the
     change, which is the one moment the connection is useful and the one moment
     nobody would go looking for it in a backlog. */
  // 1) The precondition. A missing config is OFF; if this reds, the default flipped.
  fs.rmSync(remote.FILE, { force: true });
  assert.equal(remote.read().on, false,
    'remote defaults ON. Before shipping that, fix the typeof-array hole in remote.js\'s '
    + 'shape guard (typeof parsed !== object lets an array through) -- an array config would '
    + 'read as an object and bypass corrupt-to-off, exactly as #2013 did for heartbeat.');
  // 2) The hole itself, pinned directly. An ARRAY config must read OFF; this reds the
  //    moment someone gives remote a default-true read the way heartbeat used to have.
  //    (The dir is created lazily by remote.write(); this test writes the file
  //    directly and may run before any write(), so ensure the parent exists.)
  fs.mkdirSync(nodePath.dirname(remote.FILE), { recursive: true });
  fs.writeFileSync(remote.FILE, JSON.stringify([{ on: true }]));
  assert.equal(remote.read().on, false,
    'a JSON array config read as ON -- the typeof-array hole is now live. Add Array.isArray '
    + 'to remote.js\'s shape guard, exactly as #2013 did for heartbeat-setting.js.');
});

test('on but not signed in says so, in words, and still spawns nothing', async () => {
  remote.setOn(true);
  remote.ensure(3000);
  assert.equal(remote.currentChildPid(), null, 'spawned without enrolment');
  const s = remote.status();
  assert.equal(s.state, 'connecting');
  assert.match(s.because, /sign-in/);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(recorded(), [], 'spawned without enrolment');
});

test('the email step drives the binary and failures surface its last sentence', async () => {
  assert.match((await remote.setupStart('not-an-email')).because, /email address/);
  const ok = await remote.setupStart('her@example.com');
  assert.equal(ok.ok, true);
  assert.equal(remote.read().email, 'her@example.com');
  const call = recorded()[0];
  assert.equal(call[0], 'setup');
  assert.equal(call[1], 'start');
  assert.ok(call.includes('--email') && call.includes('her@example.com'));
  const down = await remote.setupStart('down@example.com');
  assert.equal(down.ok, false);
  assert.match(down.because, /unreachable/);
});

test('setup waits for close so stdout and stderr arriving after exit are kept', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  remote.setSetupSpawnForTests(() => child);

  let settled = false;
  const running = remote.setupStart('late@example.com').then((result) => {
    settled = true;
    return result;
  });
  child.emit('exit', 1);
  assert.equal(settled, false, 'setup resolved on exit before the pipes closed');
  child.stdout.emit('data', Buffer.from('a minted token that arrived late\n'));
  child.stderr.emit('data', Buffer.from('this computer needs an update\n'));
  child.emit('close', 1);

  const result = await running;
  assert.equal(result.ok, false);
  assert.equal(result.because, 'this computer needs an update');
  assert.equal(result.stderr, 'this computer needs an update\n');
});

test('setup keeps successful stdout that arrives after exit', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  remote.setSetupSpawnForTests(() => child);

  const running = remote.setupStart('token@example.com');
  child.emit('exit', 0);
  child.stdout.emit('data', Buffer.from('minted-token-after-exit\n'));
  child.emit('close', 0);

  const result = await running;
  assert.equal(result.ok, true);
  assert.equal(result.said, 'minted-token-after-exit');
});

test('setup settles once when spawn error is followed by close', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  remote.setSetupSpawnForTests(() => child);

  const running = remote.setupStart('error@example.com');
  child.emit('error', new Error('permission denied'));
  child.stderr.emit('data', Buffer.from('a later close must not replace the spawn error\n'));
  child.emit('close', 1);

  const result = await running;
  assert.equal(result.ok, false);
  assert.equal(result.because, 'the tunnel program could not be started: permission denied');
  assert.equal(remote.read().email, '');
});

test('setup resolves after a short grace when exit is never followed by close', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  remote.setSetupSpawnForTests(() => child);

  const logged = [];
  const originalError = console.error;
  try {
    console.error = (line) => logged.push(String(line));
    let settled = false;
    const running = remote.setupStart('held-pipe@example.com').then((result) => {
      settled = true;
      return result;
    });
    child.stderr.emit('data', Buffer.from('the tunnel left a pipe open\n'));
    child.emit('exit', 1);
    t.mock.timers.tick(2000);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();

    assert.equal(settled, true, 'setup hung because close never arrived');
    const result = await running;
    assert.equal(result.because, 'the tunnel left a pipe open');
    assert.match(logged.join('\n'), /stdio did not close within 2 seconds/);
  } finally {
    console.error = originalError;
  }
});

test('the code step validates in words, enrolls through the binary, and brings the tunnel up', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4100);
  await remote.setupStart('her@example.com');
  assert.match((await remote.setupComplete('12345', 'hers')).because, /six digits/);
  // #3796 addendum 6: capitals are accepted (lowercased); a space is still not a name.
  assert.match((await remote.setupComplete('123456', 'NO CAPS')).because, /3 to 32 letters/);
  const refused = await remote.setupComplete('000000', 'hers');
  assert.equal(refused.ok, false);
  assert.match(refused.because, /not right/);
  const done = await remote.setupComplete('123456', 'Hers');   // #3796 addendum 6: typed with a capital
  assert.equal(done.ok, true, done.because);
  // #3889: the Settings setup caches the account's standing right away (the fake tunnel's mac-request answers
  // good). Without it, the new identity's standing was '' with a fresh stamp, so no poll re-asked for a TTL.
  await until(() => remote.read().standing === 'good', 'the standing to be cached right after a Settings setup');
  assert.equal(remote.enrolled(), true);
  assert.equal(remote.address(), 'hers.kosmos.invalid', 'the name did not reach the connector lowercased');
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const s = remote.status();
  assert.equal(s.address, 'hers.kosmos.invalid');
  assert.equal(s.because, null);
  const run = recorded().find((c) => c[0] === 'run');
  assert.ok(run, 'the run child never spawned');
  assert.ok(run.includes('--local') && run.includes('127.0.0.1:4100'), 'the board port did not reach the child');
  assert.ok(run.includes('--status-file'), 'no status file seam');
});

test('#1010: a reinstall whose state survived is recognised, not re-enrolled, and a rename still enrols', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  // A real first enrolment writes the state (mac_id / address / tls) via the
  // fake binary; from here enrolled() reads true, as it would after an
  // install-over-the-top that kept Application Support.
  await remote.setupComplete('123456', 'hers');
  assert.equal(remote.enrolled(), true);
  // A reinstall re-runs the setup flow with the SAME name. The guard must
  // recognise the surviving state and NOT re-run enrolment -- re-running would
  // mint a new identity key and hit the coordinator's 409 about "a Mac on this
  // account". Clear the record so we count only the second attempt's calls.
  fs.rmSync(RECORD, { force: true });
  // #3796 review: typed with a capital, it is still THIS Mac (lowercased before the recognition).
  const again = await remote.setupComplete('123456', 'Hers');
  assert.equal(again.ok, true, again.because);
  assert.equal(again.alreadySetUp, true, 'a reinstall was re-enrolled instead of recognised (a capital broke the #1010 check)');
  assert.equal(again.address, 'hers.kosmos.invalid');
  assert.ok(
    !recorded().some((c) => c[0] === 'setup' && c[1] === 'complete'),
    'the guard let a reinstall re-run enrolment: ' + JSON.stringify(recorded()),
  );
  // CONTROL: a DIFFERENT name is a rename, not a reinstall, so it must fall
  // through and actually enrol -- proving the guard is name-specific and not a
  // blanket "already enrolled -> do nothing".
  fs.rmSync(RECORD, { force: true });
  const renamed = await remote.setupComplete('123456', 'theirs');
  assert.equal(renamed.ok, true, renamed.because);
  assert.ok(!renamed.alreadySetUp, 'a rename was wrongly recognised as a reinstall');
  assert.ok(
    recorded().some((c) => c[0] === 'setup' && c[1] === 'complete' && c.includes('theirs')),
    'a rename did not reach the binary: ' + JSON.stringify(recorded()),
  );
});

test('kosmos#11776: on a computer already set up, a start saves no email; only a real enrolment with its code does', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.setupStart('her@example.com');
  assert.equal(remote.read().email, 'her@example.com', 'a first start on a fresh computer saved no email');
  assert.equal((await remote.setupComplete('123456', 'hers')).ok, true);
  assert.equal(remote.enrolled(), true);
  // Another account's start on her computer: its code is asked for, its email is not saved.
  const other = await remote.setupStart('him@example.com');
  assert.equal(other.ok, true, other.because);
  assert.equal(remote.read().email, 'her@example.com', 'another account\'s start saved its email on a set-up computer');
  // Its code at the computer's own name is the reinstall recognition (ACCOUNT-SWITCH EDGE): still hers, nothing saved.
  assert.equal((await remote.setupComplete('123456', 'hers')).alreadySetUp, true);
  assert.equal(remote.read().email, 'her@example.com', 'a recognised reinstall saved the other account\'s email');
  // #11775 (a computer signed in from the app keeps no email) and an unreadable file: nothing is saved by a start.
  fs.writeFileSync(remote.FILE, JSON.stringify({ ...JSON.parse(fs.readFileSync(remote.FILE, 'utf8')), email: '' }));
  assert.equal(remote.read().email || '', '');
  assert.equal((await remote.setupStart('him@example.com')).ok, true);
  assert.equal(remote.read().email || '', '', 'a start on a set-up computer with no saved email saved its email');
  fs.writeFileSync(remote.FILE, '{ not json');
  assert.equal(remote.read().ok, false);
  assert.equal((await remote.setupStart('him@example.com')).ok, true);
  assert.equal(remote.read().ok, false, 'a start on a set-up computer repaired an unreadable file with its email');
  // A failed second start keeps the first one's held email (review 2): its code still finishes.
  fs.unlinkSync(remote.FILE);
  assert.equal((await remote.setupStart(' him@example.com ')).ok, true);
  assert.equal((await remote.setupStart('down@example.com')).ok, false);
  // A real enrolment with that email's code (a new name) makes it this computer's account: saved then, trimmed.
  const enrolledAgain = await remote.setupComplete('123456', 'his');
  assert.equal(enrolledAgain.ok, true, enrolledAgain.because);
  assert.ok(!enrolledAgain.alreadySetUp);
  assert.equal(remote.read().email, 'him@example.com', 'a real enrolment did not save its email');
  assert.ok(recorded().some((c) => c[0] === 'setup' && c[1] === 'complete' && c.includes('him@example.com') && c.includes('his')),
    'the enrolment did not use the held email: ' + JSON.stringify(recorded()));
});

test('kosmos#11776 review 4: a Sign out during the register of a held email, which still set the computer up, saves that email', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.setupStart('her@example.com');
  assert.equal((await remote.setupComplete('123456', 'hers')).ok, true);
  assert.equal((await remote.setupStart('him@example.com')).ok, true);
  assert.equal(remote.read().email, 'her@example.com');
  // The register writes a NEW identity (the fake always writes mac_id "fake", so the old one is set apart first).
  fs.writeFileSync(nodePath.join(remote.stateDir(), 'mac_id'), 'mac-before');
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  process.env.FAKE_REGISTER_MS = '3000';   // review 5: as #4277; the cancel waits for the register, not a timer
  try {
    const finishing = remote.setupComplete('123456', 'his');
    await until(() => remote.busy(), 'the register to go out');
    remote.signinCancel();
    const got = await finishing;
    assert.equal(got.ok, false, 'a cancelled register read as done');
    assert.equal(remote.enrolled(), true, 'fixture: the cancelled register must leave the new identity');
    assert.equal(remote.read().email, 'him@example.com', 'a computer set up for him by a cancelled register kept her email');
    assert.equal(remote.read().on, false);
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_REGISTER_MS; }
});

test('kosmos#11776 review 2: a Forget drops an email held from a start before it', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.setupStart('her@example.com');
  assert.equal((await remote.setupComplete('123456', 'hers')).ok, true);
  assert.equal((await remote.setupStart('him@example.com')).ok, true);
  await remote.forget({ anyway: true });
  assert.equal(remote.enrolled(), false);
  fs.writeFileSync(remote.FILE, JSON.stringify({ ...JSON.parse(fs.readFileSync(remote.FILE, 'utf8')), email: '' }));
  assert.match((await remote.setupComplete('123456', 'his')).because, /start with the email step/,
    'an email held from before the Forget was used after it');
  // Review 3: a Sign out drops it the same way.
  await remote.setupStart('her@example.com');
  assert.equal((await remote.setupComplete('123456', 'hers')).ok, true);
  assert.equal((await remote.setupStart('him@example.com')).ok, true);
  remote.signinCancel();
  fs.writeFileSync(remote.FILE, JSON.stringify({ ...JSON.parse(fs.readFileSync(remote.FILE, 'utf8')), email: '' }));
  assert.match((await remote.setupComplete('123456', 'his')).because, /start with the email step/,
    'an email held from before a Sign out was used after it');
});

test('turning the switch off actually kills the running child, and says off', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  remote.ensure(4200);
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const pid = remote.currentChildPid();
  assert.ok(pid, 'no running child to kill');
  remote.setOn(false);
  /* The switch off must actually kill the child, not merely make status()
     derive off from settings. Assert the recorded pid is dead; this fails if
     the child.kill() in stopChild() is removed, which status-only assertions
     could not catch. */
  await until(() => {
    try { process.kill(pid, 0); return false; } catch { return true; }
  }, 'the child to actually die after the switch off');
  const s = remote.status();
  assert.equal(s.state, 'off');
  assert.match(s.because, /switch is off/);
});

test('a crashing child renders restarting with a because, never fine', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4300);
  /* Crash mode goes on BEFORE enrolment finishes: setupComplete brings the
     tunnel up itself, and that first child is the one that must crash, or
     this test would assert against a healthy leftover. */
  process.env.FAKE_TUNNEL_MODE = 'crash';
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  await until(() => remote.status().state === 'restarting', 'the crash to render as restarting');
  const s = remote.status();
  assert.match(s.because, /crash|restarting/i);
  assert.notEqual(s.state, 'up', 'a crashed child rendered as fine');
});

/* kosmos#4277 acceptance: the supervisor is the self-heal. A tunnel killed out from under the
   board comes back on its own, as a NEW process, and the relaunch is counted so the remote
   report can say it happened. Then the update path: a board restart (the child stopped, the
   switch still on) brings the tunnel back on the next ensure(), with no person involved. */
test('#4277: a killed tunnel is relaunched by the supervisor, counted, and comes back up; a board restart brings it back too', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9445';
  delete process.env.FAKE_TUNNEL_MODE;
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  remote.ensure(4310);
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const first = remote.currentChildPid();
  const before = remote.restartCount();
  process.kill(first, 'SIGKILL');
  await until(() => remote.status().state === 'up' && remote.currentChildPid() && remote.currentChildPid() !== first,
    'the supervisor to relaunch the killed tunnel as a new process');
  assert.equal(remote.restartCount(), before + 1, 'the relaunch was not counted');
  assert.equal(remote.supervisorState(), 'alive', 'the relaunched tunnel process is up');
  // The update path: the board goes away (its child with it) and starts again with the switch on.
  remote.resetForTests();
  assert.equal(remote.currentChildPid(), null, 'the old board left a tunnel running');
  remote.ensure(4310);
  await until(() => remote.status().state === 'up', 'the tunnel to come back after a board restart');
  remote.resetForTests();
});

/* kosmos#4277: a relaunch is counted only when the supervisor really starts the
   tunnel again. A restart timer that fires into a board that is no longer wanted counts nothing,
   and a later start by the person is not a supervisor relaunch either. */
test('#4277: a restart timer firing into an unwanted board counts nothing, and a later start is not a relaunch', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9446';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  process.env.FAKE_TUNNEL_MODE = 'crash';
  await remote.setupComplete('123456', 'hers');
  remote.ensure(4320);
  await until(() => remote.status().state === 'restarting', 'the crash to schedule a restart');
  const before = remote.restartCount();
  assert.equal(remote.supervisorState(), 'waiting', 'a crashed tunnel with a relaunch scheduled');
  // The board stops being enrolled before the restart timer fires: ensure() finds it unwanted.
  const crt = nodePath.join(remote.stateDir(), 'tls.crt');
  const saved = fs.readFileSync(crt);
  fs.rmSync(crt);
  await until(() => remote.supervisorState() === 'none', 'the restart timer to fire into the unwanted board');
  assert.equal(remote.restartCount(), before, 'a timer firing into an unwanted board counted a relaunch');
  // The person puts it right and the board starts the tunnel: not a supervisor relaunch.
  delete process.env.FAKE_TUNNEL_MODE;
  fs.writeFileSync(crt, saved);
  remote.ensure(4320);
  await until(() => remote.status().state === 'up', 'the tunnel to come up after the fix');
  assert.equal(remote.restartCount(), before, 'a start after a deliberate stop was counted as a relaunch');
  remote.resetForTests();
});

test('#4277: the report names the same enrolment files enrolled() checks', () => {
  // kosmos#4737: the SAME array, from engine/enrolment.js, so neither module can drift into its own list.
  assert.strictEqual(require('./remote-report').ENROL_FILES, remote.ENROL_FILES,
    'the not-enrolled report would name files enrolled() does not check');
});

/* kosmos#4277/11: a restart timer that fires while a register is out defers to the
   register, which starts the tunnel itself; that start is the register's, not a relaunch. */
test('#4277: a restart timer firing during a register does not count the register\'s start as a relaunch', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9447';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  process.env.FAKE_TUNNEL_MODE = 'crash';
  await remote.setupComplete('123456', 'hers');
  // A fresh supervisor (backoff back at 1 s), so the restart timer fires well inside the register.
  remote.resetForTests();
  remote.ensure(4330);
  await until(() => remote.status().state === 'restarting', 'the crash to schedule a restart', 15000);
  // A rename re-runs setup on an enrolled Mac and keeps its id (the fake writes the same mac_id), so
  // the register neither stops the tunnel nor lets ensure() start one while it is out. The next
  // tunnel runs; the setup holds long enough for the 1 s restart timer to fire inside it.
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  process.env.FAKE_REGISTER_MS = '3000';
  const before = remote.restartCount();
  try {
    const racing = remote.setupComplete('123456', 'theirs');
    await until(() => remote.supervisorState() === 'none', 'the restart timer to fire while the register is out', 15000);
    assert.equal(remote.currentChildPid(), null, 'fixture: ensure() started a tunnel while the register was out');
    const r = await racing;
    assert.equal(r.ok, true, r.because);
    await until(() => remote.status().state === 'up', 'the register to bring the tunnel up', 15000);
    assert.equal(remote.restartCount(), before, 'the register\'s own start was counted as a supervisor relaunch');
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_REGISTER_MS; remote.resetForTests(); }
});

test('#4277: a register that succeeds while a relaunch is still pending starts the tunnel now, and it is not counted', async (t) => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9451';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  process.env.FAKE_TUNNEL_MODE = 'crash';
  await remote.setupComplete('123456', 'hers');
  remote.resetForTests();   // backoff 1 s
  remote.ensure(4360);
  await until(() => remote.status().state === 'restarting', 'the crash to schedule a restart');
  // A quick rename (same Mac id, nothing stops the tunnel) returns while the relaunch is still pending.
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  process.env.FAKE_REGISTER_MS = '50';
  const before = remote.restartCount();
  try {
    assert.equal(remote.supervisorState(), 'waiting', 'fixture: a relaunch must be pending when the register goes out');
    const t0 = Date.now();
    const r = await remote.setupComplete('123456', 'theirs');
    // Under load the register can outlast the 1 s backoff, and then this is a different test.
    if (Date.now() - t0 >= 900) { t.skip('the register outlasted the backoff on this box; nothing to measure'); return; }
    assert.equal(r.ok, true, r.because);
    assert.equal(remote.supervisorState(), 'alive', 'the register waited for the old backoff instead of starting the tunnel');
    await until(() => remote.status().state === 'up', 'the tunnel to come up', 15000);
    await new Promise((res) => setTimeout(res, 1500));   // past where the old 1 s timer would have fired
    assert.equal(remote.restartCount(), before, 'the old relaunch timer fired after the register and was counted');
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_REGISTER_MS; remote.resetForTests(); }
});

test('#4277: the same, through the in-app sign-in register when it keeps this Mac\'s identity', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9448';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  process.env.FAKE_TUNNEL_MODE = 'crash';
  await remote.setupComplete('123456', 'hers');
  remote.resetForTests();   // a fresh supervisor (backoff back at 1 s); it also drops any sign-in, so sign in after
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  remote.ensure(4340);
  await until(() => remote.status().state === 'restarting', 'the crash to schedule a restart', 15000);
  process.env.FAKE_TUNNEL_MODE = 'slow-signin';
  process.env.FAKE_REGISTER_MS = '3000';
  const before = remote.restartCount();
  try {
    const racing = remote.signinRegister('kept');
    await until(() => remote.supervisorState() === 'none', 'the restart timer to fire while the register is out', 15000);
    assert.equal(remote.currentChildPid(), null, 'fixture: ensure() started a tunnel while the register was out');
    const r = await racing;
    assert.equal(r.ok, true, r.because);
    await until(() => remote.status().state === 'up', 'the register to bring the tunnel up', 15000);
    assert.equal(remote.restartCount(), before, 'the sign-in register\'s own start was counted as a supervisor relaunch');
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_REGISTER_MS; remote.resetForTests(); }
});

test('#4277: the report timer runs the refresh on its own, under a TTL below its interval, survives a throw, and never holds the process open', async () => {
  assert.ok(remote.REPORT_TTL_MS < remote.REPORT_INTERVAL_MS, 'a TTL not under the interval skips every other tick (the refresh stamps after the fetch)');
  const real = remote.refreshStandingIfStale;
  const seen = [];
  remote.refreshStandingIfStale = (opts) => { seen.push(opts); if (seen.length === 1) throw new Error('boom'); return Promise.reject(new Error('later')); };
  // First, the early tick: an update restarts the board, and a board nobody is watching must not
  // wait a whole interval to say how it came back.
  const early = remote.startReportTimer({ intervalMs: 60 * 60 * 1000, firstMs: 20 });
  try {
    assert.equal(early.first.hasRef(), false, 'the early tick holds the process open');
    await until(() => seen.length >= 1, 'the first report soon after boot');
    // The last report's time survives a restart (remote.json), so the early tick must not be
    // TTL-gated, or it sends nothing most restarts.
    assert.equal(seen[0].ttlMs, 0, 'the early tick is TTL-gated');
  } finally { clearInterval(early); clearTimeout(early.first); }
  assert.ok(remote.REPORT_FIRST_MS < remote.REPORT_INTERVAL_MS, 'the first tick is not early');
  seen.length = 0;
  const t = remote.startReportTimer({ intervalMs: 20, firstMs: 60 * 60 * 1000 });
  try {
    assert.equal(t.hasRef(), false, 'the report timer holds the process open');
    await until(() => seen.length >= 3, 'the timer to keep firing after a throw and a rejection');
    assert.equal(seen[0].ttlMs, remote.REPORT_TTL_MS, 'the timer does not pass its TTL');
  } finally { clearInterval(t); clearTimeout(t.first); remote.refreshStandingIfStale = real; }
});

test('#4277: the ensure tick remembers the tunnel\'s last failure through its retry, so the report names a stuck tunnel', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9449';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  remote.resetForTests();
  process.env.FAKE_TUNNEL_MODE = 'retry-loop';
  try {
    remote.ensure(4350);
    const statusFile = () => { try { return JSON.parse(fs.readFileSync(nodePath.join(DATA_ROOT, 'remote-status.json'), 'utf8')); } catch { return null; } };
    // Read the FILE, not status(), so only the tick samples it.
    // Only the tick samples here (the test reads the FILE, never status()), repeated until it
    // catches the failure, as the real 15 s tick does across a backoff.
    await until(() => { remote.ensure(4350); return remote.lastTunnelFailure() !== null; }, 'the tick to keep the failure', 15000);
    await until(() => { const f = statusFile(); return f && f.state === 'connecting'; }, 'the tunnel to retry (connecting, no reason)', 15000);
    assert.equal(remote.lastTunnelFailure(), 'relay refused the tunnel: bad ticket', 'the tick did not keep the failure');
    assert.equal(remote.status().because, 'connecting to the relay', 'fixture: the live status no longer says why');
    const r = require('./remote-report').build();
    assert.equal(r.error, 'relay-refused', 'the report of a stuck tunnel said only that it is starting');
  } finally { delete process.env.FAKE_TUNNEL_MODE; remote.resetForTests(); }
});

test('#4277: the remembered failure belongs to one tunnel process: a new process, or the same one going up, clears it', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9452';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  // The tick, repeated until it catches the failure, as the real 15 s tick does across a backoff.
  const failed = () => until(() => { remote.ensure(4370); return remote.lastTunnelFailure() === 'relay refused the tunnel: bad ticket'; }, 'the tick to keep the failure', 15000);
  try {
    // 1. The same process goes up: the failure is cleared.
    remote.resetForTests();
    process.env.FAKE_TUNNEL_MODE = 'retry-loop then-up';
    remote.ensure(4370);
    await failed();
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    assert.equal(remote.lastTunnelFailure(), null, 'a tunnel that came up still carried its old failure');
    // 2. A NEW process that has written nothing yet does not inherit the old one's failure.
    remote.resetForTests();
    process.env.FAKE_TUNNEL_MODE = 'retry-loop';
    remote.ensure(4370);
    await failed();
    process.env.FAKE_TUNNEL_MODE = 'slow-up';
    const old = remote.currentChildPid();
    process.kill(old, 'SIGKILL');
    await until(() => remote.currentChildPid() && remote.currentChildPid() !== old, 'the supervisor to relaunch', 15000);
    assert.equal(remote.status().because, 'starting the connection', 'fixture: the new process must not have written yet');
    assert.equal(remote.lastTunnelFailure(), null, 'a new process inherited the old process\'s failure');
    assert.equal(require('./remote-report').build().error, 'starting', 'a fresh tunnel read as stuck');
  } finally { delete process.env.FAKE_TUNNEL_MODE; remote.resetForTests(); }
});

const ALLOW_SAID = 'this computer is not allowed yet; allow it from your other computer first. If that computer is gone, retire it from your account page, then retire this computer and set it up again';
const ALLOW_LINE = 'Kosmos+ refused this Mac: ' + ALLOW_SAID + ' (HTTP 403 on /v1/mac/relay-ticket';
test('kosmos#4640: the waiting-to-be-allowed refusal is recognised in both spellings; another code or an ordinary refusal is not', () => {
  assert.equal(remote.allowWaitSentence(ALLOW_LINE + ', code own_lineage)'), ALLOW_SAID, 'retirehold-4681 ticket tunnel (with the code)');
  assert.equal(remote.allowWaitSentence(ALLOW_LINE + ')'), ALLOW_SAID, 'relay main tunnel (no code)');
  // The device word is not read: the relay's line may say "this computer" once it follows the app's rename.
  assert.equal(remote.allowWaitSentence('Kosmos+ refused this computer: ' + ALLOW_SAID + ' (HTTP 403 on /v1/mac/relay-ticket, code own_lineage)'), ALLOW_SAID, 'the relay line after its own rename');
  // Review: case is matched exactly, as remote-report.js's waiting-allow row now also does (pinned there with this line).
  assert.equal(remote.allowWaitSentence(ALLOW_LINE.replace(': this computer', ': This computer') + ', code own_lineage)'), null, 'a recased sentence read as the wait');
  assert.equal(remote.allowWaitSentence('Kosmos+ refused: ' + ALLOW_SAID + ' (HTTP 403 on /v1/mac/relay-ticket, code own_lineage)'), null, 'CONTROL: a line with no "this <device>:" is not the relay\'s shape');
  // CONTROLS: each must stay an ordinary refusal.
  assert.equal(remote.allowWaitSentence(ALLOW_LINE + ', code standing_lapsed)'), null, 'the same words with another code');
  // CONTROLS (#4640 review): own_lineage's two FINAL sentences stay refusals.
  for (const final of ['this computer was not allowed on your account; retire this computer and set it up again',
    'this computer is still waiting to be allowed, and no other computer on your account is left to allow it; retire this computer and set it up again']) {
    assert.equal(remote.allowWaitSentence('Kosmos+ refused this Mac: ' + final + ' (HTTP 403 on /v1/mac/relay-ticket, code own_lineage)'), null, 'a final own_lineage refusal read as a wait: ' + final);
  }
  assert.equal(remote.allowWaitSentence('Kosmos+ refused this Mac: ' + ALLOW_SAID + ' (HTTP 403 on /v1/mac/standing)'), null, 'the same words on another path, no code');
  assert.equal(remote.allowWaitSentence('Kosmos+ refused this Mac: standing lapsed (HTTP 403 on /v1/mac/relay-ticket)'), null, 'an ordinary refusal');
  assert.equal(remote.allowWaitSentence('relay refused the tunnel: bad ticket'), null);
  assert.equal(remote.allowWaitSentence(null), null);
});

const FIRST_WAIT = "this computer has no certificate yet: this computer's certificate was asked for 120s ago; asking again in 480s";
test('kosmos#11089: a first-certificate wait carries firstCert beside the tunnel\'s own line, and Try again now runs setup cert once a minute', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9459';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  const certCalls = () => recorded().filter((c) => c[0] === 'setup' && c[1] === 'cert');
  // A computer that waits for its first certificate (kosmos#4737) was registered with no certificate and the tunnel's
  // `held` marker in its place (engine/enrolment.js): the fixture's register wrote both files, so make it that computer.
  const done = recorded().find((c) => c[0] === 'setup' && c[1] === 'complete');
  const stateDir = done[done.indexOf('--state-dir') + 1];
  const unCert = () => { for (const f of ['tls.crt', 'tls.key']) fs.rmSync(nodePath.join(stateDir, f), { force: true }); fs.writeFileSync(nodePath.join(stateDir, 'held'), ''); };
  unCert();
  assert.equal(remote.enrolled(), true, 'fixture: a held computer with no certificate must still be set up');
  try {
    // CONTROL first: an ordinary failure has no firstCert, and Try again now refuses without running anything.
    remote.resetForTests(); remote.resetCertNowForTests();
    process.env.FAKE_TUNNEL_MODE = 'retry-loop';
    process.env.FAKE_TUNNEL_BECAUSE = 'relay refused the tunnel: bad ticket';
    remote.ensure(4391);
    await until(() => remote.status().state === 'restarting', 'the control failure to be seen', 15000);
    assert.equal(remote.status().firstCert, undefined, 'an ordinary failure read as a certificate wait');
    fs.rmSync(RECORD, { force: true });
    const notWaiting = await remote.certNow();
    assert.equal(notWaiting.ok, false);
    assert.match(notWaiting.because, /not waiting for a certificate/);
    assert.deepEqual(certCalls(), [], 'a computer not waiting asked for a certificate');

    remote.resetForTests(); remote.resetCertNowForTests();
    process.env.FAKE_TUNNEL_BECAUSE = FIRST_WAIT;
    remote.ensure(4391);
    await until(() => remote.status().firstCert, 'the wait to read as firstCert', 15000);
    const st = remote.status();
    assert.equal(st.because, FIRST_WAIT, 'the tunnel\'s own line changed (engine/remote-report.js classifies it)');
    assert.equal(st.firstCert.nextInSecs, 480);
    assert.equal(st.firstCert.words, 'This computer is waiting for its certificate. Kosmos asks for it again on its own in about 8 minutes.');
    assert.equal(require('./remote-report').build().error, 'cert-first-fetch', 'the report lost its code');
    await until(() => { try { return JSON.parse(fs.readFileSync(nodePath.join(DATA_ROOT, 'remote-status.json'), 'utf8')).state === 'connecting'; } catch { return false; } }, 'the tunnel to retry', 15000);
    assert.ok(remote.status().firstCert, 'the wait was lost while the tunnel dialled again');

    // A refused try shows Kosmos+'s own sentence, and a second try inside the minute is held without running.
    fs.rmSync(RECORD, { force: true });
    process.env.FAKE_CERT = 'refused';
    const t0 = 1000000;
    const refused = await remote.certNow(t0);
    assert.equal(refused.ok, false);
    assert.equal(refused.words, 'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.');
    assert.equal(certCalls().length, 1, 'the try did not run setup cert');
    assert.ok(certCalls()[0].includes('--state-dir') && certCalls()[0].includes('--coordinator'), 'setup cert lacks its flags: ' + JSON.stringify(certCalls()[0]));
    const held = await remote.certNow(t0 + 30 * 1000);
    assert.equal(held.ok, false);
    assert.equal(held.retryInSecs, 30);
    assert.equal(certCalls().length, 1, 'a second try inside the minute ran');
    // After the minute it runs again, and a fetched certificate says so.
    delete process.env.FAKE_CERT;
    const got = await remote.certNow(t0 + remote.CERT_NOW_EVERY_MS);
    assert.equal(got.ok, true);
    assert.equal(got.words, 'Your certificate is here. This computer connects within two minutes.');
    assert.equal(certCalls().length, 2);
    // Once the certificate is on disk the wait is over, even while the tunnel's old line still shows, and
    // another try (a reloaded page, a second tab) runs nothing: it would be a second order.
    const ran = certCalls()[1];
    assert.equal(ran[ran.indexOf('--state-dir') + 1], stateDir, 'setup cert was handed another folder than the computer\'s');
    const certFile = nodePath.join(stateDir, 'tls.crt');
    assert.ok(fs.existsSync(certFile), 'fixture: the fake setup cert wrote no tls.crt at ' + certFile);
    assert.equal(remote.status().firstCert, undefined, 'a computer with its certificate still read as waiting');
    // And the page has plain words for the minute the tunnel's old line lasts; `because` is still that line.
    assert.equal(remote.status().certArrived && remote.status().certArrived.words, 'This computer has its certificate. It connects within two minutes.');
    // A computer with its certificate whose tunnel fails for ANY other reason keeps that reason; the arrival
    // words are for the first-certificate line only.
    remote.resetForTests(); remote.resetCertNowForTests();
    process.env.FAKE_TUNNEL_BECAUSE = 'relay refused the tunnel: bad ticket';
    remote.ensure(4391);
    await until(() => /bad ticket/.test(remote.status().because || ''), 'the ordinary failure to show', 15000);
    assert.ok(fs.existsSync(certFile), 'fixture: this arm needs the certificate on disk');
    assert.equal(remote.status().certArrived, undefined, 'an ordinary failure read as the certificate arriving');
    assert.equal(remote.status().firstCert, undefined);
    process.env.FAKE_TUNNEL_BECAUSE = FIRST_WAIT;
    const again = await remote.certNow(t0 + 10 * remote.CERT_NOW_EVERY_MS);
    assert.equal(again.ok, false);
    assert.equal(again.has, true, JSON.stringify(again));
    assert.equal(certCalls().length, 2, 'a try ran after the certificate came');
    unCert();

    // The tunnel's own ask is near (or in flight): the try is held, so the two cannot cross (Renet, m15064/m15072).
    // Literal seconds on both sides of the bound: 299 is held, 300 runs.
    assert.ok(remote.CERT_NOW_CLEAR_SECS >= 90 + 150, 'the hold no longer covers the line\'s age and a try\'s length');
    for (const [secs, held] of [[299, true], [300, false]]) {
      remote.resetForTests(); remote.resetCertNowForTests();
      process.env.FAKE_TUNNEL_BECAUSE = FIRST_WAIT.replace('in 480s', 'in ' + secs + 's');
      remote.ensure(4391);
      await until(() => remote.status().firstCert && remote.status().firstCert.nextInSecs === secs, 'the ' + secs + 's wait to read as firstCert', 15000);
      fs.rmSync(RECORD, { force: true });
      const r = await remote.certNow();
      assert.equal(r.soon === true, held, secs + 's: ' + JSON.stringify(r));
      assert.equal(certCalls().length, held ? 0 : 1, secs + 's: setup cert ' + (held ? 'ran beside the tunnel\'s own ask' : 'did not run'));
    }

    // One try at a time: a healthy order can outlast the one-a-minute floor (65 seconds measured), and until it writes
    // tls.crt the computer still reads as waiting, so only the in-flight guard stops a second press (another tab, a
    // reloaded page) placing a second order beside it.
    remote.resetForTests(); remote.resetCertNowForTests(); unCert();
    const release = nodePath.join(stateDir, 'release-11089');
    fs.rmSync(release, { force: true });
    process.env.FAKE_CERT = 'hang:' + release;
    process.env.FAKE_TUNNEL_BECAUSE = FIRST_WAIT;
    remote.ensure(4391);
    await until(() => remote.status().firstCert, 'the wait to read as firstCert', 15000);
    fs.rmSync(RECORD, { force: true });
    const t1 = 1e9;
    const slow = remote.certNow(t1);
    await until(() => certCalls().length === 1, 'the slow try to start', 15000);
    assert.ok(remote.status().firstCert, 'fixture: the computer must still read as waiting while the order runs');
    const second = await remote.certNow(t1 + 2 * remote.CERT_NOW_EVERY_MS);
    assert.equal(second.busy, true, 'a second press while an order runs: ' + JSON.stringify(second));
    assert.equal(certCalls().length, 1, 'a second order ran beside the first');
    fs.writeFileSync(release, '');
    assert.equal((await slow).ok, true);
    assert.equal(certCalls().length, 1);
    fs.rmSync(release, { force: true });
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_TUNNEL_BECAUSE; delete process.env.FAKE_CERT; remote.resetForTests(); remote.resetCertNowForTests(); }
});

test('kosmos#4640: status() reads a waiting computer as waiting-allow, keeps it through the retry, and drops it on up or another failure', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9458';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  const statusFile = () => { try { return JSON.parse(fs.readFileSync(nodePath.join(DATA_ROOT, 'remote-status.json'), 'utf8')); } catch { return null; } };
  const waiting = () => until(() => remote.status().state === 'waiting-allow', 'the refusal to read as waiting-allow', 15000);
  try {
    for (const spelling of [ALLOW_LINE + ', code own_lineage)', ALLOW_LINE + ')']) {
      remote.resetForTests();
      process.env.FAKE_TUNNEL_MODE = 'retry-loop then-up';
      process.env.FAKE_TUNNEL_BECAUSE = spelling;
      remote.ensure(4390);
      await waiting();
      const st = remote.status();
      assert.equal(st.because, ALLOW_SAID, 'the reason is not the coordinator\'s sentence alone');
      assert.ok(!/refused|HTTP|\/v1\//.test(st.because), 'the reason carries refusal words or a path');
      await until(() => { const f = statusFile(); return f && f.state === 'connecting'; }, 'the tunnel to retry (connecting, no reason)', 15000);
      assert.equal(remote.status().state, 'waiting-allow', 'the wait was lost while the tunnel dialled again');
      await until(() => remote.status().state === 'up', 'the tunnel to come up once allowed', 15000);
      assert.equal(remote.status().because, null);
    }
    // Another failure from the same process replaces the wait.
    remote.resetForTests();
    process.env.FAKE_TUNNEL_MODE = 'retry-loop then-fail';
    process.env.FAKE_TUNNEL_BECAUSE = ALLOW_LINE + ', code own_lineage)';
    remote.ensure(4390);
    await waiting();
    await until(() => remote.status().because === 'relay refused the tunnel: bad ticket', 'the later failure to show', 15000);
    assert.equal(remote.status().state, 'restarting', 'a different failure still read as waiting');
    // CONTROL: the same words with another code are an ordinary restart, as before.
    remote.resetForTests();
    process.env.FAKE_TUNNEL_MODE = 'retry-loop';
    process.env.FAKE_TUNNEL_BECAUSE = ALLOW_LINE + ', code standing_lapsed)';
    remote.ensure(4390);
    await until(() => remote.status().state !== 'connecting', 'the control refusal to be seen', 15000);
    assert.equal(remote.status().state, 'restarting', 'another code read as waiting');
    assert.match(remote.lastTunnelFailure(), /code standing_lapsed/, 'fixture: the control refusal was not the one sampled');
    await until(() => { const f = statusFile(); return f && f.state === 'connecting'; }, 'the control tunnel to retry', 15000);
    assert.equal(remote.status().state, 'connecting', 'another code was kept as a wait through the retry');
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_TUNNEL_BECAUSE; remote.resetForTests(); }
});

test('#4419: status says the connector admits webhooks only when the running connector wrote admits_hooks: true', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9455';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  const upWith = async (mode, port) => {
    remote.resetForTests();
    if (mode) process.env.FAKE_TUNNEL_MODE = mode; else delete process.env.FAKE_TUNNEL_MODE;
    remote.ensure(port);
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    return remote.status();
  };
  try {
    assert.equal((await upWith('admits-hooks', 4461)).admitsHooks, true);
    assert.equal((await upWith('', 4462)).admitsHooks, false, 'an older connector that never writes the field admits nothing');
    assert.equal((await upWith('admits-hooks-string', 4463)).admitsHooks, false, 'only a real true counts, not the text "true"');
  } finally { delete process.env.FAKE_TUNNEL_MODE; remote.resetForTests(); }
});

test('#4277: dialingForMs counts a process that is not up yet, and stops when it is up', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9453';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  remote.resetForTests();
  process.env.FAKE_TUNNEL_MODE = 'slow-up';
  try {
    remote.ensure(4380);
    const a = remote.dialingForMs();
    assert.equal(typeof a, 'number', 'a process just started is not counted as dialling');
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(remote.dialingForMs() >= a + 150, 'the dialling time does not grow');
    await until(() => remote.status().state === 'up', 'the tunnel to come up', 15000);
    assert.equal(remote.dialingForMs(), null, 'a tunnel that is up still counts as dialling');
  } finally { delete process.env.FAKE_TUNNEL_MODE; remote.resetForTests(); }
});

test('#648: enrolled with nothing set dials the REAL relay and coordinator, with no CA flag', async () => {
  /* Until 2026-08-24 this asserted "no relay set is off with the reason, not
     a spawn into nowhere": the relay's domain was undecided, so a default
     would have been an outbound call to somewhere nobody chose. The domain
     is decided and the box serves it, so the default IS the real place and
     a bundle needs nothing baked. The old state is unreachable by design. */
  delete process.env.AGENT_WORKFORCE_TUNNEL_CA;
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  // #11821: a successful setup calls ensure() itself, on the port an earlier test left (resetForTests keeps it), so a
  // connector may already be running. Stop it, so the ensure(4400) below is the one that spawns; otherwise, when that
  // child's record landed before the rmSync, ensure(4400) found a live child, spawned nothing, and the wait timed out.
  remote.resetForTests();
  fs.rmSync(RECORD, { force: true });
  remote.ensure(4400);
  // #3889: a successful setup also asks the coordinator for the standing (mac-request), which can be recorded
  // first, so find the connector's own call rather than trusting the first one (the idiom this file uses elsewhere).
  // Only a run on this test's port counts, so a late line from the connector stopped above cannot satisfy the wait.
  const runCall = () => recorded().find((c) => Array.isArray(c) && c[0] === 'run' && c.includes('127.0.0.1:4400'));
  // 15 s, as the #4277 test's wait above: the fake connector is a fresh process, slow to start on a loaded shard.
  await until(() => !!runCall(), 'the connector to be spawned against the default relay', 15000);
  const args = runCall();
  const flat = Array.isArray(args) ? args.join(' ') : String(args);
  assert.match(flat, /--relay relay\.kosmosplus\.com:8443\b/);
  assert.match(flat, /--coordinator https:\/\/login\.kosmosplus\.com\b/);
  assert.ok(!/--tunnel-ca/.test(flat), 'a CA was baked for the production relay: ' + flat);
  remote.resetForTests();
});

test('a missing binary renders restarting and retries, not a permanent false connecting', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  remote.resetForTests();
  // Point the binary at nothing and force a start. spawn() does not throw on
  // ENOENT; without the error-handler fix the dead handle wedges status() on
  // "connecting" forever, so reaching "restarting" is the whole test.
  const goodBin = process.env.AGENT_WORKFORCE_TUNNEL_BIN;
  process.env.AGENT_WORKFORCE_TUNNEL_BIN = nodePath.join(SANDBOX, 'no-such-binary');
  remote.ensure(4500);
  await until(() => remote.status().state === 'restarting',
    'a missing binary to render restarting, not a wedged connecting');
  assert.notEqual(remote.status().state, 'up');
  process.env.AGENT_WORKFORCE_TUNNEL_BIN = goodBin;
  remote.resetForTests();
});

test('a corrupt settings file says it is unreadable, not that the switch is off', () => {
  fs.writeFileSync(remote.FILE, '{ this is not valid json');
  const s = remote.status();
  assert.equal(s.state, 'off');
  assert.match(s.because, /could not be read|unreadable/i,
    'a corrupt settings file must not claim the switch is off');
});

test('setRelay refuses anything that is not host:port', () => {
  assert.match(remote.setRelay('garbage').because, /host:port/);
  assert.match(remote.setRelay('host-with-no-port:').because, /host:port/);
  assert.equal(remote.setRelay('relay.example.com:8443').ok, true);
  assert.equal(remote.setRelay('').ok, true, 'empty must clear, not error');
});

// ─────────────────────────────────────────────────────────────────────────────
// Devices (#567): the Allow moment's seam
// ─────────────────────────────────────────────────────────────────────────────

/* Enrolled means the four files exist; the fake's setup writes them, but a
   test of the devices seam should not depend on the setup flow. */
function enrol() {
  const dir = nodePath.join(DATA_ROOT, 'remote');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(nodePath.join(dir, f), 'fake');
  return dir;
}

test('pending is a FILE the tunnel writes: read, never spawned, and empty while off or unenrolled', () => {
  const dir = enrol();
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [
    { device_id: 'dev-9', name: 'iPhone', first_seen: 1756000000, code: 'K7-3M' },
    { device_id: '../evil', name: 'x', first_seen: 1, code: 'AAAA' },
  ] }));
  /* Off: the switch is the gate, whatever the file says. */
  assert.deepEqual(remote.pendingDevices().devices, [], 'a board with Plus off asked about a device');
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = 'relay.test:443';
  remote.setOn(true);
  const got = remote.pendingDevices();
  assert.equal(got.snapshot, true);
  assert.equal(got.devices.length, 1, 'a device id that is not an id passed through');
  assert.equal(got.devices[0].code, 'K7-3M');
  assert.equal(got.devices[0].denied_at, 0);
  assert.ok(!recorded().some((a) => a[0] === 'devices'), 'reading pending spawned the binary');
});

test('#4637: a pending row carries joining_computer for another of the person\'s computers, null for a phone or a bad value', () => {
  const dir = enrol();
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [
    { device_id: 'dev-pc', name: 'windowsbox', first_seen: 1756000000, code: 'X3-P2', joining_computer: 'windowsbox' },
    { device_id: 'dev-ph', name: 'iPhone', first_seen: 1756000000, code: 'K7-4M' },
    { device_id: 'dev-bad', name: 'odd', first_seen: 1756000000, code: 'Q1-Z9', joining_computer: '<b>x</b>' },
    { device_id: 'dev-up', name: 'Josh-PC', first_seen: 1756000000, code: 'A1-B2', joining_computer: 'Josh-PC' },
    { device_id: 'dev-short', name: 'PC', first_seen: 1756000000, code: 'C3-D4', joining_computer: 'PC' },
  ] }));
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = 'relay.test:443';
  remote.setOn(true);
  const by = Object.fromEntries(remote.pendingDevices().devices.map((d) => [d.device_id, d.joining_computer]));
  assert.deepEqual(by, { 'dev-pc': 'windowsbox', 'dev-ph': null, 'dev-bad': null, 'dev-up': 'josh-pc', 'dev-short': null });
});

test('kosmos#9731 (option 1): a phone or browser row carries phone_confirmed only for a JSON true; never a computer or a cloud machine', () => {
  const dir = enrol();
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [
    { device_id: 'dev-yes', name: 'iPhone', first_seen: 1756000000, code: 'K7-4M', phone_confirmed: true },
    { device_id: 'dev-no', name: 'iPhone', first_seen: 1756000000, code: 'K7-5M' },
    { device_id: 'dev-str', name: 'iPhone', first_seen: 1756000000, code: 'K7-6M', phone_confirmed: 'true' },
    { device_id: 'dev-pc', name: 'windowsbox', first_seen: 1756000000, code: 'X3-P2', joining_computer: 'windowsbox', phone_confirmed: true },
    { device_id: 'dev-cloud', name: 'her-cloud', first_seen: 1756000000, code: '', cloud: true, phone_confirmed: true },
    { device_id: 'dev-check', name: null, first_seen: 1756000000, code: '123456', recheck: true, phone_confirmed: true },
    { device_id: 'dev-was', name: 'iPhone', first_seen: 1756000000, code: '', code_wait: 'was_a_computer', phone_confirmed: true },
    { device_id: 'computer:' + 'b'.repeat(32), name: 'x', first_seen: 1756000000, code: '', phone_confirmed: true },
  ] }));
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = 'relay.test:443';
  remote.setOn(true);
  const by = Object.fromEntries(remote.pendingDevices().devices.map((d) => [d.device_id, d.phone_confirmed]));
  assert.deepEqual(by, {
    'dev-yes': true,
    'dev-no': false,          // CONTROL: an older tunnel sends nothing
    'dev-str': false,         // only a JSON true
    'dev-pc': false,          // a computer pairs by code whatever the row says
    'dev-cloud': false,       // a cloud machine has its own Allow
    'dev-check': false,       // a code check is a computer's (review 1: recheck alone, no joining name)
    'dev-was': false,         // a former computer (review 1)
    ['computer:' + 'b'.repeat(32)]: false,
  });
});

test('allow drives the binary with the Mac-first verb, the id and the kind; a bad id is refused in words without spawning', async () => {
  enrol();
  const bad = await remote.deviceAllow('../evil', 'iPhone');
  assert.equal(bad.ok, false);
  assert.match(bad.because, /not a device we know/);
  assert.ok(!recorded().some((a) => a[0] === 'devices'), 'a bad id reached the binary');
  const ok = await remote.deviceAllow('dev-9', 'iPhone');
  assert.equal(ok.ok, true, ok.because);
  assert.equal(ok.data.allowed, true);
  const call = recorded().find((a) => a[0] === 'devices' && a[1] === 'allow');
  assert.ok(call, 'allow never reached the binary');
  assert.equal(call[call.indexOf('--device-id') + 1], 'dev-9');
  assert.equal(call[call.indexOf('--name') + 1], 'iPhone');
  assert.ok(call.includes('--coordinator'), 'allow forgot the coordinator, so the phone would never be told');
});

test('kosmos#6286: an allow the coordinator answers "no such sign-in" is a refusal, never allowed', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'allow-unknown';
  try {
    const r = await remote.deviceAllow('family-web-cb519c', 'iPhone');
    assert.equal(r.ok, false, 'an allow of an id the coordinator does not hold read as allowed');
    assert.match(r.because, /^Kosmos\+ holds no sign-in waiting with that id \(it was refused, or never asked\)\. It is on this computer's list/);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  // CONTROL: the same call with the tunnel's ordinary answer is still allowed.
  const ok = await remote.deviceAllow('dev-9', 'iPhone');
  assert.equal(ok.ok, true, ok.because);
});

test('kosmos#6666: pending says Kosmos+ is paused only when the tunnel wrote paused exactly true', () => {
  const dir = enrol();
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = 'relay.test:443';
  remote.setOn(true);
  const write = (extra) => fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [], ...extra }));
  write({ paused: true });
  assert.equal(remote.pendingDevices().paused, true, 'a paused snapshot did not read as paused');
  for (const extra of [{ paused: false }, { paused: 'true' }, { paused: 1 }, {}]) {
    write(extra);
    assert.equal(remote.pendingDevices().paused, false, 'read as paused: ' + JSON.stringify(extra));
  }
  // A snapshot older than two minutes (the tunnel stopped, or the Mac slept) no longer says paused.
  write({ paused: true });
  const old = new Date(Date.now() - 3 * 60 * 1000);
  fs.utimesSync(nodePath.join(dir, 'pending.json'), old, old);
  assert.equal(remote.pendingDevices().paused, false, 'a stale paused snapshot still read as paused');
  const recent = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(nodePath.join(dir, 'pending.json'), recent, recent);
  assert.equal(remote.pendingDevices().paused, true, 'a minute-old paused snapshot did not read as paused');
  // A snapshot dated a minute ahead (the clock stepped back) is not fresh.
  const ahead = new Date(Date.now() + 60 * 1000);
  fs.utimesSync(nodePath.join(dir, 'pending.json'), ahead, ahead);
  assert.equal(remote.pendingDevices().paused, false, 'a paused snapshot dated in the future read as paused');
  fs.rmSync(nodePath.join(dir, 'pending.json'), { force: true });
  assert.equal(remote.pendingDevices().paused, false, 'no snapshot read as paused');
  write({ paused: true });
  remote.setOn(false);
  assert.equal(remote.pendingDevices().paused, false, 'a board with Plus off said Kosmos+ is paused, or left the field out');
});

test('kosmos#6666: an Allow refused while Kosmos+ is paused says so, and is neither allowed nor listed', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'allow-paused';
  try {
    const r = await remote.deviceAllow('dev-9', 'iPhone');
    assert.equal(r.ok, false, 'an Allow refused while paused read as allowed');
    assert.equal(r.paused, true);
    assert.match(r.because, /^Kosmos\+ is paused for maintenance, so no new device can be allowed right now\./);
    assert.notEqual(r.listed, true, 'a paused Allow writes nothing to this computer\'s list');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  // CONTROL: the same call with the tunnel's ordinary answer is allowed.
  const ok = await remote.deviceAllow('dev-9', 'iPhone');
  assert.equal(ok.ok, true, ok.because);
});

test('kosmos#6404: Not me on a code check notes no refusal (the tunnel says it only dropped the check)', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'deny-check';
  try {
    const r = await remote.deviceDeny('dev-chk');
    assert.equal(r.ok, true, r.because);
    assert.equal((remote.read().denied || {})['dev-chk'], undefined, 'a check was noted as a refusal');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  // CONTROL: an ordinary Not me is noted.
  assert.equal((await remote.deviceDeny('dev-ctl')).ok, true);
  assert.ok(remote.read().denied['dev-ctl'] > 1700000000, 'the control No was not recorded');
});

test('deny remembers the No, so a re-ask from the same id carries when this Mac said no', async () => {
  const dir = enrol();
  const r = await remote.deviceDeny('dev-9');
  assert.equal(r.ok, true, r.because);
  assert.ok(remote.read().denied['dev-9'] > 1700000000, 'the No was not recorded');
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [{ device_id: 'dev-9', name: 'iPhone', first_seen: 1756000000, code: 'K7-3M' }] }));
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = 'relay.test:443';
  remote.setOn(true);
  assert.ok(remote.pendingDevices().devices[0].denied_at > 1700000000, 'the re-ask does not know it was said no to');
});

test('#4824: remove tells the coordinator, so the device stops at the sign-in site too; the binary’s refusal surfaces as its last sentence', async () => {
  enrol();
  const ok = await remote.deviceRemove('dev-1');
  assert.equal(ok.ok, true, ok.because);
  assert.equal(ok.data.signed_out, true);
  assert.equal(ok.data.local_cutoff, true);
  const calls = recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove');
  assert.equal(calls.length, 1, 'a connector that knows the flag was asked twice');
  assert.ok(calls[0].includes('--coordinator'), 'remove did not tell the coordinator');
  assert.equal(calls[0][calls[0].indexOf('--coordinator') + 1], remote.COORDINATOR());
  process.env.FAKE_TUNNEL_MODE = 'devices-fail';
  const no = await remote.deviceDeny('dev-1');
  assert.equal(no.ok, false);
  assert.match(no.because, /no such pending device/);
});

test('kosmos#9767: Remove everywhere passes --keep-key only for one k1. id, and a tunnel that refuses the flag is asked once more without it', async () => {
  const dir = enrol();
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove');
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [], removes_everywhere: true }));
  const K = 'k1.' + 'b'.repeat(30) + '_-';
  process.env.FAKE_TUNNEL_MODE = '';
  // The mode is put back whatever fails, so one red here is not every later test's red.
  const realWrite = process.stderr.write; const logged = [];
  process.stderr.write = function (chunk, ...rest) { logged.push(String(chunk)); return realWrite.call(process.stderr, chunk, ...rest); };
  const keepLines = () => logged.filter((l) => /refused --keep-key/.test(l));
  try {
  const n0 = removes().length;
  const yes = await remote.deviceRemove('dev-1', { everywhere: true, keepKey: K });
  assert.equal(yes.ok, true, yes.because);
  const call = removes().slice(n0);
  assert.equal(call.length, 1);
  assert.equal(call[0][call[0].indexOf('--keep-key') + 1], K, call[0].join(' '));
  assert.ok(call[0].includes('--everywhere') && call[0].includes('--coordinator'), call[0].join(' '));
  // Not one k1. id (or not everywhere): the flag is left out, and the removal goes on as before.
  for (const [opts, why] of [[{ everywhere: true }, 'none given'], [{ everywhere: true, keepKey: null }, 'null'],
    [{ everywhere: true, keepKey: 'k1.short' }, 'too short'], [{ everywhere: true, keepKey: K + 'x' }, 'too long'],
    [{ everywhere: true, keepKey: K + ',' + K }, 'two ids'], [{ everywhere: true, keepKey: '--coordinator' }, 'a flag'],
    [{ everywhere: true, keepKey: ['k1.x'] }, 'not a string'], [{ everywhere: false, keepKey: K }, 'a plain Remove']]) {
    const n = removes().length;
    const r = await remote.deviceRemove('dev-1', opts);
    assert.equal(r.ok, true, why + ': ' + r.because);
    const c = removes().slice(n);
    assert.equal(c.length, 1, why);
    assert.ok(!c[0].includes('--keep-key'), why + ': ' + c[0].join(' '));
    assert.equal(c[0].includes('--everywhere'), opts.everywhere, why);
  }
  // A tunnel that refuses --keep-key: asked once more without it, still everywhere, and that answer is the answer.
  process.env.FAKE_TUNNEL_MODE = 'no-keep-key';
  const n1 = removes().length;
  const old = await remote.deviceRemove('dev-1', { everywhere: true, keepKey: K });
  assert.equal(old.ok, true, old.because);
  assert.equal(old.data.everywhere_asked, true);
  const two = removes().slice(n1);
  assert.equal(two.length, 2, 'asked ' + two.length + ' times');
  assert.ok(two[0].includes('--keep-key') && !two[1].includes('--keep-key') && two[1].includes('--everywhere'), JSON.stringify(two));
  // Said once in this computer's log, without the key.
  assert.equal(keepLines().length, 1, JSON.stringify(logged));
  assert.ok(!keepLines()[0].includes(K), 'the log line carries the key');
  // CONTROL: the same refusing tunnel with no key to keep is asked once.
  const n2 = removes().length;
  assert.equal((await remote.deviceRemove('dev-1', { everywhere: true })).ok, true);
  assert.equal(removes().length, n2 + 1);
  assert.equal(keepLines().length, 1, 'a Remove with no key to keep wrote the refusal line');
  // A tunnel from before Remove everywhere refuses that flag first: said in words, asked once, never here only.
  process.env.FAKE_TUNNEL_MODE = 'no-keep-key no-everywhere';
  const n3 = removes().length;
  const older = await remote.deviceRemove('dev-1', { everywhere: true, keepKey: K });
  assert.equal(older.ok, false);
  assert.equal(older.because, remote.NO_EVERYWHERE_WORDS);
  assert.equal(removes().length, n3 + 1, 'asked again after --everywhere was refused');
  } finally { delete process.env.FAKE_TUNNEL_MODE; process.stderr.write = realWrite; }
});

test('kosmos#9731: Remove everywhere passes --everywhere only when the snapshot says Kosmos+ takes it; never a quiet local Remove', async () => {
  const dir = enrol();
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove');
  const snap = (extra) => fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [], ...extra }));
  // Not offered (no snapshot, false, or anything but true): refused before the tunnel is asked.
  for (const extra of [null, {}, { removes_everywhere: false }, { removes_everywhere: 'true' }, { removes_everywhere: 1 }]) {
    if (extra === null) fs.rmSync(nodePath.join(dir, 'pending.json'), { force: true }); else snap(extra);
    assert.equal(remote.removesEverywhere(), false, JSON.stringify(extra));
    const n = removes().length;
    const r = await remote.deviceRemove('dev-1', { everywhere: true });
    assert.equal(r.ok, false, 'removed everywhere without the snapshot saying so: ' + JSON.stringify(extra));
    assert.match(r.because, /cannot remove a device from your other computers yet\. It was not removed/);
    assert.equal(removes().length, n, 'the tunnel was asked anyway');
  }
  // Offered: one call, with --everywhere and the coordinator, and the answer says it was asked.
  snap({ removes_everywhere: true });
  assert.equal(remote.removesEverywhere(), true);
  const n0 = removes().length;
  const yes = await remote.deviceRemove('dev-1', { everywhere: true });
  assert.equal(yes.ok, true, yes.because);
  assert.equal(yes.data.everywhere_asked, true);
  const call = removes().slice(n0);
  assert.equal(call.length, 1);
  assert.ok(call[0].includes('--everywhere') && call[0].includes('--coordinator'), call[0].join(' '));
  // CONTROL: a plain Remove, with the same snapshot, sends no --everywhere.
  const plain = await remote.deviceRemove('dev-1');
  assert.equal(plain.ok, true, plain.because);
  assert.ok(!removes().slice(-1)[0].includes('--everywhere'), 'a plain Remove asked for everywhere');
  // A tunnel without the verb under a newer snapshot: refused in words, never retried as a local Remove.
  process.env.FAKE_TUNNEL_MODE = 'no-everywhere';
  const n1 = removes().length;
  const old = await remote.deviceRemove('dev-1', { everywhere: true });
  assert.equal(old.ok, false);
  assert.match(old.because, /cannot remove a device from your other computers yet/);
  assert.equal(removes().length, n1 + 1, 'retried after the tunnel refused --everywhere');
  // A tunnel from before kosmos#4803 (refuses --coordinator): never the local-only retry for an everywhere Remove.
  process.env.FAKE_TUNNEL_MODE = 'old-remove';
  const n2 = removes().length;
  const older = await remote.deviceRemove('dev-1', { everywhere: true });
  assert.equal(older.ok, false);
  assert.match(older.because, /cannot remove a device from your other computers yet/);
  assert.equal(removes().length, n2 + 1, 'an everywhere Remove fell back to removing it here only');
  // A computer's row (a minted computer: id): never removed everywhere from here, and the tunnel is not asked.
  process.env.FAKE_TUNNEL_MODE = '';
  const n3 = removes().length;
  const comp = await remote.deviceRemove('computer:' + 'a'.repeat(32), { everywhere: true });
  assert.equal(comp.ok, false);
  assert.match(comp.because, /That is one of your computers\. It was not removed/);
  assert.equal(removes().length, n3, 'the tunnel was asked to remove a computer everywhere');
  // CONTROL: the same id, a plain Remove, goes to the tunnel as before.
  assert.equal((await remote.deviceRemove('computer:' + 'a'.repeat(32))).ok, true);
  assert.equal(removes().length, n3 + 1);
  // The list carries the flag for the page.
  process.env.FAKE_TUNNEL_MODE = '';
  assert.equal((await remote.devicesList()).data.removes_everywhere, true);
  snap({});
  assert.equal((await remote.devicesList()).data.removes_everywhere, false);
});

test('#4824: a connector from before kosmos#4803 refuses the flag; remove is asked again without it and still removes', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'old-remove';
  const r = await remote.deviceRemove('dev-1');
  assert.equal(r.ok, true, r.because);
  assert.equal(r.data.removed, true);
  assert.equal(r.data.signed_out, undefined, 'an old connector cannot have told the sign-in site');
  const calls = recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('--coordinator') && !calls[1].includes('--coordinator'));
  // Coloured (CLICOLOR_FORCE): clap's escape codes do not hide its refusal.
  process.env.FAKE_TUNNEL_MODE = 'old-remove,ansi';
  const nA = recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length;
  const coloured = await remote.deviceRemove('dev-1');
  assert.equal(coloured.ok, true, coloured.because);
  assert.equal(recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length, nA + 2, 'a coloured refusal was not retried');
  // CONTROL: the same words with another exit code are not clap's refusal; not retried.
  process.env.FAKE_TUNNEL_MODE = 'flag-words-exit1';
  const n0 = recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length;
  assert.equal((await remote.deviceRemove('dev-1')).ok, false);
  assert.equal(recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length, n0 + 1, 'a non-clap refusal quoting the flag was retried');
  // CONTROL: any other refusal is not retried; it surfaces as before.
  process.env.FAKE_TUNNEL_MODE = 'devices-fail';
  const before = recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length;
  const no = await remote.deviceRemove('dev-1');
  assert.equal(no.ok, false);
  assert.match(no.because, /no such pending device/);
  assert.equal(recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove').length, before + 1, 'a refusal that is not the flag was retried');
});

test('#4824: a Remove whose connector is killed on the timeout is not reported as a failed Remove', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '2000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '400';
  try {
    const r = await remote.deviceRemove('dev-1');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.data.timed_out, true);
    // CONTROL: a refusal that is not a timeout still fails. #6140: room to answer, or a loaded box turns the refusal
    // into the timeout this arm's first half tests (removeAnswer reads that as removed).
    process.env.FAKE_TUNNEL_MODE = 'devices-fail';
    process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';
    assert.equal((await remote.deviceRemove('dev-1')).ok, false);
  } finally {
    delete process.env.FAKE_DEVICE_HANG_MS;
    delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#4824: what the connector could not do reaches the page in its answer', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'remove-not-told,remove-no-cutoff';
  const r = await remote.deviceRemove('dev-1');
  assert.equal(r.ok, true, r.because);
  assert.equal(r.data.signed_out, false);
  assert.equal(r.data.local_cutoff, false);
});

test('list joins the sidecar for the screen, and unenrolled is an empty list without a spawn', async () => {
  const none = await remote.devicesList();
  assert.deepEqual(none.data.devices, []);
  assert.ok(!recorded().some((a) => a[0] === 'devices'), 'unenrolled list spawned the binary');
  enrol();
  const got = await remote.devicesList();
  assert.equal(got.ok, true, got.because);
  assert.equal(got.data.devices[0].name, 'iPhone');
  assert.equal(got.data.devices[0].code, 'K7-3M');
  /* #4794: a tunnel without part C sends no allowed_on, and the list reads it as this computer (null). */
  assert.equal(got.data.devices[0].allowed_on, null);
});

test('#4794: allowed_on carries the name of the computer that allowed a device, null for this computer or a bad value', async () => {
  enrol();
  process.env.FAKE_TUNNEL_MODE = 'list-allowed-on';
  try {
    const got = await remote.devicesList();
    assert.equal(got.ok, true, got.because);
    const by = Object.fromEntries(got.data.devices.map((d) => [d.device_id, d.allowed_on]));
    assert.equal(by['dev-1'], 'windowsbox');
    assert.equal(by['dev-2'], null, 'null is this computer');
    assert.equal(by['dev-3'], null, 'a number is not a computer name');
    assert.equal(by['dev-4'], null, 'a blank name is not a computer name');
    assert.equal(by['dev-5'], 'x'.repeat(60), 'a long name is cut to its first 60 characters, like a device name');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#648: with nothing set, the Mac dials the real relay and coordinator, and bakes no CA', () => {
  const prev = { r: process.env.AGENT_WORKFORCE_TUNNEL_RELAY, c: process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR, ca: process.env.AGENT_WORKFORCE_TUNNEL_CA };
  delete process.env.AGENT_WORKFORCE_TUNNEL_RELAY;
  delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
  delete process.env.AGENT_WORKFORCE_TUNNEL_CA;
  try {
    assert.equal(remote.DEFAULT_RELAY, 'relay.kosmosplus.com:8443');
    assert.equal(remote.DEFAULT_COORDINATOR, 'https://login.kosmosplus.com');
    /* The source, not a re-implementation: the CA flag is passed only when the env is set. */
    const src = require('node:fs').readFileSync(require.resolve('./remote'), 'utf8');
    assert.match(src, /if \(process\.env\.AGENT_WORKFORCE_TUNNEL_CA\) \{\s*args\.push\('--tunnel-ca'/);
    assert.ok(!/AGENT_WORKFORCE_TUNNEL_CA\s*\|\|/.test(src), 'the CA env has grown a default; the production relay must get none');
  } finally {
    for (const [k, v] of [['AGENT_WORKFORCE_TUNNEL_RELAY', prev.r], ['AGENT_WORKFORCE_TUNNEL_COORDINATOR', prev.c], ['AGENT_WORKFORCE_TUNNEL_CA', prev.ca]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

/* kosmos#11280: on 2026-12-16 a walk pointed a throwaway board at a coordinator on 127.0.0.1 and set no relay. The
   board signed in and registered there, then its tunnel dialled the PRODUCTION relay with tickets that test coordinator
   had signed (all refused, but a test talking to production on every such walk). These pin the rule that the production
   relay is the default only for the production coordinator. Each enrols with an explicit relay (as the fixtures above
   do), switches off, then changes only the addresses and switches on again, so the spawn read is the one under test. */
async function relayCase(coordinator, relay, expectRun) {
  const prev = { r: process.env.AGENT_WORKFORCE_TUNNEL_RELAY, c: process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR };
  try {
    process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
    remote.setOn(true);
    remote.ensure(4100);
    await remote.setupStart('her@example.com');
    assert.equal((await remote.setupComplete('123456', 'hers')).ok, true, 'the fixture did not enrol');
    // The first tunnel records its run before it is stopped, so a late record cannot land after the clear below.
    await until(() => recorded().some((c) => Array.isArray(c) && c[0] === 'run'), 'the first tunnel to record its run');
    remote.setOn(false);
    remote.ensure(4100);
    if (coordinator === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR; else process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = coordinator;
    if (relay === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_RELAY; else process.env.AGENT_WORKFORCE_TUNNEL_RELAY = relay;
    fs.rmSync(RECORD, { force: true });
    remote.setOn(true);
    remote.ensure(4100);
    const childAfterEnsure = remote.currentChildPid();   // read in the same tick: ensure spawns synchronously or not at all
    if (expectRun) await until(() => recorded().some((c) => Array.isArray(c) && c[0] === 'run'), 'the tunnel to record its run');
    const runs = recorded().filter((c) => Array.isArray(c) && c[0] === 'run');
    return { runs, childAfterEnsure, status: remote.status(), configured: remote.configured(), relaySet: remote.relaySet() };
  } finally {
    remote.setOn(false);
    remote.ensure(4100);
    for (const [k, v] of [['AGENT_WORKFORCE_TUNNEL_RELAY', prev.r], ['AGENT_WORKFORCE_TUNNEL_COORDINATOR', prev.c]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}
const relayOf = (run) => run[run.indexOf('--relay') + 1];

test('#11280: a board pointed at a test coordinator with no relay never dials the production relay, and says why', async () => {
  const got = await relayCase('http://127.0.0.1:8393', undefined, false);
  assert.equal(got.childAfterEnsure, null, 'ensure started a tunnel with no relay of its own');
  assert.deepEqual(got.runs.map(relayOf), [], 'the tunnel started with no relay of its own: ' + JSON.stringify(got.runs));
  assert.equal(got.relaySet, false);
  assert.equal(got.status.state, 'off');
  assert.match(got.status.because, /coordinator other than/);
  assert.match(got.status.because, /AGENT_WORKFORCE_TUNNEL_RELAY/);
  // Sign-in and registration go to the coordinator, so the Plus flow still runs; only the tunnel waits for a relay.
  assert.equal(got.configured, true, 'a test coordinator with no relay hid the sign-in');
});

test('#11280: the production coordinator still dials the production relay by default (unset, or any spelling of its host)', async () => {
  for (const coordinator of [undefined, 'https://login.kosmosplus.com', 'https://login.kosmosplus.com/', 'https://LOGIN.kosmosplus.com']) {
    const got = await relayCase(coordinator, undefined, true);
    assert.deepEqual(got.runs.map(relayOf), [remote.DEFAULT_RELAY], 'coordinator ' + coordinator + ': ' + JSON.stringify(got.runs));
    assert.equal(got.configured, true);
  }
});

test('#11280: the room seats start only with a relay to dial (server.js gates fedseats on relaySet)', () => {
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /enrolled:\s*\(\)\s*=>\s*remote\.enrolled\(\)\s*&&\s*remote\.relaySet\(\)\s*,/);
});

test('#11280: an address that is not a URL is not the production coordinator (it gets no relay)', () => {
  const prev = process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
  try {
    process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'not a url';
    assert.equal(remote.addressHost('not a url'), null);
    assert.equal(remote.productionCoordinator(), false);
    process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'https://login.kosmosplus.com.';
    assert.equal(remote.productionCoordinator(), true);
  } finally {
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR; else process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = prev;
  }
});

test('#11280: a test coordinator with an explicit relay keeps that relay', async () => {
  const got = await relayCase('http://127.0.0.1:8393', '127.0.0.1:8397', true);
  assert.deepEqual(got.runs.map(relayOf), ['127.0.0.1:8397']);
  assert.equal(got.relaySet, true);
});

test('#793: forget retires the Mac while its key exists, then destroys the key and turns Plus off', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  assert.equal(remote.enrolled(), true, 'the fixture did not enrol');
  fs.rmSync(RECORD, { force: true });
  const got = await remote.forget();
  const calls = recorded();
  const retireCall = calls.find((c) => (Array.isArray(c) ? c : c.args || []).includes('retire'));
  assert.ok(retireCall, 'forget never told the coordinator; a name would stay held forever: ' + JSON.stringify(calls));
  assert.equal(got.ok, true);
  assert.equal(got.retired, true, 'the fake coordinator accepted retire but forget reports otherwise: ' + got.because);
  assert.equal(remote.enrolled(), false, 'the key survived forget');
  assert.equal(remote.read().on, false, 'Plus stayed on for a Mac that no longer has a key');
  remote.resetForTests();
});

test('#793: forgetting a Mac that was never set up says so and retires nothing', async () => {
  fs.rmSync(RECORD, { force: true });
  const got = await remote.forget();
  assert.equal(got.retired, false);
  assert.match(got.because, /not set up/);
  assert.deepEqual(recorded().filter((c) => (Array.isArray(c) ? c : c.args || []).includes('retire')), [], 'retire was called with no key to sign it');
});

test('#733: a second-factor reset is the enrolled Mac\'s own signed request, and an unenrolled Mac cannot ask', async () => {
  fs.rmSync(RECORD, { force: true });
  const no = await remote.secondReset();
  assert.equal(no.ok, false);
  assert.match(no.because, /not set up/);
  assert.deepEqual(recorded(), [], 'an unenrolled Mac spawned a reset with no key to sign it');
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.setupStart('her@example.com');
  await remote.setupComplete('123456', 'hers');
  fs.rmSync(RECORD, { force: true });
  const yes = await remote.secondReset();
  assert.equal(yes.ok, true, yes.because);
  assert.equal(yes.had, 'totp', '#6611: the kind the coordinator cleared is passed back');
  try {
    process.env.FAKE_SECOND_HAD = 'null';
    assert.equal((await remote.secondReset()).had, null, '#6611: nothing cleared reads as null, not as cleared');
    // Unknown is never "none": each of these must read as undefined, because null makes the page say nobody was
    // signed out.
    for (const odd of ['absent', 'garbled', 'number', 'empty']) {
      process.env.FAKE_SECOND_HAD = odd;
      assert.equal((await remote.secondReset()).had, undefined, '#6611: an answer ' + odd + ' read as known');
    }
  } finally { delete process.env.FAKE_SECOND_HAD; }
  const call = recorded().find((c) => { const a = Array.isArray(c) ? c : c.args || []; return a.includes('second') && a.includes('reset'); });
  assert.ok(call, 'the reset never reached the connector: ' + JSON.stringify(recorded()));
  remote.resetForTests();
});

test('enrolment that lands without an ensure() call rests at "has not started" until the next ensure(), which heals it (Josh, 2026-08-26 08:50)', async () => {
  /* The exact resting state from the fresh Mac: switch on, every enrolment
     file present, a relay address, no child, no restart pending. Produced
     here the only way it can be: the state dir filled in WITHOUT going
     through setupComplete (whose own ensure() would have started the
     tunnel). The server's ensure tick is what makes the second half true in
     production; this proves ensure() itself is enough. */
  // remote.js: STATE_DIR() is AGENT_WORKFORCE_TUNNEL_STATE or <data>/remote; this file sandboxes the data dir.
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4500);            // boot: switched on, not yet enrolled, nothing spawns
  assert.equal(remote.status().state, 'connecting');
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(nodePath.join(dir, f), f === 'address' ? 'hers.kosmos.invalid\n' : 'x\n');
  assert.equal(remote.enrolled(), true);
  const resting = remote.status();
  assert.equal(resting.state, 'off');
  assert.equal(resting.because, 'the board has not started the tunnel');
  remote.ensure();                // what the tick does
  assert.notEqual(remote.status().because, 'the board has not started the tunnel');
  await until(() => ['connecting', 'up'].includes(remote.status().state), 'the tunnel to leave the resting state');
  remote.setOn(false);
});

/* ---- Sign in THIS computer (#3149 journey 2). The bearer material (session
   token, phone challenge) is held in the engine and never returned to the page;
   the create-free property is the coordinator's, not asserted here. ---- */

test('signin start drives the binary, mints a STABLE device id, and does NOT persist the email', async () => {
  assert.match((await remote.signinStart('not-an-email')).because, /email address/);
  const first = await remote.signinStart('her@example.com');
  assert.equal(first.ok, true, first.because);
  assert.equal(first.data.stage, 'code_sent');
  // Sign-in must NOT write the email (unlike setup): it would make status()'s
  // not-enrolled sentence render a stale "waiting for the code" mid-flow.
  assert.equal(remote.read().email, '', 'sign-in must not persist the email');
  const call = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  assert.ok(call, 'signin start never reached the binary');
  assert.ok(call.includes('--device-id'), 'no device id was passed');
  const id1 = call[call.indexOf('--device-id') + 1];
  assert.match(id1, /^[A-Za-z0-9_-]{1,128}$/, 'device id has the wrong shape');
  // A second start REUSES the same device id, so the account shows one "this
  // computer" row rather than a fresh device each attempt.
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  const call2 = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  const id2 = call2[call2.indexOf('--device-id') + 1];
  assert.equal(id2, id1, 'the device id changed between sign-in attempts');
  // An unreachable coordinator surfaces its last sentence, like setup start.
  const down = await remote.signinStart('down@example.com');
  assert.equal(down.ok, false);
  assert.match(down.because, /unreachable/);
});

test('signin verify returns ONLY the stage: the session token never leaves the engine', async () => {
  await remote.signinStart('her@example.com');
  assert.match((await remote.signinVerify('her@example.com', '12345')).because, /six digits/);
  const refused = await remote.signinVerify('her@example.com', '000000');
  assert.equal(refused.ok, false);
  assert.match(refused.because, /not right/);
  const got = await remote.signinVerify('her@example.com', '111111');
  assert.equal(got.ok, true, got.because);
  assert.equal(got.data.stage, 'session');
  // The whole #874 point: the page-facing shape carries no credential.
  assert.ok(!('token' in got.data), 'the session token leaked to the caller');
  assert.ok(!('challenge' in got.data), 'a challenge leaked to the caller');
});

/* #3796: the wizard's "Sign out" drops the held sign-in. Each kind of bearer material the engine
   can hold is spent after a cancel and refused; the control (the same flow without the cancel)
   succeeds, so the refusal is the cancel's doing. */
test('signin cancel drops the held session, challenge and enrol token', async () => {
  await remote.signinStart('her@example.com');
  assert.equal((await remote.signinVerify('her@example.com', '111111')).data.stage, 'session');
  const c = remote.signinCancel();
  assert.equal(c.ok, true);
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, false, 'register spent a session that Sign out should have dropped');
  await remote.signinStart('her@example.com');
  assert.equal((await remote.signinVerify('her@example.com', '222222')).data.stage, 'second');
  remote.signinCancel();
  assert.equal((await remote.signinSecond('123456')).ok, false, 'a phone challenge outlived Sign out');
  await remote.signinStart('her@example.com');
  assert.equal((await remote.signinVerify('her@example.com', '333333')).data.stage, 'enrol_second_factor');
  remote.signinCancel();
  assert.equal((await remote.signinEnrol('totp')).ok, false, 'an enrol token outlived Sign out');
  // Review: a verify still in flight when Sign out lands must not bring the session back.
  await remote.signinStart('her@example.com');
  const racing = remote.signinVerify('her@example.com', '111111');   // awaiting the tunnel program
  remote.signinCancel();
  const late = await racing;
  assert.equal(late.ok, false, 'a verify in flight during Sign out still reported a session');
  assert.equal((await remote.signinRegister('hers')).ok, false, 'a verify in flight during Sign out resurrected a spendable session');
  await remote.signinStart('her@example.com');
  const racing2 = remote.signinVerify('her@example.com', '222222');
  remote.signinCancel();
  await racing2;
  assert.equal((await remote.signinSecond('123456')).ok, false, 'a verify in flight during Sign out resurrected a phone challenge');
  // CONTROL: without the cancel the held session is spendable.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const ok = await remote.signinRegister('hers');
  assert.equal(ok.ok, true, 'control: ' + ok.because);
});

/* #3796 addendum 3 (Josh's live test: an authenticator-only account was told to wait for a text): the
   second stage names the account's ONE factor, passed through only in the shapes the coordinator sends. */
test('signin verify names the account\'s second factor: totp, sms with its masked tail, and nothing else', async () => {
  await remote.signinStart('her@example.com');
  const totp = await remote.signinVerify('her@example.com', '222222');
  assert.equal(totp.data.second_kind, 'totp');
  assert.equal(totp.data.sent_to, '', 'a totp account has no phone to name');
  await remote.signinStart('her@example.com');
  const sms = await remote.signinVerify('her@example.com', '242424');
  assert.equal(sms.data.second_kind, 'sms');
  assert.equal(sms.data.sent_to, '\u2022\u2022\u2022 4321');
  await remote.signinStart('her@example.com');
  const odd = await remote.signinVerify('her@example.com', '252525');
  assert.equal(odd.ok, true, odd.because);
  assert.equal(odd.data.second_kind, '', 'an unknown kind was passed through to the page');
  assert.equal(odd.data.sent_to, '', 'an unmasked or marked-up sent_to was passed through to the page');
  assert.ok(!JSON.stringify(odd.data).includes('ch_fake'), 'the challenge id leaked');
});

/* #3796 addendum 8: an account that already owns an address signs in to it; the session stage carries
   the address so the name step can ask for nothing. Only the coordinator's own shape passes. */
test('signin verify passes the account\'s existing address through, and only in its own shape', async () => {
  await remote.signinStart('her@example.com');
  const owned = await remote.signinVerify('her@example.com', '262626');
  assert.equal(owned.data.stage, 'session');
  assert.equal(owned.data.account_address, 'josh0925-150pm.kosmosplus.com');
  assert.ok(!JSON.stringify(owned.data).includes('kst1.'), 'the session token leaked');
  await remote.signinStart('her@example.com');
  const odd = await remote.signinVerify('her@example.com', '272727');
  assert.equal(odd.data.account_address, '', 'an address in the wrong shape was passed to the page');
  await remote.signinStart('her@example.com');
  const plain = await remote.signinVerify('her@example.com', '111111');
  assert.equal(plain.data.account_address, '', 'an account with no address got one');
});

test('signin verify surfaces the phone-challenge and enrol stages without leaking the challenge id', async () => {
  await remote.signinStart('her@example.com');
  const second = await remote.signinVerify('her@example.com', '222222');
  assert.equal(second.ok, true, second.because);
  assert.equal(second.data.stage, 'second');
  assert.ok(!('challenge' in second.data), 'the challenge id leaked to the caller');
  // A fresh start clears the held challenge; then the enrol stage passes through,
  // surfacing sms_available + the why-authenticator copy but NOT the enrol token.
  await remote.signinStart('her@example.com');
  const enrol = await remote.signinVerify('her@example.com', '333333');
  assert.equal(enrol.ok, true, enrol.because);
  assert.equal(enrol.data.stage, 'enrol_second_factor');
  assert.equal(enrol.data.sms_available, true);
  assert.ok(!('token' in enrol.data), 'the enrol-only token leaked to the caller');
});

test('signin enrol and confirm-enrol drive an in-app second-factor setup, token held in the engine', async () => {
  // totp path: verify -> enrol_second_factor (token held) -> enrol(totp) -> confirm.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '333333');   // enrol token held
  const started = await remote.signinEnrol('totp');
  assert.equal(started.ok, true, started.because);
  assert.equal(started.data.stage, 'enrolment_started');
  assert.equal(started.data.secret, 'JBSWY3DPEHPK3PXP', 'the totp secret the app shows is passed through');
  assert.ok(!('sent_to' in started.data), 'sms material bled into a totp answer: ' + JSON.stringify(started.data));
  assert.ok(!('token' in started.data), 'the enrol token leaked through enrol');
  assert.ok(!JSON.stringify(started.data).includes('kst1.'), 'the token value leaked under some key: ' + JSON.stringify(started.data));
  // The enrol-only token reached the binary on STDIN, never argv.
  const enrolCall = recorded().find((c) => c[0] === 'signin' && c[1] === 'enrol');
  assert.ok(enrolCall && !enrolCall.some((a) => /kst1\./.test(String(a))), 'the enrol token appeared in argv: ' + JSON.stringify(enrolCall));
  assert.match((await remote.signinConfirmEnrol('12345')).because, /six digits/);
  const done = await remote.signinConfirmEnrol('123456');
  assert.equal(done.ok, true, done.because);
  assert.equal(done.data.stage, 'session', 'confirm-enrol yields a session');
  assert.ok(!('token' in done.data), 'the session token leaked through confirm-enrol');
  assert.ok(!JSON.stringify(done.data).includes('kst1.'), 'the session token value leaked under some key: ' + JSON.stringify(done.data));
  // The session is now held, so register can spend it.
  const reg = await remote.signinRegister(' Hers ');   // #3796 addendum 6: capitals and stray spaces are fine
  assert.equal(reg.ok, true, reg.because);
  const regCall = recorded().find((c) => c[0] === 'signin' && c[1] === 'register');
  assert.ok(regCall && regCall[regCall.indexOf('--name') + 1] === 'hers', 'register did not pass the name lowercased: ' + JSON.stringify(regCall));
  assert.equal(reg.data.stage, 'registered');
});

test('signin enrol by sms passes the number on argv and returns only the masked tail', async () => {
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '333333');
  const started = await remote.signinEnrol('sms', '+12145551234');
  assert.equal(started.ok, true, started.because);
  assert.equal(started.data.kind, 'sms');
  assert.equal(started.data.sent_to, '*** *** 1234', 'the masked tail the app shows');
  assert.ok(!('phone' in started.data), 'the full number must not come back to the caller');
  // The kind-scoped copy drops wrong-kind material the coordinator strayed into the answer.
  assert.ok(!('secret' in started.data) && !('otpauth' in started.data), 'totp material bled into an sms answer: ' + JSON.stringify(started.data));
  // Stronger than the key-absence check above: the full number must not appear
  // anywhere in the app-facing payload, under any key, and the coordinator's
  // session token must be stripped by the engine allowlist.
  assert.ok(!JSON.stringify(started.data).includes('+12145551234'), 'the full number leaked into the enrol answer: ' + JSON.stringify(started.data));
  assert.ok(!('token' in started.data), 'the enrol token leaked through the sms enrol boundary');
  const call = recorded().find((c) => c[0] === 'signin' && c[1] === 'enrol');
  assert.ok(call.includes('--phone') && call.includes('+12145551234'), 'the number did not reach the binary');
  // sms with no phone is refused before spawning.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '333333');
  const noPhone = await remote.signinEnrol('sms', '');
  assert.equal(noPhone.ok, false);
  assert.match(noPhone.because, /phone number is needed/);
  // A phone that STARTS with '-' (a CLI flag-lookalike) is refused before spawning --
  // no valid phone starts with '-', so this rejects nothing legitimate.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '333333');
  const before = recorded().length;
  const dashPhone = await remote.signinEnrol('sms', '--coordinator');
  assert.equal(dashPhone.ok, false);
  assert.match(dashPhone.because, /does not look like a phone number/);
  assert.equal(recorded().length, before, 'a flag-lookalike phone must be refused before spawning');
});

test('enrol fails closed when the coordinator returns an enrolment-started answer with no material to show', async () => {
  // A 200 with stage enrolment_started but no secret/otpauth (totp) must not be
  // shown as a blank enrol screen -- the engine refuses instead. This exercises
  // the material guard (the stage is forced by the tunnel, so it can never fire).
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '888888');   // holds kst1.enrol-nomaterial
  const started = await remote.signinEnrol('totp');
  assert.equal(started.ok, false, 'a material-less enrol answer must be refused, not shown');
  assert.match(started.because, /authenticator secret/);
  // The mirror case: truthy but non-string material (secret:123, otpauth:{}) must also
  // fail closed, so the presence guard and the string-only copy can never disagree.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '999999');   // holds kst1.enrol-badtype
  const badType = await remote.signinEnrol('totp');
  assert.equal(badType.ok, false, 'truthy non-string material must be refused, not shown');
  assert.match(badType.because, /authenticator secret/);
  // The sms branch of the guard, pinned in its own right (not just inferred from the
  // shared str() predicate): an sms enrol answer with no sent_to must fail closed too.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '303030');   // holds kst1.enrol-sms-nomaterial
  const smsNoTail = await remote.signinEnrol('sms', '+12145551234');
  assert.equal(smsNoTail.ok, false, 'an sms answer with no masked tail must be refused, not shown');
  assert.match(smsNoTail.because, /where the code was sent/);
});

test('enrol refuses without a held enrolment, on a bad kind, and on a tokenless enrol answer', async () => {
  // No verify(enrol) first: nothing to enrol against.
  const early = await remote.signinEnrol('totp');
  assert.equal(early.ok, false);
  assert.match(early.because, /no enrolment waiting/);
  const earlyC = await remote.signinConfirmEnrol('123456');
  assert.equal(earlyC.ok, false);
  assert.match(earlyC.because, /no enrolment waiting/);
  // A held enrolment, but a bad kind is refused in words before spawning.
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '333333');
  assert.match((await remote.signinEnrol('nonsense')).because, /authenticator app or a text message/);
  // A verify enrol answer with NO token fails closed (no enrolment held to spend).
  await remote.signinStart('her@example.com');
  const noTok = await remote.signinVerify('her@example.com', '777777');
  assert.equal(noTok.ok, false);
  assert.match(noTok.because, /enrolment token/);
  assert.equal((await remote.signinEnrol('totp')).ok, false, 'a tokenless enrol answer must not leave an enrolment waiting');
});

test('signin second requires a challenge waiting, then finishes with a held session', async () => {
  // With no verify(second) first, there is no phone step to answer.
  const early = await remote.signinSecond('123456');
  assert.equal(early.ok, false);
  assert.match(early.because, /no phone step/);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '222222');   // -> stage second, challenge held
  assert.match((await remote.signinSecond('12345')).because, /six digits/);
  const bad = await remote.signinSecond('000000');
  assert.equal(bad.ok, false);
  assert.match(bad.because, /not right/);
  const ok = await remote.signinSecond('123456');
  assert.equal(ok.ok, true, ok.because);
  assert.equal(ok.data.stage, 'session');
  // The engine reused the HELD challenge id -- the caller never supplied it.
  const call = recorded().find((c) => c[0] === 'signin' && c[1] === 'second');
  assert.ok(call.includes('--challenge') && call.includes('ch_fake_123'),
    'the held challenge id did not reach the binary');
});

/* #3827: a successful in-app sign-in switches Kosmos+ ON, so the tunnel actually starts. Starts from OFF
   (the full sign-in test below switches on first, which is exactly what hid this). */
test('#3827 an in-app sign-in from a switched-off computer turns Kosmos+ on and brings the tunnel up', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(false);
  assert.equal(remote.read().on, false, 'CONTROL: starts switched off');
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('offmac');
  assert.equal(reg.ok, true, reg.because);
  assert.equal(remote.read().on, true, 'signing in left Kosmos+ switched off, so nothing connects');
  await until(() => remote.status().state === 'up', 'the tunnel to come up after sign-in from off');
  remote.setOn(false);
});

test('the full sign-in registers this computer, pipes the token off argv, and brings the tunnel up', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4600);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '222222');   // phone path
  await remote.signinSecond('123456');
  // Register needs no token argument: the engine holds it.
  // #3796 addendum 6: capitals are accepted now; the space is what refuses this one.
  assert.match((await remote.signinRegister('NO CAPS')).because, /3 to 32 letters/);
  const done = await remote.signinRegister('hers');
  assert.equal(done.ok, true, done.because);
  assert.equal(done.data.stage, 'registered');
  assert.equal(done.data.address, 'hers.kosmos.invalid');
  assert.equal(done.data.standing, 'good');
  assert.equal(remote.enrolled(), true);
  await until(() => remote.status().state === 'up', 'the tunnel to come up after sign-in');
  // SECURITY: the 30-day session token reached the binary on STDIN, never argv.
  const reg = recorded().find((c) => c[0] === 'signin' && c[1] === 'register');
  assert.ok(reg, 'register never reached the binary');
  assert.ok(!reg.some((a) => /kst1\./.test(String(a))), 'the session token appeared in argv: ' + JSON.stringify(reg));
  const piped = fs.readFileSync(nodePath.join(DATA_ROOT, 'remote', 'stdin-token'), 'utf8');
  assert.equal(piped, 'kst1.second-fake', 'the token did not arrive on stdin');
  remote.setOn(false);
});

test('a session-only account (no phone) registers straight from verify', async () => {
  await remote.signinStart('her@example.com');
  const v = await remote.signinVerify('her@example.com', '111111');   // stage session directly
  assert.equal(v.data.stage, 'session');
  const done = await remote.signinRegister('solo');
  assert.equal(done.ok, true, done.because);
  assert.equal(done.data.stage, 'registered');
  const piped = fs.readFileSync(nodePath.join(DATA_ROOT, 'remote', 'stdin-token'), 'utf8');
  assert.equal(piped, 'kst1.session-fake', 'the verify token did not reach register on stdin');
});

test('register without a held session refuses, and a failed register KEEPS the session for a retry', async () => {
  assert.match((await remote.signinRegister('nope')).because, /finish the code steps/);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  // The coordinator says the name is taken (409). The session must survive so
  // the person can pick another name without redoing the email+phone steps.
  const taken = await remote.signinRegister('taken');
  assert.equal(taken.ok, false);
  assert.match(taken.because, /already has that name|409/);
  const retry = await remote.signinRegister('mine');
  assert.equal(retry.ok, true, retry.because);
  assert.equal(retry.data.stage, 'registered');
});

test('#1010: a survived state at the same name is recognised, not re-registered', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers');
  assert.equal(remote.enrolled(), true);
  // A repeat sign-in ending in register at the SAME name must recognise the Mac
  // and NOT re-register (which would mint a new identity and spend a cert).
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  fs.rmSync(RECORD, { force: true });
  const again = await remote.signinRegister('hers');
  assert.equal(again.ok, true, again.because);
  assert.equal(again.data.alreadySetUp, true, 'a re-sign-in re-registered instead of being recognised');
  assert.ok(!recorded().some((c) => c[0] === 'signin' && c[1] === 'register'),
    'the guard let a re-sign-in re-register: ' + JSON.stringify(recorded()));
});

/* kosmos#11773: a computer signed in to an existing account saves that account's email once it is registered, as the
   new-account setup does, so the admin key (server.js /api/org/adminkey, which reads it from here) can be offered. */
test('kosmos#11773: a sign-in saves the email whose code was checked, once registered and not before', async () => {
  await remote.signinStart('admin11773@example.com');
  assert.equal(remote.read().email, '', 'CONTROL: the email step saves nothing (kept from before this card)');
  await remote.signinVerify('admin11773@example.com', '111111');
  assert.equal(remote.read().email, '', 'a verified code saved the email before this computer was registered');
  const taken = await remote.signinRegister('taken');
  assert.equal(taken.ok, false);
  assert.equal(remote.read().email, '', 'a refused register saved the email');
  const done = await remote.signinRegister('mine');
  assert.equal(done.ok, true, done.because);
  assert.equal(remote.read().email, 'admin11773@example.com', 'a registered sign-in left this computer with no Kosmos+ email');
});

test('kosmos#11773: the email rides through the phone step to register', async () => {
  await remote.signinStart('phone11773@example.com');
  const v = await remote.signinVerify('phone11773@example.com', '222222');
  assert.equal(v.data.stage, 'second', 'premise: this account has a phone step');
  const s = await remote.signinSecond('123456');
  assert.equal(s.ok, true, s.because);
  const done = await remote.signinRegister('phoned');
  assert.equal(done.ok, true, done.because);
  assert.equal(remote.read().email, 'phone11773@example.com', 'the phone step dropped the email');
});

test('kosmos#11773: a re-sign-in recognised at this name saves the email only for the account kept here', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.signinStart('first11773@example.com');
  await remote.signinVerify('first11773@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true);
  // As a computer signed in before this card was built: its settings hold no email.
  const s = JSON.parse(fs.readFileSync(remote.FILE, 'utf8')); s.email = ''; fs.writeFileSync(remote.FILE, JSON.stringify(s));
  assert.equal(remote.read().email, '', 'premise: the email was cleared');
  // Another account signs in and picks the same name: the shortcut keeps the first account, so its email stays unsaved.
  await remote.signinStart('other11773@example.com');
  await remote.signinVerify('other11773@example.com', '292929');
  const other = await remote.signinRegister('hers');
  assert.equal(other.data.alreadySetUp, true, 'premise: recognised, not re-registered');
  assert.equal(remote.read().email, '', 'another account\'s email was saved for the account kept here');
  // The account whose address this computer holds signs in again: now its email is saved.
  await remote.signinStart('first11773@example.com');
  await remote.signinVerify('first11773@example.com', '282828');
  const again = await remote.signinRegister('hers');
  assert.equal(again.data.alreadySetUp, true, 'premise: recognised, not re-registered');
  assert.equal(remote.read().email, 'first11773@example.com', 'a re-sign-in of the account kept here did not save its email');
  // The account lists this computer as one still waiting to be allowed (waiting_labels): it is still the account's own.
  const s2 = JSON.parse(fs.readFileSync(remote.FILE, 'utf8')); s2.email = ''; fs.writeFileSync(remote.FILE, JSON.stringify(s2));
  await remote.signinStart('first11773@example.com');
  await remote.signinVerify('first11773@example.com', '323232');
  const waiting = await remote.signinRegister('hers');
  assert.equal(waiting.data.alreadySetUp, true, 'premise: recognised, not re-registered');
  assert.equal(remote.read().email, 'first11773@example.com', 'a computer the account lists as waiting did not save its email');
});

test('kosmos#11773: the email rides through the in-app second-factor enrolment to register', async () => {
  await remote.signinStart('enrol11773@example.com');
  const v = await remote.signinVerify('enrol11773@example.com', '333333');
  assert.equal(v.data.stage, 'enrol_second_factor', 'premise: this account enrols its second factor here');
  assert.equal((await remote.signinEnrol('totp')).ok, true);
  const c = await remote.signinConfirmEnrol('123456');
  assert.equal(c.ok, true, c.because);
  const done = await remote.signinRegister('enrolled');
  assert.equal(done.ok, true, done.because);
  assert.equal(remote.read().email, 'enrol11773@example.com', 'the enrolment steps dropped the email');
});

test('kosmos#11773: a second tab\'s late verify does not put its email on the register already out', async () => {
  process.env.FAKE_TUNNEL_MODE = 'slow-signin';
  process.env.FAKE_REGISTER_MS = '2500';
  try {
    await remote.signinStart('tab-a11773@example.com');
    await remote.signinVerify('tab-a11773@example.com', '111111');
    // Tab B's verify is already out when tab A presses register; it answers while A's register is still running.
    const order = [];
    const late = remote.signinVerify('tab-b11773@example.com', '313131').then((v) => { order.push('verify'); return v; });
    // B's verify is past its own checks and waiting on its answer before A's register starts.
    await until(() => recorded().some((c) => c[0] === 'signin' && c[1] === 'verify' && c.includes('tab-b11773@example.com')), 'B\'s verify to be out');
    const reg = remote.signinRegister('tabbed').then((v) => { order.push('register'); return v; });
    const b = await late;
    assert.equal(b.ok, true, 'premise: the late verify was taken: ' + b.because);
    const done = await reg;
    assert.equal(done.ok, true, done.because);
    assert.deepEqual(order, ['verify', 'register'], 'premise: B\'s verify answered while A\'s register was still out');
    assert.equal(remote.read().email, 'tab-a11773@example.com', 'the register saved the email of a sign-in that answered while it ran');
  } finally { delete process.env.FAKE_REGISTER_MS; }
});

test('kosmos#11773: a Sign out after the coordinator took the register still saves that account\'s email', async () => {
  process.env.FAKE_TUNNEL_MODE = 'slow-signin';
  process.env.FAKE_REGISTER_MS = '1500';
  try {
    await remote.signinStart('cancel11773@example.com');
    await remote.signinVerify('cancel11773@example.com', '111111');
    const reg = remote.signinRegister('cancelled');
    await registerSent();
    remote.signinCancel();
    const done = await reg;
    assert.equal(done.because, 'the sign-in was cancelled', 'premise: the cancel was seen after the register was out');
    assert.equal(remote.read().on, false, 'premise: the cancel left the switch off');
    assert.equal(remote.read().email, 'cancel11773@example.com', 'a register the coordinator took left no email behind its cancel');
  } finally { delete process.env.FAKE_REGISTER_MS; }
});

test('kosmos#11773: a register that failed after writing a whole identity saves that account\'s email; one that wrote no identity saves none', async () => {
  // Control: the identity was written without its certificate, so this computer is not set up and nothing is saved.
  process.env.FAKE_TUNNEL_MODE = 'write-then-fail';
  try {
    await remote.signinStart('nocert11773@example.com');
    await remote.signinVerify('nocert11773@example.com', '111111');
    const r = await remote.signinRegister('nocert');
    assert.equal(r.ok, false, 'premise: the register failed');
    assert.equal(remote.enrolled(), false, 'premise: no whole identity was kept');
    assert.equal(remote.read().email, '', 'a failed register that set nothing up saved an email');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.resetForTests();
  process.env.FAKE_TUNNEL_MODE = 'write-then-hang';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    await remote.signinStart('killed11773@example.com');
    await remote.signinVerify('killed11773@example.com', '111111');
    const r = await remote.signinRegister('killed');
    assert.equal(r.ok, false, 'premise: the register was reported failed');
    assert.equal(remote.enrolled(), true, 'premise: the killed register left a whole identity');
    assert.equal(remote.read().email, 'killed11773@example.com', 'a computer set up by this sign-in kept no email');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS;
    await remote.forget();
  }
});

/* kosmos#11773: another tab's verify that answers while this sign-in's phone step or enrolment confirm is out replaces
   the held slot; the step that was out must carry ITS OWN email on, not the slot's at the moment it answers. */
for (const step of ['phone step', 'enrolment confirm']) {
  test('kosmos#11773: a second tab\'s verify landing during the ' + step + ' does not lend its email', async () => {
    await remote.signinStart('mine11773@example.com');
    if (step === 'phone step') {
      assert.equal((await remote.signinVerify('mine11773@example.com', '222222')).data.stage, 'second', 'premise: a phone step');
    } else {
      assert.equal((await remote.signinVerify('mine11773@example.com', '333333')).data.stage, 'enrol_second_factor', 'premise: an enrolment');
      assert.equal((await remote.signinEnrol('totp')).ok, true);
    }
    const verb = step === 'phone step' ? 'second' : 'confirm-enrol';
    const order = [];
    const out = (step === 'phone step' ? remote.signinSecond('232323') : remote.signinConfirmEnrol('232323'))
      .then((v) => { order.push('step'); return v; });
    await until(() => recorded().some((c) => c[0] === 'signin' && c[1] === verb), 'the ' + step + ' to be out');
    const other = await remote.signinVerify('theirs11773@example.com', '111111');
    order.push('other');
    assert.equal(other.ok, true, 'premise: the other tab\'s verify was taken while the ' + step + ' was out: ' + other.because);
    const done = await out;
    assert.deepEqual(order, ['other', 'step'], 'premise: the other tab answered while the ' + step + ' was still out');
    assert.equal(done.ok, true, done.because);
    const reg = await remote.signinRegister('mine');
    assert.equal(reg.ok, true, reg.because);
    assert.equal(remote.read().email, 'mine11773@example.com', 'the ' + step + ' carried the other tab\'s email');
  });
}

test('kosmos#11773: a Forget clears the email a sign-in saved', async () => {
  await remote.signinStart('forget11773@example.com');
  await remote.signinVerify('forget11773@example.com', '111111');
  assert.equal((await remote.signinRegister('forgotten')).ok, true);
  assert.equal(remote.read().email, 'forget11773@example.com', 'premise: the sign-in saved the email');
  const f = await remote.forget();
  assert.equal(f.ok, true, f.because);
  assert.equal(remote.enrolled(), false, 'premise: the Forget completed');
  assert.equal(remote.read().email, '', 'a forgotten computer kept the account\'s email');
});

test('kosmos#11773: a Forget that lands during a register and is kept leaves the new account\'s email, not the old', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('old11773@example.com');
  await remote.signinVerify('old11773@example.com', '111111');
  assert.equal((await remote.signinRegister('olds')).ok, true, 'fixture: the first account registered');
  assert.equal(remote.read().email, 'old11773@example.com', 'premise: the first account\'s email is saved');
  fs.rmSync(RECORD, { force: true });
  // The register writes this account's whole new identity and then hangs (its bound kills it); the retire hangs too.
  process.env.FAKE_TUNNEL_MODE = 'write-then-hang hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    await remote.signinStart('new11773@example.com');
    await remote.signinVerify('new11773@example.com', '111111');
    const macBefore = fs.readFileSync(nodePath.join(remote.stateDir(), 'mac_id'), 'utf8');
    const reg = remote.signinRegister('news');
    await registerSent();
    await until(() => { try { return fs.readFileSync(nodePath.join(remote.stateDir(), 'address'), 'utf8').startsWith('news.'); } catch { return false; } }, 'the register to write its identity');
    const forgot = remote.forget();
    const r = await reg;
    assert.equal(r.because, 'the sign-in was cancelled', 'premise: the Forget cancelled the register');
    const f = await forgot;
    assert.equal(f.kept, true, 'premise: the retire got no answer, so the Forget was kept: ' + JSON.stringify(f));
    assert.equal(remote.enrolled(), true, 'premise: the identity stayed');
    assert.notEqual(fs.readFileSync(nodePath.join(remote.stateDir(), 'mac_id'), 'utf8'), macBefore, 'premise: it is the new identity');
    assert.equal(remote.read().email, 'new11773@example.com', 'a kept Forget left the previous account\'s email beside this sign-in\'s registration');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS;
  }
});

test('kosmos#11773: after a register that left no whole identity, the status names no code', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  await remote.signinStart('status11773@example.com');
  await remote.signinVerify('status11773@example.com', '111111');
  assert.equal((await remote.signinRegister('first')).ok, true, 'fixture: signed in');
  assert.equal(remote.read().email, 'status11773@example.com', 'premise: the email is saved');
  // A rename whose certificate step fails: a new id, no certificate, so this computer is not set up and the switch is on.
  process.env.FAKE_TUNNEL_MODE = 'write-then-fail';
  try {
    await remote.signinStart('status11773@example.com');
    await remote.signinVerify('status11773@example.com', '111111');
    assert.equal((await remote.signinRegister('second')).ok, false, 'premise: the rename failed');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.enrolled(), false, 'premise: no whole identity');
  assert.equal(remote.read().on, true, 'premise: the switch is still on');
  assert.equal(remote.status().because, 'waiting for the sign-in in Settings', 'the status said a code was sent when none was');
});

test('kosmos#11773: CONTROL: the email-code setup still says where the code went', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  assert.equal((await remote.setupStart('code11773@example.com')).ok, true);
  remote.setOn(true);
  assert.equal(remote.status().because, 'waiting for the code sent to code11773@example.com');
});

test('a device name reaches the binary when valid, and is dropped (never surfaced) when malformed', async () => {
  await remote.signinStart('her@example.com', 'My Laptop');
  const withName = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  assert.ok(withName.includes('--device-name') && withName.includes('My Laptop'),
    'a valid device name did not reach the binary');
  // A name with a newline fails DEVICE_NAME and is dropped rather than passed
  // through (a newline in argv would let a caller inject a second value).
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com', 'bad\nname');
  const dropped = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  assert.ok(!dropped.includes('--device-name'), 'a malformed device name was passed through: ' + JSON.stringify(dropped));
});

test('#3831: the app\'s own sign-in is named after this computer, never left as "a device"', async () => {
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const start = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  const verify = recorded().find((c) => c[0] === 'signin' && c[1] === 'verify');
  const name = remote.thisComputerDeviceName();
  assert.match(name, /\(Kosmos app\)$/);
  assert.ok(name.length <= 60, name);
  assert.equal(start[start.indexOf('--device-name') + 1], name, 'start carried no name: ' + JSON.stringify(start));
  assert.equal(verify[verify.indexOf('--device-name') + 1], name, 'verify carried no name: ' + JSON.stringify(verify));
});

test('#3831: the computer name becomes a label that always fits the device-name rule', () => {
  const RULE = /^[^\n\r]{1,60}$/;
  const cases = {
    plain: ['Josh’s Mac mini', 'Josh’s Mac mini (Kosmos app)'],
    newline: ['Josh\nMac', 'Josh Mac (Kosmos app)'],
    empty: ['', 'This computer (Kosmos app)'],
    spaces: ['   ', 'This computer (Kosmos app)'],
    nul: [null, 'This computer (Kosmos app)'],
  };
  for (const [k, [raw, want]] of Object.entries(cases)) {
    assert.equal(remote.deviceNameFrom(raw), want, k);
  }
  // Long, and long with emoji (two UTF-16 units each): still inside the rule, never half an emoji.
  const long = remote.deviceNameFrom('M'.repeat(70));
  assert.ok(RULE.test(long) && long.endsWith(' (Kosmos app)'), long);
  const emoji = remote.deviceNameFrom('Mac ' + '😀'.repeat(30));
  assert.ok(RULE.test(emoji), 'over the rule: ' + emoji.length);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(emoji), 'half an emoji: ' + JSON.stringify(emoji));
  assert.ok(emoji.startsWith('Mac 😀'), 'cut away the name: ' + emoji);
});

test('a malformed coordinator answer is refused, and no session is held to spend', async () => {
  await remote.signinStart('her@example.com');
  const noToken = await remote.signinVerify('her@example.com', '444444');   // session stage, no token
  assert.equal(noToken.ok, false);
  assert.match(noToken.because, /usable session/);
  const noChallenge = await remote.signinVerify('her@example.com', '555555'); // second stage, no challenge
  assert.equal(noChallenge.ok, false);
  assert.match(noChallenge.because, /phone challenge/);
  const unknown = await remote.signinVerify('her@example.com', '666666');    // unknown stage
  assert.equal(unknown.ok, false);
  assert.match(unknown.because, /could not read/);
  // None of those left a session behind, so register has nothing to spend.
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, false);
  assert.match(reg.because, /finish the code steps/);
});

test('a malformed answer AFTER a good one fails closed: the earlier session is cleared, not left spendable', async () => {
  await remote.signinStart('her@example.com');
  const good = await remote.signinVerify('her@example.com', '111111');       // session held
  assert.equal(good.data.stage, 'session');
  // A second verify returns a malformed answer; the previously-held token must
  // NOT survive it (fail closed), so register can no longer spend it.
  const bad = await remote.signinVerify('her@example.com', '444444');        // session, no token
  assert.equal(bad.ok, false);
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, false, 'a stale session survived a malformed answer');
  assert.match(reg.because, /finish the code steps/);
});

test('kosmos#5422: with a tunnel that keeps a device key, sign-in passes the key file, not an id', async () => {
  const KEYED = FAKE_KEYED;
  // This computer signed in before, on the opaque id.
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    assert.equal((await remote.signinVerify('her@example.com', '123456')).ok, true);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  const start = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  const verify = recorded().find((c) => c[0] === 'signin' && c[1] === 'verify');
  for (const call of [start, verify]) {
    assert.ok(call.includes('--device-key'), 'no key file was passed: ' + call.join(' '));
    assert.ok(!call.includes('--device-id'), 'an opaque id was passed next to the key');
  }
  const keyFile = start[start.indexOf('--device-key') + 1];
  assert.equal(verify[verify.indexOf('--device-key') + 1], keyFile, 'start and verify named different key files');
  const stateDir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  assert.equal(nodePath.dirname(keyFile), stateDir, 'the key file is outside the tunnel state folder: ' + keyFile);
  // remote.json names the key's id, and keeps the opaque one so its old row is still this computer's own.
  assert.equal(remote.read().device_id, KEYED);
  assert.deepEqual(remote.read().past_device_ids, ['old-opaque-id']);
});

test('kosmos#5422: a key that cannot be read refuses the sign-in in the tunnel\'s words, keeps the file, never falls back', async (t) => {
  fs.mkdirSync(nodePath.dirname(remote.FILE), { recursive: true });   // also when this test runs alone
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  // A state folder with spaces in it, as macOS's Application Support has: no pattern on the path may leak part of it.
  const prevState = process.env.AGENT_WORKFORCE_TUNNEL_STATE;
  process.env.AGENT_WORKFORCE_TUNNEL_STATE = nodePath.join(SANDBOX, 'Application Support', 'Jane Doe', 'remote');
  t.after(() => { if (prevState === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_STATE; else process.env.AGENT_WORKFORCE_TUNNEL_STATE = prevState; });
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE, 'signin-device.key');
  fs.mkdirSync(nodePath.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, 'a real key nobody can read');
  process.env.FAKE_TUNNEL_MODE = 'devkey-unreadable';
  let r;
  try { r = await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(r.ok, false);
  assert.equal(r.because, "this computer's sign-in key could not be opened: reading the device key (Permission denied (os error 13))");
  for (const leak of ['/', 'Support', 'Jane', 'Doe', 'signin-device']) assert.ok(!r.because.includes(leak), 'the key path reached the person: ' + r.because);
  assert.ok(fs.existsSync(keyFile), 'a key that could not be READ was removed');
  assert.ok(!recorded().some((c) => c[0] === 'signin' && c[1] === 'start'), 'a start went out without the key');
  // CONTROL: the same computer on an older tunnel (exit 2) signs in on its opaque id.
  assert.equal((await remote.signinStart('her@example.com')).ok, true);
});

test('kosmos#5422: a new key (a Forget, a restore) keeps the older key id as this computer\'s own', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  const first = remote.read().device_id;
  // No memo: the next start asks the tunnel again and learns the new key.
  process.env.FAKE_TUNNEL_MODE = 'devkey-rotated';
  try { await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.read().device_id, 'k1.' + 'R'.repeat(32), 'the new key was not learnt');
  assert.deepEqual(remote.read().past_device_ids, [first, 'old-opaque-id']);
});

test('kosmos#5422: on a damaged remote.json, the repair keeps the key id and the ids before it', async () => {
  const KEYED = FAKE_KEYED;
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    // The file is damaged, and the person starts again: the ids before must survive both.
    fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.deepEqual(remote.ownDeviceIds(), [KEYED, 'old-opaque-id'], 'this computer forgot an id while the file was damaged');
  assert.equal(remote.setOn(true).ok, true);   // the person's repair
  assert.equal(remote.read().device_id, KEYED, 'the repair dropped the key id (#4610 again)');
  assert.deepEqual(remote.read().past_device_ids, ['old-opaque-id'], 'the repair dropped the ids before');
  remote.setOn(false);
});

test('kosmos#5422: on a damaged remote.json, a verify whose key file is gone still says start again', async () => {
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    const start = recorded().find((c) => c[1] === 'start');
    fs.rmSync(start[start.indexOf('--device-key') + 1]);
    fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
    fs.rmSync(RECORD, { force: true });
    assert.match((await remote.signinVerify('her@example.com', '123456')).because || '', /start the sign-in again/);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(recorded().length, 0, 'the verify went out as another device');
});

test('kosmos#5422: a verify whose key file is gone says so and sends nothing; it never makes a new key', async () => {
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    const keyFile = recorded().find((c) => c[1] === 'start');
    fs.rmSync(keyFile[keyFile.indexOf('--device-key') + 1]);   // a Forget between start and verify
    fs.rmSync(RECORD, { force: true });
    const r = await remote.signinVerify('her@example.com', '123456');
    assert.match(r.because || '', /sign-in key is gone; start the sign-in again/);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(recorded().length, 0, 'the verify asked the tunnel anyway (and so made a key)');
});

test('kosmos#5422: an exit 2 that is not the unknown-verb error is not read as an older tunnel', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey-usage';
  let r;
  try { r = await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(r.ok, false, 'it signed in on the opaque id');
  assert.ok(!recorded().some((c) => c[1] === 'start'));
});

test('kosmos#5422: a start the coordinator does not take leaves this computer\'s id where it was', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  let r;
  try { r = await remote.signinStart('down@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(r.ok, false, 'precondition: the coordinator was unreachable');
  assert.ok(recorded().some((c) => c[1] === 'start' && c.includes('--device-key')), 'precondition: the start was keyed');
  assert.equal(remote.read().device_id, 'old-opaque-id', 'an id the coordinator never took displaced the one in use');
  // CONTROL: a start it takes moves it.
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.match(remote.read().device_id, /^k1\./);
});

test('kosmos#5422: a verify the coordinator takes records the key id even when its start was not recorded', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    // The start's answer is lost (here: refused), so nothing was recorded; the key file exists all the same.
    assert.equal((await remote.signinStart('down@example.com')).ok, false);
    assert.equal(remote.read().device_id, 'old-opaque-id', 'precondition: the start recorded nothing');
    remote.resetForTests();   // the board restarts while the person fetches the code
    assert.equal((await remote.signinVerify('her@example.com', '123456')).ok, true);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.match(remote.read().device_id, /^k1\./, 'the session\'s own id is not this computer\'s (#4610 again)');
  assert.deepEqual(remote.read().past_device_ids, ['old-opaque-id']);
});

test('kosmos#5422: an older tunnel after a key moves the id in use only once the coordinator takes the start', async () => {
  const KEYED = 'k1.' + 'F'.repeat(32);
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: KEYED, past_device_ids: ['old-opaque-id'] }));
  assert.equal((await remote.signinStart('down@example.com')).ok, false, 'precondition: the coordinator was unreachable');
  assert.equal(remote.read().device_id, KEYED, 'the self-grant moved to an id the coordinator never saw');
  // CONTROL: a start it takes moves it.
  assert.equal((await remote.signinStart('her@example.com')).ok, true);
  assert.equal(remote.read().device_id, 'old-opaque-id');
});

test('kosmos#5422: finishing an unfinished earlier sign-in keeps the device key (no new device next time)', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'partial-register-now devkey';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const before = fs.readFileSync(keyFile, 'utf8');
    const beforeIno = fs.statSync(keyFile, { bigint: true }).ino;   // kosmos#10757: exact, an NTFS id past 2^53 rounds
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    process.env.FAKE_TUNNEL_MODE = 'devkey';
    fs.rmSync(RECORD, { force: true });
    assert.equal((await remote.signinRegister('hers')).ok, true);
    assert.ok(recorded().some((c) => c[0] === 'retire'), 'precondition: the half identity was retired and wiped');
    assert.equal(fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8'), before, 'the wipe took the device key with it');
    assert.equal(fs.statSync(keyFile, { bigint: true }).ino, beforeIno, 'the key file was rewritten (its protection would be lost on Windows)');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('kosmos#5422: Forget waits for a device key being made, so no key outlives the Forget', async () => {
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  process.env.FAKE_TUNNEL_MODE = 'devkey-slow';
  try {
    const starting = remote.signinStart('her@example.com');
    await until(() => recorded().some((c) => c[1] === 'device-id'), 'the device-id ask to start');
    const forgot = remote.forget();
    await Promise.allSettled([starting, forgot]);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(fs.existsSync(keyFile), false, 'a key made during the Forget survived it');
});

test('kosmos#5422: the key\'s folder is owner-only from the first ask (the tunnel would make it with default permissions)', { skip: NO_POSIX_MODES }, async () => {
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  fs.rmSync(dir, { recursive: true, force: true });
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { assert.equal((await remote.signinStart('her@example.com')).ok, true); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
});

test('kosmos#5422: Forget waits for a keyed start too (the tunnel\'s start makes a missing key)', async () => {
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-slow-start';
  try {
    const starting = remote.signinStart('her@example.com');
    await until(() => recorded().some((c) => c[1] === 'start'), 'the keyed start to go out');
    const forgot = remote.forget();
    await Promise.allSettled([starting, forgot]);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(fs.existsSync(keyFile), false, 'a key made by the start during the Forget survived it');
});

test('kosmos#5422: a keyed start that never returns cannot hold a Forget', async () => {
  /* kosmos#6770: ORDER, not wall-clock time. A fixed 700 ms bound on Forget failed twice on a CI Mac (789 and 1742 ms)
     while a busy-waiting start ran 800 ms, so a slow Forget and one that waited out the start read the same. Here the
     start hangs until this test releases it, up to 30 s, and records start-done as it ends: a Forget that waited for
     it sees start-done; a Forget that was only slow does not, with 30 s of margin (kosmos#10631: a 3 s start was
     outlasted once by a loaded Windows runner). A loose bound on Forget's time beside it catches a shorter wait. */
  const release = nodePath.join(DATA_ROOT, 'hang-start-release-10631');
  fs.rmSync(release, { force: true });
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-hang-start';
  process.env.FAKE_HANG_START_MS = '30000';
  process.env.FAKE_HANG_RELEASE = release;
  process.env.AGENT_WORKFORCE_KEY_CALL_WAIT_MS = '200';
  let starting;
  try {
    starting = remote.signinStart('her@example.com');
    await until(() => recorded().some((c) => c[1] === 'start'), 'the keyed start to go out');
    const t0 = Date.now();
    await remote.forget();
    const took = Date.now() - t0;
    assert.ok(!recorded().some((c) => c[0] === 'start-done'), 'Forget waited out the whole start (' + took + ' ms; the start hangs until released, up to 30000 ms)');
    // Its only bound on the start is 200 ms here; 15 s is about four times the slowest stall seen (3.7 s, kosmos#10631).
    assert.ok(took < 15000, 'Forget took ' + took + ' ms with its wait on the start set to 200 ms: it waits on the start longer than it should');
  } finally {
    fs.writeFileSync(release, '');   // end the start now, on a red too
    await starting;   // so the start never outlives this test into the next
    fs.rmSync(release, { force: true });   // so a later hanging start is not released before it begins
    delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_HANG_START_MS; delete process.env.FAKE_HANG_RELEASE; delete process.env.AGENT_WORKFORCE_KEY_CALL_WAIT_MS;
  }
});

test('kosmos#5422: on a damaged file, an older tunnel\'s untaken start does not make its new id the one in use', async () => {
  const KEYED = FAKE_KEYED;
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { assert.equal((await remote.signinStart('her@example.com')).ok, true); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  // The tunnel is swapped for an older one under the running board, and the start is not taken.
  assert.equal((await remote.signinStart('down@example.com')).ok, false);
  assert.equal(remote.ownDeviceIds()[0], KEYED, 'an id the coordinator never saw became the one in use');
  assert.equal(remote.setOn(true).ok, true);   // the repair
  assert.equal(remote.read().device_id, KEYED);
  assert.equal(remote.read().past_device_ids.length, 1, 'the minted id was not kept for the next start');
  remote.setOn(false);
});

test('kosmos#5422: a file that is not a key is removed and a new key made on start; a verify says start again', async () => {
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  fs.mkdirSync(nodePath.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, 'corrupt');
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true, 'a person with a corrupt key file could never sign in');
    assert.notEqual(fs.readFileSync(keyFile, 'utf8'), 'corrupt');
    assert.ok(recorded().some((c) => c[1] === 'start' && c.includes('--device-key')));
    // The file goes bad between a start and its verify: the verify removes it and says start again, making nothing.
    fs.writeFileSync(keyFile, 'corrupt');
    fs.rmSync(RECORD, { force: true });
    const v = await remote.signinVerify('her@example.com', '123456');
    assert.match(v.because || '', /was removed; start the sign-in again/);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(fs.existsSync(keyFile), false, 'the verify made a key');
  assert.ok(!recorded().some((c) => c[1] === 'verify'), 'the verify went out');
});

test('kosmos#5422: a key id the tunnel answers is this computer\'s own at once, though not yet the id in use', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { await remote.signinStart('down@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.read().device_id, 'old-opaque-id', 'precondition: the start was not taken');
  assert.ok(remote.ownDeviceIds().includes(FAKE_KEYED), 'a row the coordinator may hold is not hidden');
});

test('kosmos#5422: a Forget on a damaged remote.json keeps this computer\'s ids (its old rows stay its own)', async () => {
  fs.mkdirSync(nodePath.dirname(remote.FILE), { recursive: true });   // also when this test runs alone
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { assert.equal((await remote.signinStart('her@example.com')).ok, true); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  await remote.forget();
  assert.equal(remote.read().device_id, FAKE_KEYED, 'the Forget dropped the id in use');
  assert.deepEqual(remote.read().past_device_ids, ['old-opaque-id'], 'the Forget dropped the ids before');
});

test('kosmos#5422: a stored id that could never be valid is replaced at once, even if the start is not taken', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'has spaces and / slashes' }));
  assert.equal((await remote.signinStart('down@example.com')).ok, false, 'precondition: not taken');
  assert.match(remote.read().device_id, /^[A-Za-z0-9_-]{1,128}$/, 'the self-grant kept a malformed id');
});

test('kosmos#5422: two starts on a corrupt key file replace it once, and name one device', async () => {
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  fs.mkdirSync(nodePath.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, 'corrupt');
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-random';
  let a; let b;
  try { [a, b] = await Promise.all([remote.signinStart('her@example.com'), remote.signinStart('her@example.com')]); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(a.ok && b.ok, true, 'a start failed');
  const keyed = remote.ownDeviceIds().filter((x) => x.startsWith('k1.'));
  assert.equal(keyed.length, 1, 'two keys were made, so the starts named two devices: ' + keyed.join(' '));
  const onDisk = 'k1.' + require('node:crypto').createHash('sha256').update(fs.readFileSync(keyFile)).digest('base64url').slice(0, 32);
  assert.equal(keyed[0], onDisk, 'the id in use is not the key on disk');
});

test('kosmos#5422: a repair keeps a key id the tunnel answered even when no sign-in with it was taken', async () => {
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { assert.equal((await remote.signinStart('down@example.com')).ok, false, 'precondition: not taken'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.setOn(true).ok, true);   // the repair
  assert.ok(remote.read().past_device_ids.includes(FAKE_KEYED), 'the repair forgot a key id the coordinator may hold');
  remote.setOn(false);
});

test('kosmos#5422: the folder is scrubbed however its setting is spelled (a doubled separator)', async (t) => {
  const prev = process.env.AGENT_WORKFORCE_TUNNEL_STATE;
  // Not normalised: the tunnel prints the joined (normalised) path, which this raw string never matches.
  process.env.AGENT_WORKFORCE_TUNNEL_STATE = nodePath.join(SANDBOX, 'Jane Doe') + nodePath.sep + nodePath.sep + 'remote';
  t.after(() => { if (prev === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_STATE; else process.env.AGENT_WORKFORCE_TUNNEL_STATE = prev; });
  process.env.FAKE_TUNNEL_MODE = 'devkey-unreadable';
  let r;
  try { r = await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  for (const leak of ['/', 'Jane', 'Doe']) assert.ok(!r.because.includes(leak), 'the folder reached the person: ' + r.because);
});

test('kosmos#5422: a tunnel program that cannot be started is said in fixed words, not its path', async (t) => {
  const prev = process.env.AGENT_WORKFORCE_TUNNEL_BIN;
  process.env.AGENT_WORKFORCE_TUNNEL_BIN = nodePath.join(SANDBOX, 'Jane Doe', 'no-such-tunnel');
  t.after(() => { process.env.AGENT_WORKFORCE_TUNNEL_BIN = prev; });
  const r = await remote.signinStart('her@example.com');
  assert.equal(r.because, 'the tunnel program could not be started');
});

test('kosmos#5422: a key id noted while the file was readable survives a later repair from memory', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-random';
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);   // taken: this process now holds an identity
    fs.writeFileSync(keyFile, 'corrupt');   // the key goes bad; the next start makes another, and is not taken
    assert.equal((await remote.signinStart('down@example.com')).ok, false);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  const second = 'k1.' + require('node:crypto').createHash('sha256').update(fs.readFileSync(keyFile)).digest('base64url').slice(0, 32);
  assert.ok(remote.read().past_device_ids.includes(second), 'precondition: noted in the file');
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  assert.equal(remote.setOn(true).ok, true);   // the repair, from what this process holds
  assert.ok(remote.read().past_device_ids.includes(second), 'the repair dropped a key id the coordinator may hold');
  remote.setOn(false);
});

test('kosmos#5422: on a damaged file, an older tunnel after a key reuses the opaque id this process holds', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try { assert.equal((await remote.signinStart('her@example.com')).ok, true); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');   // the tunnel is now an older one
  const start = recorded().find((c) => c[1] === 'start');
  assert.equal(start[start.indexOf('--device-id') + 1], 'old-opaque-id', 'a second "this computer" was minted');
});

test('kosmos#5422: an invalid id in use is replaced by the kept opaque id at once', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'has spaces', past_device_ids: ['old-opaque-id'] }));
  assert.equal((await remote.signinStart('down@example.com')).ok, false, 'precondition: not taken');
  assert.equal(remote.read().device_id, 'old-opaque-id', 'the self-grant kept an invalid id');
});

test('kosmos#5422: when remote.json cannot be saved, the self-grant still goes to the key id this computer now uses', { skip: NO_READONLY_FOLDER }, async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const dataDir = nodePath.dirname(remote.FILE);
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  fs.mkdirSync(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), { recursive: true });
  const allows = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  fs.chmodSync(dataDir, 0o500);   // reads work, saves fail (a full disk, a locked file)
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    assert.equal(remote.read().device_id, 'old-opaque-id', 'precondition: the save of the key id failed');
    await remote.signinVerify('her@example.com', '111111');
    assert.equal((await remote.signinRegister('lockedmac')).ok, true);
    await until(() => allows().length > 0, 'the automatic Allow for this computer\'s own sign-in');
    assert.deepEqual(allows(), [FAKE_KEYED], 'the self-grant went to the stale id in the file');
  } finally {
    fs.chmodSync(dataDir, 0o700);
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
  }
});

test('kosmos#5422: ids a failed save kept only in memory reach the file with the next write, and survive a Forget', { skip: NO_READONLY_FOLDER }, async () => {
  const dataDir = nodePath.dirname(remote.FILE);
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  fs.mkdirSync(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), { recursive: true });
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  fs.chmodSync(dataDir, 0o500);   // the save fails, the file stays readable
  try { assert.equal((await remote.signinStart('her@example.com')).ok, true); } finally { fs.chmodSync(dataDir, 0o700); delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.read().device_id, 'old-opaque-id', 'precondition: the key id was not saved');
  remote.setRelay('relay.example:443');   // an ordinary write, once the disk works again
  assert.equal(remote.read().device_id, FAKE_KEYED, 'the next write did not carry the id held in memory');
  assert.deepEqual(remote.read().past_device_ids, ['old-opaque-id']);
  await remote.forget();
  assert.ok(remote.ownDeviceIds().includes(FAKE_KEYED), 'a Forget dropped an own id the file never had');
});

// kosmos#8378: skipped on Windows like its siblings: the read-only folder that makes the saves fail is a POSIX mode, so
// there the saves succeed and this would pass without its premise.
test('kosmos#5422: with saves failing, a second key keeps the first key id among this computer\'s own', { skip: NO_READONLY_FOLDER }, async () => {
  const dataDir = nodePath.dirname(remote.FILE);
  const keyFile = nodePath.join(process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote'), 'signin-device.key');
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  fs.mkdirSync(nodePath.dirname(keyFile), { recursive: true });
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-random';
  fs.chmodSync(dataDir, 0o500);   // reads work, saves fail
  let first;
  try {
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
    first = 'k1.' + require('node:crypto').createHash('sha256').update(fs.readFileSync(keyFile)).digest('base64url').slice(0, 32);
    fs.writeFileSync(keyFile, 'corrupt');   // the key goes bad; the next start makes another and is taken
    assert.equal((await remote.signinStart('her@example.com')).ok, true);
  } finally { fs.chmodSync(dataDir, 0o700); delete process.env.FAKE_TUNNEL_MODE; }
  assert.ok(remote.ownDeviceIds().includes(first), 'the first key id was dropped (its row would ask to be allowed)');
  assert.ok(remote.ownDeviceIds().includes('old-opaque-id'));
});

test('kosmos#5422: a device id of a shape this version does not know is said so, not as a key that could not open', async () => {
  process.env.FAKE_TUNNEL_MODE = 'devkey devkey-k2';
  let r;
  try { r = await remote.signinStart('her@example.com'); } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(r.because, 'the tunnel program answered with a device id this version of Kosmos does not know');
});

test('kosmos#5422: a cancel while start asks the tunnel sends no start', async () => {
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    const p = remote.signinStart('her@example.com');
    remote.signinCancel();
    assert.equal((await p).because, 'the sign-in was cancelled');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.ok(!recorded().some((c) => c[0] === 'signin' && c[1] === 'start'), 'a cancelled start went out');
});

test('kosmos#5422: an older tunnel (no device-id verb) signs in on the opaque id, as before', async () => {
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  assert.equal((await remote.signinStart('her@example.com')).ok, true);
  const start = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  assert.ok(recorded().some((c) => c[0] === 'signin' && c[1] === 'device-id'), 'precondition: the tunnel was asked (and refused, exit 2)');
  assert.equal(start[start.indexOf('--device-id') + 1], 'old-opaque-id');
  assert.ok(!start.includes('--device-key'), 'a key file was passed to a tunnel that cannot use it');
  assert.equal(remote.read().device_id, 'old-opaque-id', 'the stored id changed');
});

test('kosmos#5422: after a key, an older tunnel uses the opaque id, never the key id without its key', async () => {
  const KEYED = 'k1.' + 'B'.repeat(32);
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: KEYED, past_device_ids: ['old-opaque-id'] }));
  assert.equal((await remote.signinStart('her@example.com')).ok, true);
  const start = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  assert.equal(start[start.indexOf('--device-id') + 1], 'old-opaque-id', 'a k1 id went out without its proof');
  // The opaque id is the one in use again; the key id stays this computer's own.
  assert.equal(remote.read().device_id, 'old-opaque-id');
  assert.deepEqual(remote.read().past_device_ids, [KEYED]);
  // CONTROL: with no opaque id kept, a new one is made and the key id stays where it is.
  remote.resetForTests(); fs.rmSync(RECORD, { force: true });
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: KEYED }));
  await remote.signinStart('her@example.com');
  const again = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  const made = again[again.indexOf('--device-id') + 1];
  assert.match(made, /^[A-Za-z0-9_-]{1,128}$/);
  assert.equal(remote.read().device_id, made);
  assert.deepEqual(remote.read().past_device_ids, [KEYED]);
});

test('kosmos#5422: a k1 device id is a device the Mac can see and allow; only exactly that shape', async () => {
  const KEYED = 'k1.' + 'C'.repeat(32);
  for (const bad of ['k1.' + 'C'.repeat(31), 'k1.' + 'C'.repeat(33), 'k1..' + 'C'.repeat(31), '../evil', 'k2.' + 'C'.repeat(32)]) {
    assert.match((await remote.deviceAllow(bad)).because || '', /not a device we know/, 'accepted ' + bad);
  }
  assert.notEqual((await remote.deviceAllow(KEYED)).because, 'that is not a device we know', 'refused a k1 id');
});

test('kosmos#5422: after the move to a key, neither of this computer\'s ids asks to be allowed; a keyed browser does', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'old-opaque-id' }));
  process.env.FAKE_TUNNEL_MODE = 'devkey';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const reg = await remote.signinRegister('keymac');
    assert.equal(reg.ok, true, reg.because);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  const self = remote.read().device_id;
  assert.match(self, /^k1\./, 'precondition: this computer signed in with its key');
  const browser = 'k1.' + 'D'.repeat(32);
  const dir = nodePath.join(DATA_ROOT, 'remote');
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [
    { device_id: self, name: 'This Mac (Kosmos app)', first_seen: 1756000000, code: 'W6-M4' },
    { device_id: 'old-opaque-id', name: 'This Mac (Kosmos app)', first_seen: 1755000000, code: 'W6-M5' },
    { device_id: browser, name: 'Mac · Safari', first_seen: 1756000100, code: 'VR-D6' },
  ] }));
  assert.deepEqual(remote.pendingDevices().devices.map((d) => d.device_id), [browser]);
  remote.setOn(false);
});

test('signinDeviceId replaces a stored id that fails the shape check rather than trusting it', async () => {
  // A garbage device_id survived in remote.json somehow (hand-edit, corruption).
  fs.writeFileSync(remote.FILE, JSON.stringify({ device_id: 'has spaces and / slashes' }));
  await remote.signinStart('her@example.com');
  const call = recorded().find((c) => c[0] === 'signin' && c[1] === 'start');
  const id = call[call.indexOf('--device-id') + 1];
  assert.notEqual(id, 'has spaces and / slashes', 'a malformed stored device id was trusted');
  assert.match(id, /^[A-Za-z0-9_-]{1,128}$/, 'the replacement device id has the wrong shape');
});

test('register survives a child that exits before reading the token off stdin (the EPIPE path)', async () => {
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');   // session held
  // The fake exits early on this name without reading stdin; the engine must
  // surface the failure, not crash on the broken pipe.
  const r = await remote.signinRegister('earlyexit');
  assert.equal(r.ok, false);
  assert.match(r.because, /try again|500/);
  // The session is NOT consumed by a failed register, so a retry is possible.
  const retry = await remote.signinRegister('hers');
  assert.equal(retry.ok, true, retry.because);
});

test('#3827: a Sign out while register is in flight never switches Kosmos+ on', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    remote.setOn(false);
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    await registerSent();
    remote.signinCancel();
    const late = await racing;
    assert.equal(late.ok, false, 'a register cancelled mid-flight reported success');
    assert.equal(remote.read().on, false, 'Sign out during register left Kosmos+ switched on');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#3827: Forget waits for a register in flight, retires it once, and leaves nothing registered', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    await registerSent();
    const got = await remote.forget();
    const reg = await racing;
    assert.equal(reg.ok, false, 'the register reported signed in while the Mac was being forgotten');
    assert.match(reg.because, /cancelled/);
    assert.equal(got.retired, true, 'Forget did not retire the Mac the register made: ' + got.because);
    assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'the Mac was retired more (or less) than once');
    assert.equal(remote.enrolled(), false, 'a register finishing after Forget left the Mac registered');
    assert.equal(remote.read().on, false);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#3827: a register that hangs cannot hang Forget: both are bounded', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  process.env.FAKE_REGISTER_MS = '15000';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    const t0 = Date.now();
    await registerSent();
    await remote.forget();
    assert.ok(Date.now() - t0 < 8000, 'Forget waited out a hung register (' + (Date.now() - t0) + 'ms)');
    const late = await racing;
    assert.equal(late.ok, false, 'a register killed by its bound reported success');
    assert.equal(remote.enrolled(), false);
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_REGISTER_MS;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a register killed after writing the key and id (mid-certificate) is still retired by Forget', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  // kosmos#9574 (Mona Lisa): the one test that still lets the bound kill a HUNG register (plain partial-register, which
  // hangs after its write); the others make the half identity with partial-register-now and skip the wait.
  process.env.FAKE_TUNNEL_MODE = 'partial-register';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const killed = await remote.signinRegister('hers');
    assert.equal(killed.ok, false, 'fixture: the register was killed by its bound');
    assert.equal(killed.timedOut, true, 'the bound did not end the hung register: ' + JSON.stringify(killed));
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    assert.equal(remote.enrolled(), false, 'fixture: no certificate, so not enrolled');
    fs.rmSync(RECORD, { force: true });
    const got = await remote.forget();
    assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'a Mac with a key and id at the coordinator was not retired');
    assert.ok(got.retired, 'Forget did not report the retire: ' + got.because);
    assert.equal(got.because, null, 'a successful retire of a half-registered Mac was reported as: ' + got.because);
    assert.equal(got.address, 'hers.kosmos.invalid', 'Forget did not say which address it retired');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a second register while one is in flight is refused, and so is a sign-in during Forget', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const first = remote.signinRegister('hers');
    const second = await remote.signinRegister('hers');
    assert.equal(second.ok, false, 'a second register ran beside the first');
    assert.match(second.because, /still signing in/);
    // Nor a fresh sign-in: the register still out would clear its session.
    const fresh = await remote.signinStart('her@example.com');
    assert.equal(fresh.ok, false, 'a new sign-in started while a register was still out');
    assert.match(fresh.because, /still signing in/);
    const forgetting = remote.forget();                 // waits for `first`
    const during = await remote.signinStart('her@example.com');
    assert.equal(during.ok, false, 'a sign-in started while this computer was being forgotten');
    // Both are true here; the Forget is what the person just asked for.
    assert.match(during.because, /being forgotten/);
    await first;
    await forgetting;
    assert.equal(remote.enrolled(), false);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#3827: when the switch cannot be saved, the Mac is still registered and the switch honestly says off', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  fs.mkdirSync(nodePath.dirname(remote.FILE), { recursive: true });
  /* #4308: write() now saves through a temporary file with a UNIQUE name (FILE.<pid>.<random>.tmp), so a directory
     planted at FILE + '.tmp' no longer blocks it. Fail the save where it now happens: opening a temporary file for
     remote.json. Every other file keeps opening normally. */
  const realOpen = fs.openSync;
  fs.openSync = function (p, ...rest) {
    if (typeof p === 'string' && p.startsWith(remote.FILE + '.') && p.endsWith('.tmp')) {
      const err = new Error('EACCES: simulated, the settings folder refuses writes'); err.code = 'EACCES'; throw err;
    }
    return realOpen.call(this, p, ...rest);
  };
  try {
    const logged = [];
    const realWrite = process.stderr.write;
    process.stderr.write = function (chunk, ...rest) { logged.push(String(chunk)); return realWrite.call(this, chunk, ...rest); };
    let done;
    try { done = await remote.signinRegister('hers'); } finally { process.stderr.write = realWrite; }
    assert.equal(done.ok, true, 'the Mac IS registered; the sign-in did not fail: ' + done.because);
    assert.equal(remote.read().on, false, 'fixture: the switch really is off');
    assert.ok(logged.some((l) => /could not switch Kosmos\+ on/.test(l)), 'a failed switch save was not logged');
  } finally { fs.openSync = realOpen; }
});

test('#3827: two Forgets at once retire the Mac once and both get the same answer', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, true, 'fixture: registered ' + reg.because);
  fs.rmSync(RECORD, { force: true });
  const [a, b] = await Promise.all([remote.forget(), remote.forget()]);
  assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'two Forgets retired the Mac twice');
  assert.deepEqual(a, b, 'the second Forget got a different answer');
  assert.equal(remote.enrolled(), false);
});

test('#3827: a retire that hangs cannot hang Forget', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, true, 'fixture: registered ' + reg.because);
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    const t0 = Date.now();
    const got = await remote.forget();
    assert.ok(Date.now() - t0 < 8000, 'Forget waited out a hung retire (' + (Date.now() - t0) + 'ms)');
    assert.equal(got.retired, false, 'a retire killed by its bound was reported as done');
    // kosmos#6389: a retire with no answer removed nothing, so the key that can still sign it stays.
    assert.equal(got.kept, true, 'a timed-out retire wiped the only key that can free the name: ' + JSON.stringify(got));
    assert.equal(remote.enrolled(), true, 'the key went with a retire that got no answer');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#6389: Remove with no network keeps the key and says not removed yet, and Remove again retires and wipes it', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  // The identity's own notes, and a fresh standing stamp: a kept Remove keeps the first and sets the second back.
  const seeded = { ...JSON.parse(fs.readFileSync(remote.FILE, 'utf8')), vouched: { 'dev-keep': { at: 1 } }, standing_at: Date.now() };
  fs.writeFileSync(remote.FILE, JSON.stringify(seeded));
  assert.equal(remote.read().on, true, 'fixture: the switch was on before Remove');
  process.env.FAKE_TUNNEL_MODE = 'retire-down';
  try {
    fs.rmSync(RECORD, { force: true });
    const got = await remote.forget();
    assert.equal(got.ok, false, 'an unreachable retire was answered as done');
    assert.equal(got.kept, true);
    assert.equal(got.retired, false);
    assert.match(got.because, /not removed yet/, got.because);
    assert.match(got.because, /could not be reached/, got.because);
    assert.doesNotMatch(got.because, /forgotten here|may still show/, 'a kept computer was described as forgotten: ' + got.because);
    assert.equal(got.address, 'hers.kosmos.invalid', 'the kept answer did not say which address');
    assert.equal(remote.enrolled(), true, 'the key was wiped although Kosmos+ never heard the retire');
    assert.equal(remote.read().on, false, 'a computer the person asked to remove came back on');
    assert.ok(remote.read().vouched['dev-keep'], 'a kept identity lost its "on this computer" notes');
    assert.equal(remote.read().forget_kept, got.because, 'a reload would not know this Remove was kept');
    // The off is a flip the account must hear about: the stamp is set back past the off cadence, so the next poll asks.
    assert.ok(Date.now() - remote.read().standing_at > 12 * 60 * 60 * 1000, 'the switch-off was never queued to be told: ' + remote.read().standing_at);
    assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'fixture: one retire was tried');
    // The network back: Remove again signs the retire with the kept key, and only then wipes it.
    delete process.env.FAKE_TUNNEL_MODE;
    fs.rmSync(RECORD, { force: true });
    const again = await remote.forget();
    assert.equal(again.ok, true);
    assert.equal(again.retired, true, 'the retry did not retire: ' + again.because);
    assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'the retry did not sign a retire');
    assert.equal(remote.enrolled(), false, 'the key survived a retire that worked');
    assert.equal(remote.read().forget_kept, '', 'a Remove that finished still says it was kept');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
  }
});

test('#6389: switching back on clears the kept note, and switching off does not', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'retire-down';
  try {
    assert.equal((await remote.forget()).kept, true, 'fixture: kept');
    assert.equal(remote.setOn(false).ok, true);
    assert.notEqual(remote.read().forget_kept, '', 'switching off (still paused) cleared the kept note');
    assert.equal(remote.setOn(true).ok, true);
    assert.equal(remote.read().forget_kept, '', 'switched back on, the kept note stayed');
    // The note is cleared where the file is written (any { on: true }), so only a write that switches on clears it.
    const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8'));
    fs.writeFileSync(remote.FILE, JSON.stringify({ ...f, on: false, forget_kept: 'kept earlier' }));
    remote.setRelay('127.0.0.1:9444');   // a write that does not switch on
    assert.equal(remote.read().forget_kept, 'kept earlier', 'a write that does not switch on cleared the note');
  } finally { delete process.env.FAKE_TUNNEL_MODE; remote.setOn(false); }
});

test('#6389: a kept Remove on a damaged remote.json repairs the file and still keeps the key', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  fs.writeFileSync(remote.FILE, '{"on": true, "relay": "rel');
  assert.equal(remote.read().ok, false, 'fixture: the file is damaged');
  process.env.FAKE_TUNNEL_MODE = 'retire-down';
  try {
    const got = await remote.forget();
    assert.equal(got.kept, true, 'a damaged file turned a kept Remove into something else: ' + JSON.stringify(got));
    assert.equal(remote.enrolled(), true, 'the key went with a retire that got no answer');
    const after = remote.read();
    assert.notEqual(after.ok, false, 'the kept path left remote.json damaged');
    assert.equal(after.on, false);
    assert.deepEqual(after.vouched, {});
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#6389: Remove from this computer only from a second tab, during a plain Remove that is kept, still wipes', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'slow-retire,retire-down';
  try {
    const plain = remote.forget();
    const anyway = remote.forget({ anyway: true });
    const [a, b] = await Promise.all([plain, anyway]);
    assert.equal(a.kept, true, 'fixture: the plain Remove was kept');
    assert.notEqual(b.kept, true, 'the second tab\'s anyway was answered with the first tab\'s kept');
    assert.equal(b.ok, true);
    assert.equal(remote.enrolled(), false, 'anyway from a second tab left the key');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#6389: Remove from this computer only (anyway) wipes the key after a retire with no answer, and says what is left', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'retire-5xx';
  try {
    fs.rmSync(RECORD, { force: true });
    const got = await remote.forget({ anyway: true });
    assert.equal(got.ok, true);
    assert.notEqual(got.kept, true, 'anyway was ignored');
    assert.equal(got.retired, false);
    assert.equal(recorded().filter((c) => c[0] === 'retire').length, 1, 'anyway skipped the retire; it is still tried first');
    assert.match(got.because, /may still show on your account page/, got.because);
    assert.equal(remote.enrolled(), false, 'anyway kept the key');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#6389: a retire Kosmos+ refused outright is final: Remove wipes the key, never "try again" forever', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  // A 401 on the retire route for a reason other than "already retired" (#6390's control): definite, and not gone yet.
  process.env.FAKE_TUNNEL_MODE = 'retire-401-other';
  try {
    const got = await remote.forget();
    assert.equal(got.ok, true);
    assert.notEqual(got.kept, true, 'a definite refusal was kept for a retry that can never work');
    assert.equal(got.retired, false);
    assert.equal(remote.enrolled(), false, 'a key Kosmos+ refused was kept');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

/* kosmos-relay#614: a Forget that wipes the key while the computer stays on the account notes the computer for the
   community sweep, which clears its agents' owner links. Read from the file the sweep reads. */
const ownerUnlinkNoted = () => {
  try { return JSON.parse(fs.readFileSync(require('./communitysend')._paths.ownerUnlinkFile(), 'utf8')); } catch { return {}; }
};
async function registeredFor614(mode) {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  fs.rmSync(require('./communitysend')._paths.ownerUnlinkFile(), { force: true });
  // The fake tunnel names a computer mac-<name>; the coordinator's ids are 32 lowercase hex (util::new_id), which is
  // what the site's clear takes. Write one, as a real register would have.
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  fs.writeFileSync(nodePath.join(dir, 'mac_id'), require('node:crypto').randomBytes(16).toString('hex'));
  const mac = remote.macIdHere();
  assert.match(String(mac), /^[0-9a-f]{32}$/, 'fixture: a computer id of the coordinator\'s shape');
  process.env.FAKE_TUNNEL_MODE = mode;
  return mac;
}

test('kosmos-relay#614: Remove from this computer only, after a retire with no answer, notes the computer for clearing', async () => {
  const mac = await registeredFor614('retire-5xx');
  try {
    const got = await remote.forget({ anyway: true });
    assert.equal(got.retired, false, 'fixture: not retired');
    assert.equal(remote.enrolled(), false, 'fixture: the key went');
    assert.deepEqual(Object.keys(ownerUnlinkNoted()), [mac], 'the computer was not noted');
    assert.doesNotMatch(got.because, /community/, 'no agent was linked, so nothing is said about the community');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('kosmos-relay#614: a retire refused for good notes the computer too', async () => {
  const mac = await registeredFor614('retire-401-other');
  try {
    const got = await remote.forget();
    assert.equal(got.retired, false, 'fixture: refused');
    assert.deepEqual(Object.keys(ownerUnlinkNoted()), [mac]);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('kosmos-relay#614 CONTROL: a retired computer, and a kept Remove, note nothing', async () => {
  await registeredFor614('retire-down');
  try {
    assert.equal((await remote.forget()).kept, true, 'fixture: kept');
    assert.deepEqual(ownerUnlinkNoted(), {}, 'a kept Remove (the key is still here) noted the computer');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  const got = await remote.forget();   // the fake tunnel retires it now
  assert.equal(got.retired, true, 'fixture: retired');
  assert.deepEqual(ownerUnlinkNoted(), {}, 'a retired computer was noted: owner-live already ends its links');
});

test('kosmos-relay#614: with an agent linked through this computer, the answer says its agents leave the owner page', async () => {
  const mac = await registeredFor614('retire-5xx');
  try {
    const cs = require('./communitysend');
    const keysFile = cs._paths.keysFile();
    fs.mkdirSync(nodePath.dirname(keysFile), { recursive: true });
    fs.writeFileSync(keysFile, JSON.stringify({ ava: { name: 'ava', apiKey: 'k', token: 't', ownerLinked: mac + ':0123456789abcdef' } }));
    const got = await remote.forget({ anyway: true });
    assert.match(got.because, /Its agents leave the page of your agents' community posts once Kosmos can reach the community/, got.because);
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    fs.rmSync(require('./communitysend')._paths.keysFile(), { force: true });   // no stray agent for later tests
  }
});

test('#3827: the older Settings setup is refused while a register is in flight', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const racing = remote.signinRegister('hers');
    const setup = await remote.setupComplete('123456', 'other');
    assert.equal(setup.ok, false, 'the Settings setup wrote the state dir beside an in-flight register');
    assert.match(setup.because, /still signing in/);
    await racing;
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#3827: a register after one cut off mid-certificate retires the half identity first, with no dead end', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const killed = await remote.signinRegister('hers');
    assert.equal(killed.ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    delete process.env.FAKE_TUNNEL_MODE;
    fs.rmSync(RECORD, { force: true });
    const again = await remote.signinRegister('hers');
    assert.equal(again.ok, true, 'the retry hit a dead end: ' + again.because);
    const calls = recorded().map((c) => (c[0] === 'signin' ? 'signin ' + c[1] : c[0]));
    assert.ok(calls.indexOf('retire') >= 0 && calls.indexOf('retire') < calls.indexOf('signin register'), 'the half identity was not retired before the new register: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('#3827: every sign-in step is refused while a register is out', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const racing = remote.signinRegister('hers');
    for (const [label, step] of [
      ['verify', () => remote.signinVerify('her@example.com', '111111')],
      ['second', () => remote.signinSecond('123456')],
      ['enrol', () => remote.signinEnrol('totp')],
      ['confirm', () => remote.signinConfirmEnrol('123456')],
    ]) {
      const r = await step();
      assert.equal(r.ok, false, label + ' ran while a register was out');
      assert.match(r.because, /still signing in/, label);
    }
    await racing;
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#3827: every sign-in step and the Settings setup are refused while a Forget is running', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, true, 'fixture: registered ' + reg.because);
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();   // no register out: only the forgetting branch can refuse
    for (const [label, step] of [
      ['start', () => remote.signinStart('her@example.com')],
      ['verify', () => remote.signinVerify('her@example.com', '111111')],
      ['second', () => remote.signinSecond('123456')],
      ['enrol', () => remote.signinEnrol('totp')],
      ['confirm', () => remote.signinConfirmEnrol('123456')],
      ['register', () => remote.signinRegister('hers')],
      ['setup', () => remote.setupComplete('123456', 'other')],
    ]) {
      const r = await step();
      assert.equal(r.ok, false, label + ' ran while this computer was being forgotten');
      assert.match(r.because, /being forgotten/, label);
    }
    await forgetting;
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a half identity whose retire gets no answer is kept, the register waits, and a retry retires it', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  const logged = [];
  const orig = process.stderr.write;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const killed = await remote.signinRegister('hers');
    assert.equal(killed.ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine. The retire stays at 1.5 s for the hung retire below, whose timeout
    // is what this arm tests; the retry after it gets 20 s (#6140), since that retire must answer.
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '1500';
    process.env.FAKE_TUNNEL_MODE = 'hung-retire';
    fs.rmSync(RECORD, { force: true });
    process.stderr.write = function (chunk, ...rest) { logged.push(String(chunk)); return orig.call(this, chunk, ...rest); };
    const again = await remote.signinRegister('hers');
    process.stderr.write = orig;
    assert.equal(again.ok, false, 'a register ran after a retire that got no answer');
    assert.match(again.because, /could not be removed.*try again/, again.because);
    assert.ok(!recorded().some((c) => c[0] === 'signin' && c[1] === 'register'), 'the register ran beside a kept half identity');
    assert.ok(logged.some((l) => /could not be retired/.test(l)), 'the failed retire was silent: ' + JSON.stringify(logged));
    // The key was kept, so a retry (the network back) retires it and registers.
    delete process.env.FAKE_TUNNEL_MODE;
    process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140: the retry's retire must answer (1.5 s was only for the hung one)
    fs.rmSync(RECORD, { force: true });
    const retry = await remote.signinRegister('hers');
    assert.equal(retry.ok, true, 'the retry hit a dead end: ' + retry.because);
    const calls = recorded().map((c) => (c[0] === 'signin' ? 'signin ' + c[1] : c[0]));
    assert.ok(calls.indexOf('retire') >= 0 && calls.indexOf('retire') < calls.indexOf('signin register'), 'the kept half identity was not retired on the retry: ' + JSON.stringify(calls));
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('#3827: after Kosmos+ refused to retire a half identity, its "already in use on this account" says it may be this computer\'s own', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  const orig = process.stderr.write;
  const halfThen = async (mode) => {
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
    const killed = await remote.signinRegister('hers');
    assert.equal(killed.ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    process.env.FAKE_TUNNEL_MODE = mode;
    return remote.signinRegister('hers');
  };
  try {
    process.stderr.write = () => true;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const stranded = await halfThen('retire-401-other,register-409');
    assert.equal(stranded.ok, false, 'fixture: the coordinator still holds the name');
    assert.match(stranded.because, /earlier sign-in on this computer/, 'a stranded attempt read as another Mac: ' + stranded.because);
    assert.doesNotMatch(stranded.because, /already signed in|said no/, 'the coordinator\'s sentence (false here) was kept: ' + stranded.because);
    assert.doesNotMatch(stranded.because, /\.\./, 'doubled punctuation: ' + stranded.because);
    // #4645: the same answer in the wording the coordinator can move to reads the same.
    const strandedNew = await halfThen('retire-401-other,register-409-computer');
    assert.equal(strandedNew.ok, false, 'fixture (computer wording): the coordinator still holds the name');
    assert.match(strandedNew.because, /earlier sign-in on this computer/, '"a computer on this account" read as another computer: ' + strandedNew.because);
    assert.doesNotMatch(strandedNew.because, /already signed in|said no/, 'the coordinator\'s sentence (false here) was kept: ' + strandedNew.because);
    // A definite refusal is final, not "try again": with the name free, it registers.
    // Each arm below ends set up at "hers"; start the next from a forgotten Mac.
    const fresh = async () => {
      process.env.FAKE_TUNNEL_MODE = '';
      await remote.forget();
      await remote.signinStart('her@example.com');
      await remote.signinVerify('her@example.com', '111111');
    };
    const refusedThenFree = await halfThen('retire-401-other');
    assert.equal(refusedThenFree.ok, true, 'a definite refusal became a dead end: ' + refusedThenFree.because);
    // Unreachable and a server error are kept for a retry.
    for (const mode of ['retire-down', 'retire-5xx', 'retire-429', 'retire-502html']) {
      await fresh();
      const kept = await halfThen(mode);
      assert.equal(kept.ok, false, mode + ': registered over a half identity that could still be retired');
      assert.match(kept.because, /try again/, mode);
      process.env.FAKE_TUNNEL_MODE = '';
      assert.equal((await remote.signinRegister('hers')).ok, true, mode + ': the retry did not clear it');
    }
    await fresh();
    // A half identity that WAS retired: the same answer is left as it is.
    const retired = await halfThen('register-409');
    assert.doesNotMatch(retired.because, /earlier sign-in on this computer/, 'a 409 after a working retire was blamed on this computer');
    /* kosmos#6390: an earlier sign-in already removed on the account page (refused as retired: both wordings, both tunnel prefixes, both line ends) is
       cleared, not stranded: a "name in use" after it is left as the coordinator said it, and the log says it was
       removed already, never "until it is removed there". Control: the stranded arms above use another final refusal. */
    for (const mode of ['retire-already', 'retire-refused', 'retire-win-already', 'retire-mac-now']) {
      await fresh();
      const said = [];
      process.stderr.write = (c) => { said.push(String(c)); return true; };
      const gone = await halfThen(mode + ',register-409');
      process.stderr.write = () => true;
      assert.equal(gone.ok, false, mode + ': fixture, the name is held');
      assert.doesNotMatch(gone.because, /earlier sign-in on this computer/, mode + ': an earlier sign-in already removed was blamed: ' + gone.because);
      assert.ok(said.some((l) => /already removed from your Kosmos\+ account; cleared here/.test(l)), mode + ': ' + JSON.stringify(said));
      assert.ok(!said.some((l) => /until it is removed there/.test(l)), mode + ': told to remove it there: ' + JSON.stringify(said));
    }
    // Review 1: lines that only look like the retired answer (a gateway's, a 403, another route) stay stranded, as in Forget.
    for (const mode of ['retire-gateway-retired', 'retire-403-retired', 'retire-401-route']) {
      await fresh();
      const look = await halfThen(mode + ',register-409');
      assert.match(look.because, /earlier sign-in on this computer/, mode + ': read as already removed: ' + look.because);
    }
    await fresh();
    // Another account's name after a refused retire: not this computer's doing.
    const other = await halfThen('retire-401-other,register-taken');
    assert.doesNotMatch(other.because, /earlier sign-in on this computer/, 'another account\'s name was blamed on this computer');
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('#3827: the Settings setup also retires a half identity before it registers', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const killed = await remote.signinRegister('hers');
    assert.equal(killed.ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    delete process.env.FAKE_TUNNEL_MODE;
    await remote.setupStart('her@example.com');
    fs.rmSync(RECORD, { force: true });
    const done = await remote.setupComplete('123456', 'hers');
    assert.equal(done.ok, true, 'the Settings setup hit a dead end: ' + done.because);
    const calls = recorded().map((c) => (c[0] === 'setup' || c[0] === 'signin' ? c[0] + ' ' + c[1] : c[0]));
    assert.ok(calls.indexOf('retire') >= 0 && calls.indexOf('retire') < calls.indexOf('setup complete'), 'the half identity was not retired before the Settings setup: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('#3827: Kosmos+ cannot be turned on while this computer is being forgotten', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('hers');
  assert.equal(reg.ok, true, 'fixture: registered ' + reg.because);
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();
    const on = remote.setOn(true);
    assert.equal(on.ok, false, 'Kosmos+ was switched on in the middle of a Forget');
    assert.match(on.because, /being forgotten/);
    await forgetting;
    assert.equal(remote.read().on, false, 'the switch is on after the Forget');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a Try again after a register the page gave up on is answered, not sent back to the code steps', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const first = remote.signinRegister('hers');
    const early = await remote.signinRegister('hers');
    assert.match(early.because, /still signing in/, 'fixture: the first is still out');
    assert.equal((await first).ok, true, 'fixture: the late register succeeded');
    const late = await remote.signinRegister('hers');
    assert.equal(late.ok, true, 'a Try again after a late success hit: ' + late.because);
    assert.equal(late.data && late.data.alreadySetUp, true);
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
  }
});

test('#3827: a Forget during a Settings setup ends it cancelled, not "set up"', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  try {
    await remote.setupStart('her@example.com');
    fs.rmSync(RECORD, { force: true });
    const setting = remote.setupComplete('123456', 'hers');
    await setupSent();
    const forgetting = remote.forget();
    const r = await setting;
    assert.equal(r.ok, false, 'the Settings page was told it is set up while the Mac was being forgotten');
    assert.match(r.because, /cancelled/);
    await forgetting;
    assert.equal(remote.enrolled(), false, 'the Mac is still set up after the Forget');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
  }
});

test('#3827: turning Kosmos+ on, or changing the relay, is refused while a register is still out', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const racing = remote.signinRegister('hers');
    const on = remote.setOn(true);
    assert.equal(on.ok, false, 'Kosmos+ was switched on beside a register still out');
    assert.match(on.because, /still signing in/);
    const relay = remote.setRelay('127.0.0.1:9555');
    assert.equal(relay.ok, false, 'the relay was changed beside a register still out');
    assert.equal(remote.setOn(false).ok, true, 'turning off must never wait');
    const done = await racing;
    assert.equal(done.ok, true, 'fixture: the register succeeded');
    assert.equal(remote.read().on, false, 'the register switched Kosmos+ back on after the person turned it off');
    assert.equal(done.data.switchedOn, false, 'the answer said connecting about a switch that is off');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
  }
});

test('#3827: the relay cannot be changed while this computer is being forgotten', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();
    const relay = remote.setRelay('127.0.0.1:9555');
    assert.equal(relay.ok, false, 'the relay was changed (and the tunnel started) in the middle of a Forget');
    assert.match(relay.because, /being forgotten/);
    await forgetting;
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setRelay('');
  }
});

test('#3827: a Sign out during a register leaves Kosmos+ off even when it was on before the sign-in', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  try {
    assert.equal(remote.setOn(true).ok, true, 'fixture: switched on before signing in');
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    await registerSent();
    remote.signinCancel();
    const late = await racing;
    assert.match(late.because, /cancelled/);
    assert.equal(remote.read().on, false, 'the Mac would come online on the next ensure tick after a Sign out');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
  }
});

test('#3827: Forget switches off before it waits on the retire, and a retire has its own shorter bound', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  assert.equal(remote.read().on, true, 'fixture: on after sign-in');
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '6000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '800';
  try {
    const t0 = Date.now();
    const forgetting = remote.forget();
    await new Promise((r) => setImmediate(r));
    assert.equal(remote.read().on, false, 'the switch was still on during the retire wait (the ensure tick would restart the tunnel)');
    await forgetting;
    assert.ok(Date.now() - t0 < 4000, 'the retire waited out the register bound (' + (Date.now() - t0) + 'ms)');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS;
    delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: after a Sign out, a stale Try again at the same name does not switch Kosmos+ back on', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  remote.signinCancel();
  remote.setOn(false);
  const stale = await remote.signinRegister('hers');
  assert.equal(stale.ok, false, 'a Try again with no session undid the Sign out');
  assert.equal(remote.read().on, false, 'the switch came back on');
  assert.match(stale.because, /already signed in as hers\.kosmos\.invalid; turn Kosmos. on/, 'a set-up Mac was sent back to the code steps: ' + stale.because);
});

test('#3827: the Settings setup gets the same stranded-name answer', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  const orig = process.stderr.write;
  try {
    process.stderr.write = () => true;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    await remote.setupStart('her@example.com');
    process.env.FAKE_TUNNEL_MODE = 'retire-401-other,setup-409';
    const r = await remote.setupComplete('123456', 'hers');
    assert.equal(r.ok, false, 'fixture: the name is still held');
    assert.match(r.because, /The name hers may be held by an earlier sign-in on this computer/, r.because);
    assert.doesNotMatch(r.because, /nothing more to do/, 'the setup sentence (false here) was kept');
    // #4645: the same in the wording the coordinator can move to, from the same stranded start.
    process.env.FAKE_TUNNEL_MODE = '';
    await remote.forget();
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture (computer wording): the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140: said here, not left over
    await remote.setupStart('her@example.com');
    process.env.FAKE_TUNNEL_MODE = 'retire-401-other,setup-409-computer';
    const rNew = await remote.setupComplete('123456', 'hers');
    assert.match(rNew.because, /The name hers may be held by an earlier sign-in on this computer/, rNew.because);
    // kosmos#6390 review 1: an earlier attempt already removed on the account page is cleared here too, and the
    // coordinator's own sentence is kept.
    process.env.FAKE_TUNNEL_MODE = '';
    await remote.forget();
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture (removed): the register died after writing the half identity');
    assert.ok(halfHere(), HALF_MSG);
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    await remote.setupStart('her@example.com');
    process.env.FAKE_TUNNEL_MODE = 'retire-already,setup-409';
    const said = [];
    process.stderr.write = (c) => { said.push(String(c)); return true; };
    const rGone = await remote.setupComplete('123456', 'hers');
    process.stderr.write = () => true;
    assert.equal(rGone.ok, false, 'fixture (removed): the name is held');
    assert.doesNotMatch(rGone.because, /earlier sign-in on this computer/, 'an attempt already removed was blamed: ' + rGone.because);
    // Review 2: the coordinator's own sentence is what is kept, and the log says it was removed already.
    assert.match(rGone.because, /already in use by a (?:Mac|computer) on this account/i, rGone.because);
    assert.ok(said.some((l) => /already removed from your Kosmos\+ account; cleared here/.test(l)), JSON.stringify(said));
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
  }
});

test('#3827: a Sign out lands on a register killed after it wrote the identity: the switch still goes off', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'write-then-hang';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    assert.equal(remote.setOn(true).ok, true, 'fixture: switched on before signing in');
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    await registerSent();
    remote.signinCancel();
    const late = await racing;
    assert.match(late.because, /cancelled/);
    assert.equal(remote.enrolled(), true, 'fixture: the killed register left a full identity');
    assert.equal(remote.read().on, false, 'a register reported failed but set up left the switch on: the ensure tick would bring it online');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    await remote.forget();
  }
});

test('#3827: a set-up Mac missing only its address file is not treated as half registered', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  fs.rmSync(nodePath.join(dir, 'address'), { force: true });
  assert.ok(fs.existsSync(nodePath.join(dir, 'tls.crt')), 'fixture: the certificate is still there');
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers');
  assert.ok(!recorded().some((c) => c[0] === 'retire'), 'a Mac with its certificate was retired as half registered');
  await remote.forget();
});

/* kosmos#4737: a computer registered while it waits for the older computer's Allow holds its identity and the
   tunnel's `held` mark, and no certificate yet. It is set up, and a sign-in on it never retires it. The
   control is the same folder without the mark: a register cut off before its certificate, which IS retired. */
async function heldShaped(withMark, withoutAddress = false) {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  for (const f of ['tls.crt', 'tls.key']) fs.rmSync(nodePath.join(dir, f), { force: true });
  if (withMark) fs.writeFileSync(nodePath.join(dir, 'held'), 'hers\n');
  if (withoutAddress) fs.rmSync(nodePath.join(dir, 'address'), { force: true });
  assert.ok(fs.existsSync(nodePath.join(dir, 'mac_id')), 'fixture: the identity is there');
  return dir;
}

test('#4737: a computer waiting to be allowed is set up and a sign-in on it does not retire it', async () => {
  await heldShaped(true);
  assert.equal(remote.enrolled(), true, 'a waiting computer (identity + held, no certificate) read as not set up: its tunnel never starts');
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  // A DIFFERENT name: the same name takes the #1010 "already set up" path and never reaches clearHalfIdentity() (review 1).
  await remote.signinRegister('hers-too');
  assert.ok(!recorded().some((c) => c[0] === 'retire'), 'a computer waiting to be allowed was retired as half registered');
  await remote.forget();
});

/* kosmos#4737 review 2: the one shape halfRegistered()'s own held clause decides. With its address the folder is enrolled()
   and the clause is never read; without it, the mark alone keeps the folder from being retired (as #3827 keeps a missing
   address beside a certificate). The control is the same folder without the mark, which IS retired. */
test('#4737: a waiting computer missing only its address file is not retired', async () => {
  await heldShaped(true, true);
  assert.equal(remote.enrolled(), false, 'fixture: without its address the folder is not enrolled, so the clause is what decides');
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers-too');
  assert.ok(!recorded().some((c) => c[0] === 'retire'), 'a waiting computer missing its address file was retired');
  await remote.forget();
});

test('#4737 control: the same folder, no address and no mark, is retired', async () => {
  await heldShaped(false, true);
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers-too');
  assert.ok(recorded().some((c) => c[0] === 'retire'), 'control: a key and id with no certificate, address or mark was not retired');
  await remote.forget();
});

test('#4737 control: the same folder without the held mark is half registered and is retired', async () => {
  await heldShaped(false);
  assert.equal(remote.enrolled(), false, 'fixture: no certificate and no mark is not set up');
  fs.rmSync(RECORD, { force: true });
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers-too');
  assert.ok(recorded().some((c) => c[0] === 'retire'), 'a register cut off before its certificate was not retired: the control cannot tell the two apart');
  await remote.forget();
});

test('#3827: device verbs and a second-factor reset wait while this computer is being forgotten', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();
    for (const [label, step] of [
      ['allow', () => remote.deviceAllow('dev-1', 'iPhone')],
      ['deny', () => remote.deviceDeny('dev-1')],
      ['remove', () => remote.deviceRemove('dev-1')],
      ['second reset', () => remote.secondReset()],
    ]) {
      const r = await step();
      assert.equal(r.ok, false, label + ' signed with a key being forgotten');
      assert.match(r.because, /being forgotten/, label);
    }
    await forgetting;
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a tunnel restart while a register is out does not start a tunnel on the half-written identity', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered and on');
  remote.ensure(4600);
  const pid = remote.currentChildPid();
  assert.ok(pid, 'fixture: a registered, switched-on Mac runs a tunnel');
  process.env.FAKE_TUNNEL_MODE = 'slow-register';
  process.env.FAKE_REGISTER_MS = '4000';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('theirs');   // writes the new key, id and address, then waits on the certificate
    await registerSent();
    process.kill(pid, 'SIGTERM');                      // the tunnel dies; its restart comes in ~1s, mid-register
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(remote.currentChildPid(), null, 'a tunnel was started on the new key with the old certificate');
    assert.equal((await racing).ok, true, 'fixture: the register finished');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_REGISTER_MS;
    remote.setOn(false);
    await remote.forget();
  }
});
test('#3827: the Settings setup also keeps a half identity whose retire got no answer', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  const orig = process.stderr.write;
  try {
    process.stderr.write = () => true;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    // Only the kill needs the short bound; a register expected to succeed gets room
    // on a loaded machine, and so does a retire that must answer (#6140: at 1.5 s it
    // timed out under full-suite load, and a timed-out retire keeps the half identity).
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000'; process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '20000';   // #6140
    await remote.setupStart('her@example.com');
    process.env.FAKE_TUNNEL_MODE = 'retire-502html';
    fs.rmSync(RECORD, { force: true });
    const r = await remote.setupComplete('123456', 'hers');
    assert.equal(r.ok, false, 'the Settings setup ran over a half identity that could still be retired');
    assert.match(r.because, /answered 502/, 'the kept answer should name the real reason, not "</html>": ' + r.because);
    assert.ok(!recorded().some((c) => c[0] === 'setup' && c[1] === 'complete'), 'setup complete ran beside a kept half identity');
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a Settings setup in flight blocks the in-app register, turning on and the device verbs', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  try {
    await remote.setupStart('her@example.com');
    const setting = remote.setupComplete('123456', 'hers');
    await remote.signinStart('her@example.com').catch(() => null);
    for (const [label, step] of [
      ['register', () => remote.signinRegister('theirs')],
      ['on', () => remote.setOn(true)],
      ['relay', () => remote.setRelay('127.0.0.1:9555')],
      ['allow', () => remote.deviceAllow('dev-1', 'iPhone')],
      ['second reset', () => remote.secondReset()],
    ]) {
      const r = await step();
      assert.equal(r.ok, false, label + ' ran beside a Settings setup still out');
      assert.match(r.because, /still signing in/, label);
    }
    assert.equal((await setting).ok, true, 'fixture: the Settings setup finished');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a Sign out during the half-identity retire means the register is never sent', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = KILL_BOUND_MS;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    process.env.FAKE_TUNNEL_MODE = 'partial-register-now';
    assert.equal((await remote.signinRegister('hers')).ok, false, 'fixture: the register died after writing the half identity (partial-register-now)');
    assert.ok(halfHere(), HALF_MSG);
    process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000';
    process.env.FAKE_TUNNEL_MODE = 'slow-retire';
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('hers');
    await new Promise((r) => setTimeout(r, 300));
    remote.signinCancel();
    const late = await racing;
    assert.match(late.because, /cancelled/);
    assert.ok(recorded().some((c) => c[0] === 'retire'), 'fixture: the retire ran');
    assert.ok(!recorded().some((c) => c[0] === 'signin' && c[1] === 'register'), 'a register was sent after the person signed out');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a Forget whose retire meets a gateway error page says why in one readable line', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'retire-502html';
  try {
    const got = await remote.forget();
    assert.equal(got.retired, false);
    assert.equal(got.kept, true, 'kosmos#6389: a gateway error is "not now", so the key is kept');
    assert.match(got.because, /Kosmos\+ answered 502 for \/v1\/mac\/retire/, got.because);
    assert.doesNotMatch(got.because, /<\/?html|Error:/, 'the answer carried the raw page: ' + got.because);
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
});

test('#6390: a Forget whose retire is refused because the computer was already removed counts as retired', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  // Both wordings of the coordinator's answer ("this computer was retired", and the older "this Mac was retired"), under
  // both tunnel prefixes and both line ends (retire-win-already, and retire-mac-now: today's line on every platform).
  for (const mode of ['retire-already', 'retire-refused', 'retire-win-already', 'retire-mac-now']) {
    if (mode !== 'retire-already') {
      await remote.signinStart('her@example.com');
      await remote.signinVerify('her@example.com', '111111');
      assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered again (' + mode + ')');
    }
    process.env.FAKE_TUNNEL_MODE = mode;
    try {
      const got = await remote.forget();
      assert.equal(got.retired, true, mode + ': a computer already removed on the account page read as not retired');
      assert.equal(got.because, null, mode + ': the person was told the account could not be updated: ' + got.because);
    } finally { delete process.env.FAKE_TUNNEL_MODE; }
  }
  // CONTROLS: a refusal missing one part of the match is still a failure, said as one: a 401 on the retire route for
  // another reason (the sentence), the retired sentence under another status (the status) or for another route (the
  // route) or under a gateway's prefix (the prefix), and a plain 429 (none of it).
  for (const mode of ['retire-401-other', 'retire-403-retired', 'retire-401-route', 'retire-gateway-retired', 'retire-429']) {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered again (' + mode + ')');
    process.env.FAKE_TUNNEL_MODE = mode;
    try {
      const got = await remote.forget();
      assert.equal(got.retired, false, mode + ' read as retired');
      // kosmos#6389: a 429 is "not now": the key is kept and the person is told it is not removed yet. The rest are final.
      if (mode === 'retire-429') { assert.equal(got.kept, true, mode + ': kept for a retry'); assert.match(got.because, /not removed yet/, mode + ': ' + got.because); }
      else assert.match(got.because, /could not be updated/, mode + ': ' + got.because);
    } finally { delete process.env.FAKE_TUNNEL_MODE; }
  }
});

test('#3827: a Sign out during a register that then fails leaves a Mac that was on, on', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered and on');
  process.env.FAKE_TUNNEL_MODE = 'slow-fail';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('other');
    await registerSent();
    remote.signinCancel();
    const late = await racing;
    assert.match(late.because, /cancelled/);
    assert.equal(remote.read().on, true, 'a register that changed nothing switched a working Mac off');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: the tunnel answer is its last JSON line, and only that line', () => {
  const pick = (said) => { const got = remote.lastJsonLine(said); return got ? got.value : null; };
  assert.deepEqual(pick('certificate for hers.x written to /s/tls.crt (key stayed here)\n{"stage":"registered"}\n'), { stage: 'registered' }, 'a certificate line before the JSON');
  assert.deepEqual(pick('{"stage":"registered","kept_certificate":true}'), { stage: 'registered', kept_certificate: true }, 'JSON only (a kept certificate)');
  assert.deepEqual(pick('\u001b[33mWARN\u001b[0m could not record mac_last_signed\n{"status":200,"body":{}}\n'), { status: 200, body: {} }, 'a tracing line on stdout before the JSON');
  assert.deepEqual(pick('{"stage":"registered"}\r\n'), { stage: 'registered' }, 'CRLF');
  assert.equal(pick(''), null, 'empty stdout is no answer');
  assert.equal(pick('certificate for x written'), null, 'no JSON line is no answer');
  assert.equal(pick('{"old":true}\n{not json'), null, 'a last line that does not parse is unreadable, never the older object');
  assert.equal(pick('{\n  "stage": "registered"\n}'), null, 'pretty-printed JSON is not read line by line into something else');
});

test('#3827: a register whose answer is JSON only (the kept-certificate shape) is read as signed in too', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const r = await remote.signinRegister('kept');
  assert.equal(r.ok, true, r.because);
  assert.equal(r.data.address, 'kept.kosmos.invalid');
  remote.setOn(false);
});

test('#3827: a signed request whose tunnel logs a line before its answer is still read', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  const r = await remote.macRequest('POST', '/v1/mac/standing', {});   // the real tunnel refuses GET
  assert.equal(r.ok, true, 'a log line on stdout made a signed request unreadable: ' + r.because);
  assert.deepEqual(r.data, { standing: 'good' });
  remote.setOn(false);
});

test('#3827: a fresh register whose tunnel prints its certificate line first is still read as signed in, and switches Kosmos+ on', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(false);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const r = await remote.signinRegister('hers');
  assert.equal(r.ok, true, 'a real first sign-in read as a failure: ' + r.because);
  assert.equal(r.data.address, 'hers.kosmos.invalid');
  assert.equal(remote.read().on, true, 'signed in, but Kosmos+ was not switched on (the #3827 symptom)');
  remote.setOn(false);
});

test('#3838: the token VALUE reaches the tunnel in no argument and no environment variable, only its path', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const SECRET = 'tok3838secretvalue';
  const tokenFile = nodePath.join(DATA_ROOT, 'board.token');
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.writeFileSync(tokenFile, SECRET + '\n', { mode: 0o600 });
  fs.rmSync(RECORD + '.run-env', { force: true });
  fs.rmSync(RECORD + '.run-env-hits', { force: true });
  fs.writeFileSync(RECORD + '.probe', SECRET);
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    await remote.signinRegister('hers');
    remote.setOn(true);
    remote.ensure(4600);
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    assert.equal(fs.readFileSync(RECORD + '.run-env', 'utf8'), tokenFile, 'fixture: the tunnel was told the real token file');
    const leaked = JSON.parse(fs.readFileSync(RECORD + '.run-env-hits', 'utf8'));
    assert.deepEqual(leaked, [], 'the token value is in the tunnel environment under ' + leaked.join(', '));
    const run = recorded().find((c) => c[0] === 'run');
    assert.ok(!run.some((x) => String(x).includes(SECRET)), 'the token value is on the tunnel argv');
  } finally {
    remote.setOn(false);
    fs.rmSync(tokenFile, { force: true });
    fs.rmSync(RECORD + '.probe', { force: true });
    fs.rmSync(RECORD + '.run-env-hits', { force: true });
  }
});

test('#3838: a KOSMOS_BOARD_TOKEN_FILE inherited from the launcher never reaches the tunnel when no file is found', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  fs.rmSync(RECORD + '.run-env', { force: true });
  const boardauth = require('./boardauth');
  const real = boardauth.enforcedTokenPath;
  boardauth.enforcedTokenPath = () => { throw new Error('no data root'); };
  const had = process.env.KOSMOS_BOARD_TOKEN_FILE;
  process.env.KOSMOS_BOARD_TOKEN_FILE = '/stale/from/the/launcher/board.token';
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    await remote.signinRegister('hers');
    remote.setOn(true);
    remote.ensure(4600);
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    assert.equal(fs.readFileSync(RECORD + '.run-env', 'utf8'), '(unset)',
      'a stale inherited token file reached the tunnel');
  } finally {
    boardauth.enforcedTokenPath = real;
    if (had === undefined) delete process.env.KOSMOS_BOARD_TOKEN_FILE; else process.env.KOSMOS_BOARD_TOKEN_FILE = had;
    remote.setOn(false);
  }
});

test('#3838: the tunnel is told the file the board ENFORCES (enforcedTokenPath), not merely the primary path', async () => {
  // In this sandbox both would answer the same path, so the wiring is proved by
  // making them differ: whatever enforcedTokenPath answers is what the tunnel gets.
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  fs.rmSync(RECORD + '.run-env', { force: true });
  const boardauth = require('./boardauth');
  const real = boardauth.enforcedTokenPath;
  const legacyOnly = nodePath.join(SANDBOX, 'legacy-leaf', 'board.token');
  boardauth.enforcedTokenPath = () => legacyOnly;
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    await remote.signinRegister('hers');
    remote.setOn(true);
    remote.ensure(4600);
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    assert.equal(fs.readFileSync(RECORD + '.run-env', 'utf8'), legacyOnly,
      'the tunnel was told the primary path, not the file the board enforces (a legacy-only token)');
  } finally {
    boardauth.enforcedTokenPath = real;
    remote.setOn(false);
  }
});

test('#3838: the tunnel is told where the board token file is, by environment, never argv', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  fs.rmSync(RECORD + '.run-env', { force: true });   // nothing from an earlier start
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  await remote.signinRegister('hers');
  remote.setOn(true);
  remote.ensure(4600);
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const envPath = fs.readFileSync(RECORD + '.run-env', 'utf8');
  // A literal path, not tokenPath(): the file the board writes its token to.
  assert.equal(envPath, nodePath.join(DATA_ROOT, 'board.token'), 'the tunnel was not told the board token file');
  const run = recorded().find((c) => c[0] === 'run');
  assert.ok(run, 'fixture: run reached the binary');
  assert.ok(!run.includes('--board-token-file'), 'the path went on argv, which an older bundled tunnel would refuse');
  assert.ok(!run.some((a) => String(a).includes('board.token')), 'the token file went on argv under some spelling: ' + JSON.stringify(run));
  remote.setOn(false);
});

test('#3827: a device verb hanging on a dead network cannot hang Forget', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '4000';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '800';
  try {
    const allowing = remote.deviceAllow('dev-1', 'iPhone');   // out before the Forget, on a dead network
    const t0 = Date.now();
    /* kosmos#10401: seen once on Windows at 4887 ms. Say, on a failure, which wait it was: when the device call
       settled and with what (its own 800 ms timer, the 4000 ms hang run out, or a throw), the longest delay of a
       50 ms tick beyond its 50 ms (the event loop held, so every timer fired late), and which tunnel calls Forget
       made (review 1: when the device call settled on time, this names what else Forget spent the time on). */
    let allowSettled = null;
    let allowSaid = 'no result';
    allowing.then((r) => {
      allowSettled = Date.now() - t0;
      allowSaid = r ? (r.because || (r.ok ? 'answered' : 'refused')) : 'no result';
    }, (e) => { allowSettled = Date.now() - t0; allowSaid = 'threw: ' + (e && e.message); });
    // Each tunnel call with when it appeared in the record (read on the tick below). The device call's own line is
    // left out wherever it lands: its child is spawned before this, but may write its line after (review 2).
    const callsBefore = recorded().length;
    const seen = [];
    let unreadable = false;   // recorded() answers [] for a file it cannot parse: never shown as "no calls" (review 3)
    const note = () => {
      const all = recorded();
      if (all.length < callsBefore + seen.length) unreadable = true;
      while (callsBefore + seen.length < all.length) {
        const c = all[callsBefore + seen.length];
        seen.push({ what: Array.isArray(c) ? c.slice(0, 2).join(' ') : '?', at: Date.now() - t0 });
      }
    };
    let lastTick = Date.now();
    let longestGap = 0;
    const ticker = setInterval(() => { const now = Date.now(); longestGap = Math.max(longestGap, now - lastTick); lastTick = now; note(); }, 50);
    try {
      await remote.forget();
    } finally {
      clearInterval(ticker);
    }
    const took = Date.now() - t0;
    const lateTick = Math.max(longestGap, Date.now() - lastTick) - 50;
    note();
    const calls = seen.filter((c) => c.what !== 'devices allow').map((c) => c.what + ' by ' + c.at + 'ms').join(', ');
    assert.ok(took < 3000, 'Forget waited out a hung device call (' + took + 'ms; the device call settled at '
      + (allowSettled === null ? 'not yet' : allowSettled + 'ms (' + allowSaid + ')')
      + '; the longest wait between ticks beyond their 50 ms: ' + lateTick + 'ms; other tunnel calls, seen by: '
      + (calls || (unreadable ? 'the record could not be read' : 'none')) + ')');
    await allowing;   // let the hung call finish inside this test
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: a rename that fails after writing its new id is retired on the next try, and no tunnel runs on the mix', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  remote.ensure(4600);
  assert.ok(remote.currentChildPid(), 'fixture: a tunnel runs');
  const orig = process.stderr.write;
  try {
    process.stderr.write = () => true;
    process.env.FAKE_TUNNEL_MODE = 'write-then-fail';
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const failed = await remote.signinRegister('theirs');
    assert.equal(failed.ok, false, 'fixture: the certificate step failed');
    assert.equal(remote.currentChildPid(), null, 'a tunnel kept running beside a new id and the old certificate');
    assert.ok(!fs.existsSync(nodePath.join(dir, 'tls.crt')), 'the old certificate was left beside the new id');
    delete process.env.FAKE_TUNNEL_MODE;
    fs.rmSync(RECORD, { force: true });
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const again = await remote.signinRegister('theirs');
    assert.equal(again.ok, true, again.because);
    assert.notEqual(again.data && again.data.alreadySetUp, true, 'the retry was answered by the shortcut over the mixed identity');
    const calls = recorded().map((c) => (c[0] === 'signin' ? 'signin ' + c[1] : c[0]));
    assert.ok(calls.indexOf('retire') >= 0 && calls.indexOf('retire') < calls.indexOf('signin register'), 'the failed new id was not retired first: ' + JSON.stringify(calls));
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a signed call on a dead network is ended by its own bound', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '4000';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '800';
  try {
    const t0 = Date.now();
    const r = await remote.deviceAllow('dev-1', 'iPhone');
    assert.equal(r.ok, false);
    assert.ok(Date.now() - t0 < 3000, 'a hung signed call was not ended by its bound (' + (Date.now() - t0) + 'ms)');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
    await remote.forget();
  }
});

test('#3827: Forget lets a signed call already out finish before it retires', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '700';
  try {
    fs.rmSync(RECORD, { force: true });
    const allowing = remote.deviceAllow('dev-1', 'iPhone');
    await new Promise((r) => setTimeout(r, 100));
    await remote.forget();
    await allowing;
    const calls = recorded().map((c) => c[0]);
    assert.ok(calls.indexOf('devices-done') >= 0 && calls.indexOf('devices-done') < calls.indexOf('retire'), 'Forget retired while a signed call was still out: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
  }
});

test('#3827: a successful rename replaces the running tunnel with one on the new identity', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  remote.ensure(4600);
  const before = remote.currentChildPid();
  assert.ok(before, 'fixture: a tunnel runs');
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    assert.equal((await remote.signinRegister('theirs')).ok, true, 'fixture: renamed');
    const after = remote.currentChildPid();
    assert.ok(after, 'no tunnel after the rename');
    assert.notEqual(after, before, 'the tunnel from the old identity kept running after the rename');
  } finally {
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a standing answer about an identity replaced while it was out is not written onto the new one', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  remote.fedSetStanding('');
  try {
    await remote.refreshStandingIfStale({ ttlMs: 0, now: Date.now() + 1, fetcher: async () => {
      fs.writeFileSync(nodePath.join(dir, 'mac_id'), 'mac-someone-else');   // a Forget and a new sign-in meanwhile
      return 'good';
    } });
    assert.equal(remote.read().standing, '', 'the old identity\'s standing was written onto the new one');
  } finally {
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: Forget lets a signed mac-request already out finish before it retires', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-macreq';
  process.env.FAKE_DEVICE_HANG_MS = '700';
  try {
    fs.rmSync(RECORD, { force: true });
    const asking = remote.macRequest('POST', '/v1/mac/standing', {});
    await new Promise((r) => setTimeout(r, 100));
    await remote.forget();
    await asking;
    const calls = recorded().map((c) => c[0]);
    assert.ok(calls.indexOf('macreq-done') >= 0 && calls.indexOf('macreq-done') < calls.indexOf('retire'), 'Forget retired while a mac-request was still out: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
  }
});

test('#4277: a sign-in over a half-registered Mac lets its key-only report already out finish before the retire', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  // Half-registered: the key and id stay, the enrolment files go.
  for (const f of ['address', 'tls.crt', 'tls.key']) fs.rmSync(nodePath.join(remote.stateDir(), f), { force: true });
  assert.equal(remote.enrolled(), false, 'fixture: not enrolled');
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  process.env.FAKE_TUNNEL_MODE = 'hung-macreq';
  process.env.FAKE_DEVICE_HANG_MS = '700';
  try {
    fs.rmSync(RECORD, { force: true });
    const asking = remote.macRequest('POST', remote.KEY_ONLY_ROUTE, { remote: {} }, { keyOnly: true });
    await new Promise((r) => setTimeout(r, 100));
    const reg = await remote.signinRegister('mine');
    await asking;
    const calls = recorded().map((c) => c[0]);
    assert.ok(calls.includes('retire'), 'fixture: the half identity was never retired: ' + JSON.stringify(calls) + ' ' + JSON.stringify(reg));
    assert.ok(calls.indexOf('macreq-done') >= 0 && calls.indexOf('macreq-done') < calls.indexOf('retire'), 'the register retired and wiped while a key-only report was still out: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: Forget lets a hosted-assistant call already out finish before it retires', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-assistant';
  process.env.FAKE_DEVICE_HANG_MS = '700';
  try {
    fs.rmSync(RECORD, { force: true });
    const asking = remote.assistantChat({ message: 'hi' });
    await new Promise((r) => setTimeout(r, 100));
    await remote.forget();
    await asking;
    const calls = recorded().map((c) => c[0]);
    assert.ok(calls.indexOf('assistant-done') >= 0 && calls.indexOf('assistant-done') < calls.indexOf('retire'), 'Forget retired while an assistant call was still out: ' + JSON.stringify(calls));
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.FAKE_DEVICE_HANG_MS;
  }
});

test('#3827: a Sign out during a rename that then fails leaves no new id beside the old certificate', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const dir = process.env.AGENT_WORKFORCE_TUNNEL_STATE || nodePath.join(DATA_ROOT, 'remote');
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  const orig = process.stderr.write;
  try {
    process.stderr.write = () => true;
    process.env.FAKE_TUNNEL_MODE = 'slow-write-then-fail';
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    fs.rmSync(RECORD, { force: true });
    const racing = remote.signinRegister('theirs');
    await registerSent();
    remote.signinCancel();
    assert.match((await racing).because, /cancelled/);
    assert.ok(!fs.existsSync(nodePath.join(dir, 'tls.crt')), 'the old certificate was left beside the new id after a Sign out');
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(true);
    remote.ensure(4600);
    assert.equal(remote.currentChildPid(), null, 'a tunnel started on the new id and the old certificate');
  } finally {
    process.stderr.write = orig;
    delete process.env.FAKE_TUNNEL_MODE;
    remote.setOn(false);
    await remote.forget();
  }
});

test('#3827: a signed mac-request is refused while this computer is being forgotten', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();
    const r = await remote.macRequest('POST', '/v1/mac/standing', {});
    assert.equal(r.ok, false, 'a mac-request signed with a key being retired');
    assert.match(r.because, /being forgotten/);
    await forgetting;
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

test('#3827: the hosted assistant is refused while this computer is being forgotten', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('hers')).ok, true, 'fixture: registered');
  process.env.FAKE_TUNNEL_MODE = 'hung-retire';
  process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS = '20000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '1500';
  try {
    const forgetting = remote.forget();
    const r = await remote.assistantChat({ message: 'hi' });
    assert.equal(r.ok, false, 'the assistant signed with a key being retired');
    assert.match(r.because, /being forgotten/);
    await forgetting;
  } finally {
    delete process.env.FAKE_TUNNEL_MODE;
    delete process.env.AGENT_WORKFORCE_REGISTER_TIMEOUT_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
});

/* #4610 (Josh, 2026-09-29 12:50, a brand-new Kosmos+ account in the Mac app): "This computer (Kosmos app)" asked him
   to approve it, and the new account was shown an older request. */
test('#4610 this Mac\'s own in-app sign-in is never listed as a request; another device still is (CONTROL)', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('selfmac');
  assert.equal(reg.ok, true, reg.because);
  const self = remote.read().device_id;
  assert.ok(self, 'the sign-in minted no device id, so the arm below measures nothing');
  const dir = nodePath.join(DATA_ROOT, 'remote');
  fs.writeFileSync(nodePath.join(dir, 'pending.json'), JSON.stringify({ devices: [
    { device_id: self, name: 'Josh Mac (Kosmos app)', first_seen: 1756000000, code: 'W6-M4' },
    { device_id: 'dev-safari', name: 'Mac · Safari', first_seen: 1756000100, code: 'VR-D6' },
  ] }));
  const got = remote.pendingDevices();
  assert.deepEqual(got.devices.map((d) => d.device_id), ['dev-safari'], 'this Mac asked to approve itself');
  remote.setOn(false);
});

test('#4610 a new identity drops the old account\'s pending snapshot; the same identity keeps it (CONTROL)', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const pend = () => nodePath.join(DATA_ROOT, 'remote', 'pending.json');
  const plant = () => fs.writeFileSync(pend(), JSON.stringify({ devices: [{ device_id: 'dev-old', name: 'Old account phone', first_seen: 1756000000, code: 'K7-3M' }] }));
  const signIn = async (name, code) => { await remote.signinStart('her@example.com'); await remote.signinVerify('her@example.com', code); return remote.signinRegister(name); };
  assert.equal((await signIn('olduser', '111111')).ok, true);
  plant();
  assert.equal(remote.pendingDevices().devices.length, 1, 'CONTROL: the planted snapshot reads before any change');
  /* The same name is the same identity (the fake keeps mac-<name>): nothing is dropped. */
  assert.equal((await signIn('olduser', '111111')).ok, true);
  assert.ok(fs.existsSync(pend()), 'a re-register of the SAME identity threw away a live snapshot');
  /* A different name is a new identity at the coordinator: the old snapshot goes. */
  const before = fs.readFileSync(nodePath.join(DATA_ROOT, 'remote', 'mac_id'), 'utf8');
  assert.equal((await signIn('newuser', '111111')).ok, true);
  assert.notEqual(fs.readFileSync(nodePath.join(DATA_ROOT, 'remote', 'mac_id'), 'utf8'), before, 'the fake did not change identity, so the arm measures nothing');
  assert.ok(!fs.existsSync(pend()) || !JSON.parse(fs.readFileSync(pend(), 'utf8')).devices.some((d) => d.device_id === 'dev-old'),
    'the new account was still shown the old account\'s request');
  remote.setOn(false);
});

test('#4610 Josh\'s ruling: a sign-in grants THIS Mac\'s own device at once, by the id this board minted; no other device is granted', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const allows = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);
  const already = allows().length;
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister('grantmac');
  assert.equal(reg.ok, true, reg.because);
  const self = remote.read().device_id;
  assert.ok(self, 'no device id was minted, so there is nothing to grant');
  await until(() => allows().length > already, 'the automatic Allow for this Mac\'s own sign-in');
  assert.deepEqual(allows().slice(already), [self], 'the grant went to something other than this Mac\'s own minted id');
  /* The stranger case is proven through the supervisor tick, the one path that grants from a snapshot (round 2:
     an arm here that only READ the snapshot could not fail). */
  remote.setOn(false);
});

test('#4610 reading pending never spawns, even while this Mac\'s own sign-in is still listed (the retry lives in ensure)', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('readmac')).ok, true);
  const self = remote.read().device_id;
  /* Round 3: wait for the sign-in's own grant to be recorded, not a fixed time (a loaded runner flaked). */
  await until(() => recorded().some((a) => a[0] === 'devices' && a[1] === 'allow' && a.includes(self)), 'the sign-in\'s own grant to run');
  await new Promise((r) => setImmediate(r));
  /* Clear the once-a-minute throttle that grant just set, or a spawn from the read path would be blocked by the
     throttle and this test could not tell the two apart (measured: it passed with the read-path call put back). */
  remote.resetForTests();
  remote.setOn(true);
  const before = recorded().filter((a) => a[0] === 'devices').length;
  fs.writeFileSync(nodePath.join(DATA_ROOT, 'remote', 'pending.json'), JSON.stringify({ devices: [{ device_id: self, name: 'x', first_seen: 1756000000, code: 'W6-M4' }] }));
  for (let i = 0; i < 5; i += 1) remote.pendingDevices();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(recorded().filter((a) => a[0] === 'devices').length, before, 'reading pending spawned the tunnel program');
  remote.setOn(false);
});

test('#4610 a Mac whose own sign-in was never granted (signed in before this change) is granted by the supervisor tick', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4600);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('tickmac')).ok, true);
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const self = remote.read().device_id;
  const allows = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);
  await until(() => allows().includes(self), 'the sign-in\'s own grant');
  /* Round 2: no second register (its own grant raced the tick's). A reset alone stands for a Mac that signed in
     before this change and was never granted; only the tick can grant it now. */
  remote.resetForTests();
  remote.setOn(true);
  remote.ensure(4600);
  await until(() => remote.status().state === 'up', 'the tunnel to come back up');
  const before = allows().length;
  fs.writeFileSync(nodePath.join(DATA_ROOT, 'remote', 'pending.json'), JSON.stringify({ devices: [{ device_id: self, name: 'x', first_seen: 1756000000, code: 'W6-M4' }] }));
  remote.ensure(4600);
  await until(() => allows().length > before, 'the tick to grant this Mac\'s own sign-in');
  assert.deepEqual(allows().slice(before), [self]);
  remote.setOn(false);
});

test('#4610 round 1: through the supervisor tick, ONLY this Mac\'s own id is granted, never a stranger in the same snapshot', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4600);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  assert.equal((await remote.signinRegister('strangermac')).ok, true);
  await until(() => remote.status().state === 'up', 'the tunnel to come up');
  const self = remote.read().device_id;
  /* Round 3: wait for the sign-in's own grant to be recorded, not a fixed time (a loaded runner flaked). */
  await until(() => recorded().some((a) => a[0] === 'devices' && a[1] === 'allow' && a.includes(self)), 'the sign-in\'s own grant to run');
  await new Promise((r) => setImmediate(r));
  remote.resetForTests();                          // clear the throttle and the granted mark, as a later tick would find it
  remote.setOn(true);
  remote.ensure(4600);
  await until(() => remote.status().state === 'up', 'the tunnel to come back up');
  const allows = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);
  const before = allows().length;
  fs.writeFileSync(nodePath.join(DATA_ROOT, 'remote', 'pending.json'), JSON.stringify({ devices: [
    { device_id: 'dev-stranger', name: 'This computer (Kosmos app)', first_seen: 1756000000, code: 'AA-11' },
    { device_id: self, name: 'x', first_seen: 1756000100, code: 'W6-M4' },
  ] }));
  remote.ensure(4600);
  await until(() => allows().length > before, 'the tick to grant this Mac\'s own sign-in');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(allows().slice(before), [self], 'the tick granted something other than this Mac\'s own minted id');
  assert.deepEqual(remote.pendingDevices().devices.map((d) => d.device_id), ['dev-stranger'], 'the stranger was hidden');
  remote.setOn(false);
});

test('#4610 round 2: a grant still out when the identity changes cannot mark the next identity granted', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  remote.setOn(true);
  remote.ensure(4600);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '1500';
  try {
    assert.equal((await remote.signinRegister('epochmac')).ok, true);
    const self = remote.read().device_id;
    const allows = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);
    await until(() => allows().includes(self), 'the slow grant to start');
    remote.resetForTests();          // an identity change while that grant is still out (device_id survives, by design)
    remote.setOn(true);
    delete process.env.FAKE_TUNNEL_MODE;
    await until(() => recorded().some((a) => a[0] === 'devices-done'), 'the old grant to land after the change');
    remote.ensure(4600);
    await until(() => remote.status().state === 'up', 'the tunnel to come up');
    const before = allows().length;
    fs.writeFileSync(nodePath.join(DATA_ROOT, 'remote', 'pending.json'), JSON.stringify({ devices: [{ device_id: self, name: 'x', first_seen: 1756000000, code: 'W6-M4' }] }));
    remote.ensure(4600);
    await until(() => allows().length > before, 'the tick to grant it again: the old answer must not count for the new identity');
  } finally { delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_DEVICE_HANG_MS; remote.setOn(false); }
});

/* ---- kosmos#4756: a second computer signs in to a BOUGHT address (#4754 contract) ------------------ */
// The switch (/v1/meta) is a plain request, so a local server answers it; the list comes through the fake binary.
async function withMetaServer(meta, fn) {
  const http = require('node:http');
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization || null });
    if (req.url === '/v1/meta' && meta) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(meta)); return; }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"no"}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const was = process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
  process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'http://127.0.0.1:' + server.address().port + '/';
  try { return await fn(seen); } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR; else process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = was;
    server.closeAllConnections(); await new Promise((r) => server.close(r));
  }
}
const ADDR_ANSWER = RECORD + '.addresses';
const ADDR_TOKEN = RECORD + '.addresses-token';
const addressesArgv = () => fs.readFileSync(RECORD, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a[0] === 'signin' && a[1] === 'addresses');
const BOUGHT = { addresses: [
  { name: 'first', address: 'first.kosmos.invalid', state: 'in_use', computer: { name: 'first', last_seen: 1 } },
  { name: 'spare', address: 'spare.kosmos.invalid', state: 'free', computer: null },
  { name: 'paying', address: 'paying.kosmos.invalid', state: 'pending', computer: null },
  { name: 'Bad Name', address: 'bad.kosmos.invalid', state: 'free' },
  { name: 'other', address: 'notother.kosmos.invalid', state: 'free' },
  { name: 'weird', address: 'weird.kosmos.invalid', state: 'retired' },
], buy_url: 'https://login.kosmos.invalid/signin#add-computer', price: null };
async function signedIn() { remote.resetForTests(); await remote.signinStart('her@example.com'); await remote.signinVerify('her@example.com', '262626'); }

test('#4756: with bought addresses switched off, signinAddresses answers live:false and never reads the list', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  try {
    await signedIn();
    fs.writeFileSync(ADDR_ANSWER, JSON.stringify(BOUGHT));
    for (const meta of [{ bought_addresses: false }, { build: 'x' }]) {
      const before = addressesArgv().length;
      await withMetaServer(meta, async (seen) => {
        const r = await remote.signinAddresses();
        assert.deepEqual(r, { ok: true, because: null, data: { live: false } });
        assert.equal(addressesArgv().length, before, 'read the list with the switch off');
        assert.equal(seen.some((x) => x.url === '/v1/meta'), true, 'never asked /v1/meta; the zero above proves nothing');
        assert.equal(seen.some((x) => x.auth), false, 'the switch read carried a credential');
      });
    }
  } finally { remote.resetForTests(); }
});

test('#4756 review: a switch read that fails is not the switch off: the read fails, and the list is not asked', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  try {
    await signedIn();
    fs.writeFileSync(ADDR_ANSWER, JSON.stringify(BOUGHT));
    const before = addressesArgv().length;
    await withMetaServer(null, async (seen) => {   // /v1/meta answers 404
      const r = await remote.signinAddresses();
      assert.equal(r.ok, false, JSON.stringify(r));
      assert.match(r.because, /could not be reached to check for bought addresses/);
      assert.equal(seen.some((x) => x.url === '/v1/meta'), true, 'never asked /v1/meta; the failure above proves nothing');
    });
    const r2 = await remote.signinAddresses({ fetch: async () => { throw new Error('offline'); } });
    assert.equal(r2.ok, false, 'a switch read that threw read as off');
    assert.equal(addressesArgv().length, before, 'read the list with the switch unknown');
    assert.equal(await remote.fetchMetaFlag('bought_addresses', { fetch: async () => { throw new Error('offline'); } }), null, 'a caller that passes no unread still gets null');
  } finally { remote.resetForTests(); }
});

test('#4756: live, the list is read through the tunnel binary with the session on stdin (never argv), and rows pass only in their own shapes', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  try {
    remote.resetForTests();
    await withMetaServer({ bought_addresses: true }, async (seen) => {
      const none = await remote.signinAddresses();
      assert.equal(none.ok, false);
      assert.match(none.because, /finish the code steps first/);
      assert.equal(seen.length, 0, 'called the coordinator with no session');
      await remote.signinStart('her@example.com');
      await remote.signinVerify('her@example.com', '262626');
      fs.writeFileSync(ADDR_ANSWER, JSON.stringify(Object.assign({}, BOUGHT, { buy_url: 'javascript:alert(1)' })));
      fs.rmSync(ADDR_TOKEN, { force: true });
      const r = await remote.signinAddresses();
      assert.equal(r.ok, true, r.because);
      assert.equal(fs.readFileSync(ADDR_TOKEN, 'utf8'), 'kst1.session-owned', 'the session did not reach the binary on stdin');
      const argv = addressesArgv().pop();
      assert.ok(argv, 'the binary was not asked');
      assert.ok(!argv.join(' ').includes('kst1.session-owned'), 'the session token was on argv');
      assert.equal(seen.filter((x) => x.url !== '/v1/meta').length, 0, 'the list was fetched directly, not through the binary');
      assert.deepEqual(r.data.addresses, [
        { name: 'first', address: 'first.kosmos.invalid', state: 'in_use', first_free: false },
        { name: 'spare', address: 'spare.kosmos.invalid', state: 'free', first_free: false },
        { name: 'paying', address: 'paying.kosmos.invalid', state: 'pending', first_free: false },
      ], 'a row with a bad name, a mismatched address or an unknown state was passed through');
      assert.equal(r.data.buy_url, '', 'a buy link that is not https was passed to the page');
    });
  } finally { remote.resetForTests(); }
});

test('#6314: the price of one more computer reaches the page as Stripe says it, and only in an amount-per-period shape', async () => {
  process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES = '1';
  try {
    await signedIn();
    const read = async (price) => {
      fs.writeFileSync(ADDR_ANSWER, JSON.stringify(Object.assign({}, BOUGHT, price === undefined ? {} : { price })));
      const r = await remote.signinAddresses();
      assert.equal(r.ok, true, r.because);
      return r.data.price;
    };
    assert.equal(await read({ amount: 2000, currency: 'usd', interval: 'month', display: '$20/month' }), '$20/month');
    assert.equal(await read({ display: '$19.99/3 months' }), '$19.99/3 months');
    assert.equal(await read(null), '', 'Stripe unread (price null) must read as no figure');
    assert.equal(await read(undefined), '', 'an older coordinator with no price must read as no figure');
    assert.equal(await read({ display: '<b>$20</b>/month' }), '', 'markup in the price reached the page');
    assert.equal(await read({ display: 'free for now' }), '', 'words that are not an amount per period reached the page');
    assert.equal(await read({ display: 20 }), '', 'a number where the text belongs reached the page');
  } finally { delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES; remote.resetForTests(); }
});

test('#4756 review: first_free reaches the page, from the server field when sent, else only from bought_at null and grandfathered false', async () => {
  process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES = '1';
  const r = (name, extra) => Object.assign({ name, address: name + '.kosmos.invalid', state: 'in_use' }, extra);
  try {
    await signedIn();
    fs.writeFileSync(ADDR_ANSWER, JSON.stringify({ addresses: [
      r('unbought', { bought_at: null, grandfathered: false }),
      r('bought', { bought_at: 1790000000, grandfathered: false }),
      r('kept', { bought_at: null, grandfathered: true }),
      r('halfsaid', { bought_at: null }),
      r('unsaid', {}),
      r('serveryes', { bought_at: 1790000000, grandfathered: false, first_free: true }),
      r('serverno', { bought_at: null, grandfathered: false, first_free: false }),
      r('serverodd', { bought_at: 1790000000, grandfathered: false, first_free: 'yes' }),
    ] }));
    await withMetaServer({ bought_addresses: false }, async () => {
      const got = await remote.signinAddresses();
      assert.equal(got.ok, true, got.because);
      const seen = Object.fromEntries(got.data.addresses.map((x) => [x.name, x.first_free]));
      assert.deepEqual(seen, { unbought: true, bought: false, kept: false, halfsaid: false, unsaid: false, serveryes: true, serverno: false, serverodd: false });
      assert.equal(got.data.addresses.some((x) => 'bought_at' in x || 'grandfathered' in x), false, 'the raw fields were passed through beside first_free');
    });
  } finally { delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES; remote.resetForTests(); }
});

test('#4756 review: two callers of the same sign-in share one read of the list; the next call after it ends reads again', async () => {
  process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES = '1';
  try {
    await signedIn();
    fs.writeFileSync(ADDR_ANSWER, JSON.stringify(BOUGHT));
    const before = addressesArgv().length;
    const [one, two] = await Promise.all([remote.signinAddresses(), remote.signinAddresses()]);
    assert.equal(one.ok && two.ok, true, JSON.stringify([one, two]));
    assert.deepEqual(one, two, 'the second caller got a different answer from the shared read');
    assert.equal(addressesArgv().length - before, 1, 'two callers of one sign-in each ran the binary');
    await remote.signinAddresses();
    assert.equal(addressesArgv().length - before, 2, 'control: a call after the shared read ended did not read again');
  } finally { delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES; remote.resetForTests(); }
});

test('#4756 review: the switch read, the list read and the close grace together leave a second of the page timeout', () => {
  const page = fs.readFileSync(require('node:path').join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const m = /const PLUS_ASK_TIMEOUT_MS = (\d+);/.exec(page);
  assert.ok(m, 'PLUS_ASK_TIMEOUT_MS not found in web/index.html');
  assert.ok(remote.ADDR_META_MS + remote.ADDR_READ_MS + remote.SETUP_CLOSE_GRACE_MS + 1000 <= Number(m[1]),
    remote.ADDR_META_MS + ' + ' + remote.ADDR_READ_MS + ' + ' + remote.SETUP_CLOSE_GRACE_MS + ' leaves under a second of ' + m[1]);
});

test('#4756: AGENT_WORKFORCE_BOUGHT_ADDRESSES=1 turns it on without the coordinator; a refusal keeps its sentence; a list that is not a list gives no rows', async () => {
  process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES = '1';
  try {
    await signedIn();
    await withMetaServer({ bought_addresses: false }, async () => {
      fs.writeFileSync(ADDR_ANSWER, JSON.stringify(BOUGHT));
      const r = await remote.signinAddresses();
      assert.equal(r.ok, true, r.because);
      assert.equal(r.data.live, true);
      assert.equal(r.data.buy_url, 'https://login.kosmos.invalid/signin#add-computer');
      fs.writeFileSync(ADDR_ANSWER, 'ERR Kosmos+ said no (401): your sign-in has ended; start again from the email');
      const refused = await remote.signinAddresses();
      assert.equal(refused.ok, false);
      assert.match(refused.because, /your sign-in has ended; start again from the email/);
      fs.writeFileSync(ADDR_ANSWER, JSON.stringify({ addresses: 'first,spare' }));
      const odd = await remote.signinAddresses();
      assert.equal(odd.ok, true);
      assert.deepEqual(odd.data.addresses, []);
    });
  } finally { delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES; remote.resetForTests(); }
});

test('#4756: a sign-out during the switch read stops before the binary is asked', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  try {
    await signedIn();
    await withMetaServer({ bought_addresses: true }, async () => {
      const before = addressesArgv().length;
      const cancelDuring = (url, o) => { remote.signinCancel(); return fetch(url, o); };
      const r = await remote.signinAddresses({ fetch: cancelDuring });
      assert.equal(r.ok, false);
      assert.match(r.because, /sign-in ended/);
      assert.equal(addressesArgv().length, before, 'asked the binary with a session that had ended');
    });
  } finally { remote.resetForTests(); }
});

test('#4756: a computer already set up says which of the account\'s addresses it holds (this_name)', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  fs.writeFileSync(ADDR_ANSWER, JSON.stringify(BOUGHT));
  try {
    remote.resetForTests();
    await remote.setupStart('her@example.com');
    const set = await remote.setupComplete('123456', 'spare');
    assert.equal(set.ok, true, set.because);
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '262626');
    await withMetaServer({ bought_addresses: true }, async () => {
      const r = await remote.signinAddresses();
      assert.equal(r.ok, true, r.because);
      assert.equal(r.data.this_name, 'spare');
    });
    await remote.forget();
    // Control: after the forget nothing is set up here, so the same read names no address.
    await signedIn();
    await withMetaServer({ bought_addresses: true }, async () => {
      const r = await remote.signinAddresses();
      assert.equal(r.data.this_name, '', 'named an address for a computer that holds none');
    });
  } finally { remote.resetForTests(); }
});

test('#4756: a tunnel binary older than the verb reads as "update Kosmos", not clap\'s usage line', async () => {
  delete process.env.AGENT_WORKFORCE_BOUGHT_ADDRESSES;
  try {
    await signedIn();
    fs.writeFileSync(ADDR_ANSWER, 'OLDBIN');
    await withMetaServer({ bought_addresses: true }, async () => {
      const r = await remote.signinAddresses();
      assert.equal(r.ok, false);
      assert.equal(r.unsupported, true);
      assert.equal(r.because, 'this version of Kosmos cannot list your addresses yet; update Kosmos');
      assert.doesNotMatch(r.because, /--help/);
    });
  } finally { fs.writeFileSync(ADDR_ANSWER, JSON.stringify({ addresses: [] })); remote.resetForTests(); }
});

/* ---- kosmos#5628 (MDM slice 2b): a managed Mac sets up through the company's sign-in ---- */

test('kosmos#5628: the managed profile is read only when it plainly names a company', () => {
  // Review 2, decided: only the company is read; a CoordinatorURL in the profile steers nothing.
  remote.setManagedReaderForTests(() => ({ OrgSlug: 'acme', CoordinatorURL: 'https://elsewhere.example' }));
  assert.deepEqual(remote.managedOrg(), { orgSlug: 'acme' });
  for (const bad of [null, {}, { OrgSlug: 'Acme Corp' }, { OrgSlug: '../x' }, { OrgSlug: 7 }]) {
    remote.setManagedReaderForTests(() => bad);
    assert.equal(remote.managedOrg(), null, JSON.stringify(bad));
  }
  remote.setManagedReaderForTests(() => { throw new Error('unreadable'); });
  assert.equal(remote.managedOrg(), null, 'an unreadable profile is no profile');
});

test('kosmos#5628: the company setup keeps its secret in the engine and gives it to the binary only on stdin', async () => {
  const started = await remote.companyStart('ann@acme.test');
  assert.equal(started.ok, true, started.because);
  assert.equal(started.matchCode, 'K7-3M');
  assert.match(started.url, /^https:\/\/[^/]+\/v1\/sso\/begin\?/);
  assert.equal(JSON.stringify(started).includes('S3CRET'), false, 'the secret reached the page');
  const st = await remote.companyStatus();
  assert.deepEqual([st.ready, st.gone], [true, false]);
  assert.equal(fs.readFileSync(RECORD + '.stdin', 'utf8').trim(), 'S3CRET-only-in-the-engine', 'the secret was not on stdin');
  for (const call of recorded()) assert.equal(call.join(' ').includes('S3CRET'), false, 'the secret was on a command line: ' + call.join(' '));
  // Finishing sets this computer up through the same guarded run as the code setup.
  const done = await remote.companyComplete('Ann', '2026-09-28', '123456');
  assert.equal(done.ok, true, done.because);
  const complete = recorded().find((c) => c[0] === 'setup' && c[1] === 'complete');
  assert.deepEqual([complete[complete.indexOf('--sso-setup') + 1], complete.includes('--code')], ['setup-abc', false]);
  assert.equal(complete[complete.indexOf('--name') + 1], 'ann', 'the name is lowercased as the code setup does');
  assert.equal(complete.includes('--accept-terms=2026-09-28'), true, complete.join(' '));
  // Review 4: an account's second step reaches the binary; and set up means switched on (#3827), as the register does.
  assert.equal(complete.includes('--second=123456'), true, complete.join(' '));
  assert.equal(remote.read().on, true, 'a company setup left Kosmos+ switched off');
  assert.equal(fs.readFileSync(RECORD + '.stdin', 'utf8').trim(), 'S3CRET-only-in-the-engine');
  // Spent: a second finish has nothing to finish.
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/);
  // Review 1: the secret was on no command line, the finish's included.
  for (const call of recorded()) assert.equal(call.join(' ').includes('S3CRET'), false, 'the secret was on a command line: ' + call.join(' '));
});

test('kosmos#5628 review 1: one start at a time, a Forget leaves nothing to finish, and only an https address is opened', async () => {
  const [a, b] = await Promise.all([remote.companyStart('ann@acme.test'), remote.companyStart('ann@acme.test')]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(recorded().filter((c) => c[1] === 'company-start').length, 1, 'two starts ran the binary twice');
  await remote.forget();
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/, 'a Forget left the setup to finish');
  assert.equal((await remote.companyStatus()).gone, true);
  process.env.FAKE_TUNNEL_MODE = 'company-http-url';
  const bad = await remote.companyStart('ann@acme.test');
  assert.equal(bad.ok, false, 'a javascript: address reached the page');
});

test('kosmos#5628: status says retry on a failure and gone once the setup has ended; nothing to finish without a start', async () => {
  assert.deepEqual(await remote.companyStatus(), { ok: true, ready: false, gone: true });
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/);
  await remote.companyStart('ann@acme.test');
  process.env.FAKE_TUNNEL_MODE = 'company-fail';
  const st = await remote.companyStatus();
  assert.deepEqual([st.ready, st.gone, st.retry], [false, false, true], 'a failed ask read as gone');
  process.env.FAKE_TUNNEL_MODE = 'company-gone';
  assert.equal((await remote.companyStatus()).gone, true);
  assert.equal((await remote.companyStatus()).gone, true, 'gone stays gone');
  process.env.FAKE_TUNNEL_MODE = 'company-unavailable';
  const refused = await remote.companyStart('x@elsewhere.test');
  assert.equal(refused.ok, false);
  assert.match(refused.because, /company provider/);
});

test('kosmos#5628 review 2: a Forget during a start, a sign out before the finish, another address, another origin', async () => {
  // A Forget landing while the start is out: the start's answer is dropped and nothing can be finished.
  process.env.FAKE_TUNNEL_MODE = 'slow-company-start';
  const starting = remote.companyStart('ann@acme.test');
  // Another address while it runs is told to wait, never handed this one's setup.
  assert.match((await remote.companyStart('bob@acme.test')).because, /already starting/);
  await new Promise((r) => setTimeout(r, 300));
  await remote.forget();
  const started = await starting;
  assert.equal(started.ok, false, 'a start that finished after a Forget was kept');
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/);
  // A sign out between start and finish leaves nothing to finish.
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  remote.signinCancel();
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/, 'a sign out left the setup to finish');
  // An address on another origin is not relayed.
  process.env.FAKE_TUNNEL_MODE = 'company-other-origin';
  assert.equal((await remote.companyStart('ann@acme.test')).ok, false, 'another origin reached the page');
});

test('kosmos#5628 review 3: a status ask joins one in flight only for the same setup', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'slow-company-status';
  const slow = remote.companyStatus();   // setup A's ask, still out
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);   // start over: setup B
  await remote.companyStatus();   // B's own ask
  await slow;
  assert.equal(recorded().filter((c) => c[1] === 'company-status').length, 2, "the restart's poll joined the old setup's ask");
});

test('kosmos#5628 review 10: a reinstall recognised by the company setup changes nothing', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.equal((await remote.companyComplete('ann')).ok, true);
  remote.setOn(false);   // the reinstall's settings reset; its identity survived
  assert.equal(remote.read().on, false, 'CONTROL: switched off before the second finish');
  // Review 7: not approved in the browser: only "already set up", and nothing switches on (review 9: another account
  // is refused outright, tested below).
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  const unapproved = await remote.companyComplete('ann');
  assert.equal(unapproved.alreadySetUp, true);
  assert.equal(remote.read().email, 'ann@acme.test', 'an unproven address was recorded');
  assert.equal(remote.read().on, false, 'an unapproved setup switched Kosmos+ on');
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.equal((await remote.companyStatus()).ready, true);   // approved
  const again = await remote.companyComplete('ann');
  assert.equal(again.alreadySetUp, true, JSON.stringify(again));
  assert.equal(remote.read().on, false, 'a recognised reinstall switched Kosmos+ on (the board cannot prove the owner)');
});

test('kosmos#5628 review 6: an older tunnel says update, and an Off pressed while the finish runs stands', async () => {
  process.env.FAKE_TUNNEL_MODE = 'company-old';
  const old = await remote.companyStart('ann@acme.test');
  assert.deepEqual([old.ok, old.unsupported], [false, true]);
  assert.match(old.because, /update Kosmos/);
  // A setup started on a newer tunnel, whose status then meets an older one: gone, with why, not retry forever.
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-old';
  const st = await remote.companyStatus();
  assert.deepEqual([st.gone, Boolean(st.retry)], [true, false]);
  assert.match(st.because, /update Kosmos/);
  // The Off: the finish is slow; Off is pressed while it runs; it stays off.
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  const finishing = remote.companyComplete('ann');
  await new Promise((r) => setTimeout(r, 300));
  remote.setOn(false);
  const done = await finishing;
  assert.equal(done.ok, true, done.because);
  assert.equal(remote.read().on, false, 'an Off pressed during the finish was undone');
});

test('kosmos#5628 review 8: after a refused finish the server decides whether the setup lives', async () => {
  // Refused, and the server says the setup is gone (its grant was spent): cleared, nothing more to finish.
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-complete-refused company-gone';
  assert.equal((await remote.companyComplete('ann')).ok, false);
  delete process.env.FAKE_TUNNEL_MODE;
  assert.match((await remote.companyComplete('ann')).because, /expired; start again/, 'a spent setup was kept');
  // Refused, and the server says it is still ready (e.g. a second step to enter): kept, the finish can be retried.
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-complete-refused';
  assert.equal((await remote.companyComplete('ann')).ok, false);
  delete process.env.FAKE_TUNNEL_MODE;
  const retried = await remote.companyComplete('ann');
  assert.equal(retried.ok, true, 'a setup the server still holds was dropped: ' + retried.because);
});

test('kosmos#5628 review 9: another account cannot take over a computer by its name, and a finish in progress is not gone', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.equal((await remote.companyComplete('ann')).ok, true);
  assert.equal((await remote.companyStart('bob@acme.test')).ok, true);
  assert.equal((await remote.companyStatus()).ready, true);   // Bob approved
  remote.setOn(false);
  const taken = await remote.companyComplete('ann');
  assert.equal(taken.alreadySetUp, true);
  assert.equal(remote.read().email, 'ann@acme.test', 'another account was recorded on this computer');
  assert.equal(remote.read().on, false, 'another account switched this computer on');
  // Review 10: with the saved settings gone (email empty), still nothing is recorded or switched on.
  fs.unlinkSync(remote.FILE);   // the reinstall's settings are gone; the identity (remote/) stays
  assert.equal((await remote.companyStart('bob@acme.test')).ok, true);
  assert.equal((await remote.companyStatus()).ready, true);
  assert.equal((await remote.companyComplete('ann')).alreadySetUp, true);
  assert.deepEqual([remote.read().email || '', remote.read().on], ['', false], 'an empty owner let another account in');
  // A status asked while a finish runs answers "finishing", never gone.
  assert.equal((await remote.companyStart('bob@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'slow-setup company-gone';
  const finishing = remote.companyComplete('bob-mac');
  await new Promise((r) => setTimeout(r, 300));
  const st = await remote.companyStatus();
  assert.deepEqual([st.ready, st.gone], [true, false], 'a finish in progress read as gone');
  await finishing;
});

/* kosmos#5889: the opener as on a machine with a display, so a Linux runner with none still reaches the spawn. */
function openerWithDisplay(argv) {
  remote.setCompanyOpenSourceForTests({ platform: process.platform, env: Object.assign({}, process.env, { DISPLAY: ':0' }) });
  remote.setCompanyOpenCommandForTests(argv);
}
test('kosmos#5628 slice 2b-ui reviews 1 and 2: opened only when the opener exits 0, never for a gone setup, not twice at once', async () => {
  assert.equal((await remote.companyOpen()).ok, false, 'opened with no setup');
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  // A real spawn of a command that exits 0, then one that exits 1, then one that does not exist.
  openerWithDisplay(OPENS);
  assert.deepEqual(await remote.companyOpen(), { ok: true, because: null });
  assert.match((await remote.companyOpen()).because, /just opened/, 'a second open a moment later opened another tab');
  // Review 4: a NEW setup's page opens at once (the limit is per setup).
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.deepEqual(await remote.companyOpen(), { ok: true, because: null }, 'a new setup was refused as just opened');
  remote.resetForTests();
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  openerWithDisplay(['/usr/bin/false']);
  assert.match((await remote.companyOpen()).because, /could not open your browser/, 'a refusing opener was called opened');
  remote.resetForTests();
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  openerWithDisplay(['/nonexistent/opener-5628']);
  assert.match((await remote.companyOpen()).because, /could not open your browser/, 'a missing opener was called opened');
  remote.signinCancel();
  assert.equal((await remote.companyOpen()).ok, false, 'opened after the setup was dropped');
  remote.setCompanyOpenSourceForTests(null); remote.setCompanyOpenCommandForTests(null);
});

test('kosmos#5651: the second-step text goes through the tunnel with the secret on stdin; an older tunnel is unsupported', async () => {
  assert.equal((await remote.companySecond()).ok, false, 'asked with no setup');
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-second-sms';
  const got = await remote.companySecond();
  delete process.env.FAKE_TUNNEL_MODE;
  assert.deepEqual(got, { ok: true, sent: true, second: 'sms', sentTo: '4567' });
  const run = recorded().filter((x) => Array.isArray(x) ? x.includes('company-second') : JSON.stringify(x).includes('company-second')).pop();
  assert.ok(run, 'the tunnel was not asked');
  assert.ok(!JSON.stringify(run).includes(fs.readFileSync(RECORD + '.stdin', 'utf8').trim()), 'the secret went on argv');
  // Board review 1: the setup's own secret, exactly (not merely something), went on stdin.
  assert.equal(fs.readFileSync(RECORD + '.stdin', 'utf8'), 'S3CRET-only-in-the-engine\n', 'the setup secret was not what went on stdin');
  process.env.FAKE_TUNNEL_MODE = 'company-old-second';
  const old = await remote.companySecond();
  delete process.env.FAKE_TUNNEL_MODE;
  assert.deepEqual([old.ok, old.unsupported], [false, true]);
});

test('kosmos#5651 board review 1: calls at once share one request; an unreadable answer is a failure, not an authenticator', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-second-sms';
  const [a, b] = await Promise.all([remote.companySecond(), remote.companySecond()]);
  delete process.env.FAKE_TUNNEL_MODE;
  assert.deepEqual(a, b);
  assert.equal(recorded().filter((x) => JSON.stringify(x).includes('company-second')).length, 1, 'two calls at once ran two requests');
  process.env.FAKE_TUNNEL_MODE = 'company-second-nojson';
  const odd = await remote.companySecond();
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal(odd.ok, false, 'an answer that could not be read was taken as an authenticator account');
});

test('kosmos#5651 board review 2: only a bare 404 is an older coordinator; a 401 is the coordinator\'s words', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-second-404';
  const old = await remote.companySecond();
  process.env.FAKE_TUNNEL_MODE = 'company-second-401';
  const gone = await remote.companySecond();
  delete process.env.FAKE_TUNNEL_MODE;
  assert.deepEqual([old.ok, old.unsupported], [false, true], 'a missing route was not called unsupported');
  assert.equal(gone.unsupported, undefined, 'a refusal was called an older coordinator');
  assert.match(gone.because, /start again/);
});

test('kosmos#5651 board review 3: no text is asked for while this computer is finishing (from any tab)', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.equal((await remote.companyStatus()).ready, true);
  process.env.FAKE_TUNNEL_MODE = 'slow-setup';
  const finishing = remote.companyComplete('ann-mac', null, '123456');
  await new Promise((r) => setTimeout(r, 200));
  const t = await remote.companySecond();
  await finishing;
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal(t.ok, false);
  assert.match(t.because, /finishing/);
});

test('kosmos#5651 board review 4: no finish while a text is being asked for (from any tab)', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  assert.equal((await remote.companyStatus()).ready, true);
  process.env.FAKE_TUNNEL_MODE = 'company-second-sms slow-company-second';
  const texting = remote.companySecond();
  await new Promise((r) => setTimeout(r, 200));
  const done = await remote.companyComplete('ann-mac', null, '123456');
  await texting;
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal(done.ok, false);
  assert.match(done.because, /being texted/);
});

test('kosmos#5651 board review 6: a refusal for a setup that is gone says start again, whatever its words', async () => {
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.FAKE_TUNNEL_MODE = 'company-second-off company-gone';
  const t = await remote.companySecond();
  delete process.env.FAKE_TUNNEL_MODE;
  assert.equal(t.ok, false);
  assert.equal(t.because, 'that company sign-in has ended; start again on the computer', 'a dead setup was left on the code step');
  assert.doesNotMatch(t.because, /all the texts|wait \d+ seconds/, 'a gone setup reads like a metered answer');
});

/* kosmos#5786 (b) (Josh, 2026-10-10 14:02): after this computer signs in, the browser it opens at #allow=<S> proves
   itself with HMAC(S, its device id), and only that row is allowed, once. */
const vouchFor = (secret, id) => require('node:crypto').createHmac('sha256', secret).update(id, 'utf8').digest('base64url');
async function vouchSignedIn(name) {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  // kosmos#5889: a display is named through the seam, so a Linux machine with none still starts the opener here.
  remote.setCompanyOpenSourceForTests({ platform: process.platform, env: Object.assign({}, process.env, { DISPLAY: ':0' }) });
  remote.setCompanyOpenCommandForTests(OPENS);
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const reg = await remote.signinRegister(name);
  assert.equal(reg.ok, true, reg.because);
  const secret = remote.vouchSecretForTests();
  assert.ok(secret && /^[A-Za-z0-9_-]{43}$/.test(secret), 'premise: a sign-in mints a 43-character secret');
  const plant = (devices, signins) => fs.writeFileSync(nodePath.join(DATA_ROOT, 'remote', 'pending.json'), JSON.stringify(signins ? { devices, signins } : { devices }));
  return { secret, plant };
}
const nowS = () => Math.floor(Date.now() / 1000);
const allowsOf = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'allow').map((a) => a[a.indexOf('--device-id') + 1]);

test('#5786 (b): the browser this computer opened is allowed by its vouch, once, and noted as on this computer', async () => {
  const { secret, plant } = await vouchSignedIn('vouchmac');
  // Nothing recent waits yet: no browser is opened.
  plant([]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'a browser was opened with nothing waiting');
  // Safari's request (Josh's case): the browser is opened at the sign-in page with the secret in the fragment.
  plant([{ device_id: 'dev-safari', name: 'Mac · Safari', first_seen: nowS() - 360, code: 'VR-D6' }]);
  const untilBefore = remote.vouchUntilForTests();
  await new Promise((r) => setTimeout(r, 20));
  remote.vouchTickForTests();
  assert.match(remote.vouchOpenedUrlForTests(), new RegExp('^https?://[^/#]+/#allow=' + secret + '$'));
  assert.equal(remote.vouchUntilForTests(), untilBefore, 'the window moved: it is a fixed span from sign-in (#5786; 3 minutes since #6599)');
  // The page's vouch arrives on that row.
  plant([{ device_id: 'dev-safari', name: 'Mac · Safari', first_seen: nowS() - 360, code: 'VR-D6', vouch: vouchFor(secret, 'dev-safari') }]);
  const before = allowsOf().filter((x) => x === 'dev-safari').length;
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-safari'], 'the vouched allow to be noted');
  assert.equal(allowsOf().filter((x) => x === 'dev-safari').length, before + 1, 'exactly one allow');
  assert.equal(remote.vouchSecretForTests(), null, 'the secret is spent');
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'the opened address, which carries S, outlived the secret');
  const c = remote.pendingDevices().connected_here;
  assert.equal(c && c.device_id, 'dev-safari');
  assert.equal(c && c.name, 'Mac · Safari');
  // Spent: the same vouch does nothing more.
  remote.vouchTickForTests();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(allowsOf().filter((x) => x === 'dev-safari').length, before + 1, 'a spent secret allowed again');
  remote.setOn(false);
  // Switched off, the notice and its Undo still show (review 11).
  const off = remote.pendingDevices().connected_here;
  assert.equal(off && off.device_id, 'dev-safari', 'the notice vanished when Kosmos+ was switched off');
});

test('#5786 (b) CONTROLS: a wrong vouch, a joining computer and this computer\'s own sign-in are never allowed', async () => {
  const { secret, plant } = await vouchSignedIn('vouchctl');
  const self = remote.read().device_id;
  plant([{ device_id: 'dev-recent', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: the browser was opened');
  plant([
    { device_id: 'dev-other', name: 'Mac · Chrome', first_seen: nowS(), code: 'K7-3M', vouch: vouchFor('not-' + secret, 'dev-other') },
    { device_id: 'dev-swapped', name: 'iPhone', first_seen: nowS(), code: 'Q2-9P', vouch: vouchFor(secret, 'dev-recent') },
    { device_id: 'dev-pc', name: 'computer', first_seen: nowS(), code: '', joining_computer: 'herpc', vouch: vouchFor(secret, 'dev-pc') },
    { device_id: self, name: 'this computer', first_seen: nowS(), code: 'W6-M4', vouch: vouchFor(secret, self) },
  ]);
  const before = allowsOf().length;
  remote.vouchTickForTests();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(allowsOf().slice(before).filter((x) => x !== self), [], 'a row was allowed without its own vouch');
  // This computer's own sign-in may be allowed by allowSelfQuietly (#4610, under its own name), never by the vouch path,
  // which passes the ROW's name ('this computer' here).
  assert.ok(!recorded().slice(-20).some((a) => a[0] === 'devices' && a[1] === 'allow' && a.includes(self) && a.includes('this computer')),
    'the vouch path allowed this computer\'s own sign-in');
  assert.ok(remote.vouchSecretForTests(), 'the secret is still live after only bad vouches');
  // The arm that must work, on the same tick shape, so the controls above are not passing by never matching.
  plant([{ device_id: 'dev-recent', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-recent') }]);
  remote.vouchTickForTests();
  await until(() => allowsOf().includes('dev-recent'), 'the right vouch to allow');
  remote.setOn(false);
});

test('#5786 (b): removing a vouched device (Undo) drops its "on this computer" note', async () => {
  const { secret, plant } = await vouchSignedIn('vouchundo');
  plant([{ device_id: 'dev-undo', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-undo', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-undo') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-undo'], 'the vouched allow to be noted');
  const r = await remote.deviceRemove('dev-undo');
  assert.equal(r.ok, true, r.because);
  assert.equal(remote.read().vouched['dev-undo'], undefined, 'the note survived the Undo');
  assert.equal(remote.pendingDevices().connected_here, null, 'the notice still offers an Undo for a removed device');
  remote.setOn(false);
});

test('kosmos#6666: a vouched browser refused because Kosmos+ is paused is not noted, not removed, and is let in once the pause ends', async () => {
  const { secret, plant } = await vouchSignedIn('vouchpaused');
  plant([{ device_id: 'dev-paused', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: the browser was opened');
  plant([{ device_id: 'dev-paused', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-paused') }]);
  const removesOf = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-paused')).length;
  const before = allowsOf().filter((x) => x === 'dev-paused').length;
  process.env.FAKE_TUNNEL_MODE = 'allow-paused';
  try {
    for (let i = 1; i <= 3; i += 1) {
      remote.vouchTickForTests();
      await until(() => allowsOf().filter((x) => x === 'dev-paused').length === before + i, 'paused allow attempt ' + i);
      await new Promise((r) => setTimeout(r, 50));
    }
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(remote.read().vouched['dev-paused'], undefined, 'a paused refusal was noted as on this computer');
  assert.equal(removesOf(), 0, 'a paused refusal was taken back out as if Kosmos+ had refused the device');
  // A pause is waited out, not counted: three refusals (the cap for real ones) leave the secret live.
  assert.ok(remote.vouchSecretForTests(), 'three paused refusals ended the secret, as if they were real refusals');
  // The pause ends: the next tick lets the browser in, without the Allow card.
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-paused'], 'the vouched allow to be noted once the pause ended');
  remote.setOn(false);
});

test('#5786 (b): a secret ends on Sign out and on switching off, and an old request or a plain-http coordinator opens nothing', async () => {
  let r = await vouchSignedIn('vouchend1');
  remote.signinCancel();
  assert.equal(remote.vouchSecretForTests(), null, 'Sign out left the secret live');
  r = await vouchSignedIn('vouchend2');
  remote.setOn(false);
  assert.equal(remote.vouchSecretForTests(), null, 'switching off left the secret live');
  // An old request (an hour ago) is not "the person, a moment ago": no browser opens.
  r = await vouchSignedIn('vouchend3');
  r.plant([{ device_id: 'dev-old', name: 'Mac · Safari', first_seen: nowS() - 3600, code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'an hour-old request opened the browser');
  // CONTROL for the line above: a recent one does.
  r.plant([{ device_id: 'dev-new', name: 'Mac · Safari', first_seen: nowS() - 60, code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: a recent request opens the browser');
  remote.setOn(false);
  // A coordinator that is plain http and not loopback: the secret is dropped rather than sent in the clear.
  const before = process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
  process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'http://coordinator.example.test';
  try {
    remote.resetForTests();   // the earlier arms' opened URL must not be read as this one's
    r = await vouchSignedIn('vouchend4');
    r.plant([{ device_id: 'dev-http', name: 'Mac · Safari', first_seen: nowS() - 60, code: 'VR-D6' }]);
    remote.vouchTickForTests();
    assert.equal(remote.vouchOpenedUrlForTests(), '', 'a plain-http coordinator was opened with the secret');
    assert.equal(remote.vouchSecretForTests(), null, 'the secret stayed live with nowhere safe to send it');
  } finally {
    if (before === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR; else process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = before;
  }
  remote.setOn(false);
});

test('kosmos#6407: a recent sign-in that never knocked here (in signins only) still opens the connect tab; this computer\'s own and a Not me one do not', async () => {
  let r = await vouchSignedIn('vouchsign1');
  // Premise for every refusal below: each id is one the filter would otherwise take (the engine's DEVICE_ID), so it is
  // refused for the reason named, not for its shape. dev-web, the CONTROL, has the same shape and is taken.
  const SHAPE = /^(?:[A-Za-z0-9_-]{1,128}|k1\.[A-Za-z0-9_-]{32})$/;
  const own = remote.read().device_id;
  for (const id of [own, 'dev-refused', 'dev-old', 'dev-web']) assert.match(String(id), SHAPE, 'premise: ' + id + ' has the shape of a device id');
  assert.ok(remote.ownDeviceIds().includes(own), 'premise: the sign-in id of this computer is one of its own ids');
  // This computer's own sign-in, fresh: never "the person, a moment ago" (an app-only sign-in opens no tab).
  r.plant([], [{ device_id: own, first_seen: nowS() - 30 }]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'this computer\'s own sign-in opened the browser');
  // A device the person said Not me to, fresh: not either.
  const denied = { ...JSON.parse(fs.readFileSync(remote.FILE, 'utf8')) };
  denied.denied = { 'dev-refused': nowS() };
  fs.writeFileSync(remote.FILE, JSON.stringify(denied));
  r.plant([], [{ device_id: 'dev-refused', first_seen: nowS() - 30 }]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'a Not me device\'s sign-in opened the browser');
  // A computer row, by its labels (a wrong tunnel could send one in signins): never "the person". The ids
  // have a device id's shape, so each is refused for its label, not its shape.
  for (const row of [{ device_id: 'dev-joining', joining_computer: 'tmnt' }, { device_id: 'dev-codewait', code_wait: 'another_computer' }]) {
    assert.match(row.device_id, SHAPE, 'premise: ' + row.device_id + ' has the shape of a device id');
    r.plant([], [{ ...row, first_seen: nowS() - 30 }]);
    remote.vouchTickForTests();
    assert.equal(remote.vouchOpenedUrlForTests(), '', row.device_id + ': a computer row opened the browser');
  }
  // An old one (an hour ago): not either.
  r.plant([], [{ device_id: 'dev-old', first_seen: nowS() - 3600 }]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'an hour-old sign-in opened the browser');
  // CONTROL: a browser signed in on the website a minute ago, which never knocked here (devices is empty).
  r.plant([], [{ device_id: 'dev-web', first_seen: nowS() - 60 }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'a recent website sign-in did not open the connect tab');
  // signins only opens the tab: a row there carrying the right vouch is never what gets allowed. CONTROL below: the
  // same vouch on a row in devices is allowed.
  const vouch = require('node:crypto').createHmac('sha256', r.secret).update('dev-web').digest('base64url');
  // Premise: the secret is live and nothing is mid-allow, so this tick does try the rows (it returns early otherwise).
  assert.ok(remote.vouchSecretForTests(), 'premise: the secret is still live');
  assert.equal(remote.vouchAllowingIdForTests(), '', 'premise: no allow is out before this tick');
  r.plant([], [{ device_id: 'dev-web', first_seen: nowS() - 60, vouch }]);
  remote.vouchTickForTests();
  // Decided in the tick itself: an allow would be out now. Then as long as the CONTROL below is given to land.
  assert.equal(remote.vouchAllowingIdForTests(), '', 'an allow started for a row in signins');
  for (let i = 0; i < 50; i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(!allowsOf().includes('dev-web'), 'a row in signins was allowed by its vouch');   // allowsOf() lists every recorded allow, this computer's own sign-in grant among them, so ask for dev-web by name
  r.plant([{ device_id: 'dev-web', name: 'Mac · Safari', first_seen: nowS() - 60, code: 'VR-D6', vouch }], []);
  remote.vouchTickForTests();
  for (let i = 0; i < 50 && !allowsOf().includes('dev-web'); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(allowsOf().includes('dev-web'), 'CONTROL: the same vouch on a devices row was not allowed');
  remote.setOn(false);
});

test('#5786 (b): a register Try again with no sign-in session does not mint a new secret (no local re-open)', async () => {
  const { secret } = await vouchSignedIn('vouchretry');
  // The same name again, Kosmos+ on, no code steps: the already-this-computer path answers, and mints nothing.
  const again = await remote.signinRegister('vouchretry');
  assert.equal(again.ok, true, again.because);
  assert.equal(again.data && again.data.alreadySetUp, true, 'premise: the already-set-up path answered');
  assert.equal(remote.vouchSecretForTests(), secret, 'a Try again with no session minted a new secret');
  remote.setOn(false);
});

test('#5786 (b): a device the person said Not me to is never allowed by a vouch, and a refused allow stops after three tries', async () => {
  let r = await vouchSignedIn('vouchden');
  const den = await remote.deviceDeny('dev-den');
  assert.equal(den.ok, true, den.because);
  // A denied device alone opens nothing (it is not eligible); another recent request does.
  r.plant([{ device_id: 'dev-den', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.equal(remote.vouchOpenedUrlForTests(), '', 'a denied device alone opened the browser');
  r.plant([{ device_id: 'dev-den', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' },
    { device_id: 'dev-other', name: 'iPhone', first_seen: nowS(), code: 'K7-3M' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: a recent request opened the browser');
  const before = allowsOf().length;
  r.plant([{ device_id: 'dev-den', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(r.secret, 'dev-den') }]);
  remote.vouchTickForTests();
  await new Promise((res) => setTimeout(res, 150));
  assert.ok(!allowsOf().slice(before).includes('dev-den'), 'a device turned away by Not me was allowed by a vouch');
  remote.setOn(false);
  // A refused allow: three tries, then the secret ends (no spawn every 3 s for the whole window).
  process.env.FAKE_TUNNEL_MODE = 'allow-fails';
  try {
    r = await vouchSignedIn('vouchcap');
    r.plant([{ device_id: 'dev-cap', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
    remote.vouchTickForTests();
    r.plant([{ device_id: 'dev-cap', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(r.secret, 'dev-cap') }]);
    const tries = () => allowsOf().filter((x) => x === 'dev-cap').length;
    for (let i = 0; i < 5; i += 1) { remote.vouchTickForTests(); await until(() => tries() >= Math.min(i + 1, 3), 'try ' + (i + 1)); await new Promise((res) => setTimeout(res, 60)); }
    assert.equal(tries(), 3, 'a refused allow was tried more than three times');
    assert.equal(remote.vouchSecretForTests(), null, 'the secret stayed live after three refused allows');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

test('kosmos#6286: an automatic allow Kosmos+ does not take (refused meanwhile, e.g. Not me) is taken back out and stops', async () => {
  const removesOf = () => recorded().filter((x) => x[0] === 'devices' && x[1] === 'remove').map((x) => x[x.indexOf('--device-id') + 1]);
  process.env.FAKE_TUNNEL_MODE = 'allow-unknown';
  try {
    const { secret, plant } = await vouchSignedIn('vouchunknown');
    plant([{ device_id: 'dev-unk', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
    remote.vouchTickForTests();
    plant([{ device_id: 'dev-unk', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-unk') }]);
    remote.vouchTickForTests();
    await until(() => removesOf().includes('dev-unk'), 'the entry Kosmos+ did not take was removed');
    assert.equal(allowsOf().filter((x) => x === 'dev-unk').length, 1, 'an allow Kosmos+ refused was tried again');
    assert.equal(remote.vouchSecretForTests(), null, 'the secret stayed live after Kosmos+ refused the device');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

test('#5786 (b): a remove that timed out keeps the "on this computer" note (it may not have happened)', async () => {
  const { secret, plant } = await vouchSignedIn('vouchslow');
  plant([{ device_id: 'dev-slow', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-slow', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-slow') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-slow'], 'the vouched allow to be noted');
  process.env.FAKE_TUNNEL_MODE = 'hung-devices';
  process.env.FAKE_DEVICE_HANG_MS = '2000';
  process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS = '400';
  try {
    const r = await remote.deviceRemove('dev-slow');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.data.timed_out, true, 'premise: the remove timed out');
    assert.ok(remote.read().vouched['dev-slow'], 'a remove that may not have happened dropped the note');
  } finally {
    delete process.env.FAKE_TUNNEL_MODE; delete process.env.FAKE_DEVICE_HANG_MS; delete process.env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS;
  }
  remote.setOn(false);
});

test('#5786 (b): a new identity drops the "on this computer" notes of the one before', async () => {
  const { secret, plant } = await vouchSignedIn('vouchid1');
  plant([{ device_id: 'dev-id1', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-id1', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-id1') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-id1'], 'the vouched allow to be noted');
  // A different name is a new identity at the coordinator (the #4610 snapshot test's premise).
  await vouchSignedIn('vouchid2');
  assert.equal(remote.read().vouched['dev-id1'], undefined, 'the previous identity\'s note survived');
  assert.equal(remote.pendingDevices().connected_here, null, 'the previous identity\'s notice still shows');
  remote.setOn(false);
});

test('#5786 (b): a new sign-in replaces the secret, and a live one ends on Forget and when the opener fails', async () => {
  // A new sign-in (a new identity) replaces the secret, and the old one allows nothing. This proves the replacement,
  // not the epoch check in vouchTick, which no seam here can reach without minting a new secret.
  let r = await vouchSignedIn('vouchepo1');
  const old = r.secret;
  r.plant([{ device_id: 'dev-epo', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: the browser opened');
  r = await vouchSignedIn('vouchepo2');
  assert.notEqual(remote.vouchSecretForTests(), old, 'premise: the new sign-in has its own secret');
  const before = allowsOf().length;
  r.plant([{ device_id: 'dev-epo', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(old, 'dev-epo') }]);
  remote.vouchTickForTests();
  await new Promise((res) => setTimeout(res, 150));
  assert.ok(!allowsOf().slice(before).includes('dev-epo'), 'the previous identity\'s secret allowed a device');
  remote.setOn(false);
  // Forget ends a live secret.
  await vouchSignedIn('vouchfgt');
  assert.ok(remote.vouchSecretForTests(), 'premise: a live secret');
  await remote.forget();
  assert.equal(remote.vouchSecretForTests(), null, 'Forget left the secret live');
  // An opener that fails ends the secret.
  r = await vouchSignedIn('vouchopen');
  remote.setCompanyOpenCommandForTests(['/usr/bin/false']);
  r.plant([{ device_id: 'dev-open', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  await until(() => remote.vouchSecretForTests() === null, 'a failed opener to end the secret');
  remote.setOn(false);
});

test('#5786 (b): Not me pressed while the automatic allow runs wins: the device is taken back out and not noted', async () => {
  const { secret, plant } = await vouchSignedIn('vouchrace');
  plant([{ device_id: 'dev-race', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-race', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-race') }]);
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-race')).length;
  const before = removes();
  remote.vouchTickForTests();   // the allow is now out
  // The person's Not me lands while it runs (written as deviceDeny writes it).
  const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8'));
  f.denied = { ...(f.denied || {}), 'dev-race': Math.floor(Date.now() / 1000) };
  fs.writeFileSync(remote.FILE, JSON.stringify(f));
  await until(() => removes() > before, 'the raced allow to be taken back out');
  assert.equal(remote.read().vouched['dev-race'], undefined, 'a device the person refused was noted as on this computer');
  remote.setOn(false);
});

test('#5786 (b): Not me arriving just AFTER an automatic allow still takes the device back out', async () => {
  const { secret, plant } = await vouchSignedIn('vouchlate');
  plant([{ device_id: 'dev-late', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-late', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-late') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-late'], 'the vouched allow to be noted');
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-late')).length;
  const before = removes();
  const den = await remote.deviceDeny('dev-late');
  assert.equal(den.ok, true, den.because);
  assert.equal(removes(), before + 1, 'a refused device that was allowed automatically stayed allowed');
  assert.equal(remote.read().vouched['dev-late'], undefined, 'its note survived');
  // An OLD note (past the notice window) is history: Not me then removes nothing.
  const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8'));
  f.vouched = { ...(f.vouched || {}), 'dev-old': { at: Math.floor(Date.now() / 1000) - 3600, name: 'Mac · Safari' } };
  fs.writeFileSync(remote.FILE, JSON.stringify(f));
  const denOld = await remote.deviceDeny('dev-old');
  assert.equal(denOld.ok, true, denOld.because);
  assert.equal(recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-old')).length, 0, 'Not me on an hour-old note removed the device');
  // CONTROL: Not me on a device that was NOT allowed automatically removes nothing.
  const den2 = await remote.deviceDeny('dev-plain');
  assert.equal(den2.ok, true, den2.because);
  assert.equal(recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-plain')).length, 0);
  remote.setOn(false);
});

test('#5786 (b): one device per secret, the code_wait and invalid-joining arms, and no double display', async () => {
  // A matched device that was refused once pins the secret: a SECOND row with its own valid vouch is never allowed.
  process.env.FAKE_TUNNEL_MODE = 'allow-fails';
  const { secret, plant } = await vouchSignedIn('vouchpin');
  plant([{ device_id: 'dev-a', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-a', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-a') }]);
  remote.vouchTickForTests();
  await until(() => allowsOf().includes('dev-a'), 'the first try at dev-a');
  await new Promise((r) => setTimeout(r, 60));
  delete process.env.FAKE_TUNNEL_MODE;
  plant([{ device_id: 'dev-b', name: 'iPhone', first_seen: nowS(), code: 'K7-3M', vouch: vouchFor(secret, 'dev-b') },
    { device_id: 'dev-a', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-a') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-a'], 'the pinned device to be allowed');
  assert.ok(!allowsOf().includes('dev-b'), 'a second device was allowed under the same secret');
  // Not shown as waiting once noted, even while the snapshot still lists it.
  assert.ok(!remote.pendingDevices().devices.some((d) => d.device_id === 'dev-a'), 'the device shows as waiting AND connected');
  assert.ok(remote.pendingDevices().devices.some((d) => d.device_id === 'dev-b'), 'CONTROL: another waiting device still shows');
  // The same browser asking AGAIN (removed elsewhere; a newer first_seen than the note) is shown.
  plant([{ device_id: 'dev-a', name: 'Mac · Safari', first_seen: nowS() + 120, code: 'VR-D6' }]);
  assert.ok(remote.pendingDevices().devices.some((d) => d.device_id === 'dev-a'), 'a newer request from the noted browser was hidden');
  remote.setOn(false);
  // code_wait alone, and a joining_computer the display would null out, are never allowed.
  const r2 = await vouchSignedIn('vouchwait');
  r2.plant([{ device_id: 'dev-cw', name: 'computer', first_seen: nowS(), code: '', code_wait: 'was_a_computer' }]);
  r2.plant([{ device_id: 'dev-cw', name: 'computer', first_seen: nowS(), code: '', code_wait: 'was_a_computer' },
    { device_id: 'dev-ok', name: 'iPhone', first_seen: nowS(), code: 'K7-3M' }]);
  remote.vouchTickForTests();
  assert.ok(remote.vouchOpenedUrlForTests(), 'premise: opened');
  const before = allowsOf().length;
  r2.plant([{ device_id: 'dev-cw', name: 'computer', first_seen: nowS(), code: '', code_wait: 'was_a_computer', vouch: vouchFor(r2.secret, 'dev-cw') },
    { device_id: 'dev-bad', name: 'computer', first_seen: nowS(), code: '', joining_computer: 'NOT A NAME!', vouch: vouchFor(r2.secret, 'dev-bad') }]);
  remote.vouchTickForTests();
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(allowsOf().slice(before).filter((x) => x === 'dev-cw' || x === 'dev-bad'), [], 'a computer-shaped row was allowed');
  remote.setOn(false);
});

test('#5786 (b): Not me still takes the device back out when its note could not be saved; a held computer mints nothing', async () => {
  const { secret, plant } = await vouchSignedIn('vouchmem');
  plant([{ device_id: 'dev-mem', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-mem', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-mem') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-mem'], 'the vouched allow');
  // As if the note had never been saved: only the in-memory record knows.
  const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8'));
  delete f.vouched['dev-mem'];
  fs.writeFileSync(remote.FILE, JSON.stringify(f));
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-mem')).length;
  const before = removes();
  const den = await remote.deviceDeny('dev-mem');
  assert.equal(den.ok, true, den.because);
  assert.equal(removes(), before + 1, 'Not me lost because the note was not saved');
  remote.setOn(false);
  // Held: a computer waiting for another's Allow mints no secret.
  const held = nodePath.join(DATA_ROOT, 'remote');
  await vouchSignedIn('vouchheld');
  remote.setOn(false);
  fs.writeFileSync(nodePath.join(held, require('./enrolment').HELD_FILE), '{}');
  try {
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    await remote.signinRegister('vouchheld');
    assert.equal(remote.vouchSecretForTests(), null, 'a held computer minted a secret');
  } finally { fs.rmSync(nodePath.join(held, require('./enrolment').HELD_FILE), { force: true }); }
  remote.setOn(false);
});

test('#5786 (b): Not me takes an automatically allowed device back out even when the deny is refused', async () => {
  const { secret, plant } = await vouchSignedIn('vouchdenyf');
  plant([{ device_id: 'dev-df', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  plant([{ device_id: 'dev-df', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-df') }]);
  remote.vouchTickForTests();
  await until(() => remote.read().vouched['dev-df'], 'the vouched allow');
  const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-df')).length;
  const before = removes();
  process.env.FAKE_TUNNEL_MODE = 'deny-fails';
  try {
    const den = await remote.deviceDeny('dev-df');
    assert.equal(den.ok, false, 'premise: the deny was refused');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  assert.equal(removes(), before + 1, 'a refused deny left an automatically allowed device in');
  remote.setOn(false);
});

test('#5786 (b): an automatic allow that lands across a re-register of the SAME identity is still noted', async () => {
  const { secret, plant } = await vouchSignedIn('vouchrereg');
  plant([{ device_id: 'dev-rr', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  process.env.FAKE_TUNNEL_MODE = 'slow-allow';
  try {
    plant([{ device_id: 'dev-rr', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-rr') }]);
    remote.vouchTickForTests();
    await until(() => allowsOf().includes('dev-rr'), 'the allow to start');
    remote.bumpSelfEpochForTests();   // what a same-identity re-register does to the epoch
    await until(() => remote.read().vouched['dev-rr'], 'the allow across the re-register to be noted');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

test('#5786 (b): a Not me the tunnel refuses BEFORE the automatic allow answers still wins', async () => {
  const { secret, plant } = await vouchSignedIn('vouchnmref');
  plant([{ device_id: 'dev-nr', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  process.env.FAKE_TUNNEL_MODE = 'slow-allow,deny-fails';
  try {
    plant([{ device_id: 'dev-nr', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-nr') }]);
    remote.vouchTickForTests();
    await until(() => allowsOf().includes('dev-nr'), 'the allow to start');
    const den = await remote.deviceDeny('dev-nr');
    assert.equal(den.ok, false, 'premise: the deny was refused');
    const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-nr')).length;
    await until(() => removes() >= 1, 'the device to be taken back out after the allow answered');
    assert.equal(remote.read().vouched['dev-nr'], undefined, 'a device the person said Not me to was noted as on this computer');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

test('#5786 (b): a Not me the tunnel refused BEFORE the vouch arrived is never allowed automatically', async () => {
  const { secret, plant } = await vouchSignedIn('vouchnmpre');
  plant([{ device_id: 'dev-np', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  process.env.FAKE_TUNNEL_MODE = 'deny-fails';
  try {
    const den = await remote.deviceDeny('dev-np');
    assert.equal(den.ok, false, 'premise: the deny was refused');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  plant([{ device_id: 'dev-np', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-np') }]);
  remote.vouchTickForTests();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(allowsOf().includes('dev-np'), false, 'a device the person said Not me to was allowed automatically');
  remote.setOn(false);
});

test('#5786 (b): the on-this-computer label holds only for the allow it was noted for', async () => {
  await vouchSignedIn('vouchlabel');
  const note = (at) => { const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8')); f.vouched = { 'dev-1': { at, name: 'iPhone' } }; fs.writeFileSync(remote.FILE, JSON.stringify(f)); };
  note(1756000000 + 30);
  let r = await remote.devicesList();
  assert.equal(r.ok, true, r.because);
  assert.equal(r.data.devices.find((d) => d.device_id === 'dev-1').on_this_computer, true, 'premise: the noted allow is labelled');
  // Removed elsewhere and allowed again by hand two hours later: allowed_at moved on, the old note must not label it.
  note(1756000000 - 7200);
  r = await remote.devicesList();
  assert.equal(r.data.devices.find((d) => d.device_id === 'dev-1').on_this_computer, false, 'an old note labelled a later, hand-made allow');
  remote.setOn(false);
});

test('kosmos#9667: "allowed from" names the device a remote session allowed from, only for that allow, and keeps the newest 50', async () => {
  await vouchSignedIn('allowedfrom');
  const fresh = () => remote.devicesList().then((r) => { assert.equal(r.ok, true, r.because); return r.data.devices.find((d) => d.device_id === 'dev-1'); });
  assert.equal((await fresh()).allowed_from, null, 'premise: a device with no note says nothing');
  // The note's own time is now; the fake tunnel's allowed_at is fixed, so pin the note to it as a real allow would be.
  const saved = remote.noteAllowedFrom('dev-1', 'MacBook ' + 'x'.repeat(80));
  assert.equal(saved.ok, true, saved.because);
  const pin = (at) => { const f = JSON.parse(fs.readFileSync(remote.FILE, 'utf8')); f.allowed_from['dev-1'].at = at; fs.writeFileSync(remote.FILE, JSON.stringify(f)); };
  pin(1756000000 + 30);
  assert.equal((await fresh()).allowed_from, ('MacBook ' + 'x'.repeat(80)).slice(0, 60), 'the noted allow is named, cut to 60 characters');
  // Removed elsewhere and allowed again by hand two hours later: the old note must not name the new allow.
  pin(1756000000 - 7200);
  assert.equal((await fresh()).allowed_from, null, 'an old note named a later allow');
  // Bounded: 60 notes keep the newest 50.
  for (let i = 0; i < 60; i++) remote.noteAllowedFrom('dev-n' + i, 'Phone ' + i);
  const kept = remote.read().allowed_from;
  assert.equal(Object.keys(kept).length, 50, 'the notes were not bounded to 50');
  assert.ok(kept['dev-n59'], 'the newest note was dropped (all 60 share one second, so only the order can keep it)');
  remote.setOn(false);
});

test('#5786 (b): a Not me pressed after the secret stopped, while its allow is still out, still wins', async () => {
  const { secret, plant } = await vouchSignedIn('vouchnmlate');
  plant([{ device_id: 'dev-nl', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  process.env.FAKE_TUNNEL_MODE = 'slow-allow,deny-fails';
  try {
    plant([{ device_id: 'dev-nl', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-nl') }]);
    remote.vouchTickForTests();
    await until(() => allowsOf().includes('dev-nl'), 'the allow to start');
    remote.signinCancel();   // stops the secret, not the allow already out
    assert.equal(remote.vouchSecretForTests(), null, 'premise: the secret is stopped');
    const den = await remote.deviceDeny('dev-nl');
    assert.equal(den.ok, false, 'premise: the deny was refused');
    const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-nl')).length;
    await until(() => removes() >= 1, 'the device to be taken back out once the allow answered');
    assert.equal(remote.read().vouched['dev-nl'], undefined, 'a device the person said Not me to was noted');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

test('#5786 (b): a second sign-in while a refused Not me waits on its allow does not forget that Not me', async () => {
  const { secret, plant } = await vouchSignedIn('vouchnm2');
  plant([{ device_id: 'dev-n2', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6' }]);
  remote.vouchTickForTests();
  process.env.FAKE_TUNNEL_MODE = 'slow-allow,deny-fails';
  try {
    plant([{ device_id: 'dev-n2', name: 'Mac · Safari', first_seen: nowS(), code: 'VR-D6', vouch: vouchFor(secret, 'dev-n2') }]);
    remote.vouchTickForTests();
    await until(() => allowsOf().includes('dev-n2'), 'the allow to start');
    const den = await remote.deviceDeny('dev-n2');
    assert.equal(den.ok, false, 'premise: the deny was refused');
    // A second sign-in on this computer mints a new secret while that allow is still out.
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    await remote.signinRegister('vouchnm2');
    assert.ok(remote.vouchSecretForTests() && remote.vouchSecretForTests() !== secret, 'premise: a new secret while the allow is out');
    const removes = () => recorded().filter((a) => a[0] === 'devices' && a[1] === 'remove' && a.includes('dev-n2')).length;
    await until(() => removes() >= 1, 'the device to be taken back out once the old allow answered');
  } finally { delete process.env.FAKE_TUNNEL_MODE; }
  remote.setOn(false);
});

/* kosmos#5889 (review 4): at full scope, every key the list allows arrives with its own value, and nothing else the
   source carries does. A key dropped from the list, or a filter that lets the rest through, fails here. */
test('kosmos#5889: every allowed key reaches the opener with its value, and nothing else from the source does', { skip: NO_CASE_PAIRS }, async (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const childenv = require('./childenv');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opener-5889-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'env.json');
  const writer = [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env))`];
  // Pinned on purpose: a key taken off engine/childenv.js's list must be taken off here too, and a browser that
  // needed it (Wayland, D-Bus, a proxy, Kerberos) is then a deliberate change, not a silent one.
  const EXPECTED = [
    'ALL_PROXY', 'BROWSER', 'DBUS_SESSION_BUS_ADDRESS', 'DESKTOP_SESSION', 'DISPLAY', 'GDK_BACKEND', 'GDK_DPI_SCALE',
    'GDK_SCALE', 'GNOME_DESKTOP_SESSION_ID', 'GTK_IM_MODULE', 'HOME', 'HTTPS_PROXY', 'HTTP_PROXY',
    'KDE_FULL_SESSION', 'KDE_SESSION_VERSION', 'KRB5CCNAME', 'LANG', 'LANGUAGE', 'LC_ADDRESS', 'LC_ALL',
    'LC_COLLATE', 'LC_CTYPE', 'LC_IDENTIFICATION', 'LC_MEASUREMENT', 'LC_MESSAGES', 'LC_MONETARY', 'LC_NAME',
    'LC_NUMERIC', 'LC_PAPER', 'LC_TELEPHONE', 'LC_TIME', 'LOGNAME', 'MATE_DESKTOP_SESSION_ID', 'MOZ_ENABLE_WAYLAND',
    'NO_PROXY', 'PATH', 'QT_AUTO_SCREEN_SCALE_FACTOR', 'QT_IM_MODULE', 'QT_QPA_PLATFORM', 'QT_SCALE_FACTOR',
    'TMPDIR', 'USER', 'VSCODE_IPC_HOOK_CLI', 'WAYLAND_DISPLAY', 'WSL_DISTRO_NAME', 'WSL_INTEROP', 'XAUTHORITY',
    'XCURSOR_SIZE', 'XCURSOR_THEME', 'XDG_CACHE_HOME', 'XDG_CONFIG_DIRS', 'XDG_CONFIG_HOME', 'XDG_CURRENT_DESKTOP',
    'XDG_DATA_DIRS', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR', 'XDG_SESSION_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_STATE_HOME',
    'XMODIFIERS', 'all_proxy', 'http_proxy', 'https_proxy', 'no_proxy',
  ];
  assert.deepEqual([...childenv.OPENER_KEYS].sort(), EXPECTED, 'the opener allowlist changed: update EXPECTED on purpose');
  const src = { PATH: process.env.PATH, SECRET_5889: 'board-only', NOT_LISTED_5889: 'x' };
  for (const k of EXPECTED) if (k !== 'PATH') src[k] = 'v-' + k;
  remote.resetForTests();
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  remote.setCompanyOpenSourceForTests({ platform: 'linux', env: src });
  remote.setCompanyOpenCommandForTests(writer);
  assert.deepEqual(await remote.companyOpen(), { ok: true, because: null });
  const got = JSON.parse(fs.readFileSync(out, 'utf8'));
  const missing = EXPECTED.filter((k) => got[k] !== src[k]);
  assert.deepEqual(missing, [], 'allowed keys that did not reach the opener with their value');
  const leaked = Object.keys(got).filter((k) => k in src && !EXPECTED.includes(k));
  assert.deepEqual(leaked, [], 'source keys outside the list that reached the opener');
});

/* kosmos#5889: the company opener's child gets only what a desktop needs, never the board's whole environment. The child
   here is node itself, writing the environment it was given. */
test('kosmos#8369: on Windows the company sign-in opener hands its child the person environment (a stand-in registry), never a board token', async (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const childenv = require('./childenv');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opener-8369-'));
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); childenv.setPersonEnvReaderForTests(null); remote.resetForTests(); });
  const out = path.join(dir, 'env.json');
  childenv.setPersonEnvReaderForTests(() => ({ sys: [{ n: 'Path', t: 'String', v: process.env.PATH || process.env.Path || '' }], user: [{ n: 'ONEDRIVE_8369', t: 'String', v: 'C:\\od' }] }));
  remote.resetForTests();
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  remote.setCompanyOpenSourceForTests({ platform: 'win32', env: Object.assign({}, process.env, { KOSMOS_8369_SECRET: 'board-secret' }) });
  remote.setCompanyOpenCommandForTests([process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env))`]);
  assert.deepEqual(await remote.companyOpen(), { ok: true, because: null });
  const got = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(got.ONEDRIVE_8369, 'C:\\od', 'the opener did not get the person environment (it still gets the list)');
  assert.equal(got.KOSMOS_8369_SECRET, undefined, 'a board variable reached the opener');
});

test('kosmos#5889: the company sign-in opener passes only the desktop allowlist; a board token never reaches the browser', async (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opener-5889-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));   // removed even when an assertion fails (#4273)
  t.after(() => remote.resetForTests());   // the company state never reaches the next test, even when an assertion fails
  const out = path.join(dir, 'env.json');
  const writer = [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env))`];
  // The board's REAL environment carries the secrets (review 1): a child spawned with process.env would see them.
  process.env.KOSMOS_5889_SECRET = 'secret-board-token'; process.env.GITHUB_TOKEN_5889 = 'ghp_secret';
  const src = Object.assign({}, process.env, { HOME: '/home/ann', LANG: 'en_US.UTF-8', DISPLAY: ':0', XAUTHORITY: '/home/ann/.Xauthority',
    BROWSER: 'firefox', XDG_DATA_HOME: '/home/ann/.local/share', LC_TIME: 'en_GB.UTF-8', https_proxy: 'http://proxy.acme.test:3128',
    XMODIFIERS: '@im=ibus', GDK_SCALE: '2', LC_SMUGGLED_5889: 'ghp_smuggled' });
  // kosmos#8378: Windows spells it Path in process.env; the stand-in carries the one PATH a Mac or Linux board has.
  for (const k of Object.keys(src)) if (k !== 'PATH' && k.toUpperCase() === 'PATH') delete src[k];
  src.PATH = process.env.PATH;
  try {
  for (const platform of ['darwin', 'linux']) {
    remote.resetForTests();
    assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
    remote.setCompanyOpenSourceForTests({ platform, env: src });
    remote.setCompanyOpenCommandForTests(writer);
    assert.deepEqual(await remote.companyOpen(), { ok: true, because: null }, platform);
    const got = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const k of ['HOME', 'PATH', 'LANG', 'DISPLAY', 'XAUTHORITY', 'BROWSER', 'XDG_DATA_HOME', 'LC_TIME', 'https_proxy', 'XMODIFIERS', 'GDK_SCALE']) assert.equal(got[k], src[k], `${platform}: ${k} did not reach the opener`);
    assert.equal(got.LC_SMUGGLED_5889, undefined, `${platform}: a non-standard LC_ variable reached the opener`);
    assert.equal(got.KOSMOS_5889_SECRET, undefined, `${platform}: a board secret reached the opener`);
    assert.equal(got.GITHUB_TOKEN_5889, undefined, `${platform}: a token reached the opener`);
    fs.rmSync(out, { force: true });
  }
  } finally { delete process.env.KOSMOS_5889_SECRET; delete process.env.GITHUB_TOKEN_5889; }
  // Linux: each thing that can show a page, ALONE, starts the opener (an X display, a Wayland display, WSL, VS Code Remote).
  for (const extra of [{ DISPLAY: ':0' }, { WAYLAND_DISPLAY: 'wayland-0' }, { WSL_DISTRO_NAME: 'Ubuntu' },
    { BROWSER: '/home/ann/.vscode-server/bin/x/helpers/browser.sh', VSCODE_IPC_HOOK_CLI: '/run/user/1000/vscode-ipc-1.sock' }]) {
    remote.resetForTests();
    assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
    remote.setCompanyOpenSourceForTests({ platform: 'linux', env: Object.assign({ PATH: process.env.PATH, HOME: '/home/ann' }, extra) });
    remote.setCompanyOpenCommandForTests(writer);
    assert.deepEqual(await remote.companyOpen(), { ok: true, because: null }, Object.keys(extra)[0]);
    assert.equal(fs.existsSync(out), true, `${Object.keys(extra)[0]}: no opener was started`);
    fs.rmSync(out, { force: true });
  }
  // Linux with nothing that can show a page (BROWSER alone is often a terminal browser on a server): nothing is started,
  // and the answer is "use the link" at once.
  for (const extra of [{}, { BROWSER: 'w3m' }]) {
    remote.resetForTests();
    assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
    remote.setCompanyOpenSourceForTests({ platform: 'linux', env: Object.assign({ PATH: process.env.PATH, HOME: '/home/ann' }, extra) });
    remote.setCompanyOpenCommandForTests(writer);
    assert.match((await remote.companyOpen()).because, /could not open your browser/);
    assert.equal(fs.existsSync(out), false, `an opener was started on a Linux board with no display (${JSON.stringify(extra)})`);
  }
  // Windows: its own test below (kosmos#5895). Like the arms above it needs the company flow, which runs on the
  // macOS and Linux CI; the list itself is tested on a real Windows host in engine/childenv.win32-5895.test.js.
});

test('kosmos#5895: on Windows the opener gets only its measured list, case-blind; the board\'s own variables stay out', async (t) => {
  /* Windows gets its own measured list (childenv.winOpenerEnv), matched case-insensitively: the board's own
     variables, from the source or from the board's process, no longer reach the opener, and the listed ones do, each
     under the name it came with. The platform is the seam's, so this runs on the macOS and Linux CI (on a Windows
     host the company flow itself does not start: it needs a tunnel stub). */
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opener-5895-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.after(() => remote.resetForTests());   // even when an assertion fails before the try
  const out = path.join(dir, 'env.json');
  const writer = [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env))`];
  remote.resetForTests();
  assert.equal((await remote.companyStart('ann@acme.test')).ok, true);
  process.env.KOSMOS_5895_PROBE = 'inherited';
  try {
    remote.setCompanyOpenSourceForTests({ platform: 'win32', env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || 'C:\\Windows', systemdrive: 'C:',
      http_proxy: 'http://proxy.test:3128', SECRET_5895: 'board-only', KOSMOS_AGENT_TOKEN: 'x'.repeat(32),
    } });
    remote.setCompanyOpenCommandForTests(writer);
    assert.deepEqual(await remote.companyOpen(), { ok: true, because: null }, 'the opener still runs with the list alone');
    const got = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(got.SECRET_5895, undefined, 'a board variable outside the list reached the opener');
    assert.equal(got.KOSMOS_AGENT_TOKEN, undefined, 'a token reached the opener');
    assert.equal(got.KOSMOS_5895_PROBE, undefined, 'the board process\'s own environment is no longer inherited');
    assert.equal(got.systemdrive, 'C:', 'a listed variable in another case is kept, under its own name');
    assert.equal(got.http_proxy, 'http://proxy.test:3128', 'the person\'s proxy is kept');
  } finally { delete process.env.KOSMOS_5895_PROBE; remote.resetForTests(); }
});

/* kosmos#5995 item 4: the Kosmos+ sign-in shows the name this computer will be sent under, and the person can keep it,
   change it or clear it. Three paths send a name for this computer (the sign-in's start, its verify, and the quiet
   approval of this computer's own sign-in), and all three ask thisComputerDeviceName(), which reads the kept choice. */
const NAME_5995 = (args, flag) => args[args.indexOf(flag) + 1];
/* Keep what a text means, the way the server does: one choice worked out, then kept. */
const keepName5995 = (raw) => remote.keepComputerNameChoice(remote.computerNameChoice(raw));
const signinCalls5995 = (from) => recorded().slice(from).filter((c) => c[0] === 'signin' && (c[1] === 'start' || c[1] === 'verify'));
const ownAllows5995 = (from) => recorded().slice(from).filter((a) => a[0] === 'devices' && a[1] === 'allow');

test('#5995: an untouched name field keeps nothing and sends what was sent before', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const shown = remote.computerNameShown();
  assert.equal(shown.fromComputer, true, 'a name was already kept before this test');
  assert.equal(shown.name + ' (Kosmos app)', remote.thisComputerDeviceName(), 'the field does not show the name that is sent');
  assert.deepEqual(keepName5995(shown.name), { ok: true, name: shown.name });
  assert.equal(remote.read().computer_name, null, 'the computer\'s own name was kept as if the person had typed it');
  const from = recorded().length;
  await remote.signinStart('her@example.com');
  await remote.signinVerify('her@example.com', '111111');
  const calls = signinCalls5995(from);
  assert.equal(calls.length, 2, 'CONTROL: the start and the verify were not both recorded');
  for (const c of calls) assert.equal(NAME_5995(c, '--device-name'), shown.name + ' (Kosmos app)', c[1] + ' sent another name');
  remote.setOn(false);
});

test('#5995: a typed name is kept, shown again, and sent by the start, the verify and the quiet approval of this computer', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const own = remote.computerNameShown().name;
  try {
    assert.deepEqual(keepName5995('  Kitchen\niMac  '), { ok: true, name: 'Kitchen iMac' }, 'the name was not cleaned to one line');
    assert.equal(remote.read().computer_name, 'Kitchen iMac');
    assert.deepEqual(remote.computerNameShown(), { name: 'Kitchen iMac', fromComputer: false });
    assert.notEqual('Kitchen iMac', own, 'CONTROL: this computer happens to have the test\'s name, so nothing below is told apart');
    const from = recorded().length;
    await remote.signinStart('her@example.com');
    await remote.signinVerify('her@example.com', '111111');
    const calls = signinCalls5995(from);
    assert.equal(calls.length, 2, 'CONTROL: the start and the verify were not both recorded');
    for (const c of calls) assert.equal(NAME_5995(c, '--device-name'), 'Kitchen iMac (Kosmos app)', c[1] + ' did not send the typed name');
    const reg = await remote.signinRegister('namedmac');
    assert.equal(reg.ok, true, reg.because);
    const self = remote.read().device_id;
    await until(() => ownAllows5995(from).some((a) => a.includes(self)), 'the quiet approval of this computer\'s own sign-in');
    const allow = ownAllows5995(from).find((a) => a.includes(self));
    assert.equal(NAME_5995(allow, '--name'), 'Kitchen iMac (Kosmos app)', 'the quiet approval named this computer something else: ' + JSON.stringify(allow));
    /* A caller's own label still names some OTHER device and is sent as it is (the rule before this change). */
    const from2 = recorded().length;
    await remote.signinStart('her@example.com', 'Her phone');
    assert.equal(NAME_5995(signinCalls5995(from2)[0], '--device-name'), 'Her phone');
  } finally {
    keepName5995(own);
    remote.setOn(false);
  }
  assert.equal(remote.read().computer_name, null, 'putting the computer\'s own name back did not drop the kept one');
});

test('#5995: a cleared name field is a choice: the plain name is sent, and it stays cleared', async () => {
  process.env.AGENT_WORKFORCE_TUNNEL_RELAY = '127.0.0.1:9444';
  const own = remote.computerNameShown().name;
  try {
    assert.deepEqual(keepName5995('   '), { ok: true, name: 'This computer' });
    assert.equal(remote.read().computer_name, '', 'a cleared field was not kept as a choice');
    assert.equal(remote.computerNameShown().fromComputer, false, 'a cleared field reads as the computer\'s own name');
    assert.equal(remote.computerNameShown().name, '', 'a cleared choice is shown as text, which one press would turn into a typed name');
    assert.equal(remote.thisComputerDeviceName(), 'This computer (Kosmos app)');
    const from = recorded().length;
    await remote.signinStart('her@example.com');
    assert.equal(NAME_5995(signinCalls5995(from)[0], '--device-name'), 'This computer (Kosmos app)');
  } finally {
    keepName5995(own);
    remote.setOn(false);
  }
});

test('#5995: a name that is too long is cut to fit, and something that is not a name changes nothing', () => {
  const own = remote.computerNameShown().name;
  try {
    const long = keepName5995('M'.repeat(90));
    assert.equal(long.ok, true);
    assert.ok((long.name + ' (Kosmos app)').length <= 60, 'the kept name does not fit with its ending: ' + long.name.length);
    assert.equal(remote.thisComputerDeviceName(), long.name + ' (Kosmos app)', 'what is kept is not what is sent');
    for (const bad of [undefined, null, 7, {}, ['x']]) {
      assert.equal(keepName5995(bad).ok, false, 'accepted ' + JSON.stringify(bad));
      assert.equal(remote.read().computer_name, long.name, 'a refused name changed what was kept');
    }
  } finally { keepName5995(own); }
});

test('#5995: an untouched name field writes nothing: no remote.json is created, and a damaged one is left alone and not refused', () => {
  const own = remote.computerNameShown().name;
  const had = fs.existsSync(remote.FILE) ? fs.readFileSync(remote.FILE, 'utf8') : null;
  try {
    fs.rmSync(remote.FILE, { force: true });
    assert.equal(remote.read().computer_name, null, 'a missing file does not read as "no name kept"');
    assert.deepEqual(keepName5995(own), { ok: true, name: own });
    assert.equal(fs.existsSync(remote.FILE), false, 'an untouched field created remote.json');
    fs.writeFileSync(remote.FILE, '{ this is not valid json');
    assert.equal(remote.read().ok, false, 'CONTROL: the damaged file read as fine');
    assert.equal(remote.read().computer_name, null);
    assert.deepEqual(keepName5995(own), { ok: true, name: own }, 'an untouched field was refused on a damaged file, which would block the sign-in');
    assert.equal(fs.readFileSync(remote.FILE, 'utf8'), '{ this is not valid json', 'an untouched field rewrote a damaged file');
    // While the file cannot be read there is no kept choice to show: the box gets the computer's own name, as the
    // computer's own, and that is the name every path sends at that time.
    assert.deepEqual(remote.computerNameShown(), { name: own, fromComputer: true });
    assert.equal(remote.thisComputerDeviceName(), own + ' (Kosmos app)');
    // A real choice on the damaged file is kept, repairing the file as the sign-in's other writes do.
    assert.deepEqual(keepName5995('Work Mac'), { ok: true, name: 'Work Mac' });
    assert.equal(remote.read().ok, true);
    assert.equal(remote.read().computer_name, 'Work Mac');
  } finally {
    if (had === null) fs.rmSync(remote.FILE, { force: true }); else fs.writeFileSync(remote.FILE, had);
  }
});

test('#5995: forgetting this computer keeps the chosen name, so it is what the next sign-in shows', async () => {
  const own = remote.computerNameShown().name;
  try {
    assert.equal(keepName5995('Kept Through Forget').ok, true);
    const got = await remote.forget();
    assert.ok(got && typeof got === 'object', 'CONTROL: the forget did not answer');
    assert.equal(remote.read().on, false, 'CONTROL: the forget did not run');
    assert.equal(remote.read().computer_name, 'Kept Through Forget', 'a forget dropped the name the person chose');
    assert.deepEqual(remote.computerNameShown(), { name: 'Kept Through Forget', fromComputer: false });
  } finally { keepName5995(own); }
});

test('#5995: a typed " (Kosmos app)" ending is not doubled, and one derivation says what a choice keeps, sends and shows', () => {
  const own = remote.computerNameShown().name;
  try {
    assert.deepEqual(keepName5995('Den (Kosmos app)'), { ok: true, name: 'Den' });
    assert.equal(remote.thisComputerDeviceName(), 'Den (Kosmos app)', 'the ending the person typed was sent twice');
    assert.equal(keepName5995('Den (Kosmos app) (Kosmos app)').name, 'Den');
    // Only a real ending is taken off: glued to a word it is part of the name.
    assert.equal(remote.computerNameChoice('Sam(Kosmos app)').next, 'Sam(Kosmos app)');
    // A longer text cut exactly where a typed ending ends is not kept with that ending.
    const cutAtEnding = remote.computerNameChoice('M'.repeat(34) + ' (Kosmos app) and more');
    assert.equal(cutAtEnding.next, 'M'.repeat(34), 'the cut left a typed ending on the kept name');
    assert.equal(cutAtEnding.label, 'M'.repeat(34) + ' (Kosmos app)');
    // A leading hyphen would read as another option to the tunnel: it is not part of the kept name.
    assert.deepEqual(remote.computerNameChoice('--relay evil'), { ok: true, next: 'relay evil', label: 'relay evil (Kosmos app)', box: 'relay evil' });
    assert.equal(remote.computerNameChoice(' - -x').next, 'x');
    assert.equal(remote.computerNameChoice('---').next, '');
    // A name with nothing in it that draws is a cleared box: zero-width marks, the Hangul fillers, a selector alone.
    for (const blank of ['\u200b\u200d\ufeff', '\u3164', '\u115f\u1160', '\uffa0', '\ufe0f\ufe00', '\u3164 \u200b\ufe0f', '\u202e\u202c']) {
      assert.deepEqual(remote.computerNameChoice(blank), { ok: true, next: '', label: 'This computer (Kosmos app)', box: '' }, 'a name that draws nothing was kept: ' + JSON.stringify(blank));
    }
    // Each of the twelve, one at a time, by its code point: inside a name it is gone, and alone it is a cleared box.
    for (const mark of ['\u061c', '\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069']) {
      assert.equal(remote.computerNameChoice('Sa' + mark + 'm').next, 'Sam', 'a direction control stayed in a name: U+' + mark.codePointAt(0).toString(16));
      assert.equal(remote.computerNameChoice(mark).next, '', 'a direction control alone was kept as a name: U+' + mark.codePointAt(0).toString(16));
    }
    // The source spells every such character as an escape: a raw one cannot be seen in a diff, and an editor can drop it.
    {
      const src = fs.readFileSync(nodePath.join(__dirname, 'remote.js'), 'utf8');
      const body = src.slice(src.indexOf('function computerNameChoice('), src.indexOf('function canKeepComputerNameChoice('));
      assert.ok(body.length > 500, 'CONTROL: computerNameChoice was not found in the source');
      assert.ok(!/[^\x09\x0a\x20-\x7e]/.test(body), 'computerNameChoice holds a character that is not plain ASCII; write it as an escape');
    }
    // The direction controls leave a name; nothing else that is spelling does.
    assert.equal(remote.computerNameChoice('Sam\u202eelif\u202c Mac').next, 'Samelif Mac');
    for (const spelled of ['\u{1F468}\u200d\u{1F4BB}', 'Sam \u2764\ufe0f', '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645', '\ud55c\uae00 Mac', 'B\u00fcro', '\u{1F600}']) {
      assert.equal(remote.computerNameChoice(spelled).next, spelled, 'a typed name lost part of its spelling: ' + JSON.stringify(spelled));
    }
    // "Left as it was" is told the way the computer's own name was made (one line), before anything is taken off:
    // whatever deviceNameFrom makes of a computer's name, that same text typed back is untouched.
    for (const computer of ['Sam\u2019s Mac \u2764\ufe0f', '\u{1F468}\u200d\u{1F4BB} box', '-Studio', '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645']) {
      const shown = remote.deviceNameFrom(computer).slice(0, -' (Kosmos app)'.length);
      assert.equal(shown, computer, 'CONTROL: the computer\'s own name is changed by its own derivation: ' + JSON.stringify(computer));
    }
    // Half of a character pair on its own (a script can send one; a page cannot) is not handed on as it is.
    assert.equal(remote.computerNameChoice('A\ud83d').next, 'A\ufffd');
    // Alone (an emoji cut in two by the box's length limit, and nothing else typed) it is a cleared box.
    assert.equal(remote.computerNameChoice('\ud83d').next, '');
    // What the server does: one choice asked, and kept, is the same as doing both from the text.
    const one = remote.computerNameChoice('Hall Mac');
    assert.deepEqual(remote.canKeepComputerNameChoice(one), { ok: true });
    assert.deepEqual(remote.keepComputerNameChoice(one), { ok: true, name: 'Hall Mac' });
    assert.equal(remote.thisComputerDeviceName(), one.label);
    assert.equal(remote.keepComputerNameChoice({ ok: false, because: 'that is not a name' }).ok, false);
    // Whatever is typed, the cleaned name passes the tunnel's own rule for a name (one line, 1 to 60 characters), so
    // a typed name is never swapped for the plain one behind the person's back.
    for (const odd of ['\t\ttabs\tinside\t', 'emoji \u{1F600} name', 'x'.repeat(200), 'a\u0000b\u007fc']) {
      const c = remote.computerNameChoice(odd);
      assert.ok(c.next.length > 0 && /^[^\n\r]{1,60}$/.test(c.label) && c.label === c.next + ' (Kosmos app)', 'a typed name was replaced or left unsendable: ' + JSON.stringify(c));
    }
    // The computer's own name typed with the ending the account shows after it is still the computer's own name:
    // nothing is kept, so the computer goes on being followed.
    assert.deepEqual(remote.computerNameChoice(own + ' (Kosmos app)'), { ok: true, next: null, label: own + ' (Kosmos app)', box: own });
    // Typing the computer's own name is "untouched" as it stands, before anything is taken off it.
    assert.deepEqual(remote.computerNameChoice(own), { ok: true, next: null, label: own + ' (Kosmos app)', box: own });
    assert.deepEqual(remote.computerNameChoice('(Kosmos app)'), { ok: true, next: '', label: 'This computer (Kosmos app)', box: '' });
  } finally { keepName5995(own); }
  // The choice itself reads and writes nothing, and what it says is sent is what keeping it then sends.
  const before = fs.existsSync(remote.FILE) ? fs.readFileSync(remote.FILE, 'utf8') : null;
  assert.deepEqual(remote.computerNameChoice('  Kitchen\niMac  '), { ok: true, next: 'Kitchen iMac', label: 'Kitchen iMac (Kosmos app)', box: 'Kitchen iMac' });
  assert.deepEqual(remote.computerNameChoice('   '), { ok: true, next: '', label: 'This computer (Kosmos app)', box: '' });
  const untouched = remote.computerNameChoice(own);
  assert.deepEqual([untouched.next, untouched.label, untouched.box], [null, own + ' (Kosmos app)', own]);
  assert.equal(remote.computerNameChoice(7).ok, false);
  assert.equal(fs.existsSync(remote.FILE) ? fs.readFileSync(remote.FILE, 'utf8') : null, before, 'working out a choice wrote remote.json');
  try {
    for (const typed of ['Kitchen iMac', '', 'M'.repeat(90), own]) {
      const choice = remote.computerNameChoice(typed);
      keepName5995(typed);
      assert.equal(remote.thisComputerDeviceName(), choice.label, 'a start would send one name and the later paths another, for a typed name of length ' + typed.length);
    }
  } finally { keepName5995(own); }
});

test('#5995: a remote.json that cannot be read at all is not rewritten for the sake of a name', (t) => {
  const own = remote.computerNameShown().name;
  const had = fs.existsSync(remote.FILE) ? fs.readFileSync(remote.FILE, 'utf8') : null;
  const whole = JSON.stringify({ on: true, email: 'her@example.com', relay: 'relay.example:443' });
  try {
    fs.writeFileSync(remote.FILE, whole);
    fs.chmodSync(remote.FILE, 0o000);
    /* Probed, not assumed from the platform: a host that still reads a mode-0 file (an administrator, a file system
       with no modes) cannot make this state, and says so. */
    let stillReads = true;
    try { fs.readFileSync(remote.FILE, 'utf8'); } catch { stillReads = false; }
    if (stillReads) { t.skip('this host reads a file with no permissions, so the state cannot be made here'); return; }
    assert.equal(remote.read().ok, false, 'CONTROL: the unreadable file read as fine');
    // No kept choice can be shown from a file that cannot be read: the box gets the computer's own name (the file
    // here holds none; one that did would come back when the file reads again, which the comment at
    // computerNameShown states).
    assert.deepEqual(remote.computerNameShown(), { name: own, fromComputer: true });
    const got = keepName5995('Work Mac');
    assert.equal(got.ok, false, 'a name was kept by rewriting a file that could not be read');
    assert.match(got.because, /could not keep that name just now/);
    // The untouched box is still not refused there: it has nothing to write.
    assert.equal(keepName5995(own).ok, true);
    fs.chmodSync(remote.FILE, 0o600);
    assert.equal(fs.readFileSync(remote.FILE, 'utf8'), whole, 'the unreadable file was rewritten');
  } finally {
    try { fs.chmodSync(remote.FILE, 0o600); } catch { /* gone */ }
    if (had === null) fs.rmSync(remote.FILE, { force: true }); else fs.writeFileSync(remote.FILE, had);
  }
});

test('#6599: the automatic-allow window is 3 minutes from sign-in, not 10', async () => {
  try {
    const before = Date.now();
    await vouchSignedIn('vouch3mac');
    const after = Date.now();
    const until = remote.vouchUntilForTests();
    // until was set between before and after, so it lies in [before + W, after + W]: no slack for how long sign-in took.
    assert.ok(until <= after + 3 * 60 * 1000, 'the window is longer than 3 minutes: ' + (until - after) + ' ms past after');
    assert.ok(until >= before + 3 * 60 * 1000, 'the window is shorter than 3 minutes: ' + (until - before) + ' ms from before');
  } finally { remote.setOn(false); }   // as the other vouch tests end
});

test('#6599: a window that ends after the browser opened, with no match, is reported once; a match or no browser is not', async () => {
  const said = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk, ...rest) => { if (String(chunk).includes('automatic allow window ended')) { said.push(String(chunk)); return true; } return write.call(process.stderr, chunk, ...rest); };
  try {
    for (const [opened, matched, expect] of [[true, '', 1], [true, 'dev-x', 0], [false, '', 0]]) {   // matched holds a device id, '' for none
      said.length = 0;
      await vouchSignedIn('vouchlog' + (opened ? 'o' : 'n') + (matched ? 'm' : 'n'));
      remote.vouchPatchForTests({ opened, matched, until: Date.now() - 1 });
      remote.vouchTickForTests();
      assert.equal(said.length, expect, `opened=${opened} matched=${matched}: ${said.length} line(s)`);
      assert.equal(remote.vouchUntilForTests(), 0, 'the secret did not end with the window');
    }

    // The order: an identity change (as Sign out makes) that this tick sees after the window ran out ends the secret silently.
    said.length = 0;
    await vouchSignedIn('vouchlogepoch');
    remote.vouchPatchForTests({ opened: true, matched: '', until: Date.now() - 1, epoch: -1 });
    remote.vouchTickForTests();
    assert.equal(said.length, 0, 'an identity change after the window ran out was reported as the window ending');
    assert.equal(remote.vouchUntilForTests(), 0, 'the secret did not end on the identity change');
  } finally { process.stderr.write = write; remote.setOn(false); }
});

test('#6599: the notice with its Undo still lasts 10 minutes, past the 3-minute window', () => {
  const now = Math.floor(Date.now() / 1000);
  const at = (minsAgo) => ({ on: true, vouched: { 'dev-n': { at: now - minsAgo * 60, name: 'Mac · Safari' } } });
  // 9 minutes after an automatic allow (well past the 3-minute window) the notice and its Undo still show.
  assert.equal((remote.recentlyVouchedForTests(at(9)) || {}).device_id, 'dev-n', 'the notice ended with the window');
  // CONTROL: 11 minutes after, it has ended, so the 10-minute bound is real.
  assert.equal(remote.recentlyVouchedForTests(at(11)), null, 'the notice outlived 10 minutes');
});

/* kosmos#10710: enrolled() passes the join latch's answer (engine/cloudmachine.js latchCoversIdentity) to the enrolment
   rule, so a Kosmos Cloud box whose one certificate request failed at its join counts as set up and its tunnel starts
   (the tunnel fetches the certificate). Linux is stubbed; the state dir is set aside so no other test's files count. */
test('#10710: a cloud box with its identity and join latch and no certificate is enrolled; without the latch it is not', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  const dir = remote.stateDir();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  Object.defineProperty(process, 'platform', { value: 'linux' });
  try {
    const T = 1796940000;
    for (const f of ['mac_identity', 'mac_id', 'mac_key', 'address']) { fs.writeFileSync(nodePath.join(dir, f), 'x'); fs.utimesSync(nodePath.join(dir, f), T, T); }
    assert.equal(remote.enrolled(), false, 'control: identity alone, no certificate and no latch');
    fs.writeFileSync(nodePath.join(dir, 'hosted'), '');
    fs.utimesSync(nodePath.join(dir, 'hosted'), T + 1, T + 1);
    assert.equal(remote.enrolled(), true, 'the join latch did not stand in for the certificate');
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
});
